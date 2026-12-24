// Renders tray/icons/svg/*.svg to PNGs at 16, 24, 32 and 48 px and rebuilds
// tray/icons/preview.png. Rerunnable: `npm run render` (from tray/icons).
//
//   png/<state>-<size>.png   one file per state and size, transparent background
//   preview.png              contact sheet: real sizes on dark and light, plus 8x views
//
// State priority is decided by the host, not here: attention > done > working > idle,
// and closed whenever T3 Code is not running.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SVG_DIR = path.join(HERE, "svg");
const PNG_DIR = path.join(HERE, "png");
const PREVIEW = path.join(HERE, "preview.png");

const SIZES = [16, 24, 32, 48];

// Display order in the contact sheet: most urgent first, working frames together.
const STATES = [
  { id: "attention", note: "Amber dot. Needs you; wins over done, working and idle." },
  { id: "done", note: "Green dot. Finished and ready to read." },
  { id: "working-1", note: "Steam, frame 1 of 4. Wins over idle only." },
  { id: "working-2", note: "Steam, frame 2 of 4." },
  { id: "working-3", note: "Steam, frame 3 of 4." },
  { id: "working-4", note: "Steam, frame 4 of 4; loops back to frame 1." },
  { id: "idle", note: "Plain. Nothing needs you." },
  { id: "closed", note: "Dimmed. T3 Code is not running." },
];

function rasterize(svg, width) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { loadSystemFonts: true, defaultFontFamily: "sans-serif" },
    logLevel: "error",
  });
  return resvg.render();
}

async function renderIcons() {
  await mkdir(PNG_DIR, { recursive: true });
  const svgs = new Map();
  for (const state of STATES) {
    svgs.set(state.id, await readFile(path.join(SVG_DIR, `${state.id}.svg`), "utf8"));
  }

  let written = 0;
  let bytes = 0;
  for (const [id, svg] of svgs) {
    for (const size of SIZES) {
      const image = rasterize(svg, size);
      if (image.width !== size || image.height !== size) {
        throw new Error(`${id} at ${size}px came out ${image.width}x${image.height}`);
      }
      const png = image.asPng();
      await writeFile(path.join(PNG_DIR, `${id}-${size}.png`), png);
      written += 1;
      bytes += png.length;
    }
  }
  return { svgs, written, bytes };
}

function text(x, y, value, { size = 13, weight = 400, fill = "#f2f2f5", anchor = "start", spacing = 0 } = {}) {
  const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const spacingAttr = spacing === 0 ? "" : ` letter-spacing="${spacing}"`;
  return `<text x="${x}" y="${y}" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${spacingAttr}>${escaped}</text>`;
}

function image(x, y, width, pngBase64) {
  return `<image x="${x}" y="${y}" width="${width}" height="${width}" href="data:image/png;base64,${pngBase64}"/>`;
}

function realSizeBand(y0, theme, pngs) {
  const W = 1160;
  const X0 = 24;
  const BAND_W = W - 2 * X0;
  const H = 468;
  const c = theme.dark
    ? {
        band: "#1c1c21",
        edge: "rgba(255,255,255,0.09)",
        title: "#f2f2f5",
        muted: "#9c9ca8",
        line: "rgba(255,255,255,0.07)",
        head: "#b9b9c4",
      }
    : {
        band: "#f5f6f8",
        edge: "rgba(16,18,32,0.11)",
        title: "#17171e",
        muted: "#5e5e6b",
        line: "rgba(16,18,32,0.09)",
        head: "#55555f",
      };

  const out = [];
  out.push(`<rect x="${X0}" y="${y0}" width="${BAND_W}" height="${H}" rx="16" fill="${c.band}" stroke="${c.edge}"/>`);
  out.push(text(X0 + 28, y0 + 38, theme.title, { size: 17, weight: 600, fill: c.title }));
  out.push(text(X0 + BAND_W - 28, y0 + 37, theme.subtitle, { size: 12.5, fill: c.muted, anchor: "end" }));

  const colState = X0 + 28;
  const centers = [X0 + 262, X0 + 336, X0 + 424, X0 + 530];
  const colNote = X0 + 612;

  const headY = y0 + 68;
  out.push(text(colState, headY, "STATE", { size: 11, weight: 600, fill: c.head, spacing: 1.2 }));
  SIZES.forEach((size, i) => {
    out.push(text(centers[i], headY, `${size} PX`, { size: 11, weight: 600, fill: c.head, spacing: 1.2, anchor: "middle" }));
  });
  out.push(text(colNote, headY, "BEHAVIOR", { size: 11, weight: 600, fill: c.head, spacing: 1.2 }));
  out.push(`<line x1="${colState}" y1="${headY + 12}" x2="${X0 + BAND_W - 28}" y2="${headY + 12}" stroke="${c.line}"/>`);

  const rowsTop = headY + 12;
  const rowH = 46;
  STATES.forEach((state, row) => {
    const top = rowsTop + row * rowH;
    const mid = top + rowH / 2;
    if (row > 0) {
      out.push(`<line x1="${colState}" y1="${top}" x2="${X0 + BAND_W - 28}" y2="${top}" stroke="${c.line}"/>`);
    }
    out.push(text(colState, mid + 4.5, state.id, { size: 13.5, weight: 600, fill: c.title }));
    SIZES.forEach((size, i) => {
      const b64 = pngs.get(`${state.id}-${size}`);
      out.push(image(centers[i] - size / 2, mid - size / 2, size, b64));
    });
    out.push(text(colNote, mid + 4.5, state.note, { size: 12.5, fill: c.muted }));
  });

  return { svg: out.join("\n"), height: H };
}

