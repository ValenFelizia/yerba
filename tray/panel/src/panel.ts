import { SECTIONS, STATUS_META, noticeFor, rowSide, type Notice, type Tone } from "./format";
import type { PanelState, Row, Section, Status, TrayHost } from "./host";
import { arrowIcon, noticeIcon, statusIcon } from "./icons";
import { UpdateView } from "./update";

const TIME_REFRESH_MS = 30_000;

interface RowView {
  readonly button: HTMLButtonElement;
  readonly iconSlot: HTMLSpanElement;
  readonly title: HTMLSpanElement;
  readonly project: HTMLSpanElement;
  readonly side: HTMLSpanElement;
  row: Row;
  iconStatus: Status | null;
  iconTone: Tone | null;
}

interface SectionView {
  readonly root: HTMLElement;
  readonly list: HTMLDivElement;
}

interface FocusSnapshot {
  readonly key: string;
  readonly index: number;
}

/** A thread id is only unique inside its environment. */
function rowKey(row: Row): string {
  return `${row.environmentId}\u001f${row.id}`;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className.length > 0) node.className = className;
  return node;
}

/**
 * Draws the Thread Status panel. All text goes in through textContent, and
 * rows are keyed DOM nodes updated in place, so a state update never steals
 * focus or moves the scroll position.
 */
export class Panel {
  private readonly host: TrayHost;
  private readonly body: HTMLDivElement;
  private readonly notice: HTMLDivElement;
  private readonly noticeIconSlot: HTMLSpanElement;
  private readonly noticeText: HTMLParagraphElement;
  private readonly sectionsRoot: HTMLDivElement;
  private readonly sections = new Map<Section, SectionView>();
  private readonly rows = new Map<string, RowView>();
  private readonly footerButton: HTMLButtonElement;
  private noticeIconName: Notice["icon"] | null = null;
  private showingRows = false;

  constructor(root: HTMLElement, host: TrayHost) {
    this.host = host;

    const panel = element("section", "panel");
    panel.id = "panel";
    panel.setAttribute("aria-label", "Thread Status");

    const header = element("header", "header");
    const heading = element("h1", "header__title");
    heading.textContent = "Thread Status";
    this.body = element("div", "body");
    this.body.tabIndex = -1;

    const update = new UpdateView(host, this.body);
    header.append(heading, update.headerButton);

    this.notice = element("div", "notice");
    this.notice.hidden = true;
    this.noticeIconSlot = element("span", "notice__icon");
    this.noticeText = element("p", "notice__text");
    this.notice.append(this.noticeIconSlot, this.noticeText);

    this.sectionsRoot = element("div", "sections");
    for (const section of SECTIONS) {
      const sectionRoot = element("section", "section");
      sectionRoot.dataset.section = section.key;
      const title = element("h2", "section__title");
      title.textContent = section.title;
      const list = element("div", "section__rows");
      sectionRoot.append(title, list);
      this.sectionsRoot.append(sectionRoot);
      this.sections.set(section.key, { root: sectionRoot, list });
    }
    this.body.append(this.notice, this.sectionsRoot);

    const footer = element("footer", "footer");
    this.footerButton = element("button", "footer__button");
    this.footerButton.type = "button";
    const footerLabel = element("span", "footer__label");
    footerLabel.textContent = "Open T3 Code";
    const footerArrow = element("span", "footer__arrow");
    footerArrow.append(arrowIcon(16));
    this.footerButton.append(footerLabel, footerArrow);
    footer.append(this.footerButton);

    panel.append(header, update.banner, this.body, footer);
    root.replaceChildren(panel);

    this.footerButton.addEventListener("click", () => this.host.openApp());
    window.addEventListener("keydown", this.onKeyDown);

    // The page outlives the hidden window, so each opening has to start clean.
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("focus", this.onFocus);
    if (!document.hasFocus()) this.onBlur();

    // Show "connecting" only until the host pushes its first state.
    this.update({ kind: "connecting" });
    this.host.subscribe((state) => this.update(state));
    window.setInterval(() => this.refreshTimes(), TIME_REFRESH_MS);
  }

  /** Draws a state from the host. Safe to call for every update. */
  update(next: PanelState): void {
    const focused = this.captureFocus();

    this.reconcileRows(next.kind === "live" ? next.rows : []);

    const notice = noticeFor(next);
    if (notice) {
      this.showNotice(notice);
      this.sectionsRoot.hidden = true;
    } else {
      this.notice.hidden = true;
      this.sectionsRoot.hidden = false;
    }

    // Leaving the row list: start the next one from the top. Staying in it:
    // leave scrollTop alone so the reader keeps their place.
    const showingRows = notice === null;
    if (!showingRows && this.showingRows) this.body.scrollTop = 0;
    this.showingRows = showingRows;

    this.restoreFocus(focused);
  }

