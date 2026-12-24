//! What happens to the token, against a fake server and a fake `t3` command. A token that is never
//! revoked shows nowhere, so nobody would notice.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use tokio::time::{sleep, timeout};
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
            let _ = client.read(&mut [0; 4096]);
            let body = r#"{"environmentId":"env","orchestrationProtocolVersion":2}"#;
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

fn calls(home: &Path) -> Vec<String> {
    let calls = std::fs::read_to_string(home.join("calls")).unwrap();
    calls.lines().map(|line| line.trim().to_owned()).collect()
}

/// Runs the core until `expected` shows.
async fn run_until(home: &Path, expected: PanelState) {
    let (panel, mut states) = tokio::sync::watch::channel(PanelState::Connecting);
    let stop = async move {
        let shown = states.wait_for(|state| *state == expected);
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
    run_until(&home, PanelState::Error { reason }).await;
    assert_eq!(calls(&home), ["issue", "revoke"]);
}

#[tokio::test]
async fn whoever_takes_the_port_of_a_server_that_ended_gets_no_token() {
    let mut ended = Command::new(if cfg!(windows) { "hostname" } else { "true" })
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    ended.wait().unwrap();
    let home = home("ended", ended.id(), "2100-01-01T00:00:00Z");
    run_until(&home, PanelState::Closed).await;
    assert!(calls(&home).is_empty());
}
