//! Runs the tray's core in a terminal. It never prints a token or a thread title.

use std::collections::{BTreeMap, HashMap};
use std::process::ExitCode;
use std::time::Duration;

use tokio::sync::{oneshot, watch};
use yerba_tray_core::{Home, PanelState, Row};

const USAGE: &str = "usage: yerba-tray-probe [--json] [--watch [--for <seconds>]]

  --json   print the panel's JSON, with ids in place of titles
  --watch  keep printing changes until Ctrl+C
  --for    end --watch after this many seconds";

#[derive(Default)]
struct Options {
    json: bool,
    watch: bool,
    seconds: Option<u64>,
}

fn options() -> Option<Options> {
    let mut options = Options::default();
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match &*arg {
            "--json" => options.json = true,
            "--watch" => options.watch = true,
            "--for" => options.seconds = Some(args.next()?.parse().ok()?),
            _ => return None,
        }
    }
    (options.seconds.is_none() || options.watch).then_some(options)
}

#[tokio::main]
async fn main() -> ExitCode {
    let Some(options) = options() else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    let (panel, mut states) = watch::channel(PanelState::Connecting);
    let (stop, stopped) = oneshot::channel::<()>();
    let core = tokio::spawn(yerba_tray_core::watch(Home::from_env(), panel, async {
        let _ = stopped.await;
    }));

    let live = tokio::select! {
        live = print(&options, &mut states) => live,
        _ = tokio::signal::ctrl_c() => true,
        () = deadline(options.seconds) => true,
    };
    let _ = stop.send(());
    if core.await.is_ok() && live {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

async fn deadline(seconds: Option<u64>) {
    match seconds {
        Some(seconds) => tokio::time::sleep(Duration::from_secs(seconds)).await,
        None => std::future::pending().await,
    }
}

/// Prints states until the first settled one, or for ever with `--watch`. Returns whether the
/// last one was live.
async fn print(options: &Options, states: &mut watch::Receiver<PanelState>) -> bool {
    let mut previous = Vec::new();
    loop {
        let state = states.borrow_and_update().clone();
        if options.json {
            if options.watch || state != PanelState::Connecting {
                println!("{}", json(state.clone()));
            }
        } else if options.watch || state != PanelState::Connecting {
            println!("{}", summary(&state));
            if let PanelState::Live { rows, .. } = &state {
                if options.watch && !previous.is_empty() {
                    print_changes(&previous, rows);
                }
                previous.clone_from(rows);
            }
        }
        if !options.watch && state != PanelState::Connecting {
            return matches!(state, PanelState::Live { .. });
        }
        if states.changed().await.is_err() {
            return false;
        }
    }
}

fn json(mut state: PanelState) -> String {
    if let PanelState::Live { rows, .. } = &mut state {
        for row in rows {
            row.title.clone_from(&row.id);
        }
    }
    serde_json::to_string(&state).expect("the panel state is plain data")
}

fn summary(state: &PanelState) -> String {
    let PanelState::Live { rows, counts } = state else {
        return json(state.clone());
    };
    let mut statuses = BTreeMap::new();
    for row in rows {
        *statuses.entry((row.section, row.status)).or_insert(0) += 1;
    }
    let mut text = format!(
        "live: {} attention, {} done, {} working",
        counts.attention, counts.done, counts.working
    );
    for ((section, status), count) in statuses {
        text += &format!("\n  {} {}: {count}", name(section), name(status));
    }
    text
}

fn print_changes(before: &[Row], after: &[Row]) {
    let index = |rows: &[Row]| -> HashMap<String, String> {
        rows.iter()
            .map(|row| {
                let place = format!("{} {}", name(row.section), name(row.status));
                (row.id.clone(), place)
            })
            .collect()
    };
    let (before, after) = (index(before), index(after));
    let gone = String::from("not shown");
    let mut ids: Vec<_> = before.keys().chain(after.keys()).collect();
    ids.sort_unstable();
    ids.dedup();
    for id in ids {
        let (old, new) = (
            before.get(id).unwrap_or(&gone),
            after.get(id).unwrap_or(&gone),
        );
        if old != new {
            println!("  {id}: {old} -> {new}");
        }
    }
}

fn name(value: impl std::fmt::Debug) -> String {
    format!("{value:?}").to_lowercase()
}
