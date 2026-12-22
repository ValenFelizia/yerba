/** Defaults. The build replaces this file from config.local.json, which stays out of Git. */
export interface LocalSpace {
  readonly id: string;
  readonly name: string;
  /** Exact project title or folder name. */
  readonly projectNames: readonly string[];
}

export const LOCAL_SPACES: readonly LocalSpace[] = [];
/** Space id to image URL. */
export const LOCAL_SPACE_LOGOS: Readonly<Record<string, string>> = {};
