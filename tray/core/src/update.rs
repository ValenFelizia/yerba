//! Rebuilds yerba with the repo's own `yerba.mjs`, and tells when T3 Code moved to another version.

#[cfg(test)]
mod tests;

use std::cmp::Ordering;
use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::watch;

use crate::Home;
use crate::local::is_running_as_this_user;

const NO_REPO: &str = "Could not find the yerba folder. Run node yerba.mjs build in it once, or set YERBA_REPO to its path.";

/// What the panel shows about yerba itself. The JSON form is a contract with `tray/panel`.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateState {
    /// T3 Code's version, or None when T3 Code never ran here.
    pub installed: Option<String>,
    /// The version yerba was built for, or None when it was never built.
    pub built: Option<String>,
    pub mismatch: bool,
    /// Whether the yerba repo was found.
    pub can_update: bool,
    pub run: UpdateRun,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum UpdateRun {
    #[default]
    Idle,
    Running {
        step: String,
    },
    Done {
        version: String,
        features: Vec<String>,
        skipped: Vec<Skipped>,
        /// T3 Code went back to its own frontend, so the user has to choose `output` again.
        needs_reselect: bool,
        output: String,
    },
    Failed {
        message: String,
    },
}

/// A feature that was left out of the build.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Skipped {
    pub name: String,
    pub reason: String,
}

/// The `yerba.json` that `yerba.mjs` publishes next to the frontend.
#[derive(Deserialize)]
struct Report {
    version: String,
    #[serde(default)]
    features: Vec<String>,
    #[serde(default)]
    skipped: Vec<Skipped>,
    /// Missing in builds from before the tray could update.
    repo: Option<PathBuf>,
}

/// Runs one update at a time and only when asked. Clones share the same state.
#[derive(Clone)]
pub struct Updater(Arc<Inner>);

struct Inner {
    t3_home: PathBuf,
    yerba_home: PathBuf,
    /// `YERBA_REPO`.
    chosen_repo: Option<PathBuf>,
    state: watch::Sender<UpdateState>,
}

/// What the files on disk say now.
struct Look {
    installed: Option<String>,
    built: Option<String>,
    repo: Option<PathBuf>,
}

impl Look {
    fn mismatch(&self) -> bool {
        self.installed.is_some() && self.installed != self.built
    }

    fn write(&self, state: &mut UpdateState) {
        state.installed.clone_from(&self.installed);
        state.built.clone_from(&self.built);
        state.mismatch = self.mismatch();
        state.can_update = self.repo.is_some();
        // A newer T3 Code release makes an undismissed success banner stale.
        if state.mismatch
            && matches!(
                &state.run,
                UpdateRun::Done { version, .. }
                    if state.installed.as_deref() != Some(version.as_str())
            )
        {
            state.run = UpdateRun::Idle;
        }
    }
}

impl Updater {
    /// Uses `YERBA_HOME` and `YERBA_REPO` like `yerba.mjs` does.
    pub fn from_env(home: Home) -> Self {
        let folder = |name| {
            std::env::var_os(name)
                .filter(|path| !path.is_empty())
                .map(PathBuf::from)
        };
        let yerba_home = folder("YERBA_HOME").unwrap_or_else(|| home.0.join("yerba"));
        Self::new(home, yerba_home, folder("YERBA_REPO"))
    }

    pub fn new(home: Home, yerba_home: PathBuf, chosen_repo: Option<PathBuf>) -> Self {
        // `yerba.mjs` runs from its own folder, where a relative path would mean another one.
        let absolute = |path: PathBuf| std::path::absolute(&path).unwrap_or(path);
        let updater = Self(Arc::new(Inner {
            t3_home: absolute(home.0),
            yerba_home: absolute(yerba_home),
            chosen_repo: chosen_repo.map(absolute),
            state: watch::Sender::default(),
        }));
        updater.refresh();
        updater
    }

    pub fn subscribe(&self) -> watch::Receiver<UpdateState> {
        self.0.state.subscribe()
    }

