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

export interface Skipped {
  name: string;
  reason: string;
}

export type UpdateRun =
  | { kind: "idle" }
  | { kind: "running"; step: string }
  | {
      kind: "done";
      version: string;
      features: string[];
      skipped: Skipped[];
      /** T3 Code went back to its own frontend: the user has to choose `output` again. */
      needsReselect: boolean;
      output: string;
    }
  | { kind: "failed"; message: string };

/** Yerba itself: the versions it knows about and the update that runs or ran. */
export interface UpdateState {
  installed: string | null;
  built: string | null;
  mismatch: boolean;
  /** Whether the host found the yerba repo. */
  canUpdate: boolean;
  run: UpdateRun;
}

/** The one interface through which the panel talks to the outside. */
export interface TrayHost {
  /** The host calls the listener with the current state, then again on every change. */
  subscribe(listener: (state: PanelState) => void): () => void;
  /** Like `subscribe`, for yerba's own update. */
  subscribeUpdate(listener: (state: UpdateState) => void): () => void;
  openThread(row: Row): void;
  openApp(): void;
  /** Starts an update, or does nothing if one is running. */
  update(): void;
  /** Forgets the result of the last update. */
  dismissUpdate(): void;
  hide(): void;
}
