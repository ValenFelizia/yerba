fn main() {
    // Naming the commands puts them behind the permissions in capabilities/panel.json.
    let commands = &[
        "subscribe",
        "subscribe_update",
        "resize",
        "open_thread",
        "open_app",
        "update",
        "dismiss_update",
        "hide",
    ];
    let manifest = tauri_build::AppManifest::new().commands(commands);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("tauri.conf.json and the capabilities are valid");
}