    /// Reads the versions again. It never starts an update.
    pub fn refresh(&self) {
        self.change(|_| {});
    }

    /// Forgets the result of the last update.
    pub fn dismiss(&self) {
        self.change(|state| {
            if !matches!(state.run, UpdateRun::Running { .. }) {
                state.run = UpdateRun::Idle;
            }
        });
    }

    /// Runs `node yerba.mjs update` to its end, or does nothing if an update is running.
    /// Dropping the future ends the build and every process it started.
    pub async fn update(&self) {
        let look = self.look();
        let mut needs_reselect = false;
        let started = self.0.state.send_if_modified(|state| {
            // The panel still asks to choose the folder, and nobody confirmed it.
            let pending = match state.run {
                UpdateRun::Running { .. } => return false,
                UpdateRun::Done { needs_reselect, .. } => needs_reselect,
                _ => false,
            };
            needs_reselect = look.mismatch() || pending;
            look.write(state);
            state.run = UpdateRun::Running {
                step: "Pulling changes…".into(),
            };
            true
        });
        if !started {
            return;
        }
        struct ResetOnDrop<'a>(&'a Updater, bool);
        impl Drop for ResetOnDrop<'_> {
            fn drop(&mut self) {
                if self.1 {
                    self.0.change(|state| {
                        if matches!(state.run, UpdateRun::Running { .. }) {
                            state.run = UpdateRun::Idle;
                        }
                    });
                }
            }
        }
        let mut guard = ResetOnDrop(self, true);
        let run = match self.build(&look).await {
            Ok(report) => UpdateRun::Done {
                version: report.version,
                features: report.features,
                skipped: report.skipped,
                needs_reselect,
                output: self.output().display().to_string(),
            },
            Err(message) => UpdateRun::Failed { message },
        };
        guard.1 = false;
        self.change(|state| state.run = run);
    }

    async fn build(&self, look: &Look) -> Result<Report, String> {
        let repo = look.repo.as_ref().ok_or(NO_REPO)?;
        let mut command = Command::new("node");
        command.args(["yerba.mjs", "update"]);
        // So that it builds for the version the panel showed. See `installed_version`.
        if let Some(version) = &look.installed {
            command.args(["--version", version]);
        }
        command
            .current_dir(repo)
            .env("T3CODE_HOME", &self.0.t3_home)
            .env("YERBA_HOME", &self.0.yerba_home)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        if let Some(path) = tool_path() {
            command.env("PATH", path);
        }
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(unix)]
        command.process_group(0);

        let mut child = command.spawn().map_err(|error| match error.kind() {
            io::ErrorKind::NotFound => {
                "Could not find node. Install Node.js, or start this app from where node works."
                    .into()
            }
            _ => format!("Could not run node: {error}"),
        })?;
        let tree = Tree::of(&child);
        let stdout = child.stdout.take().expect("stdout is piped");
        let stderr = child.stderr.take().expect("stderr is piped");
        let mut problem = Problem::default();
        let (_, _, status) = tokio::join!(
            each_line(stdout, |line| {
                if let Some(step) = step(line) {
                    self.0.state.send_modify(|state| {
                        state.run = UpdateRun::Running { step: step.into() };
                    });
                }
            }),
            each_line(stderr, |line| problem.read(line)),
            child.wait(),
        );
        tree.finished();
        let status = status.map_err(|error| format!("Lost track of the update: {error}"))?;
        if !status.success() {
            let mut message = problem
                .message()
                .unwrap_or_else(|| format!("yerba.mjs ended with {status}."));
            let logs = self.0.yerba_home.join("logs");
            if logs.is_dir() {
                message.push_str(&format!(" See logs in {}.", logs.display()));
            }
            return Err(message);
        }
        report(&self.output())
            .ok_or_else(|| "The update finished, but its yerba.json cannot be read.".into())
    }

    fn output(&self) -> PathBuf {
        self.0.yerba_home.join("current")
    }

    fn look(&self) -> Look {
        let report = report(&self.output());
        let exe = std::env::current_exe().ok();
        let recorded = report.as_ref().and_then(|report| report.repo.as_deref());
        let repo = find_repo(self.0.chosen_repo.as_deref(), recorded, exe.as_deref());
        let built = report.map(|report| report.version);
        Look {
            installed: installed_version(&self.0.t3_home, built.as_deref()),
            built,
            repo,
        }
    }

    fn change(&self, edit: impl FnOnce(&mut UpdateState)) {
        let look = self.look();
        self.0.state.send_if_modified(|state| {
            let before = state.clone();
            look.write(state);
            edit(state);
            *state != before
        });
    }
}

