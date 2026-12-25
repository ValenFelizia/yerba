//! Follows the T3 Code server on this machine, from closed to live and back.

use std::future::Future;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use jiff::Timestamp;
use serde::Deserialize;
use serde::de::IgnoredAny;
use tokio::sync::watch::Sender;
use tokio::task::JoinHandle;
use tokio::time::{Instant, sleep, sleep_until, timeout};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderValue, StatusCode, header};
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::{Error as WsError, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async_with_config};

use crate::local::{Grant, Home, Server};
use crate::status::{Project, Shell, Thread, next_wake, panel_state};
use crate::{ErrorReason, PanelState};

const PROTOCOL: u32 = 2;
const CLOSED_POLL: Duration = Duration::from_secs(3);
const MIN_BACKOFF: Duration = Duration::from_secs(1);
const MAX_BACKOFF: Duration = Duration::from_secs(30);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const SILENCE: Duration = Duration::from_secs(30);
const PING_REPLY: Duration = Duration::from_secs(10);
/// Timers stop while the computer sleeps, so the clock is read again at least this often.
const CLOCK_CHECK: Duration = Duration::from_secs(60);
const RENEW_BEFORE: Duration = Duration::from_secs(5 * 60);
/// One snapshot carries every thread in a single frame.
const MAX_MESSAGE: usize = 64 << 20;

/// Keeps `panel` up to date until `stop` resolves, then revokes the token and returns.
///
/// Subscribers of `panel` only wake when the state changed. Dropping this future instead of
/// resolving `stop` leaves the token to expire on its own.
pub async fn watch(home: Home, panel: Sender<PanelState>, stop: impl Future<Output = ()>) {
    let mut session = Session {
        home,
        grant: None,
        issuing: None,
    };
    tokio::select! {
        () = follow(&mut session, &panel) => {}
        () = stop => {}
    }
    session.end().await;
}

/// The token of this run. It never leaves memory.
struct Session {
    home: Home,
    grant: Option<Grant>,
    /// A task of its own, so a stop while T3 Code creates the session still learns what to revoke.
    issuing: Option<JoinHandle<Result<Grant, ErrorReason>>>,
}

impl Session {
    /// The current token, or a new one when there is none or it is about to expire.
    async fn grant(&mut self) -> Result<&Grant, ErrorReason> {
        if self.grant.as_ref().is_some_and(is_expiring) {
            self.end().await;
        }
        if self.grant.is_none() {
            let issuing = self
                .issuing
                .get_or_insert_with(|| tokio::spawn(self.home.clone().issue()));
            let issued = issuing.await;
            self.issuing = None;
            let grant = issued.map_err(|_| ErrorReason::Rejected)??;
            let expiring = is_expiring(&grant);
            self.grant = Some(grant);
            // Renewing it again at once would issue tokens in a loop.
            if expiring {
                return Err(ErrorReason::Rejected);
            }
        }
        self.grant.as_ref().ok_or(ErrorReason::Rejected)
    }

    async fn end(&mut self) {
        if let Some(issuing) = self.issuing.take() {
            self.grant = issuing.await.ok().and_then(Result::ok);
        }
        if let Some(grant) = &self.grant {
            // A session that cannot be revoked still expires within hours.
            let _ = self.home.revoke(grant).await;
            self.grant = None;
        }
    }
}

fn is_expiring(grant: &Grant) -> bool {
    Timestamp::now() + RENEW_BEFORE >= grant.expires_at
}

enum End {
    /// The connection ended for a reason that a new one can fix.
    Dropped,
    /// The token is about to expire.
    Expiring,
    Failed(ErrorReason),
}

impl From<WsError> for End {
    fn from(error: WsError) -> Self {
        match error {
            WsError::Http(response)
                if matches!(
                    response.status(),
                    StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN
                ) =>
            {
                Self::Failed(ErrorReason::Rejected)
            }
            _ => Self::Dropped,
        }
    }
}

async fn follow(session: &mut Session, panel: &Sender<PanelState>) {
    let mut backoff = MIN_BACKOFF;
    loop {
        let Some(server) = session.home.server().await else {
            publish(panel, PanelState::Closed);
            backoff = MIN_BACKOFF;
            sleep(CLOSED_POLL).await;
            continue;
        };
        // An error stays on screen until a retry works.
        if !matches!(*panel.borrow(), PanelState::Error { .. }) {
            publish(panel, PanelState::Connecting);
        }
        let mut went_live = false;
        loop {
            // `connect` replaces a token that is about to expire.
            let reused = session
                .grant
                .as_ref()
                .is_some_and(|grant| !is_expiring(grant));
            let end = match connect(session, &server).await {
                Ok(socket) => stream(socket, session, &server, panel, &mut went_live).await,
                Err(end) => end,
            };
            match end {
                // Rows stay on screen while a new token replaces the old one.
                End::Expiring => continue,
                // T3 Code may have dropped a token from an earlier connection.
                End::Failed(ErrorReason::Rejected) if reused => {
                    session.end().await;
                    continue;
                }
                End::Failed(reason) => {
                    if reason == ErrorReason::Rejected {
                        session.end().await;
                    }
                    publish(panel, PanelState::Error { reason });
                }
                End::Dropped => {}
            }
            break;
        }
        if went_live {
            backoff = MIN_BACKOFF;
        }
        sleep(backoff).await;
        backoff = (backoff * 2).min(MAX_BACKOFF);
    }
}

