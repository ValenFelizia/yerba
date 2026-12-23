/* oxlint-disable t3code/no-untranslated-copy -- The copy is English only: T3 Code's catalogs do not cover it. */
import * as Schema from "effect/Schema";

import { LOCAL_SPACE_LOGOS } from "../localConfig";

export const SIDEBAR_SPACE_LOGOS_STORAGE_KEY = "t3.sidebar.spaces.logos.v1";

export const DEFAULT_SIDEBAR_SPACE_LOGOS: Readonly<Record<string, string>> = LOCAL_SPACE_LOGOS;

export const SidebarSpaceLogoRecordSchema = Schema.Union([
  Schema.Struct({
    id: Schema.String,
    kind: Schema.Literal("custom"),
    image: Schema.String,
  }),
  Schema.Struct({
    id: Schema.String,
    kind: Schema.Literal("removed"),
  }),
]);
export type SidebarSpaceLogoRecord = typeof SidebarSpaceLogoRecordSchema.Type;
export const SidebarSpaceLogoRecordsSchema = Schema.Array(SidebarSpaceLogoRecordSchema);

export const MAX_SPACE_LOGO_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_SPACE_LOGO_SOURCE_DIMENSION = 8192;
export const MAX_SPACE_LOGO_SOURCE_PIXELS = 40_000_000;
export const SPACE_LOGO_OUTPUT_SIZE = 128;
export const MAX_SPACE_LOGO_DATA_URL_LENGTH = 400_000;

const RASTER_LOGO_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/bmp",
  "image/avif",
]);

const SAFE_LOGO_DATA_URL = /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;

export function isSafeSidebarSpaceLogoDataUrl(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_SPACE_LOGO_DATA_URL_LENGTH &&
    SAFE_LOGO_DATA_URL.test(value)
  );
}

export interface ResolvedSidebarSpaceLogo {
  readonly src: string | null;
  readonly source: "custom" | "default" | "none";
  readonly defaultSrc: string | null;
  readonly hasStoredRecord: boolean;
  readonly isRemoved: boolean;
  readonly canRemove: boolean;
  readonly canRestore: boolean;
}

export function resolveSidebarSpaceLogo(input: {
  readonly spaceId: string;
  readonly records: readonly SidebarSpaceLogoRecord[];
  readonly defaultSrc?: string | undefined;
}): ResolvedSidebarSpaceLogo {
  const defaultSrc = input.defaultSrc ?? null;
  const record = input.records.find((candidate) => candidate.id === input.spaceId);
  const isRemoved = record?.kind === "removed";
  const customImage =
    record?.kind === "custom" && isSafeSidebarSpaceLogoDataUrl(record.image) ? record.image : null;
  if (customImage !== null) {
    return {
      src: customImage,
      source: "custom",
      defaultSrc,
      hasStoredRecord: true,
      isRemoved: false,
      canRemove: true,
      canRestore: true,
    };
  }
  if (isRemoved) {
    return {
      src: null,
      source: "none",
      defaultSrc,
      hasStoredRecord: true,
      isRemoved: true,
      canRemove: false,
      canRestore: true,
    };
  }
  if (defaultSrc !== null) {
    return {
      src: defaultSrc,
      source: "default",
      defaultSrc,
      hasStoredRecord: false,
      isRemoved: false,
      canRemove: true,
      canRestore: false,
    };
  }
  return {
    src: null,
    source: "none",
    defaultSrc: null,
    hasStoredRecord: false,
    isRemoved: false,
    canRemove: false,
    canRestore: false,
  };
}

function withoutRecord(
  records: readonly SidebarSpaceLogoRecord[],
  spaceId: string,
): SidebarSpaceLogoRecord[] {
  return records.filter((record) => record.id !== spaceId);
}

export function setSidebarSpaceCustomLogo(
  records: readonly SidebarSpaceLogoRecord[],
  spaceId: string,
  image: string,
): SidebarSpaceLogoRecord[] {
  return [...withoutRecord(records, spaceId), { id: spaceId, kind: "custom", image }];
}

export function removeSidebarSpaceLogo(
  records: readonly SidebarSpaceLogoRecord[],
  spaceId: string,
): SidebarSpaceLogoRecord[] {
  return [...withoutRecord(records, spaceId), { id: spaceId, kind: "removed" }];
}

export function restoreSidebarSpaceDefaultLogo(
  records: readonly SidebarSpaceLogoRecord[],
  spaceId: string,
): SidebarSpaceLogoRecord[] {
  return withoutRecord(records, spaceId);
}

export function validateSidebarSpaceLogoFile(input: {
  readonly name: string;
  readonly type: string;
  readonly size: number;
}): string | null {
  if (input.size <= 0) return "The file is empty.";
  if (input.size > MAX_SPACE_LOGO_FILE_BYTES) {
    return "The image is over the 8 MB limit.";
  }
  const type = input.type.toLowerCase();
  if (type === "image/svg+xml" || input.name.toLowerCase().endsWith(".svg")) {
    return "Use a raster image (PNG, JPG, WebP, GIF, BMP or AVIF).";
  }
  if (!type.startsWith("image/")) {
    return "The file is not an image.";
  }
  if (!RASTER_LOGO_MIME_TYPES.has(type)) {
    return "Use a raster image (PNG, JPG, WebP, GIF, BMP or AVIF).";
  }
  return null;
}

/**
 * Decodes a local raster image and re-encodes it as a bounded, centered PNG data URL.
 * SVG and other active formats never reach the canvas; dimensions and output size are capped.
 */
export async function normalizeSidebarSpaceLogoFile(file: File): Promise<string> {
  const validationError = validateSidebarSpaceLogoFile({
    name: file.name,
    type: file.type,
    size: file.size,
  });
  if (validationError !== null) throw new Error(validationError);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Could not read the image. Try another file.");
  }
  try {
    if (
      bitmap.width <= 0 ||
      bitmap.height <= 0 ||
      bitmap.width > MAX_SPACE_LOGO_SOURCE_DIMENSION ||
      bitmap.height > MAX_SPACE_LOGO_SOURCE_DIMENSION ||
      bitmap.width * bitmap.height > MAX_SPACE_LOGO_SOURCE_PIXELS
    ) {
      throw new Error("The image is too large. Use one up to 8192 px per side.");
    }
    const canvas = document.createElement("canvas");
    canvas.width = SPACE_LOGO_OUTPUT_SIZE;
    canvas.height = SPACE_LOGO_OUTPUT_SIZE;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("Could not prepare the image.");
    const scale = Math.min(
      SPACE_LOGO_OUTPUT_SIZE / bitmap.width,
      SPACE_LOGO_OUTPUT_SIZE / bitmap.height,
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    context.clearRect(0, 0, SPACE_LOGO_OUTPUT_SIZE, SPACE_LOGO_OUTPUT_SIZE);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      Math.round((SPACE_LOGO_OUTPUT_SIZE - width) / 2),
      Math.round((SPACE_LOGO_OUTPUT_SIZE - height) / 2),
      width,
      height,
    );
    const dataUrl = canvas.toDataURL("image/png");
    if (!dataUrl.startsWith("data:image/png;base64,") || !isSafeSidebarSpaceLogoDataUrl(dataUrl)) {
      throw new Error("The image is too heavy. Try a simpler one.");
    }
    return dataUrl;
  } finally {
    bitmap.close();
  }
}
