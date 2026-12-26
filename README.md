<p><img src="docs/yerba.svg" width="96" alt="Yerba mate gourd with metal rim and bombilla"></p>

# yerba

Small improvements to the [T3 Code](https://github.com/pingdotgg/t3code) desktop frontend, applied on top of the official release instead of maintained as a fork. By [ValenFelizia](https://github.com/ValenFelizia) and [iledesma08](https://github.com/iledesma08).

> **Unofficial project.** Not affiliated with, endorsed by or maintained by T3 Tools, Inc. T3 Code belongs to T3 Tools, Inc.

![T3 Code with all three yerba features active](docs/overview.png)

## Features

| Feature | What it does |
| --- | --- |
| [`spaces-bar`](features/spaces-bar/README.md) | Groups projects into spaces, in one row above the thread list, with a mark on each one that needs you, has finished or is working. A searchable list has everything, including what you hide. |
| [`open-in-repo`](features/open-in-repo/README.md) | Opens the project's repository on GitHub, GitLab or another host from the thread details. |
| [`compact-status`](features/compact-status/README.md) | Shows each thread's status as an icon next to its title, so the time stays visible. |
| [`scoped-new-thread`](features/scoped-new-thread/README.md) | Puts the projects chosen in the sidebar filter first in the New thread picker. |
| [`mate-hero`](features/mate-hero/README.md) | Puts a steaming mate above the New thread heading, with a new phrase each time you come back to it. |
| [`mate-thinking`](features/mate-thinking/README.md) | Replaces the bare Thinking row with a tiny steaming mate and rotating mate phrases while an agent works. |

Each feature has its own README with screenshots.

There is also a separate [tray app](tray/README.md) for Windows and Linux that shows which threads need you, are done or are working.

## Theme

[Mate](themes/mate/README.md) has the colors of yerba, gourd and wood, in light and dark. It is a theme file that you import in T3 Code's settings, with or without yerba.

## Install

You need git, Node 24 or later, [Vite+](https://viteplus.dev) (`vp`) and the T3 Code desktop app.

```sh
git clone https://github.com/ValenFelizia/yerba.git
cd yerba
node yerba.mjs build
```

The first build downloads T3 Code's source and its dependencies, so it takes a few minutes. When it finishes, it prints a folder path. In T3 Code, open **View → Use Custom Frontend…**, paste that path and choose **Trust and Use**.

## Update

```sh
node yerba.mjs update
```

This pulls the latest changes from this repo and rebuilds for your installed version of T3 Code. On Windows you can double-click `yerba.cmd` instead.

The output folder never changes, so an open T3 Code window reloads by itself when the build finishes. Send or save anything you are typing first.

## Configure

Configuration is optional. Copy `config.example.json` to `config.local.json`, edit it and build again:

```json
{
  "features": ["spaces-bar", "open-in-repo", "compact-status", "scoped-new-thread", "mate-hero", "mate-thinking"],
  "barStyle": "marks",
  "barDrag": "scroll",
  "spaces": [
    {
      "id": "studio",
      "name": "Studio",
      "projects": ["web", "api"],
      "logo": "local/studio.svg"
    }
  ]
}
```

- **`features`**: which features to include. Leave it out to include all of them.
- **`barStyle`**: how `spaces-bar` shows statuses, `"marks"` (default) or `"glow"`. See [both styles](features/spaces-bar/README.md#styles).
- **`barDrag`**: what dragging in `spaces-bar` does, `"scroll"` (default) or `"reorder"`. See [dragging](features/spaces-bar/README.md#dragging).
- **`spaces`**: the spaces that `spaces-bar` starts with. See [its README](features/spaces-bar/README.md#define-spaces-in-the-config) for each field.

Git ignores `config.local.json` and the `local/` folder, so your project names and logos stay on your machine.

## If something breaks

yerba only builds a frontend. It doesn't modify the T3 Code app or its server, and you can go back at any time with **View → Restore Bundled Frontend**.

| What happened | What yerba does | What you do |
| --- | --- | --- |
| T3 Code updated itself | Notices on startup that the frontend was built for another version and returns to the official one | Run `update`, or click **Rebuild** in the [tray app](tray/README.md), then choose the folder again |
| A feature conflicts or fails its checks | Leaves that feature out, builds the rest and prints the reason at the end | Nothing, or fix the feature |
| The build fails | Publishes nothing, so you keep the frontend you had | Read the error it prints |

## Commands

| Command | What it does |
| --- | --- |
| `node yerba.mjs update` | Pulls this repo, then runs `build` |
| `node yerba.mjs build` | Applies the features, tests, compiles and publishes to the output folder |
| `node yerba.mjs check` | Only checks that the features apply |
| `node yerba.mjs export` | Saves your edits to the T3 Code source back into `features/` |

`update`, `build` and `check` accept these options:

| Option | Effect |
| --- | --- |
| `--version <x.y.z\|latest>` | Targets that T3 Code release instead of the installed one |
| `--no-publish` | Compiles without replacing the frontend in use |
| `--strict` | Exits with an error if any feature was left out |
| `--discard` | Throws away source edits you haven't exported |

Everything yerba generates lives in `~/.t3/yerba`: `source/` is the T3 Code checkout, `current/` the published frontend and `logs/` the output of each step. Set `YERBA_HOME` to use another folder.

## Develop

### Change a feature

1. Run `node yerba.mjs check` to get T3 Code's source, with the features applied, in `~/.t3/yerba/source`.
2. Edit the code there.
3. Run `node yerba.mjs export` to save your changes into `features/`.
4. Run `node yerba.mjs build` to test and compile them.

Export before you run `check` or `build` again. Both start from a clean checkout, and they stop if they find unexported work.

### Add a feature

```text
features/<name>/
├── README.md         what it does, with screenshots
├── feature.json      description, authors, base release and edited files
├── upstream.patch    changes to existing T3 Code files, written by export
├── files/            new files, at the path they take in T3 Code
└── screenshots/
```

1. Create `features/<name>/feature.json` in the same shape as the existing ones.
2. Put new code in `files/apps/web/src/yerba/<name>/`.
3. List in `edits` the T3 Code files you need to change, and change as few lines as you can. Smaller patches survive more T3 Code releases.

Two features can't edit the same file. Only changes to `apps/web` work, because the desktop app keeps using its own server.

A [daily check](.github/workflows/check.yml) builds every feature against the latest T3 Code release and fails when one stops working.

## License

MIT. Includes code derived from T3 Code and, in `tray/core`, from [t3code-thread-status](https://github.com/thomasvaeth/t3code-thread-status), both also MIT. See [LICENSE](LICENSE).
