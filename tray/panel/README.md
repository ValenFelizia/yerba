# tray/panel

The Thread Status panel for the yerba tray app (Windows and Linux, Tauri v2). TypeScript draws the panel; the tray icon and the connection belong to the Rust host. This folder holds plain TypeScript, HTML and CSS built by Vite: no UI framework, no icon package, no web fonts, no network requests, and every icon is inline SVG.

![Thread Status panel](screenshots/panel.png)

## Run it

Node 22.12 or later.

```sh
npm ci
npm run dev        # browser preview with the mock host
npm run check      # tsc --noEmit + vite build into dist/
```

`npm run dev` opens `?scenario=live` by default. Add `?scenario=` with `live`, `thirty`, `empty`, `closed`, `connecting`, `no-cli`, `rejected` or `protocol` to see each state, and `?update=` with `mismatch`, `unbuilt`, `running`, `done`, `skipped`, `reselect`, `failed` or `no-repo` for yerba's own update. In the mock, `html[data-host="mock"]` draws a desktop backdrop around the panel; the app leaves that attribute off so the window stays transparent around the rounded panel.

## Host interface

The panel talks to the outside only through `TrayHost` in `src/host.ts`:

```ts
subscribe(listener: (state: PanelState) => void): () => void;
subscribeUpdate(listener: (state: UpdateState) => void): () => void;
openThread(row: Row): void;
openApp(): void;
update(): void;
dismissUpdate(): void;
hide(): void;
```

`PanelState`, `Row`, `Status` and `Section` are the contract the Rust side sends, unchanged. `subscribe` is expected to call the listener with the current state right away (or not; the panel shows "Connecting to T3 Code…" until the first state arrives). Rows arrive ordered; the panel keeps their order inside each section and always shows sections as Needs attention, Done, Working, Recently finished.

`src/mock.ts` is the stand-in host with invented data. It is reachable from the console or Playwright as `window.__yerbaMock`:

- `state`: what the panel is showing now.
- `emit(state)`: pushes a state, like the Rust side will.
- `emitUpdate(state)`: the same for yerba's update.
- `calls`: every call the panel made.

`src/tauri.ts` is the host in the app: it forwards those calls to the commands of [`tray/app`](../app). It also watches `#panel` with a `ResizeObserver` so that the window follows the panel's size. `npm run dev` uses the mock and the built page uses Tauri. The shadow is only drawn in the browser preview.

## How rows look

| Status | Word at the right | Icon | Tone |
| --- | --- | --- | --- |
| `approval` | Approval | shield with check | amber |
| `input` | Input | question mark in a circle | lavender |
| `action` | Action | exclamation mark in a circle | amber |
| `request` | Request | speech bubble | lavender |
| `failed` | Failed | cross in a circle | red |
| `limited` | Limit reached | hourglass | orange |
| `woke` | Woke up | bell | green |
| `done` | Done | check in a circle | green |
| `working` | Working | dashed ring, spinning | blue |
| `waiting` | Waiting | clock | muted |

- **Needs attention** rows show the word at the right. **Recently finished** rows show a relative time from `finishedAt` ("3m ago", "2h ago", "4d ago", then a date), refreshed every 30 s and with the exact time as a tooltip. **Done** and **Working** rows show nothing there, because the icon already says it; a status sitting in a section it does not belong to still gets its word.
- Copy: closed "T3 Code is closed", empty "All quiet. Put the kettle on.", errors and "Connecting to T3 Code…" as specified in `src/format.ts`. The footer row "Open T3 Code" is always present. The header has one button, **Update yerba**, hidden when the host cannot find the yerba repo. `src/update.ts` draws it and the banner under the header.
- Titles and projects that do not fit end in an ellipsis, with the full title in a hover tooltip. All text is set with `textContent`; `Row` data never reaches an HTML parser.

## Behaviour

- **Keyboard:** Up/Down (also Home/End) move between rows and then the footer button, Enter opens the focused row or the app, Esc calls `hide()`, Tab works natively and is the way to the header and banner buttons. Focus is always visible (2 px outline, inside the row).
- **Many rows:** the list scrolls inside a 448 px maximum while the header and footer stay put. Panel size: 345 px wide, 213–233 px tall for a notice, up to 543 px with rows.
- **Updates:** rows are keyed DOM nodes updated in place, never re-created wholesale. A state update keeps the same focused element and the scroll position; if the focused row disappears, focus lands on the nearest remaining row. Leaving the row list for a notice resets the scroll to the top.
- **Motion and theme:** the working ring spins only when `prefers-reduced-motion` is not `reduce`; dark and light follow `prefers-color-scheme`.

Tray icon artwork and its render script live in [`../icons`](../icons/README.md).
