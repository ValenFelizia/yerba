import { Channel, invoke } from "@tauri-apps/api/core";
import type { PanelState, TrayHost, UpdateState } from "./host";

/** The Rust side of the tray app, `tray/app`. */
export function createTauriHost(): TrayHost {
  return {
    subscribe(listener) {
      const states = new Channel<PanelState>(listener);
      void invoke("subscribe", { states });
      return () => {
        states.onmessage = () => {};
      };
    },
    subscribeUpdate(listener) {
      const states = new Channel<UpdateState>(listener);
      void invoke("subscribe_update", { states });
      return () => {
        states.onmessage = () => {};
      };
    },
    openThread: (row) => void invoke("open_thread", { environmentId: row.environmentId, id: row.id }),
    openApp: () => void invoke("open_app"),
    update: () => void invoke("update"),
    dismissUpdate: () => void invoke("dismiss_update"),
    hide: () => void invoke("hide"),
  };
}

/** Keeps the window at the size of the panel, which is limited by the screen and not the window. */
export function fitWindow(panel: HTMLElement): void {
  const fit = (): void => {
    // Room for GAP in tray/app/src/main.rs, above and below.
    panel.style.maxHeight = `${window.screen.availHeight - 16}px`;
    void invoke("resize", { height: panel.getBoundingClientRect().height });
  };
  new ResizeObserver(fit).observe(panel);
  // The panel can open on another screen.
  window.addEventListener("focus", fit);
  // The browser's own menu can reload the page or open its tools.
  window.addEventListener("contextmenu", (event) => event.preventDefault());
}
