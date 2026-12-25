import "./style.css";
import { createMockHost } from "./mock";
import { Panel } from "./panel";

const root = document.getElementById("app");
if (!root) throw new Error("tray panel: #app is missing from index.html");

const scenario = new URLSearchParams(window.location.search).get("scenario");
const mock = createMockHost(scenario);

// Until the Tauri host lands, the mock is the host. `data-host="mock"` turns on
// the desktop backdrop in style.css for browser previews; the Tauri host will
// leave it off so the window stays transparent around the rounded panel.
document.documentElement.dataset.host = "mock";
window.__yerbaMock = mock;

new Panel(root, mock);
