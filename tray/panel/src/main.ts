import "./style.css";
import { createMockHost } from "./mock";
import { Panel } from "./panel";
import { createTauriHost, fitWindow } from "./tauri";

const root = document.getElementById("app");
if (!root) throw new Error("tray panel: #app is missing from index.html");

if (import.meta.env.DEV) {
  // `npm run dev` has no Tauri around it. `data-host="mock"` turns on the desktop
  // backdrop in style.css; in the app the window stays transparent.
  const query = new URLSearchParams(window.location.search);
  const mock = createMockHost(query.get("scenario"), query.get("update"));
  document.documentElement.dataset.host = "mock";
  window.__yerbaMock = mock;
  new Panel(root, mock);
} else {
  new Panel(root, createTauriHost());
  fitWindow(document.getElementById("panel")!);
}