fn report(output: &Path) -> Option<Report> {
    serde_json::from_slice(&std::fs::read(output.join("yerba.json")).ok()?).ok()
}

/// The version `yerba.mjs` would find, except that its second place can be a release behind and is
/// the only one left while T3 Code is closed. An older version there is not news.
fn installed_version(t3_home: &Path, built: Option<&str>) -> Option<String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Runtime {
        pid: Option<u32>,
        server_version: String,
    }
    let userdata = t3_home.join("userdata");
    let running = std::fs::read(userdata.join("server-runtime.json"))
        .ok()
        .and_then(|text| serde_json::from_slice::<Runtime>(&text).ok())
        .filter(|runtime| runtime.pid.is_none_or(is_running_as_this_user))
        .and_then(|runtime| Some(find_version(&runtime.server_version)?.to_owned()));
    running.or_else(|| {
        let text = std::fs::read_to_string(userdata.join("desktop-last-started-version")).ok()?;
        let started = find_version(&text)?;
        let version = built
            .filter(|built| compare_versions(started, built) == Ordering::Less)
            .unwrap_or(started);
        Some(version.to_owned())
    })
}

/// `/\d+\.\d+\.\d+(?:-[\w.]+)?/` in `yerba.mjs`.
fn find_version(text: &str) -> Option<&str> {
    let digits = |text: &str| text.bytes().take_while(u8::is_ascii_digit).count();
    text.char_indices().find_map(|(start, _)| {
        let text = &text[start..];
        let mut end = digits(text);
        for _ in 0..2 {
            let part = text[end..].strip_prefix('.').map_or(0, digits);
            if end == 0 || part == 0 {
                return None;
            }
            end += 1 + part;
        }
        let suffix = text[end..].strip_prefix('-').map_or(0, |suffix| {
            let word = |byte: &u8| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'.');
            suffix.bytes().take_while(word).count()
        });
        Some(&text[..if suffix > 0 { end + 1 + suffix } else { end }])
    })
}

/// A prerelease comes before its release, and identifiers compare numerically when digits or
/// lexicographically otherwise.
fn compare_versions(a: &str, b: &str) -> Ordering {
    #[derive(PartialEq, Eq, PartialOrd, Ord)]
    enum Part<'a> {
        Number(u64),
        Text(&'a str),
    }
    fn parts(text: &str) -> Vec<Part<'_>> {
        if text.is_empty() {
            return Vec::new();
        }
        text.split('.')
            .map(|part| match part.parse::<u64>() {
                Ok(number) => Part::Number(number),
                Err(_) => Part::Text(part),
            })
            .collect()
    }
    fn key(version: &str) -> (Vec<Part<'_>>, bool, Vec<Part<'_>>) {
        let (release, suffix) = version.split_once('-').unwrap_or((version, ""));
        (parts(release), suffix.is_empty(), parts(suffix))
    }
    key(a).cmp(&key(b))
}

/// Keeps user-local Vite+ and Node bin folders reachable when a GUI session strips shell init.
fn tool_path() -> Option<OsString> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect())
        .unwrap_or_default();
    let mut extras = Vec::new();
    #[cfg(windows)]
    if let Some(local) = std::env::var_os("LOCALAPPDATA").filter(|value| !value.is_empty()) {
        extras.push(PathBuf::from(local).join("vite-plus").join("bin"));
    }
    if let Some(home) = std::env::home_dir() {
        extras.push(home.join(".vite-plus").join("bin"));
        #[cfg(unix)]
        extras.push(home.join(".local").join("bin"));
    }
    let mut changed = false;
    for dir in extras {
        if dir.is_dir() && !dirs.iter().any(|existing| existing == &dir) {
            dirs.push(dir);
            changed = true;
        }
    }
    changed.then(|| std::env::join_paths(dirs).ok()).flatten()
}