function enlargeBlock(y0, svgs) {
  const W = 1160;
  const X0 = 24;
  const BAND_W = W - 2 * X0;
  const H = 672;
  const cell = 256; // 8 x 32 px
  const innerLeft = X0 + 28;
  const innerW = BAND_W - 56;
  const gap = (innerW - 4 * cell) / 3;
  const out = [];
  out.push(`<rect x="${X0}" y="${y0}" width="${BAND_W}" height="${H}" rx="16" fill="#151519" stroke="rgba(255,255,255,0.09)"/>`);
  out.push(text(X0 + 28, y0 + 38, "8× enlargement", { size: 17, weight: 600, fill: "#f2f2f5" }));
  out.push(text(X0 + BAND_W - 28, y0 + 37, "rendered from the SVG at 256 px (8 × the 32 px icon)", { size: 12.5, fill: "#9c9ca8", anchor: "end" }));

  const rowTop = [y0 + 64, y0 + 360];
  STATES.forEach((state, index) => {
    const col = index % 4;
    const row = Math.floor(index / 4);
    const x = innerLeft + col * (cell + gap);
    const top = rowTop[row];
    const b64 = rasterize(svgs.get(state.id), cell).asPng().toString("base64");
    out.push(image(x, top, cell, b64));
    out.push(text(x + cell / 2, top + cell + 22, state.id, { size: 13, weight: 600, fill: "#d6d6de", anchor: "middle" }));
  });
  return { svg: out.join("\n"), height: H };
}

async function renderPreview(svgs) {
  const pngs = new Map();
  for (const state of STATES) {
    for (const size of SIZES) {
      const png = await readFile(path.join(PNG_DIR, `${state.id}-${size}.png`));
      pngs.set(`${state.id}-${size}`, png.toString("base64"));
    }
  }

  const W = 1160;
  const PAD = 24;
  const GAP = 16;
  const dark = realSizeBand(PAD, { dark: true, title: "On a dark taskbar", subtitle: "real size: 16, 24, 32 and 48 px · transparent PNGs" }, pngs);
  const lightY = PAD + dark.height + GAP;
  const light = realSizeBand(lightY, { dark: false, title: "On a light taskbar", subtitle: "same files, no outline or halo added" }, pngs);
  const bigY = lightY + light.height + GAP;
  const big = enlargeBlock(bigY, svgs);
  const H = bigY + big.height + PAD;

  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <rect x="0" y="0" width="${W}" height="${H}" fill="#0e0e11"/>
${dark.svg}
${light.svg}
${big.svg}
</svg>
`;
  const png = new Resvg(sheet, {
    fitTo: { mode: "width", value: W },
    font: { loadSystemFonts: true, defaultFontFamily: "sans-serif" },
    logLevel: "error",
  })
    .render()
    .asPng();
  await writeFile(PREVIEW, png);
  return { W, H, bytes: png.length };
}

const { svgs, written, bytes } = await renderIcons();
const preview = await renderPreview(svgs);
console.log(
  `rendered ${written} PNGs (${SIZES.join(", ")} px, ${(bytes / 1024).toFixed(1)} KiB total) into ${path.relative(HERE, PNG_DIR)}`,
);
console.log(`wrote preview.png (${preview.W}x${preview.H}, ${(preview.bytes / 1024).toFixed(1)} KiB)`);
