//! The T3 Code installation on this machine: its data folder, server and `t3` command.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use jiff::Timestamp;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use tokio::process::Command;

use crate::ErrorReason;

const SCOPE: &str = "orchestration:read";
const CLI_TIMEOUT: Duration = Duration::from_secs(30);
const HTTP_TIMEOUT_SECONDS: u64 = 5;

/// T3 Code's data folder.
#[derive(Clone)]
pub struct Home(pub(crate) PathBuf);

impl Home {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self(path.into())
    }

    /// `T3CODE_HOME`, or `~/.t3`.
    pub fn from_env() -> Self {
        match std::env::var_os("T3CODE_HOME").filter(|path| !path.is_empty()) {
            Some(path) => Self(path.into()),
            None => Self(default_home()),
        }
    }

    /// The server that runs from this folder, or None when T3 Code is closed.
    ///
    /// A crashed server leaves its runtime file behind and another program can take its port. So
    /// its process has to be running, and it has to name this folder's environment.
    pub(crate) async fn server(&self) -> Option<Server> {
        #[derive(Deserialize)]
        struct Runtime {
            pid: u32,
            port: u16,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Descriptor {
            environment_id: String,
            orchestration_protocol_version: u32,
        }

        let userdata = self.0.join("userdata");
        let runtime = std::fs::read(userdata.join("server-runtime.json")).ok()?;
        let Runtime { pid, port } = serde_json::from_slice(&runtime).ok()?;
        if !is_running_as_this_user(pid) {
            return None;
        }
        let environment_id = std::fs::read_to_string(userdata.join("environment-id")).ok()?;
        let descriptor: Descriptor = get(port, ".well-known/t3/environment", None).await?;
        (descriptor.environment_id == environment_id.trim()).then_some(Server {
            pid,
            port,
            environment_id: descriptor.environment_id,
            protocol: descriptor.orchestration_protocol_version,
        })
    }

    pub(crate) async fn issue(self) -> Result<Grant, ErrorReason> {
        let output = self
            .t3_auth_session(&[
                "issue",
                "--scope",
                SCOPE,
                "--ttl",
                "12h",
                "--label",
                "yerba tray",
                "--json",
            ])
            .await?;
        serde_json::from_slice(&output).map_err(|_| ErrorReason::Protocol)
    }

    pub(crate) async fn revoke(&self, grant: &Grant) -> Result<(), ErrorReason> {
        self.t3_auth_session(&["revoke", &grant.session_id])
            .await
            .map(drop)
    }

    async fn t3_auth_session(&self, args: &[&str]) -> Result<Vec<u8>, ErrorReason> {
        let mut command = Command::new(self.cli().ok_or(ErrorReason::NoCli)?);
        command
            .args(["auth", "session"])
            .args(args)
            .env("T3CODE_HOME", &self.0)
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        // Ctrl+C in a terminal must not interrupt a command that already created a session.
        #[cfg(unix)]
        command.process_group(0);

        let output = tokio::time::timeout(CLI_TIMEOUT, command.output())
            .await
            .map_err(|_| ErrorReason::Rejected)?
            .map_err(|_| ErrorReason::NoCli)?;
        match output.status.code() {
            Some(0) => Ok(output.stdout),
            // The launcher's own code for an app that was moved or removed.
            Some(127) => Err(ErrorReason::NoCli),
            _ => Err(ErrorReason::Rejected),
        }
    }

    /// The app installs its launcher in its own data folder, which is not always this one. T3
    /// Code's install scripts use `~/.local/bin`, or another folder that they add to `PATH`.
    fn cli(&self) -> Option<PathBuf> {
        let name = if cfg!(windows) { "t3.cmd" } else { "t3" };
        let user = std::env::home_dir().unwrap_or_default();
        let path = std::env::var_os("PATH").unwrap_or_default();
        [
            self.0.join("bin"),
            default_home().join("bin"),
            user.join(".local").join("bin"),
        ]
        .into_iter()
        .chain(std::env::split_paths(&path))
        .filter(|directory| directory.is_absolute())
        .map(|directory| directory.join(name))
        .find(|path| path.is_file())
    }
}

fn default_home() -> PathBuf {
    std::env::home_dir()
        .as_deref()
        .unwrap_or(Path::new("."))
        .join(".t3")
}

pub(crate) struct Server {
    pid: u32,
    pub(crate) port: u16,
    pub(crate) environment_id: String,
    pub(crate) protocol: u32,
}

impl Server {
    /// Whether the server accepts the token and it reads threads and nothing else.
    /// None when the server ended or did not answer.
    pub(crate) async fn accepts(&self, grant: &Grant) -> Option<bool> {
        #[derive(Deserialize)]
        struct Session {
            authenticated: bool,
            permissions: Option<Vec<String>>,
            scopes: Option<Vec<String>>,
        }
        // Anyone can read the environment's name, so it does not prove who has the port now.
        if !is_running_as_this_user(self.pid) {
            return None;
        }
        let session: Session = get(self.port, "api/auth/session", Some(grant.bearer())).await?;
        let granted = session.permissions.or(session.scopes).unwrap_or_default();
        Some(session.authenticated && granted == [SCOPE])
    }
}

/// T3 Code's own `isProcessAlive`, and the process also has to belong to this user.
#[cfg(windows)]
pub(crate) fn is_running_as_this_user(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    // SAFETY: plain calls, and the handle is closed once. Windows does not open the process of
    // another user for a program without administrator rights.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return false;
        }
        let mut code = 0;
        let known = GetExitCodeProcess(process, &mut code) != 0;
        CloseHandle(process);
        known && code == STILL_ACTIVE as u32
    }
}

/// T3 Code's own `isProcessAlive`, and the process also has to belong to this user.
#[cfg(target_os = "linux")]
pub(crate) fn is_running_as_this_user(pid: u32) -> bool {
    use std::os::unix::fs::MetadataExt;
    let owner = |path: &str| std::fs::metadata(path).map(|process| process.uid()).ok();
    owner(&format!("/proc/{pid}")).is_some_and(|uid| Some(uid) == owner("/proc/self"))
}

/// A read-only session. It has no `Debug`, so the token cannot reach a log by accident.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Grant {
    token: String,
    session_id: String,
    pub(crate) expires_at: Timestamp,
}

impl Grant {
    pub(crate) fn bearer(&self) -> String {
        format!("Bearer {}", self.token)
    }
}

async fn get<T: DeserializeOwned + Send + 'static>(
    port: u16,
    path: &str,
    authorization: Option<String>,
) -> Option<T> {
    let mut request = minreq::get(format!("http://127.0.0.1:{port}/{path}"))
        .with_follow_redirects(false)
        .with_timeout(HTTP_TIMEOUT_SECONDS);
    if let Some(authorization) = authorization {
        request = request.with_header("Authorization", authorization);
    }
    tokio::task::spawn_blocking(move || {
        let response = request.send().ok()?;
        (response.status_code == 200)
            .then(|| serde_json::from_slice(response.as_bytes()).ok())
            .flatten()
    })
    .await
    .ok()?
}
