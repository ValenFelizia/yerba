# yerba tray

A small tray app for Windows and Linux. Its icon is a mate that tells whether a T3 Code thread needs you, is done or is working. Click it to see the threads, and click a thread to open it in T3 Code.

![Thread Status panel](panel/screenshots/panel.png)

It only views and opens threads. It can also [update yerba](#update-yerba) when you ask.

| Icon | Meaning |
| --- | --- |
| Amber dot | A thread needs you |
| Green dot | A thread is done |
| Steam | Threads are working |
| Plain mate | Nothing needs you |
| Grey mate | T3 Code is closed, or its threads cannot be read |

On Windows, click the icon to open or close the panel and right click it for the menu. On Linux the icon only has a menu: choose **Show threads**. Esc or a click outside closes the panel. Starting the app again opens the panel too.

## Update yerba

The button at the top of the panel, or **Update yerba** in the menu, runs `node yerba.mjs update` in the background. You can close the panel meanwhile. Quitting the app stops the update.

When T3 Code moves to a version that yerba was not built for, the panel says so and offers **Rebuild**. It never rebuilds without a click. At the end it lists the features that were left out and why. After a T3 Code update, choose the folder again in **View → Use Custom Frontend…**: the panel shows its path. Otherwise T3 Code reloads by itself.

It needs what `yerba.mjs` needs, `node` and `vp` in the `PATH`. It finds your yerba folder in this order:

1. `YERBA_REPO`, if you set it.
2. The folder of the last build. Builds from before this feature did not record it, so run `node yerba.mjs build` once.
3. The repo the app itself runs from, with `cargo run`.

## What it can read

It asks T3 Code for a session that can read threads and do nothing else. The session belongs to this app, is called `yerba tray` and lasts 12 hours at most. The token stays in memory and only goes to the T3 Code server on this computer. Quitting removes the session. If the app is killed, or the computer turns off before it finishes, the session expires by itself.

The panel is a local page that cannot reach the network, the token or your files. See [`core`](core/README.md) for how it connects and which threads it knows about.

## Run it from source

You need the T3 Code desktop app, [Rust](https://rustup.rs) 1.92 or later and Node 22.12 or later.

On Windows you also need the Visual Studio C++ build tools. On Linux, install these packages:

```sh
# Ubuntu 24.04, Debian 12 or later
sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev libayatana-appindicator3-dev
# Fedora
sudo dnf install gcc pkgconf-pkg-config webkit2gtk4.1-devel libayatana-appindicator-gtk3-devel
# Arch
sudo pacman -S base-devel webkit2gtk-4.1 libayatana-appindicator
```

Then:

```sh
git clone https://github.com/ValenFelizia/yerba.git
cd yerba/tray/panel
npm ci
npm run build
cd ../app
cargo run
```

Run `npm run build` in `tray/panel` again after you change the panel. To work on the panel alone, `npm run dev` there shows it in a browser with invented threads.

In a debug build, set `YERBA_TRAY_DRY_RUN=1` to print icon changes, the links it would open and the updates it would run, without doing either.

## Build an installer

After `npm ci` in `tray/panel`:

```sh
cd tray/app
npm ci
npm run build
```

The result is in `tray/app/target/release/bundle`: an `.exe` installer on Windows, a `.deb` and an `.rpm` on Linux. They are not signed. Each run of the [tray workflow](../.github/workflows/tray.yml) also keeps them as artifacts.

## Linux

- GNOME shows tray icons only with the [AppIndicator extension](https://extensions.gnome.org/extension/615/appindicator-support/). Ubuntu includes it.
- Linux does not tell an app where its tray icon is, so the panel opens in the right corner of the main screen, at the top if there is a bar there and at the bottom if not.
- Wayland does not let an app place its window, keep it on top or always take the focus. The desktop decides where the panel appears, and it may stay open until you click it and then click outside. To get the same as on X11, start the app with `GDK_BACKEND=x11 yerba-tray`.
- Linux trays have no tooltip with the counts.

## Test checklist for Linux

Nobody has used it on a Linux desktop yet. Please say which distribution, desktop and session (X11 or Wayland) you have, and check:

1. The mate appears in the tray, and its icon matches your threads.
2. **Show threads** in its menu opens the panel, and the panel stays open.
3. The panel is in the corner next to the tray, and all of it is visible.
4. The corners of the panel are round, with the desktop behind them.
5. The panel grows and shrinks when the number of threads changes.
6. Esc closes it. A click outside closes it.
7. Clicking a thread opens it in T3 Code.
8. **Quit** removes the icon, and `~/.t3/bin/t3 auth session list` shows no `yerba tray`.

## Folders

| Folder | What it is |
| --- | --- |
| [`app`](app) | The Tauri app: tray icon, window and links |
| [`core`](core/README.md) | The connection to T3 Code and the status of each thread, and yerba's update |
| [`panel`](panel/README.md) | The page inside the window |
| [`icons`](icons/README.md) | The mate |

The app's own icons in `app/icons` come from `npx tauri icon ../icons/svg/idle.svg -o icons`, keeping only the files that `tauri.conf.json` lists.