fn publish(panel: &Sender<PanelState>, next: PanelState) {
    panel.send_if_modified(|state| {
        let changed = *state != next;
        *state = next;
        changed
    });
}

type Socket = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

async fn connect(session: &mut Session, server: &Server) -> Result<Socket, End> {
    if server.protocol != PROTOCOL {
        return Err(End::Failed(ErrorReason::Protocol));
    }
    let grant = session.grant().await.map_err(End::Failed)?;
    if !server.accepts(grant).await.ok_or(End::Dropped)? {
        return Err(End::Failed(ErrorReason::Rejected));
    }
    let mut request = format!(
        "ws://127.0.0.1:{}/ws?orchestrationProtocol={PROTOCOL}",
        server.port
    )
    .into_client_request()?;
    let mut bearer =
        HeaderValue::from_str(&grant.bearer()).map_err(|_| End::Failed(ErrorReason::Protocol))?;
    bearer.set_sensitive(true);
    request.headers_mut().insert(header::AUTHORIZATION, bearer);
    let config = WebSocketConfig::default()
        .max_message_size(Some(MAX_MESSAGE))
        .max_frame_size(Some(MAX_MESSAGE));
    let connecting = connect_async_with_config(request, Some(config), true);
    let (socket, _) = timeout(CONNECT_TIMEOUT, connecting)
        .await
        .map_err(|_| End::Dropped)??;
    Ok(socket)
}

/// Publishes a new state for every change the server sends, until the connection ends.
async fn stream(
    mut socket: Socket,
    session: &Session,
    server: &Server,
    panel: &Sender<PanelState>,
    went_live: &mut bool,
) -> End {
    const SUBSCRIBE: &str = r#"{"_tag":"Request","id":"1","tag":"orchestration.subscribeShell","payload":{"requestCompletionMarker":true},"headers":[]}"#;
    const ACK: &str = r#"{"_tag":"Ack","requestId":"1"}"#;
    const PING: &str = r#"{"_tag":"Ping"}"#;

    if let Err(error) = socket.send(Message::text(SUBSCRIBE)).await {
        return error.into();
    }
    let mut live = LiveShell::new(server.environment_id.clone());
    let mut deadline = Instant::now() + SILENCE;
    let mut pinged = false;
    loop {
        let now = Timestamp::now();
        if live.synchronized {
            *went_live = true;
            publish(panel, panel_state(&live.shell, now));
        }
        if session.grant.as_ref().is_none_or(is_expiring) {
            return End::Expiring;
        }
        let clock = next_wake(&live.shell, now)
            .and_then(|wake| Duration::try_from(wake.duration_since(now)).ok())
            .map_or(CLOCK_CHECK, |wait| wait.min(CLOCK_CHECK));

        let message = tokio::select! {
            message = socket.next() => message,
            () = sleep(clock) => continue,
            () = sleep_until(deadline) => {
                // Without a snapshot by now there is nothing to keep alive.
                if pinged || !live.synchronized {
                    return End::Dropped;
                }
                if let Err(error) = socket.send(Message::text(PING)).await {
                    return error.into();
                }
                pinged = true;
                deadline = Instant::now() + PING_REPLY;
                continue;
            }
        };
        let text = match message {
            Some(Ok(Message::Text(text))) => text,
            Some(Ok(Message::Close(_))) | None => return End::Dropped,
            Some(Ok(_)) => continue,
            Some(Err(error)) => return error.into(),
        };
        if live.synchronized {
            deadline = Instant::now() + SILENCE;
            pinged = false;
        }
        match serde_json::from_str(&text) {
            Ok(Frame::Pong {}) => {}
            Ok(Frame::Chunk { values }) => {
                for event in values {
                    live.apply(event);
                }
                if let Err(error) = socket.send(Message::text(ACK)).await {
                    return error.into();
                }
            }
            Ok(Frame::Exit { exit }) => return exit.into(),
            Err(_) => return End::Failed(ErrorReason::Protocol),
        }
    }
}

struct LiveShell {
    shell: Shell,
    sequence: u64,
    synchronized: bool,
}

impl LiveShell {
    fn new(environment_id: String) -> Self {
        Self {
            shell: Shell {
                environment_id,
                ..Shell::default()
            },
            sequence: 0,
            synchronized: false,
        }
    }

