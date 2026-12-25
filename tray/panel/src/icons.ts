import type { NoticeIcon } from "./format";
import type { Status } from "./host";

const SVG_NS = "http://www.w3.org/2000/svg";

type Shape = readonly [tag: string, attrs: Record<string, string | number>];

/** Builds one inline SVG from static shape descriptions. Nothing here comes from host data. */
function buildIcon(size: number, shapes: readonly Shape[], className = "icon"): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  const attrs: Record<string, string | number> = {
    class: className,
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.8,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  };
  for (const [name, value] of Object.entries(attrs)) svg.setAttribute(name, String(value));
  for (const [tag, shapeAttrs] of shapes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(shapeAttrs)) node.setAttribute(name, String(value));
    svg.append(node);
  }
  return svg;
}

const circle = (r: number): Shape => ["circle", { cx: 12, cy: 12, r }];

const STATUS_SHAPES: Record<Status, readonly Shape[]> = {
  // Shield with a check: waiting for the user to approve something.
  approval: [
    ["path", { d: "M12 3.3 19 6v5.1c0 4.2-3 8.1-7 9.6-4-1.5-7-5.4-7-9.6V6l7-2.7Z" }],
    ["path", { d: "m9.1 11.7 2.1 2.1 3.8-4.2" }],
  ],
  // Question mark in a circle: T3 Code asked the user something.
  input: [
    circle(8.8),
    ["path", { d: "M9.7 9.7a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.1.9-1.1 1.7" }],
    ["path", { d: "M12 16.6h.01" }],
  ],
  // Exclamation in a circle: the user has to do something.
  action: [circle(8.8), ["path", { d: "M12 7.6v5.2" }], ["path", { d: "M12 16.3h.01" }]],
  // Speech bubble: someone asked for a review or a reply.
  request: [
    [
      "path",
      {
        d: "M20 14.2a2.4 2.4 0 0 1-2.4 2.4h-6.5l-4.3 3.2v-3.2h-.5A2.4 2.4 0 0 1 4 14.2V6.4A2.4 2.4 0 0 1 6.4 4h11.2A2.4 2.4 0 0 1 20 6.4v7.8Z",
      },
    ],
    ["path", { d: "M8.6 10.3h.01" }],
    ["path", { d: "M12 10.3h.01" }],
    ["path", { d: "M15.4 10.3h.01" }],
  ],
  // Cross in a circle: the thread failed.
  failed: [circle(8.8), ["path", { d: "m9.2 9.2 5.6 5.6" }], ["path", { d: "m14.8 9.2-5.6 5.6" }]],
  // Hourglass: a usage limit was reached.
  limited: [
    ["path", { d: "M6.5 4h11" }],
    ["path", { d: "M6.5 20h11" }],
    ["path", { d: "M8 4v2.3c0 2.6 1.7 4.2 4 5.7 2.3-1.5 4-3.1 4-5.7V4" }],
    ["path", { d: "M8 20v-2.3c0-2.6 1.7-4.2 4-5.7 2.3 1.5 4 3.1 4 5.7V20" }],
  ],
  // Bell: a thread finished or woke up and is ready to read.
  woke: [
    ["path", { d: "M6.3 16.2V11a5.7 5.7 0 0 1 11.4 0v5.2l1.4 1.9H4.9l1.4-1.9Z" }],
    ["path", { d: "M10 20.2a2 2 0 0 0 4 0" }],
  ],
  // Check in a circle: finished, nothing to do.
  done: [circle(8.8), ["path", { d: "m8.2 12.3 2.7 2.7 4.9-5.5" }]],
  // Dashed ring, spun by CSS: T3 Code is working on it.
  working: [
    ["circle", { cx: 12, cy: 12, r: 8.4, "stroke-dasharray": "10.2 3" }],
  ],
  // Clock: waiting its turn.
  waiting: [circle(8.8), ["path", { d: "M12 7.3V12l3.1 2" }]],
};

export function statusIcon(status: Status, size = 18): SVGSVGElement {
  const spinning = status === "working";
  return buildIcon(size, STATUS_SHAPES[status], spinning ? "icon icon--spin" : "icon");
}

const NOTICE_SHAPES: Record<NoticeIcon, readonly Shape[]> = {
  // Power: T3 Code is not running.
  power: [
    ["path", { d: "M12 3.4v8.3" }],
    ["path", { d: "M7.3 6.5a7.6 7.6 0 1 0 9.4 0" }],
  ],
  // Same dashed ring as "working", spun by CSS.
  spinner: [["circle", { cx: 12, cy: 12, r: 8.4, "stroke-dasharray": "10.2 3" }]],
  // Triangle with an exclamation mark: something needs fixing.
  alert: [
    ["path", { d: "M12 4.3 21 19.8H3L12 4.3Z" }],
    ["path", { d: "M12 10.2v4.2" }],
    ["path", { d: "M12 17h.01" }],
  ],
  // Check in a circle: yerba was updated.
  check: [circle(8.8), ["path", { d: "m8.2 12.3 2.7 2.7 4.9-5.5" }]],
  // Cup with steam: all quiet, put the kettle on.
  cup: [
    ["path", { d: "M5 10.4h11v4.1a4.6 4.6 0 0 1-4.6 4.6h-1.8A4.6 4.6 0 0 1 5 14.5v-4.1Z" }],
    ["path", { d: "M16 11.8h1.5a2.3 2.3 0 0 1 0 4.6H16" }],
    ["path", { d: "M8.4 7.2c-.9-1 .9-1.9 0-3.2" }],
    ["path", { d: "M12 7.2c-.9-1 .9-1.9 0-3.2" }],
  ],
};

export function noticeIcon(icon: NoticeIcon, size = 24): SVGSVGElement {
  return buildIcon(size, NOTICE_SHAPES[icon], icon === "spinner" ? "icon icon--spin" : "icon");
}

/** Two arrows in a circle, spun by CSS while an update runs. */
export function updateIcon(size = 16): SVGSVGElement {
  return buildIcon(size, [
    ["path", { d: "M4.4 10.6a7.8 7.8 0 0 1 13.3-4.1L20 8.8" }],
    ["path", { d: "M20 4.2v4.6h-4.6" }],
    ["path", { d: "M19.6 13.4a7.8 7.8 0 0 1-13.3 4.1L4 15.2" }],
    ["path", { d: "M4 19.8v-4.6h4.6" }],
  ]);
}

export function closeIcon(size = 14): SVGSVGElement {
  return buildIcon(size, [
    ["path", { d: "m6 6 12 12" }],
    ["path", { d: "M18 6 6 18" }],
  ]);
}

const ARROW_SHAPES: readonly Shape[] = [
  ["path", { d: "M7 17 17 7" }],
  ["path", { d: "M8.6 7H17v8.4" }],
];

export function arrowIcon(size = 16): SVGSVGElement {
  return buildIcon(size, ARROW_SHAPES);
}