/// The folder the user chose, the one the last build came from, or the one this app runs from.
fn find_repo(
    chosen: Option<&Path>,
    recorded: Option<&Path>,
    exe: Option<&Path>,
) -> Option<PathBuf> {
    chosen
        .into_iter()
        .chain(recorded)
        .chain(exe.into_iter().flat_map(|exe| exe.ancestors().skip(1)))
        .find(|folder| folder.is_absolute() && folder.join("yerba.mjs").is_file())
        .map(Path::to_owned)
}

/// The headings `yerba.mjs` prints as it advances.
fn step(line: &str) -> Option<&str> {
    line.strip_prefix("==> ")
        .map(str::trim)
        .filter(|step| !step.is_empty())
}

/// Finds the line of stderr that explains a failure.
#[derive(Default)]
struct Problem {
    /// `yerba.mjs` prints `ERROR: ` and then advice, and Node a stack under its own error.
    error: Option<String>,
    last: Option<String>,
}

impl Problem {
    fn read(&mut self, line: &str) {
        let line = line.trim();
        if let Some(error) = line.strip_prefix("ERROR: ") {
            self.error = Some(error.to_owned());
        } else if self.error.is_none() && line.contains("Error: ") {
            self.error = Some(line.to_owned());
        } else if !line.is_empty() {
            self.last = Some(line.to_owned());
        }
    }

    fn message(self) -> Option<String> {
        self.error.or(self.last)
    }
}

/// Like `lines()`, which stops at the first byte that is not UTF-8.
async fn each_line(stream: impl AsyncRead + Unpin, mut read: impl FnMut(&str)) {
    let mut stream = BufReader::new(stream);
    let mut line = Vec::new();
    while matches!(stream.read_until(b'\n', &mut line).await, Ok(length) if length > 0) {
        read(String::from_utf8_lossy(&line).trim_end());
        line.clear();
    }
}

/// Everything the update started. Ending only `node` would leave its compilers running.
#[cfg(windows)]
struct Tree(Option<std::os::windows::io::OwnedHandle>);

#[cfg(windows)]
impl Tree {
    fn of(child: &Child) -> Self {
        use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
        use windows_sys::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
            SetInformationJobObject,
        };
        let Some(process) = child.raw_handle() else {
            return Self(None);
        };
        // SAFETY: `child` keeps its handle open during the calls, and `OwnedHandle` is the only
        // owner of the new job.
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return Self(None);
            }
            let job = OwnedHandle::from_raw_handle(job);
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let _ = SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&raw const info).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            let assigned = AssignProcessToJobObject(job.as_raw_handle(), process) != 0;
            Self(assigned.then_some(job))
        }
    }

    fn end(&mut self) {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::System::JobObjects::TerminateJobObject;
        if let Some(job) = self.0.take() {
            // SAFETY: the handle is open until `job` is dropped.
            unsafe { TerminateJobObject(job.as_raw_handle(), 1) };
        }
    }
}

/// Everything the update started. Ending only `node` would leave its compilers running.
#[cfg(unix)]
struct Tree(Option<u32>);

#[cfg(unix)]
impl Tree {
    /// `process_group(0)` made the child's id the id of its group.
    fn of(child: &Child) -> Self {
        Self(child.id())
    }

    fn end(&mut self) {
        if let Some(group) = self.0.take() {
            let _ = std::process::Command::new("kill")
                .args(["-KILL", "--", &format!("-{group}")])
                .status();
        }
    }
}

impl Tree {
    fn finished(mut self) {
        self.0 = None;
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        self.end();
    }
}
