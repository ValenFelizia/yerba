import * as Schema from "effect/Schema";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  DEFAULT_SIDEBAR_SPACE_LOGOS,
  MAX_SPACE_LOGO_FILE_BYTES,
  SIDEBAR_SPACE_LOGOS_STORAGE_KEY,
  SidebarSpaceLogoRecordsSchema,
  isSafeSidebarSpaceLogoDataUrl,
  normalizeSidebarSpaceLogoFile,
  removeSidebarSpaceLogo,
  resolveSidebarSpaceLogo,
  restoreSidebarSpaceDefaultLogo,
  setSidebarSpaceCustomLogo,
  validateSidebarSpaceLogoFile,
} from "./sidebarSpaceLogos";

const CUSTOM_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";

vi.mock("../localConfig", () => ({
  LOCAL_SPACES: [
    { id: "builtin:channel", name: "Channel", projectNames: ["Channel Site"] },
    { id: "builtin:studio", name: "STUDIO", projectNames: ["studio-shorts"] },
  ],
  LOCAL_SPACE_LOGOS: {
    "builtin:channel": "data:image/svg+xml,<svg/>",
    "builtin:studio": "data:image/svg+xml,<svg></svg>",
  },
}));

describe("sidebar space logos", () => {
  it("bundles default logos for built-in spaces under a separate local storage key", () => {
    expect(SIDEBAR_SPACE_LOGOS_STORAGE_KEY).toBe("t3.sidebar.spaces.logos.v1");
    expect(DEFAULT_SIDEBAR_SPACE_LOGOS["builtin:channel"]).toBeTruthy();
    expect(DEFAULT_SIDEBAR_SPACE_LOGOS["builtin:studio"]).toBeTruthy();
    expect(
      resolveSidebarSpaceLogo({
        spaceId: "builtin:studio",
        records: [],
        defaultSrc: DEFAULT_SIDEBAR_SPACE_LOGOS["builtin:studio"],
      }),
    ).toMatchObject({
      source: "default",
      src: DEFAULT_SIDEBAR_SPACE_LOGOS["builtin:studio"],
      canRemove: true,
      canRestore: false,
    });
  });

  it("replaces, removes, and restores logos for built-in and saved spaces without build dependence", () => {
    const defaultSrc = DEFAULT_SIDEBAR_SPACE_LOGOS["builtin:studio"];
    const withCustom = setSidebarSpaceCustomLogo([], "builtin:studio", CUSTOM_IMAGE);
    expect(
      resolveSidebarSpaceLogo({
        spaceId: "builtin:studio",
        records: withCustom,
        defaultSrc,
      }),
    ).toMatchObject({
      source: "custom",
      src: CUSTOM_IMAGE,
      canRemove: true,
      canRestore: true,
    });

    const replaced = setSidebarSpaceCustomLogo(withCustom, "builtin:studio", CUSTOM_IMAGE);
    expect(replaced).toHaveLength(1);

    const removed = removeSidebarSpaceLogo(withCustom, "builtin:studio");
    expect(
      resolveSidebarSpaceLogo({
        spaceId: "builtin:studio",
        records: removed,
        defaultSrc,
      }),
    ).toMatchObject({
      source: "none",
      src: null,
      canRemove: false,
      canRestore: true,
    });

    const restored = restoreSidebarSpaceDefaultLogo(removed, "builtin:studio");
    expect(restored).toEqual([]);
    expect(
      resolveSidebarSpaceLogo({
        spaceId: "builtin:studio",
        records: restored,
        defaultSrc,
      }).src,
    ).toBe(defaultSrc);

    const savedWithCustom = setSidebarSpaceCustomLogo([], "saved-1", CUSTOM_IMAGE);
    const savedRemoved = removeSidebarSpaceLogo(savedWithCustom, "saved-1");
    expect(
      resolveSidebarSpaceLogo({
        spaceId: "saved-1",
        records: savedRemoved,
      }),
    ).toMatchObject({ source: "none", src: null, canRestore: true });
  });

  it("ignores malformed stored data URLs and round-trips valid records through the schema", () => {
    const invalid = [
      { id: "builtin:studio", kind: "custom" as const, image: "javascript:alert(1)" },
    ];
    expect(isSafeSidebarSpaceLogoDataUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeSidebarSpaceLogoDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(
      resolveSidebarSpaceLogo({
        spaceId: "builtin:studio",
        records: invalid,
        defaultSrc: DEFAULT_SIDEBAR_SPACE_LOGOS["builtin:studio"],
      }).source,
    ).toBe("default");

    const records = [
      { id: "builtin:studio", kind: "custom" as const, image: CUSTOM_IMAGE },
      { id: "builtin:channel", kind: "removed" as const },
    ];
    const codec = Schema.fromJsonString(SidebarSpaceLogoRecordsSchema);
    expect(Schema.decodeSync(codec)(Schema.encodeSync(codec)(records))).toEqual(records);
  });

  it("rejects unsafe, oversized, and non-raster files before decoding", async () => {
    expect(
      validateSidebarSpaceLogoFile({ name: "logo.svg", type: "image/svg+xml", size: 100 }),
    ).toContain("raster");
    expect(validateSidebarSpaceLogoFile({ name: "notes.txt", type: "text/plain", size: 100 })).toBe(
      "El archivo no es una imagen.",
    );
    expect(
      validateSidebarSpaceLogoFile({
        name: "huge.png",
        type: "image/png",
        size: MAX_SPACE_LOGO_FILE_BYTES + 1,
      }),
    ).toContain("8 MB");
    expect(validateSidebarSpaceLogoFile({ name: "empty.png", type: "image/png", size: 0 })).toBe(
      "El archivo está vacío.",
    );
    expect(
      validateSidebarSpaceLogoFile({ name: "logo.png", type: "image/png", size: 100 }),
    ).toBeNull();
    await expect(
      normalizeSidebarSpaceLogoFile(new File(["not an image"], "fake.png", { type: "image/png" })),
    ).rejects.toThrow("No se pudo leer la imagen");
  });
});
