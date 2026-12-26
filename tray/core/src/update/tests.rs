use std::path::PathBuf;

use super::*;

/// An empty folder. Unit tests have no `CARGO_TARGET_TMPDIR`.
fn folder(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("yerba-tray-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&path);
    std::fs::create_dir_all(&path).unwrap();
    path
}

#[test]
fn finds_a_version_like_yerba_mjs() {
    for (text, version) in [
        ("0.1.17\n", Some("0.1.17")),
        ("v0.1.17", Some("0.1.17")),
        (
            "versión 0.1.18-nightly.20261225.3 ",
            Some("0.1.18-nightly.20261225.3"),
        ),
        ("0.1.17-", Some("0.1.17")),
        ("0.1", None),
        ("", None),
    ] {
        assert_eq!(find_version(text), version, "{text:?}");
    }
}

#[test]
fn an_old_desktop_file_is_not_a_new_version() {
    let home = folder("versions");
    let userdata = home.join("userdata");
    std::fs::create_dir_all(&userdata).unwrap();
    let installed = |built| installed_version(&home, built);
    assert_eq!(installed(Some("0.1.17")), None);

    // T3 Code is closed: this file can still hold the version before the last.
    let desktop = userdata.join("desktop-last-started-version");
    std::fs::write(&desktop, "0.1.16").unwrap();
    assert_eq!(installed(Some("0.1.17")).as_deref(), Some("0.1.17"));
    assert_eq!(installed(Some("0.1.9")).as_deref(), Some("0.1.16"));
    assert_eq!(installed(None).as_deref(), Some("0.1.16"));

    // The running server knows better, also after going back to an older version.
    let runtime = userdata.join("server-runtime.json");
    let pid = std::process::id();
    std::fs::write(
        &runtime,
        format!(r#"{{"pid":{pid},"serverVersion":"0.1.15"}}"#),
    )
    .unwrap();
    assert_eq!(installed(Some("0.1.17")).as_deref(), Some("0.1.15"));
    // A crashed server's runtime file is ignored.
    std::fs::write(&runtime, r#"{"pid":4294967294,"serverVersion":"0.1.15"}"#).unwrap();
    assert_eq!(installed(Some("0.1.17")).as_deref(), Some("0.1.17"));
    std::fs::write(&runtime, format!(r#"{{"pid":{pid}}}"#)).unwrap();
    assert_eq!(installed(None).as_deref(), Some("0.1.16"));
    std::fs::remove_dir_all(home).unwrap();
}

#[test]
fn orders_versions() {
    let ascending = [
        "0.1.9",
        "0.1.10-alpha.1",
        "0.1.10-beta.1",
        "0.1.10-nightly.9",
        "0.1.10-nightly.10",
        "0.1.10-rc1",
        "0.1.10-rc2",
        "0.1.10",
        "0.2.0",
    ];
    for pair in ascending.windows(2) {
        assert_eq!(
            compare_versions(pair[0], pair[1]),
            Ordering::Less,
            "{pair:?}"
        );
    }
}

#[test]
fn looks_for_the_repo_in_order() {
    let root = folder("repos");
    let repo = |name: &str| {
        let path = root.join(name);
        std::fs::create_dir_all(path.join("tray/app/target/debug")).unwrap();
        std::fs::write(path.join("yerba.mjs"), "").unwrap();
        path
    };
    let (chosen, recorded, own) = (repo("chosen"), repo("recorded"), repo("own"));
    let exe = own.join("tray/app/target/debug/yerba-tray");
    let gone = root.join("gone");
    let find = |chosen, recorded| find_repo(chosen, recorded, Some(&exe));

    assert_eq!(find(Some(&chosen), Some(&recorded)), Some(chosen.clone()));
    assert_eq!(find(Some(&gone), Some(&recorded)), Some(recorded.clone()));
    assert_eq!(find(None, Some(&gone)), Some(own.clone()));
    assert_eq!(find_repo(None, Some(&gone), Some(&gone.join("exe"))), None);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn reads_steps_and_errors() {
    assert_eq!(step("==> Verifying"), Some("Verifying"));
    assert_eq!(step("    ok     types-all (12s)"), None);

    let message = |text: &str| {
        let mut problem = Problem::default();
        text.lines().for_each(|line| problem.read(line));
        problem.message()
    };
    assert_eq!(
        message(
            "(node:1) Warning\n\nERROR: The build failed.\nThe frontend in use was not changed."
        )
        .as_deref(),
        Some("The build failed.")
    );
    assert_eq!(
        message("file:///yerba.mjs:3\nSyntaxError: Unexpected token\n    at load\n\nNode.js v24")
            .as_deref(),
        Some("SyntaxError: Unexpected token")
    );
    assert_eq!(message("Killed\n").as_deref(), Some("Killed"));
    assert_eq!(message(""), None);
}
