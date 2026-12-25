//! The connection and its token, against a fake server and a fake `t3` command. A token that is
//! never revoked shows nowhere, so nobody would notice.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use jiff::Timestamp;
use tokio::time::{sleep, timeout};
use tokio_tungstenite::tungstenite::{self, Message};
use yerba_tray_core::{ErrorReason, Home, PanelState, watch};

const LIMIT: Duration = Duration::from_secs(20);

/// A data folder with a server that runs as `pid` and a `t3` that takes a second to issue a token.
fn home(name: &str, pid: u32, expires_at: &str) -> PathBuf {
    let home = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(home.join("userdata")).unwrap();
    std::fs::create_dir_all(home.join("bin")).unwrap();

    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for mut client in server.incoming().flatten() {
            let mut request = [0; 4096];
            let length = client.peek(&mut request).unwrap_or(0);
            let request = String::from_utf8_lossy(&request[..length]).into_owned();
            if request.starts_with("GET /ws?") {
                let _ = serve_threads(client);
                continue;
            }
            let _ = client.read(&mut [0; 4096]);
            let body = if request.starts_with("GET /api/auth/session") {
                r#"{"authenticated":true,"permissions":["orchestration:read"]}"#
            } else {
                r#"{"environmentId":"env","orchestrationProtocolVersion":2}"#
            };
            let length = body.len();
            let _ = write!(
                client,
                "HTTP/1.1 200 OK\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}"
            );
        }
    });
    let write = |path: &str, text: String| std::fs::write(home.join(path), text).unwrap();
    write("userdata/environment-id", "env".into());
    write(
        "userdata/server-runtime.json",
        format!(r#"{{"pid":{pid},"port":{port}}}"#),
    );
    write(
        "grant.json",
        format!(r#"{{"token":"t","sessionId":"s","expiresAt":"{expires_at}"}}"#),
    );
    write("calls", String::new());
    if cfg!(windows) {
        write("bin/t3.cmd", "@echo off\r\ncd /d \"%~dp0..\"\r\necho %3>>calls\r\nif %3==issue (\r\nping -n 2 127.0.0.1 >nul\r\ntype grant.json\r\n)\r\n".into());
    } else {
        write("bin/t3", "#!/bin/sh\ncd \"$(dirname \"$0\")/..\"\necho \"$3\" >>calls\nif [ \"$3\" = issue ]; then sleep 1; cat grant.json; fi\n".into());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let executable = std::fs::Permissions::from_mode(0o755);
            std::fs::set_permissions(home.join("bin/t3"), executable).unwrap();
        }
    }
    home
}

/// Sends one finished thread, and that it is all only after the first message is acknowledged:
/// T3 Code's server also waits for that.
fn serve_threads(client: TcpStream) -> tungstenite::Result<()> {
    let mut socket = tungstenite::accept(client).expect("a WebSocket request");
    let subscribe = socket.read()?.into_text()?;
    assert!(subscribe.contains("orchestration.subscribeShell"));
    socket.send(Message::text(
        r#"{"_tag":"Chunk","requestId":"1","values":[{"kind":"snapshot","snapshot":{
            "snapshotSequence":1,"projects":[{"id":"p","title":"Project"}],"threads":[{
            "id":"thread","title":"Thread","projectId":"p","status":"completed","lineage":{},
            "latestRunId":"run","latestRunCompletedAt":"2026-12-24T12:20:00Z",
            "lastVisitedAt":"2026-12-24T12:10:00Z","updatedAt":"2026-12-24T12:20:00Z"}]}}]}"#,
    ))?;
    while !socket.read()?.into_text()?.contains("Ack") {}
    socket.send(Message::text(
        r#"{"_tag":"Chunk","requestId":"1","values":[{"kind":"synchronized"}]}"#,
    ))?;
    // A busy server: the core looks at the token's expiry after each message.
    loop {
        std::thread::sleep(Duration::from_millis(200));
        socket.send(Message::text(r#"{"_tag":"Pong"}"#))?;
    }
}

fn calls(home: &Path) -> Vec<String> {
    let calls = std::fs::read_to_string(home.join("calls")).unwrap();
    calls.lines().map(|line| line.trim().to_owned()).collect()
}

/// Runs the core until a state that `expected` accepts shows.
async fn run_until(home: &Path, expected: impl Fn(&PanelState) -> bool) {
    let (panel, mut states) = tokio::sync::watch::channel(PanelState::Connecting);
    let stop = async move {
        let shown = states.wait_for(|state| expected(state));
        timeout(LIMIT, shown).await.expect("in time").unwrap();
    };
    watch(Home::new(home), panel, stop).await;
}

#[tokio::test]
async fn stopping_while_a_token_is_issued_revokes_it() {
    let home = home("stop", std::process::id(), "2100-01-01T00:00:00Z");
    let (panel, _states) = tokio::sync::watch::channel(PanelState::Connecting);
    let issuing = async {
        while calls(&home).is_empty() {
            sleep(Duration::from_millis(20)).await;
        }
    };
    let stop = async { timeout(LIMIT, issuing).await.expect("in time") };
    watch(Home::new(&home), panel, stop).await;
    assert_eq!(calls(&home), ["issue", "revoke"]);
}

#[tokio::test]
async fn a_token_that_is_about_to_expire_is_refused_and_revoked() {
    let home = home("expiring", std::process::id(), "2000-01-01T00:00:00Z");
    let reason = ErrorReason::Rejected;
    run_until(&home, |state| *state == PanelState::Error { reason }).await;
    assert_eq!(calls(&home), ["issue", "revoke"]);
}

#[tokio::test]
async fn a_renewal_that_brings_an_expiring_token_is_not_repeated_at_once() {
    // Renewed 5 minutes before it expires, so about 8 seconds from now.
    let expires_at = Timestamp::now() + Duration::from_secs(5 * 60 + 8);
    let home = home("renewal", std::process::id(), &expires_at.to_string());
    let reason = ErrorReason::Rejected;
    run_until(&home, |state| *state == PanelState::Error { reason }).await;
    assert_eq!(calls(&home), ["issue", "revoke", "issue", "revoke"]);
}

#[tokio::test]
async fn whoever_takes_the_port_of_a_server_that_ended_gets_no_token() {
    let mut ended = Command::new(if cfg!(windows) { "hostname" } else { "true" })
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    ended.wait().unwrap();
    let home = home("ended", ended.id(), "2100-01-01T00:00:00Z");
    run_until(&home, |state| *state == PanelState::Closed).await;
    assert!(calls(&home).is_empty());
}

#[tokio::test]
async fn the_threads_of_a_running_server_show() {
    let home = home("live", std::process::id(), "2100-01-01T00:00:00Z");
    run_until(&home, |state| {
        matches!(state, PanelState::Live { rows, .. } if rows.len() == 1 && rows[0].project == "Project")
    })
    .await;
    assert_eq!(calls(&home), ["issue", "revoke"]);
}
