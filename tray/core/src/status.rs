//! T3 Code's sidebar status, as a pure function.
//!
//! Ported from T3 Code v0.1.18 (MIT, Copyright (c) 2026 T3 Tools Inc.), with the overall shape
//! taken from t3code-thread-status (MIT, Copyright (c) 2026 Thomas Vaeth). Each function names the
//! T3 Code function it follows, so a new release can be compared against it.

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

use jiff::Timestamp;
use serde::{Deserialize, Deserializer};

use crate::{Counts, PanelState, Row, Section, Status};

const RECENT_ROWS: usize = 2;

/// Everything the server said about one environment.
#[derive(Default)]
pub struct Shell {
    pub environment_id: String,
    pub projects: HashMap<String, Project>,
    pub threads: HashMap<String, Thread>,
}

#[derive(Clone, Deserialize)]
pub struct Project {
    pub id: String,
    pub title: String,
}

/// The fields of T3 Code's `OrchestrationV2ThreadShell` that decide a status.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub(crate) id: String,
    title: String,
    project_id: String,
    lineage: Lineage,
    creation_source: Option<String>,
    status: RunStatus,
    /// Absent from older servers, where null means that nothing runs.
    #[serde(default, deserialize_with = "present")]
    activity_run_status: Option<Option<RunStatus>>,
    latest_run_id: Option<String>,
    latest_run_requested_at: Option<Timestamp>,
    latest_run_started_at: Option<Timestamp>,
    /// Absent from older servers, where null means that the run is still open.
    #[serde(default, deserialize_with = "present")]
    latest_run_completed_at: Option<Option<Timestamp>>,
    #[serde(default, deserialize_with = "or_default")]
    latest_run_quiet: bool,
    #[serde(default, deserialize_with = "or_default")]
    blocked_on_thread_wait: bool,
    last_error_class: Option<String>,
    pending_runtime_request: Option<RuntimeRequest>,
    #[serde(default, deserialize_with = "or_default")]
    pending_background_tasks: Vec<BackgroundTask>,
    #[serde(default, deserialize_with = "or_default")]
    pending_guest_message_count: u32,
    #[serde(default, deserialize_with = "or_default")]
    running_subagent_count: u32,
    latest_user_message_at: Option<Timestamp>,
    last_visited_at: Option<Timestamp>,
    updated_at: Timestamp,
    archived_at: Option<Timestamp>,
    settled_override: Option<String>,
    snoozed_until: Option<Timestamp>,
    snoozed_at: Option<Timestamp>,
}

fn present<'de, T: Deserialize<'de>, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

