//! Connects to the T3 Code server on this machine and keeps a [`PanelState`] up to date.
//!
//! [`watch`] owns the connection and the token. [`panel_state`] is the pure function that turns
//! what the server sent, plus the time, into what the panel draws. [`Updater`] rebuilds yerba, and
//! needs neither the connection nor the token.

mod local;
mod status;
mod update;
mod watch;

use jiff::Timestamp;
use serde::Serialize;

pub use local::Home;
pub use status::{Project, Shell, Thread, next_wake, panel_state};
pub use update::{Skipped, UpdateRun, UpdateState, Updater};
pub use watch::watch;

/// What the panel draws. The JSON form is a contract with `tray/panel`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum PanelState {
    /// T3 Code is not running.
    Closed,
    Connecting,
    Error {
        reason: ErrorReason,
    },
    Live {
        rows: Vec<Row>,
        counts: Counts,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorReason {
    /// T3 Code's `t3` command is missing or does not start.
    NoCli,
    /// T3 Code refused to issue or accept a read-only session.
    Rejected,
    /// The server speaks something this version does not understand.
    Protocol,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Counts {
    pub attention: usize,
    pub done: usize,
    pub working: usize,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub id: String,
    pub environment_id: String,
    pub title: String,
    /// The project's title, empty when the server does not know the project.
    pub project: String,
    pub status: Status,
    pub section: Section,
    pub finished_at: Option<Timestamp>,
}

/// In order of urgency, which is also the order of the rows inside a section.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Approval,
    Input,
    Action,
    Request,
    Failed,
    Limited,
    Woke,
    Done,
    Working,
    Waiting,
}

/// In the order the panel shows them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Section {
    Attention,
    Done,
    Working,
    Recent,
}
