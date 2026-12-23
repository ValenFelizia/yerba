# spaces-bar

Puts your projects in a single row above the thread list and lets you group them into **spaces**. Each tile carries at most one mark by default, so you can see where you're needed without opening anything.

By [ValenFelizia](https://github.com/ValenFelizia) and [iledesma08](https://github.com/iledesma08).

<img src="screenshots/closed.png" width="320" alt="The bar: all projects, the Studio space and two projects outside it">

From left to right: all projects, a space called Studio, two projects that belong to no space, and the menu.

## Marks

| Mark | Meaning | Thread statuses behind it |
| --- | --- | --- |
| ● | Needs you | Waiting for your input or approval, failed, or back from snooze |
| ✓ | Finished | Done, and you haven't opened it yet |
| ○ | Working | An agent is running |

If several apply, the first one in the table wins. A selected tile shows no mark, because its threads are already listed below.

Hover over a tile to see the count for every status:

<img src="screenshots/tooltip.png" width="320" alt="Tooltip for Studio: 1 input, 2 working, 1 done">

## Styles

The marks above are the default style. To see every status at once, set `"barStyle": "glow"` in `config.local.json` and build again:

<img src="screenshots/glow.png" width="320" alt="The bar in the glow style, with glows and several symbols per project">

| On the tile | Meaning |
| --- | --- |
| Red glow | A thread failed |
| Amber glow | A thread needs your input or approval |
| ✓ | Done, and you haven't opened it yet |
| ○ | Working, or back from snooze |
| Moon | Snoozed |
| Amber dot | Paused by a usage limit |
| Grey dot | Waiting |

Icons are slightly larger in this style, and selected tiles keep their symbols. Right-clicking a project opens a menu with its status counts, **New thread**, **Copy path**, **Pin project** and **Project settings**:

<img src="screenshots/glow-menu.png" width="440" alt="Right-click menu with one thread waiting for input, one working and two done">

## Filter by space or project

Click a space to list only its threads. It opens to show its projects beside it, each with its own mark:

<img src="screenshots/open.png" width="320" alt="Studio open, showing its three projects and their threads">

| Action | Result |
| --- | --- |
| Click a space or project | Shows only its threads |
| Click it again | Goes back: from a project to its space, from a space to all projects |
| Shift+click a project | Adds it to the selection, or removes it |
| Right-click a project | Opens its settings, or a menu in the glow style |
| Scroll over the row | Moves through the tiles that don't fit |

## Show only what needs you

Choose **⋯ → Only pending** to list just the threads behind the ● mark. The filter ends when you click its label, change the selection or resolve the last pending thread.

<img src="screenshots/pending-only.png" width="320" alt="The pending filter, listing one failed thread and one waiting for input">

## Create and edit spaces

To create a space, Shift+click the projects you want and choose **⋯ → Save selection as space…**.

To edit one, open **⋯** and pick it under **Spaces**:

<img src="screenshots/manage.png" width="480" alt="The spaces menu with the options for Studio">

| Menu item | What it does |
| --- | --- |
| Choose image… / Replace image… | Sets or replaces the logo: PNG, JPG, WebP, GIF, BMP or AVIF, up to 8 MB |
| Remove image | Removes the logo and shows a project icon instead |
| Reset logo | Goes back to the original logo |
| Rename… | Renames the space |
| Choose projects… | Chooses which projects belong to it |
| Use current selection | Replaces its projects with the current selection |
| Reset space | Goes back to the projects in the config |
| Delete space | Deletes the space, not its projects |

The bar's own text is in English only, whatever language T3 Code uses.

Spaces you create or edit in the app are saved in that app's local storage, so they don't sync between machines.

## Define spaces in the config

Spaces can also come from `config.local.json`, which helps if you want the same ones on several machines:

```json
{
  "spaces": [
    { "id": "studio", "name": "Studio", "projects": ["web", "api"], "logo": "local/studio.svg" }
  ]
}
```

- **`id`**: a unique identifier. Keep it stable, because edits made in the app are stored under it.
- **`name`**: the name shown in the bar.
- **`projects`**: each project's exact title, folder name or repository name. Case doesn't matter.
- **`logo`** (optional): an SVG, PNG, WebP or JPG, with its path relative to the root of this repo.

Run `node yerba.mjs build` after changing it. In the app you can change the projects and logo of these spaces, but you rename or delete them in the config.

## How it's built

It adds the bar to T3 Code's `Sidebar.tsx`. The rest is in [`files/apps/web/src/yerba/spaces-bar`](files/apps/web/src/yerba/spaces-bar), with unit and browser tests.
