# tray/icons

The tray icon: a mate (the round Argentine gourd with its metal straw, the bombilla). It reads at 16 px on both light and dark taskbars.

![Tray icon contact sheet](preview.png)

## Files

| Path | What it is |
| --- | --- |
| `svg/<state>.svg` | Source artwork, 64 × 64, transparent, no text. Edit these. |
| `png/<state>-<size>.png` | Rendered icons for the tray host: sizes 16, 24, 32 and 48 px. Generated; do not edit. |
| `preview.png` | Contact sheet: every state at real size on dark and light, plus 8× views. Generated. |
| `render.mjs` | Renders all PNGs and `preview.png` from `svg/`. |

## States

| State | Files | Still or animated | Meaning |
| --- | --- | --- | --- |
| `attention` | `attention-<size>.png` | still | Amber dot. A thread needs you. Most urgent. |
| `done` | `done-<size>.png` | still | Green dot. A thread finished and is ready to read. |
| `working-1` … `working-4` | `working-<n>-<size>.png` | 4 frames, loop 1 → 2 → 3 → 4 → 1 | Steam rises from the gourd. |
| `idle` | `idle-<size>.png` | still | Plain mate. Nothing needs you. |
| `closed` | `closed-<size>.png` | still | Dimmed grey mate. T3 Code is not running, or its threads cannot be read yet. |

The host picks one state. If there are no live threads to read, use `closed`. Otherwise the most urgent wins: **attention**, then **done**, then **working**, then **idle**. Only the working frames animate; pick a frame interval that makes the steam rise smoothly (about 150–250 ms per frame) and stop animating when the icon is not `working`.

## Re-render

Node 20 or later.

```sh
npm ci
npm run render
```

That rewrites the 32 PNGs in `png/` and `preview.png`. The PNGs in `png/` come out the same every time. `preview.png` uses system fonts, so it can differ between machines.
