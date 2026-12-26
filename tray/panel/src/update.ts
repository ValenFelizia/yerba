import type { Skipped, TrayHost, UpdateState } from "./host";
import { closeIcon, noticeIcon, updateIcon } from "./icons";
import type { NoticeIcon, Tone } from "./format";

/** What the banner says. Empty parts are not drawn. */
interface Banner {
  readonly icon: NoticeIcon;
  readonly tone: Tone;
  readonly title: string;
  readonly detail?: string;
  readonly skipped?: readonly Skipped[];
  /** A folder to choose in T3 Code. */
  readonly folder?: string;
  readonly action?: string;
  readonly dismissable?: boolean;
}

/** The banner for an update state, or null when there is nothing to tell. */
function bannerFor({ installed, built, mismatch, canUpdate, run }: UpdateState): Banner | null {
  switch (run.kind) {
    case "idle":
      if (!mismatch) return null;
      return {
        icon: "alert",
        tone: "amber",
        title:
          built === null
            ? `Yerba is not built for T3 Code ${installed}`
            : `T3 Code updated to ${installed} (yerba is ${built})`,
        ...(canUpdate
          ? { action: "Rebuild" }
          : {
              detail:
                "To rebuild from here, run node yerba.mjs build in the yerba folder once, or set YERBA_REPO to its path.",
            }),
      };
    case "running":
      return { icon: "spinner", tone: "blue", title: "Updating yerba", detail: run.step };
    case "done": {
      const count = run.features.length;
      const active = `${count} ${count === 1 ? "feature" : "features"} active`;
      return {
        icon: run.skipped.length > 0 ? "alert" : "check",
        tone: run.skipped.length > 0 ? "amber" : "green",
        title: `Yerba is built for T3 Code ${run.version}`,
        detail: run.skipped.length > 0 ? `${active}, ${run.skipped.length} left out:` : active,
        skipped: run.skipped,
        ...(run.needsReselect ? { folder: run.output } : {}),
        dismissable: true,
      };
    }
    case "failed":
      return {
        icon: "alert",
        tone: "red",
        title: "Could not update yerba",
        detail: run.message,
        action: "Retry",
        dismissable: true,
      };
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(className: string, onClick: () => void): HTMLButtonElement {
  const node = element("button", className);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function setText(node: HTMLElement, text = ""): void {
  if (node.textContent !== text) node.textContent = text;
  node.hidden = text.length === 0;
}

/** The header's button and the banner under it. Like the rows, its nodes are updated in place. */
export class UpdateView {
  readonly headerButton: HTMLButtonElement;
  readonly banner = element("div", "banner");
  private readonly iconSlot = element("span", "banner__icon");
  private readonly title = element("p", "banner__title");
  private readonly detail = element("p", "banner__detail");
  private readonly skipped = element("ul", "banner__skipped");
  private readonly folder = element("div", "banner__folder");
  private readonly path = element("code", "banner__path");
  private readonly copy: HTMLButtonElement;
  private readonly action: HTMLButtonElement;
  private readonly dismiss: HTMLButtonElement;
  private icon: NoticeIcon | null = null;
  private running = false;

  /** `focusFallback` gets the focus when the focused button goes away. */
  constructor(
    host: TrayHost,
    private readonly focusFallback: HTMLElement,
  ) {
    const start = (): void => {
      if (!this.running) host.update();
    };
    this.headerButton = button("header__update", start);
    this.headerButton.title = "Update yerba";
    this.headerButton.setAttribute("aria-label", "Update yerba");
    this.headerButton.append(updateIcon(16));

    this.copy = button("banner__button", () => void this.copyPath());
    this.action = button("banner__button", start);
    this.dismiss = button("banner__dismiss", () => host.dismissUpdate());
    this.dismiss.title = "Dismiss";
    this.dismiss.setAttribute("aria-label", "Dismiss");
    this.dismiss.append(closeIcon(14));

    const pathRow = element("div", "banner__path-row");
    pathRow.append(this.path, this.copy);
    this.folder.append(
      element(
        "p",
        "banner__detail",
        "If T3 Code is using its bundled frontend, choose View → Use Custom Frontend… and paste this folder:",
      ),
      pathRow,
    );

    const text = element("div", "banner__text");
    // Only the news is read aloud, not the buttons.
    const news = element("div", "banner__news");
    news.setAttribute("role", "status");
    news.append(this.title, this.detail, this.skipped);
    text.append(news, this.folder);
    this.banner.append(this.iconSlot, text, this.action, this.dismiss);

    this.headerButton.hidden = true;
    this.banner.hidden = true;
    host.subscribeUpdate((state) => this.update(state));
  }

  private update(state: UpdateState): void {
    const focused = document.activeElement;

    this.running = state.run.kind === "running";
    this.headerButton.hidden = !state.canUpdate && !this.running;
    // `disabled` would drop the focus, and with it Esc and the arrow keys.
    this.headerButton.setAttribute("aria-disabled", String(this.running));
    this.headerButton.firstElementChild?.classList.toggle("icon--spin", this.running);

    const banner = bannerFor(state);
    this.banner.hidden = banner === null;
    if (banner) this.draw(banner);

    if (focused instanceof HTMLElement && focused.closest("[hidden]")) {
      this.focusFallback.focus({ preventScroll: true });
    }
  }

  private draw(banner: Banner): void {
    if (this.icon !== banner.icon) {
      this.icon = banner.icon;
      this.iconSlot.replaceChildren(noticeIcon(banner.icon, 18));
    }
    this.iconSlot.className = `banner__icon tone-${banner.tone}`;
    this.banner.dataset.tone = banner.tone;
    setText(this.title, banner.title);
    setText(this.detail, banner.detail);

    const skipped = banner.skipped ?? [];
    this.skipped.hidden = skipped.length === 0;
    this.skipped.replaceChildren(
      ...skipped.map(({ name, reason }) => {
        const item = element("li", "");
        item.append(element("strong", "", name), `: ${reason}`);
        return item;
      }),
    );

    this.folder.hidden = banner.folder === undefined;
    if (this.path.textContent !== (banner.folder ?? "")) {
      this.path.textContent = banner.folder ?? "";
    }
    this.copy.textContent = "Copy";
    setText(this.action, banner.action);
    this.dismiss.hidden = banner.dismissable !== true;
  }

  private async copyPath(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.path.textContent ?? "");
      this.copy.textContent = "Copied";
    } catch {
      // Some Linux webviews have no clipboard. Leave the path selected for Ctrl+C.
      window.getSelection()?.selectAllChildren(this.path);
    }
  }
}