  private readonly onBlur = (): void => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.body.scrollTop = 0;
    // Hiding a Tauri window does not stop its animations.
    document.documentElement.dataset.inactive = "";
  };

  private readonly onFocus = (): void => {
    delete document.documentElement.dataset.inactive;
    this.refreshTimes();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    if (event.key === "Escape") {
      event.preventDefault();
      this.host.hide();
      return;
    }

    const key = event.key;
    if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;

    const items = this.focusRing();
    if (items.length === 0) return;
    const current = items.findIndex((item) => item === document.activeElement);

    let target: number;
    if (key === "Home") target = 0;
    else if (key === "End") target = items.length - 1;
    else if (current === -1) target = key === "ArrowDown" ? 0 : items.length - 1;
    else {
      const step = key === "ArrowDown" ? 1 : -1;
      target = Math.min(items.length - 1, Math.max(0, current + step));
    }

    event.preventDefault();
    items[target]?.focus();
  };

  /** Rows in display order, then the footer button. */
  private focusRing(): HTMLElement[] {
    const items = this.rowButtons();
    items.push(this.footerButton);
    return items;
  }

  private rowButtons(): HTMLButtonElement[] {
    return Array.from(this.sectionsRoot.querySelectorAll<HTMLButtonElement>("button.row"));
  }

  private captureFocus(): FocusSnapshot | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLButtonElement) || !active.classList.contains("row")) return null;
    const key = active.dataset.key;
    if (key === undefined) return null;
    return { key, index: this.rowButtons().indexOf(active) };
  }

  private restoreFocus(focused: FocusSnapshot | null): void {
    if (focused === null) return;

    const view = this.rows.get(focused.key);
    if (view) {
      // Moving a focused node (reordering) drops focus; put it back.
      if (document.activeElement !== view.button) view.button.focus({ preventScroll: true });
      return;
    }

    // The focused row is gone: land on the nearest row that is still there.
    const buttons = this.rowButtons();
    const fallback = buttons[Math.min(focused.index, buttons.length - 1)];
    (fallback ?? this.body).focus({ preventScroll: true });
  }

  private reconcileRows(rows: readonly Row[]): void {
    const wanted = new Set<string>();

    for (const section of SECTIONS) {
      const sectionView = this.sections.get(section.key);
      if (!sectionView) continue;
      const sectionRows = rows.filter((row) => row.section === section.key);
      sectionView.root.hidden = sectionRows.length === 0;

      // Rows that leave go first, so the ones that stay are not moved: moving a
      // row drops a click in progress and restarts its spinner.
      const staying = new Set(sectionRows.map(rowKey));
      for (const child of [...sectionView.list.children]) {
        if (!staying.has((child as HTMLElement).dataset.key ?? "")) child.remove();
      }

      sectionRows.forEach((row, index) => {
        const key = rowKey(row);
        wanted.add(key);

        let view = this.rows.get(key);
        if (!view) {
          view = this.createRowView(key, row);
          this.rows.set(key, view);
        }
        this.updateRowView(view, row);

        const at = sectionView.list.children[index] ?? null;
        if (at !== view.button) sectionView.list.insertBefore(view.button, at);
      });
    }

    for (const [key, view] of this.rows) {
      if (wanted.has(key)) continue;
      view.button.remove();
      this.rows.delete(key);
    }

    this.markFirstVisibleSection();
  }

  /** The first visible section has no top divider. */
  private markFirstVisibleSection(): void {
    let first = true;
    for (const section of SECTIONS) {
      const view = this.sections.get(section.key);
      if (!view || view.root.hidden) continue;
      if (first) {
        view.root.dataset.first = "";
        first = false;
      } else {
        delete view.root.dataset.first;
      }
    }
  }

  private createRowView(key: string, row: Row): RowView {
    const button = element("button", "row");
    button.type = "button";
    button.dataset.key = key;

    const iconSlot = element("span", "row__icon");
    const text = element("span", "row__text");
    const title = element("span", "row__title");
    const project = element("span", "row__project");
    text.append(title, project);
    const side = element("span", "row__side");
    button.append(iconSlot, text, side);

    const view: RowView = {
      button,
      iconSlot,
      title,
      project,
      side,
      row,
      iconStatus: null,
      iconTone: null,
    };
    button.addEventListener("click", () => this.host.openThread(view.row));
    return view;
  }

  private updateRowView(view: RowView, row: Row): void {
    view.row = row;

    if (view.iconStatus !== row.status) {
      view.iconStatus = row.status;
      view.iconSlot.replaceChildren(statusIcon(row.status, 18));
    }
    const tone = STATUS_META[row.status].tone;
    if (view.iconTone !== tone) {
      view.iconTone = tone;
      view.iconSlot.className = `row__icon tone-${tone}`;
    }

    const title = row.title.length > 0 ? row.title : "Untitled thread";
    if (view.title.textContent !== title) view.title.textContent = title;
    if (view.button.title !== title) view.button.title = title;

    if (view.project.textContent !== row.project) view.project.textContent = row.project;
    if (view.project.title !== row.project) view.project.title = row.project;
    view.project.hidden = row.project.length === 0;

    this.updateSide(view);
  }

  private updateSide(view: RowView): void {
    const side = rowSide(view.row, Date.now());
    if (view.side.textContent !== side.text) view.side.textContent = side.text;
    view.side.hidden = side.text.length === 0;

    // Without the word on the right, only the icon tells a waiting thread from a working one.
    const label = STATUS_META[view.row.status].label;
    if (side.text === label) {
      view.iconSlot.removeAttribute("role");
      view.iconSlot.removeAttribute("aria-label");
    } else {
      view.iconSlot.setAttribute("role", "img");
      view.iconSlot.setAttribute("aria-label", label);
    }

    const className = side.tone === null ? "row__side" : `row__side tone-${side.tone}`;
    if (view.side.className !== className) view.side.className = className;

    if (side.tooltip !== null) {
      if (view.side.title !== side.tooltip) view.side.title = side.tooltip;
    } else if (view.side.hasAttribute("title")) {
      view.side.removeAttribute("title");
    }
  }

  private showNotice(notice: Notice): void {
    if (this.noticeIconName !== notice.icon) {
      this.noticeIconName = notice.icon;
      this.noticeIconSlot.replaceChildren(noticeIcon(notice.icon, 24));
    }
    this.notice.dataset.tone = notice.tone;
    if (this.noticeText.textContent !== notice.text) this.noticeText.textContent = notice.text;
    this.notice.hidden = false;
  }

  /** Keeps "3m ago" honest while the panel stays open. */
  private refreshTimes(): void {
    for (const view of this.rows.values()) this.updateSide(view);
  }
}
