# mate-thinking

While an agent works, replaces the bare **Thinking** row with a tiny steaming mate and a phrase that follows the mate ritual.

By [ValenFelizia](https://github.com/ValenFelizia).

<img src="screenshots/thinking.png" width="240" alt="A live timeline row with a small steaming mate and the phrase Passing the mate...">

## What changes

- Only a live row that would read just **Thinking** changes. **Thought** stays, and so does **Thinking** while an approval is pending, or when the row has real information such as a provider starting, compaction, an answer preview, a thought's text or a tool label.
- The mate takes the brain icon's place at the same size, so the row keeps its height.
- The phrase changes about every 4 seconds, taken from the clock, so a row that remounts resumes in step. It starts with "Heating the water…".
- Screen readers still hear **Thinking** once, never the rotating phrases.
- With `prefers-reduced-motion` the phrase stays still and the steam does not move.

There is nothing to configure.

## How it's built

It changes a few lines of T3 Code's `TimelineWorkGroupRows.tsx`. The rotation and row components live in [`files/apps/web/src/yerba/mate-thinking`](files/apps/web/src/yerba/mate-thinking); the mate drawing is shared with `mate-hero` in `shared/`. Only the phrase component subscribes to the clock, and its timer stops when the window is hidden or no thinking row is mounted.