/// T3 Code may send null for an optional field instead of leaving it out.
fn or_default<'de, T: Default + Deserialize<'de>, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<T, D::Error> {
    Option::deserialize(deserializer).map(Option::unwrap_or_default)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
enum RunStatus {
    Idle,
    Preparing,
    Queued,
    Starting,
    Running,
    Waiting,
    Completed,
    Interrupted,
    Failed,
    Cancelled,
    RolledBack,
    /// From a newer T3 Code. The thread shows its requests, and nothing guessed about its run.
    #[serde(other)]
    Unknown,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Lineage {
    parent_thread_id: Option<String>,
    relationship_to_parent: Option<String>,
    #[serde(default, deserialize_with = "or_default")]
    side_chat: bool,
    #[serde(default, deserialize_with = "or_default")]
    workflow_step: bool,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeRequest {
    kind: String,
    created_at: Timestamp,
    #[serde(default, deserialize_with = "or_default")]
    user_only: bool,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackgroundTask {
    kind: String,
    #[serde(default, deserialize_with = "or_default")]
    awaited: bool,
    #[serde(default, deserialize_with = "or_default")]
    needs_user_action: bool,
    needs_user_action_at: Option<Timestamp>,
}

/// What a thread asks of its user, weakest first.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Ask {
    Input,
    /// Input that a coordinating agent cannot answer.
    UserOnlyInput,
    Approval,
}

/// The rows, counts and order the panel shows at `now`.
pub fn panel_state(shell: &Shell, now: Timestamp) -> PanelState {
    let child_asks = child_asks(&shell.threads);
    let mut rows = Vec::new();
    let mut recent = Vec::new();
    for thread in shell.threads.values() {
        if !thread.is_listed() || thread.is_snoozed(child_asks.get(&*thread.id).copied(), now) {
            continue;
        }
        let status = thread.status(child_asks.get(&*thread.id).copied(), now);
        if let Some(status) = status {
            rows.push((thread, status, section(status)));
        } else if thread.has_seen_result() {
            recent.push((thread, Status::Done, Section::Recent));
        }
    }
    recent.sort_by_key(|(thread, ..)| (Reverse(thread.completed_at()), &thread.id));
    rows.extend(recent.into_iter().take(RECENT_ROWS));
    rows.sort_by_key(|(thread, status, section)| {
        (*section, *status, Reverse(thread.active_at()), &thread.id)
    });

    let count = |wanted| {
        rows.iter()
            .filter(|(.., section)| *section == wanted)
            .count()
    };
    PanelState::Live {
        counts: Counts {
            attention: count(Section::Attention),
            done: count(Section::Done),
            working: count(Section::Working),
        },
        rows: rows
            .into_iter()
            .map(|(thread, status, section)| Row {
                id: thread.id.clone(),
                environment_id: shell.environment_id.clone(),
                title: thread.title.clone(),
                project: shell
                    .projects
                    .get(&thread.project_id)
                    .map(|project| project.title.clone())
                    .unwrap_or_default(),
                status,
                section,
                finished_at: match status {
                    Status::Failed | Status::Limited | Status::Woke | Status::Done => {
                        thread.completed_at()
                    }
                    _ => None,
                },
            })
            .collect(),
    }
}

/// The next time a snooze ends. Only this changes a status without a message from the server.
pub fn next_wake(shell: &Shell, now: Timestamp) -> Option<Timestamp> {
    shell
        .threads
        .values()
        .filter_map(|thread| thread.snoozed_until)
        .filter(|until| *until > now)
        .min()
}

fn section(status: Status) -> Section {
    match status {
        Status::Done => Section::Done,
        Status::Working | Status::Waiting => Section::Working,
        Status::Approval
        | Status::Input
        | Status::Action
        | Status::Request
        | Status::Failed
        | Status::Limited
        | Status::Woke => Section::Attention,
    }
}

impl Thread {
    /// `filterVisibleThreadListThreads`, without the settled shelf.
    fn is_listed(&self) -> bool {
        self.archived_at.is_none()
            && self.settled_override.as_deref() != Some("settled")
            && !self.is_subagent()
            && !self.lineage.side_chat
            && !self.lineage.workflow_step
    }

    fn is_subagent(&self) -> bool {
        self.lineage.relationship_to_parent.as_deref() == Some("subagent")
    }

    /// `resolveSidebarThreadStatus`. None is a thread with nothing new.
    fn status(&self, child: Option<Ask>, now: Timestamp) -> Option<Status> {
        self.request(child)
            .or_else(|| self.run_status())
            .or_else(|| self.has_unseen_wake(child, now).then_some(Status::Woke))
            .or_else(|| self.has_unseen_completion().then_some(Status::Done))
    }

    /// `resolveThreadRequest`
    fn request(&self, child: Option<Ask>) -> Option<Status> {
        let own = self.own_ask();
        if own == Some(Ask::Approval) || child == Some(Ask::Approval) {
            Some(Status::Approval)
        } else if own.is_some() || child.is_some() {
            Some(Status::Input)
        } else if self.waits_on_user() {
            Some(Status::Action)
        } else if self.pending_guest_message_count > 0 {
            Some(Status::Request)
        } else {
            None
        }
    }

    /// `resolveThreadListRowStatus`, after requests.
    fn run_status(&self) -> Option<Status> {
        match self.runtime()? {
            RunStatus::Running if self.blocked_on_thread_wait => Some(Status::Waiting),
            RunStatus::Preparing
            | RunStatus::Queued
            | RunStatus::Starting
            | RunStatus::Running
            | RunStatus::Waiting => Some(Status::Working),
            RunStatus::Idle => Some(Status::Waiting),
            RunStatus::Failed if self.last_error_class.as_deref() == Some("usage_limit") => {
                Some(Status::Limited)
            }
            RunStatus::Failed => self.has_unseen_failure().then_some(Status::Failed),
            RunStatus::Completed
            | RunStatus::Interrupted
            | RunStatus::Cancelled
            | RunStatus::RolledBack
            | RunStatus::Unknown => None,
        }
    }

    /// `shellRuntime`
    fn runtime(&self) -> Option<RunStatus> {
        // Commands and monitors are as often a dev server as a wait, so they need the mark.
        let parked = self.status != RunStatus::Failed
            && self
                .pending_background_tasks
                .iter()
                .any(|task| task.awaited || !matches!(&*task.kind, "command" | "monitor"));
        if parked {
            return Some(RunStatus::Idle);
        }
        self.activity_run_status
            .flatten()
            .or(self.latest_run_id.is_some().then_some(self.status))
    }

    /// `latestRun.completedAt` in `presentThreadShell`
    fn completed_at(&self) -> Option<Timestamp> {
        self.latest_run_id.as_ref()?;
        self.latest_run_completed_at.unwrap_or_else(|| {
            matches!(
                self.status,
                RunStatus::Idle
                    | RunStatus::Completed
                    | RunStatus::Interrupted
                    | RunStatus::Failed
                    | RunStatus::Cancelled
                    | RunStatus::RolledBack
            )
            .then_some(self.updated_at)
        })
    }

    /// `hasUnseenCompletion`. A thread nobody ever opened is not new.
    fn has_unseen_completion(&self) -> bool {
        !matches!(self.status, RunStatus::Interrupted | RunStatus::Cancelled)
            && !self.latest_run_quiet
            && self
                .completed_at()
                .zip(self.last_visited_at)
                .is_some_and(|(completed, visited)| completed > visited)
    }

    /// `hasUnseenRunFailure`. A failure without a failed run has no date, so it stays.
    fn has_unseen_failure(&self) -> bool {
        if self.latest_run_id.is_none() || self.status != RunStatus::Failed {
            return true;
        }
        let failed_at = self
            .completed_at()
            .or(self.latest_run_started_at)
            .or(self.latest_run_requested_at);
        failed_at
            .zip(self.last_visited_at)
            .is_none_or(|(failed, visited)| failed > visited)
    }

    /// A finished run the user already saw, for the recent section.
    fn has_seen_result(&self) -> bool {
        self.status == RunStatus::Completed
            && !self.latest_run_quiet
            && self.completed_at().is_some()
            && self.last_visited_at.is_some()
    }

    /// `effectiveSnoozed`
    fn is_snoozed(&self, child: Option<Ask>, now: Timestamp) -> bool {
        self.snoozed_until.is_some_and(|until| until > now) && !self.raised_hand(child)
    }

    /// `threadWokeAt`, compared with the last visit.
    fn has_unseen_wake(&self, child: Option<Ask>, now: Timestamp) -> bool {
        let Some(until) = self.snoozed_until else {
            return false;
        };
        let woke_at = if self.raised_hand(child) {
            // Only a failure gets here: every other raised hand already shows as a request,
            // except an expired sign-in, which is dated by the last change.
            match self.failed_at() {
                Some(failed) if self.is_after_snooze(failed) => Some(failed),
                _ => self
                    .runtime()
                    .and(Some(self.updated_at))
                    .or(self.snoozed_at),
            }
        } else {
            (until <= now).then_some(until)
        };
        woke_at.is_some_and(|woke| self.last_visited_at.is_none_or(|visited| visited < woke))
    }

    /// `threadRaisedHandWhileSnoozed`. A finished run does not end a snooze.
    fn raised_hand(&self, child: Option<Ask>) -> bool {
        let asks_again = (self.own_ask() == Some(Ask::Input) || self.waits_on_user())
            && self.question_at().is_none_or(|at| self.is_after_snooze(at));
        let other_request = self
            .pending_runtime_request
            .as_ref()
            .is_some_and(|request| request.kind != "user_input");
        asks_again
            || other_request
            || child.is_some()
            || self.pending_guest_message_count > 0
            || (self.runtime() == Some(RunStatus::Failed)
                && self
                    .failed_at()
                    .map_or(self.snoozed_at.is_none(), |at| self.is_after_snooze(at)))
    }

    fn is_after_snooze(&self, at: Timestamp) -> bool {
        self.snoozed_at.is_none_or(|snoozed| at > snoozed)
    }

    /// `failureEdgeAt`
    fn failed_at(&self) -> Option<Timestamp> {
        if self.runtime() != Some(RunStatus::Failed) {
            None
        } else if self.latest_run_id.is_some() && self.status == RunStatus::Failed {
            self.completed_at()
        } else {
            Some(self.updated_at)
        }
    }

    /// `pendingUserInputAt` in `presentThreadShell`
    fn question_at(&self) -> Option<Timestamp> {
        let question = self
            .pending_runtime_request
            .iter()
            .filter(|request| request.kind == "user_input")
            .map(|request| request.created_at);
        self.pending_background_tasks
            .iter()
            .filter(|task| task.needs_user_action)
            .filter_map(|task| task.needs_user_action_at)
            .chain(question)
            .max()
    }

    /// `requestOf`
    fn own_ask(&self) -> Option<Ask> {
        match &*self.pending_runtime_request.as_ref()?.kind {
            "auth_refresh" => None,
            "user_input" => Some(Ask::Input),
            _ => Some(Ask::Approval),
        }
    }

    /// `backgroundWorkNeedsUserAction`
    fn waits_on_user(&self) -> bool {
        self.pending_background_tasks
            .iter()
            .any(|task| task.needs_user_action)
    }

    /// `isChildRunLive`
    fn is_live(&self) -> bool {
        match self.activity_run_status {
            Some(activity) => activity.is_some(),
            None => matches!(
                self.status,
                RunStatus::Preparing
                    | RunStatus::Starting
                    | RunStatus::Running
                    | RunStatus::Waiting
            ),
        }
    }

    /// `subagentRequest`, `requestOutlivesRun` and `rolledUpRequest`
    fn subagent_ask(&self) -> Option<Ask> {
        // Subagents of the provider itself ask on their parent.
        if !self.is_subagent() || self.creation_source.as_deref() == Some("provider") {
            return None;
        }
        let user_only = self
            .pending_runtime_request
            .as_ref()
            .is_some_and(|request| request.user_only);
        let own = self.own_ask().filter(|ask| {
            // A background agent still waits for its approval after the run that started it ends.
            self.is_live()
                || user_only
                || (*ask == Ask::Approval && self.running_subagent_count > 0)
        });
        match own {
            Some(Ask::Approval) => own,
            _ if self.waits_on_user() => Some(Ask::UserOnlyInput),
            Some(_) if user_only => Some(Ask::UserOnlyInput),
            _ => own,
        }
    }

    /// `wakeIsPending`: the server is about to wake this parent to answer its child.
    fn is_about_to_answer(&self, asked_at: Timestamp) -> bool {
        let answered = self
            .latest_run_requested_at
            .is_some_and(|at| at >= asked_at);
        let stopped = matches!(self.status, RunStatus::Interrupted | RunStatus::Cancelled)
            && self
                .latest_run_completed_at
                .flatten()
                .is_some_and(|at| at >= asked_at);
        self.status == RunStatus::Queued || !(answered || stopped)
    }

    /// `resolveThreadActivityTimestamp`. Unlike `updated_at`, it holds still while a reply streams.
    fn active_at(&self) -> Timestamp {
        self.latest_user_message_at
            .max(self.latest_run_requested_at)
            .max(self.latest_run_started_at)
            .max(self.completed_at())
            .unwrap_or(self.updated_at)
    }
}

/// `pendingSubagentRequestsByThread`: what hidden children ask, by the thread that has to show it.
fn child_asks(threads: &HashMap<String, Thread>) -> HashMap<&str, Ask> {
    let mut asks = HashMap::new();
    for child in threads.values() {
        let Some(parent_id) = child.lineage.parent_thread_id.as_deref() else {
            continue;
        };
        if child.lineage.side_chat {
            let own = child.own_ask();
            if let Some(ask) = own.or(child.waits_on_user().then_some(Ask::Input)) {
                raise(&mut asks, parent_id, ask);
            }
            continue;
        }
        let Some(ask) = child.subagent_ask() else {
            continue;
        };
        if ask == Ask::Input
            && let Some(parent) = threads.get(parent_id)
            && let Some(request) = &child.pending_runtime_request
            && parent.is_about_to_answer(request.created_at)
        {
            continue;
        }
        let mut seen = HashSet::from([&*child.id]);
        let mut next = Some(parent_id);
        while let Some(id) = next.filter(|id| seen.insert(id)) {
            let parent = threads.get(id);
            // A working coordinator answers its children itself.
            if ask == Ask::Input && parent.is_none_or(Thread::is_live) {
                break;
            }
            raise(&mut asks, id, ask);
            next = parent
                .filter(|parent| parent.is_subagent() || parent.lineage.side_chat)
                .and_then(|parent| parent.lineage.parent_thread_id.as_deref());
        }
    }
    asks
}

fn raise<'a>(asks: &mut HashMap<&'a str, Ask>, id: &'a str, ask: Ask) {
    asks.entry(id)
        .and_modify(|known| *known = ask.max(*known))
        .or_insert(ask);
}

#[cfg(test)]
mod tests;
