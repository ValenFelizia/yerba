# spaces-bar

Puts your projects in a single row above the thread list and lets you group them into **spaces**. Each tile carries at most one mark by default, so you can see where you're needed without opening anything.

By [ValenFelizia](https://github.com/ValenFelizia) and [iledesma08](https://github.com/iledesma08).

<img src="screenshots/closed.png" width="224" alt="The bar: all projects and two spaces, then the list and options buttons">

From left to right: all projects, two spaces, the full list (**⌄**) and the options (**⋯**). A space without a logo shows its initials.

## Marks

| Mark | Meaning | Thread statuses behind it |
| --- | --- | --- |
| ● | Needs you | Waiting for your input or approval, failed, or back from snooze |
| ✓ | Finished | Done, and you haven't opened it yet |
| ○ | Working | An agent is running |

If several apply, the first one in the table wins. A selected tile shows no mark, because its threads are already listed below.

Hover over a tile to see the count for every status:

<img src="screenshots/tooltip.png" width="224" alt="Tooltip for Studio: 1 input, 2 working, 1 done">

## Styles

The marks above are the default style. To see every status at once, set `"barStyle": "glow"` in `config.local.json` and build again:

<img src="screenshots/glow.png" width="292" alt="The bar in the glow style, with glows and several symbols per project">

| On the tile | Meaning |
| --- | --- |
| Red glow | A thread failed |
| Amber glow | A thread needs your input or approval, or came back from snooze and is idle |
| ✓ | Done, and you haven't opened it yet |
| ○ | Working |
| Moon | Snoozed |
| Pause sign | Paused by a usage limit |
| Grey dot | Waiting |

Icons are slightly larger in this style, and selected tiles keep their symbols. Right-clicking a project also shows its status counts:

<img src="screenshots/glow-menu.png" width="440" alt="Right-click menu of a project, with its status counts at the top">

## Filter by space or project

Click a space to list only its threads. It opens to show its projects beside it, each with its own mark:

<img src="screenshots/open.png" width="292" alt="Studio open, showing its three projects and their threads">

| Action | Result |
| --- | --- |
| Click a space or project | Shows only its threads |
| Click it again | Goes back: from a project to its space, from a space to all projects |
| Shift+click a project | Adds it to the selection, or removes it |
| Right-click a project | Starts a thread, copies its path, pins it, hides it, moves it to another space or opens its settings |
| Right-click a space | Hides or edits it |
| Scroll over the row, or drag it | Moves through the tiles that don't fit |

**Alt+1** to **Alt+9** filter by the space or project in that position of the bar, and **Alt+0** goes back to all projects (**⌥** on macOS). Hover a tile to see its key. These shortcuts also work while typing in the composer, and leave AltGr, the numeric keypad, menus and dialogs alone.

The bar shows spaces, and only the open one shows its projects. To see every project instead, choose **⋯ → Projects**. Without any spaces, the bar always shows projects.

## Dragging

By default, dragging the row scrolls it. To rearrange spaces and projects right in the bar instead, set `"barDrag": "reorder"` in `config.local.json` and build again:

<img src="screenshots/reorder.png" width="256" alt="A project being dragged, with a line where it will land">

- A line shows where the tile will land. Spaces move among spaces, and projects among the ones beside them.
- The full list follows the same order.
- The mouse wheel still scrolls the row.

## Find anything in the full list

**⌄** opens every space and project by name:

<img src="screenshots/list.png" width="304" alt="The full list, with projects under their spaces and a Hidden section">

- **Search** by typing, then press Enter. The name of a space finds its projects too.
- **Reorder** by dragging a row, or with Alt+↑ and Alt+↓. The bar follows the same order.
- **Hide or show** with the eye on each row. What you hide waits under **Hidden**, at the end.

Hiding only takes something out of the bar: its threads stay listed. If you choose something that isn't in the bar, it appears there while it is chosen. When something outside the bar needs you, **⌄** carries the ● mark.

Copies of a project in a worktree start hidden.

## Show only what needs you

Choose **⋯ → Only pending** to list just the threads behind the ● mark. The filter ends when you click its label, change the selection or resolve the last pending thread.

<img src="screenshots/pending-only.png" width="320" alt="The pending filter, listing one failed thread and one waiting for input">

## Settle finished threads

Choose **⋯ → Settle finished threads** to settle every thread that finished and whose result you already opened. It follows the selected projects, or covers all of them when none is selected. The number is how many it will settle.

It leaves alone:

- threads that need you: an unread result, a question, an approval, a failure or a plan to approve
- threads still at work, including a command left running or a pull request being watched
- pinned and snoozed threads
- threads open in a window of the app, or with a message you haven't sent

One Undo brings the threads back to the list. If a project has a script that runs when a thread settles, it runs here too, and Undo can't reverse it.

<img src="screenshots/settle-finished.png" width="240" alt="The options menu with Settle finished threads and its count">

## Create and edit spaces

To create a space, Shift+click the projects you want and choose **⋯ → Save selection as space…**.

You can also right-click a project and choose **Move to space → New space…**.

To edit one, right-click it in the bar or in the full list:

| Menu item | What it does |
| --- | --- |
| Hide from the bar / Show in the bar | Hides or shows the space |
| Edit space… | Changes its image and its projects |
| Rename… | Renames a space created in the app |
| Delete space | Deletes a space created in the app, not its projects |
| Reset space | Returns a space from the config to its original projects |

<img src="screenshots/edit.png" width="420" alt="The Edit space dialog, with the image on top and the projects below">

Images can be PNG, JPG, WebP, GIF, BMP or AVIF, up to 8 MB.

The bar's own text is in English only, whatever language T3 Code uses.

Spaces you create or edit in the app, the order, the view and what you hide are saved in that app's local storage, so they don't sync between machines.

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