    /// `applyShellStreamEvent`
    fn apply(&mut self, event: Event) {
        let sequence = match &event {
            Event::Synchronized {} => {
                self.synchronized = true;
                return;
            }
            Event::Unknown => return,
            Event::Snapshot {
                snapshot,
                resolved_repository_identity_roots,
            } => {
                // A later snapshot that only fills in repositories lists no threads.
                if resolved_repository_identity_roots.is_some() {
                    return;
                }
                snapshot.snapshot_sequence
            }
            Event::Cursor { sequence }
            | Event::ProjectUpdated { sequence, .. }
            | Event::ProjectRemoved { sequence, .. }
            | Event::ThreadUpdated { sequence, .. }
            | Event::ThreadRemoved { sequence, .. } => {
                if *sequence <= self.sequence {
                    return;
                }
                *sequence
            }
        };
        self.sequence = sequence;
        let Shell {
            projects, threads, ..
        } = &mut self.shell;
        match event {
            Event::Synchronized {} | Event::Cursor { .. } | Event::Unknown => {}
            Event::Snapshot { snapshot, .. } => {
                *projects = snapshot
                    .projects
                    .into_iter()
                    .map(|project| (project.id.clone(), project))
                    .collect();
                *threads = snapshot
                    .threads
                    .into_iter()
                    .map(|thread| (thread.id.clone(), thread))
                    .collect();
            }
            Event::ProjectUpdated { project, .. } => {
                projects.insert(project.id.clone(), project);
            }
            Event::ProjectRemoved { project_id, .. } => {
                projects.remove(&project_id);
            }
            Event::ThreadUpdated {
                location, thread, ..
            } => match location {
                Location::Active => {
                    threads.insert(thread.id.clone(), *thread);
                }
                Location::Archive => {
                    threads.remove(&thread.id);
                }
            },
            Event::ThreadRemoved { thread_id, .. } => {
                threads.remove(&thread_id);
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "_tag")]
enum Frame {
    Chunk { values: Vec<Event> },
    Exit { exit: Exit },
    Pong {},
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all_fields = "camelCase")]
enum Event {
    #[serde(rename = "snapshot")]
    Snapshot {
        snapshot: Snapshot,
        resolved_repository_identity_roots: Option<IgnoredAny>,
    },
    #[serde(rename = "synchronized")]
    Synchronized {},
    #[serde(rename = "cursor")]
    Cursor { sequence: u64 },
    #[serde(rename = "project.updated")]
    ProjectUpdated { sequence: u64, project: Project },
    #[serde(rename = "project.removed")]
    ProjectRemoved { sequence: u64, project_id: String },
    #[serde(rename = "thread.updated")]
    ThreadUpdated {
        sequence: u64,
        location: Location,
        thread: Box<Thread>,
    },
    #[serde(rename = "thread.removed")]
    ThreadRemoved { sequence: u64, thread_id: String },
    /// From a newer T3 Code.
    #[serde(other)]
    Unknown,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    snapshot_sequence: u64,
    projects: Vec<Project>,
    threads: Vec<Thread>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Location {
    Active,
    Archive,
}

#[derive(Deserialize)]
#[serde(tag = "_tag")]
enum Exit {
    Success {},
    Failure { cause: Vec<Cause> },
}

#[derive(Deserialize)]
#[serde(tag = "_tag")]
enum Cause {
    Interrupt {},
    Fail { error: Failure },
    Die {},
}

#[derive(Deserialize)]
struct Failure {
    #[serde(rename = "_tag")]
    tag: String,
}

impl From<Exit> for End {
    fn from(exit: Exit) -> Self {
        let temporary = match exit {
            Exit::Success {} => true,
            Exit::Failure { cause } => cause.iter().all(|cause| match cause {
                Cause::Interrupt {} => true,
                Cause::Fail { error } => error.tag == "OrchestrationV2GetShellSnapshotError",
                Cause::Die {} => false,
            }),
        };
        if temporary {
            Self::Dropped
        } else {
            Self::Failed(ErrorReason::Protocol)
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn news_from_a_newer_server_do_not_hide_the_other_threads() {
        let thread = |id: &str, status: &str| {
            json!({
                "id": id, "title": id, "projectId": "p", "status": status, "lineage": {},
                "latestRunId": "run", "latestRunCompletedAt": "2026-12-24T12:20:00Z",
                "lastVisitedAt": "2026-12-24T12:10:00Z", "updatedAt": "2026-12-24T12:20:00Z",
            })
        };
        let frame = json!({ "_tag": "Chunk", "requestId": "1", "values": [
            { "kind": "snapshot", "snapshot": { "snapshotSequence": 1, "projects": [],
                "threads": [thread("known", "completed"), thread("new", "hibernating")] } },
            { "kind": "thread.pondered", "sequence": 2, "threadId": "known" },
            { "kind": "synchronized" },
        ]});
        let Ok(Frame::Chunk { values }) = serde_json::from_value(frame) else {
            panic!("the frame does not parse");
        };
        let mut live = LiveShell::new("env".into());
        values.into_iter().for_each(|event| live.apply(event));

        assert!(live.synchronized);
        let now = "2026-12-24T12:30:00Z".parse().unwrap();
        let PanelState::Live { rows, .. } = panel_state(&live.shell, now) else {
            panic!("not live");
        };
        assert!(rows.iter().any(|row| row.id == "known"));
    }
}
