//! An update from start to end, with a fake `yerba.mjs` that the real `node` runs.

use std::path::{Path, PathBuf};
use std::time::Duration;

use tokio::time::{sleep, timeout};
use yerba_tray_core::{Home, Skipped, UpdateRun, UpdateState, Updater};

const LIMIT: Duration = Duration::from_secs(20);

/// Records each start, and then does what the test says.
const HEAD: &str = r#"
import * as fs from "node:fs";
import * as path from "node:path";
import { spawn } from "node:child_process";
const home = process.env.YERBA_HOME;
fs.appendFileSync(path.join(home, "starts"), process.argv.slice(2).join(" ") + "\n");
const say = (text) => console.log(`\n==> ${text}`);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (name) => {
  while (!fs.existsSync(path.join(home, name))) await pause(20);
};
"#;

struct Setup {
    root: PathBuf,
    updater: Updater,
}

impl Setup {
    /// T3 Code 0.1.18 with a yerba that was built for `built`.
    fn new(name: &str, built: &str, script: &str) -> Self {
        let root = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
        let _ = std::fs::remove_dir_all(&root);
        for folder in ["repo", "t3/userdata", "yerba/current"] {
            std::fs::create_dir_all(root.join(folder)).unwrap();
        }
        let write = |path: &str, text: &str| std::fs::write(root.join(path), text).unwrap();
        write("repo/yerba.mjs", &format!("{HEAD}{script}"));
        write(
            "t3/userdata/server-runtime.json",
            r#"{"serverVersion":"0.1.18"}"#,
        );
        write(
            "yerba/current/yerba.json",
            &format!(r#"{{"version":"{built}","features":[],"skipped":[]}}"#),
        );
        let home = Home::new(root.join("t3"));
        let updater = Updater::new(home, root.join("yerba"), Some(root.join("repo")));
        Self { root, updater }
    }

    fn state(&self) -> UpdateState {
        self.updater.subscribe().borrow().clone()
    }

    fn starts(&self) -> String {
        std::fs::read_to_string(self.root.join("yerba/starts")).unwrap_or_default()
    }

    async fn wait(&self, wanted: impl FnMut(&UpdateState) -> bool) {
        let mut states = self.updater.subscribe();
        timeout(LIMIT, states.wait_for(wanted))
            .await
            .expect("the state arrives in time")
            .unwrap();
    }
}

fn at_step(name: &str) -> impl FnMut(&UpdateState) -> bool {
    move |state| matches!(&state.run, UpdateRun::Running { step } if step == name)
}

#[tokio::test(flavor = "multi_thread")]
async fn updates_once_and_reports_what_was_left_out() {
    let setup = Setup::new(
        "update-done",
        "0.1.17",
        r#"
say("T3 Code 0.1.18");
await waitFor("go");
say("Compiling");
await waitFor("finish");
fs.writeFileSync(path.join(home, "current/yerba.json"), JSON.stringify({
  version: "0.1.18", features: ["mate"], skipped: [{ name: "bar", reason: "the patch conflicts" }],
}));
"#,
    );
    assert!(setup.state().mismatch && setup.state().can_update);
    setup.updater.refresh();
    assert_eq!(setup.starts(), "", "noticing a new version starts nothing");

    let updater = setup.updater.clone();
    let update = tokio::spawn(async move { updater.update().await });
    setup.wait(at_step("T3 Code 0.1.18")).await;
    // Both end at once, because an update is already running.
    timeout(LIMIT, setup.updater.update()).await.unwrap();
    setup.updater.dismiss();
    std::fs::write(setup.root.join("yerba/go"), "").unwrap();
    setup.wait(at_step("Compiling")).await;
    std::fs::write(setup.root.join("yerba/finish"), "").unwrap();
    timeout(LIMIT, update).await.unwrap().unwrap();

    assert_eq!(setup.starts(), "update --version 0.1.18\n");
    let state = setup.state();
    assert!(!state.mismatch);
    assert_eq!(
        state.run,
        UpdateRun::Done {
            version: "0.1.18".into(),
            features: vec!["mate".into()],
            skipped: vec![Skipped {
                name: "bar".into(),
                reason: "the patch conflicts".into(),
            }],
            needs_reselect: true,
            output: std::path::absolute(setup.root.join("yerba/current"))
                .unwrap()
                .display()
                .to_string(),
        }
    );
    // The names that `tray/panel/src/host.ts` reads.
    let json = serde_json::to_value(&state).unwrap();
    assert_eq!(json["canUpdate"], true);
    assert_eq!(json["run"]["kind"], "done");
    assert_eq!(json["run"]["needsReselect"], true);
    setup.updater.dismiss();
    assert_eq!(setup.state().run, UpdateRun::Idle);

    // Updating again on the same version requires no folder reselection.
    timeout(LIMIT, setup.updater.update()).await.unwrap();
    assert!(matches!(
        setup.state().run,
        UpdateRun::Done {
            needs_reselect: false,
            ..
        }
    ));

    // A newer T3 Code version clears an undismissed success banner so Rebuild shows again.
    std::fs::write(
        setup.root.join("t3/userdata/server-runtime.json"),
        r#"{"serverVersion":"0.1.19"}"#,
    )
    .unwrap();
    setup.updater.refresh();
    let refreshed = setup.state();
    assert!(refreshed.mismatch);
    assert_eq!(refreshed.installed.as_deref(), Some("0.1.19"));
    assert_eq!(refreshed.run, UpdateRun::Idle);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failure_says_why_and_can_be_retried() {
    let setup = Setup::new(
        "update-failed",
        "0.1.17",
        r#"
console.error("\nERROR: The build failed.");
console.error("The frontend in use was not changed.");
process.exitCode = 1;
"#,
    );
    for _ in 0..2 {
        timeout(LIMIT, setup.updater.update()).await.unwrap();
        let message = "The build failed.".into();
        assert_eq!(setup.state().run, UpdateRun::Failed { message });
    }
    assert_eq!(setup.starts().lines().count(), 2);
    setup.updater.dismiss();
    assert!(setup.state().mismatch);
}

#[tokio::test(flavor = "multi_thread")]
async fn quitting_ends_the_whole_build() {
    let setup = Setup::new(
        "update-cancelled",
        "0.1.17",
        r#"
const beat = `setInterval(() => require("fs").appendFileSync("beats", "."), 20)`;
spawn(process.execPath, ["-e", beat], { cwd: home, stdio: "ignore" });
await waitFor("beats");
say("Compiling");
await pause(60_000);
"#,
    );
    let updater = setup.updater.clone();
    let update = tokio::spawn(async move { updater.update().await });
    setup.wait(at_step("Compiling")).await;
    update.abort();
    assert!(update.await.unwrap_err().is_cancelled());
    assert_eq!(setup.state().run, UpdateRun::Idle);

    let beats = || {
        std::fs::metadata(setup.root.join("yerba/beats"))
            .unwrap()
            .len()
    };
    sleep(Duration::from_millis(300)).await;
    let before = beats();
    sleep(Duration::from_millis(500)).await;
    assert_eq!(beats(), before, "a process of the build is still running");
}
