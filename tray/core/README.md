# yerba-tray-core

The part of the yerba tray app that talks to T3 Code. It connects to the server on this machine and tells which threads need you, are done or are working. It has no window and no icon.

## Try it

```sh
cd tray/core
cargo run -- --watch
```

`yerba-tray-probe` prints counts, never tokens or thread titles. Without `--watch` it prints the current state and ends. `--json` prints what the panel receives, with ids in place of titles.

## Use it

```rust
let (panel, mut states) = tokio::sync::watch::channel(PanelState::Connecting);
let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
let core = tokio::spawn(yerba_tray_core::watch(Home::from_env(), panel, async {
    let _ = stopped.await;
}));

while states.changed().await.is_ok() {
    let state = states.borrow_and_update().clone(); // serialize it for the panel
}

// Before the app quits. It revokes the token, which takes about a second.
let _ = stop.send(());
let _ = core.await;
```

`watch` wakes `states` only when something changed. It waits while T3 Code is closed and reconnects by itself.

## The token

It asks T3 Code's own `t3` command for a session that can only read threads and lasts 12 hours. The token stays in memory and goes only to `127.0.0.1`, after checking that the server's process runs as this user and names the environment of this data folder. If the app is killed, the token expires on its own.

## Updating yerba

`Updater` compares T3 Code's version with the one in `yerba.json`, and runs `node yerba.mjs update` when `update()` is called. Only one update runs at a time, and dropping its future ends every process it started. `subscribe()` gives the versions, the current step and the result.

While T3 Code is closed, the only version left on disk can be one release behind. An older one there counts as the built version, so it neither asks for a rebuild nor builds for the old release.

## Statuses

`src/status.rs` follows T3 Code v0.1.17, and each function names the one it comes from. When a new T3 Code release changes those functions, change these too.

It sees only the T3 Code server on this machine, so it does not know about:

- tasks that a thread delegated to a linked environment
- the tag filter and other choices saved in the T3 Code window

## Tests

```sh
cargo test
```

They cover the status rules, and what happens to the token with a fake server and a fake `t3`. The update runs a fake `yerba.mjs`, so they need `node`. The status logic starts from T3 Code and [t3code-thread-status](https://github.com/thomasvaeth/t3code-thread-status), both MIT. See [LICENSE](../../LICENSE).
