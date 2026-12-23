# compact-status

Shows each thread's status as an icon next to its title, instead of a text label in the corner of the row.

By [ValenFelizia](https://github.com/ValenFelizia).

| Official T3 Code | With `compact-status` |
| --- | --- |
| <img src="screenshots/before.png" width="256" alt="Thread rows with Done and Failed labels in place of the time"> | <img src="screenshots/after.png" width="256" alt="The same rows with a status icon beside each title and the time in the corner"> |

## What changes

- **The time stays visible.** In the official sidebar, the status label takes its place.
- **Working threads keep their timer**, next to the icon.
- **The label is still there.** Hover over the icon or focus it with the keyboard to read it. Screen readers announce it too.
- **Sync warnings stay in the corner**, where the time goes.

The icon takes some width from the title, so long titles are cut a little sooner.

There is nothing to configure.

## How it's built

It is a single patch to T3 Code's `SidebarThreadRow.tsx`, with no files of its own.
