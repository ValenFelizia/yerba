/**
 * The contract between the panel (TypeScript) and the tray host (Rust + Tauri).
 * The Rust side sends exactly these shapes; the panel never reaches outside
 * except through `TrayHost`.
 */

export type Status =
  | "approval"
  | "input"
  | "action"
  | "request"
  | "failed"
  | "limited"
  | "woke"
  | "done"
  | "working"
  | "waiting";

export type Section = "attention" | "done" | "working" | "recent";

export interface Row {
  id: string;
  environmentId: string;
  title: string;
  project: string;
  status: Status;
  section: Section;
  /** ISO 8601, or null when the row is not in the "recent" section. */
  finishedAt: string | null;
}

export type ErrorReason = "no-cli" | "rejected" | "protocol";

export type PanelState =
  | { kind: "closed" } // T3 Code is not running
  | { kind: "connecting" }
  | { kind: "error"; reason: ErrorReason }
  | {
      kind: "live";
      rows: Row[];
      counts: { attention: number; done: number; working: number };
    };

/** The one interface through which the panel talks to the outside. */
export interface TrayHost {
  /** The host calls the listener with the current state, then again on every change. */
  subscribe(listener: (state: PanelState) => void): () => void;
  openThread(row: Row): void;
  openApp(): void;
  hide(): void;
}
