# scoped-new-thread

Puts the projects chosen in the sidebar filter first in the **New thread** picker, so starting a thread for the projects you are looking at takes fewer steps.

By [ValenFelizia](https://github.com/ValenFelizia).

<img src="screenshots/picker.png" width="380" alt="New thread picker with In your filter holding Aurora and Cinder, and Other projects holding Borealis, No project and Dune">

## What changes

- With a sidebar filter active, the filtered projects come first under **In your filter**, in the picker's usual order.
- The remaining projects stay below under **Other projects**, and **No project** sits where it belongs among them.
- `Ctrl+1` through `Ctrl+9` follow the rows as shown on screen.
- Typing a search still finds every project once, with no duplicates.
- Without a filter, or when the filter matches no project the picker can show, the picker is exactly as it was.
- With a single filtered project, the pencil already starts a thread directly; that is left as is.

There is nothing to configure.

## How it's built

It changes a few lines of T3 Code's `CommandPalette.tsx`. The rest is in [`files/apps/web/src/yerba/scoped-new-thread`](files/apps/web/src/yerba/scoped-new-thread), with a browser test that opens the picker with a filter on. The screenshot uses invented project names.
