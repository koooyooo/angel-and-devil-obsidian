/**
 * Note images for the banter (doc/feature/images/design.md).
 * Pure helpers plus a loader over NoteStore, so they can be tested without Obsidian.
 */
import type { NoteStore } from "./ports";

export const MAX_NOTE_IMAGES = 4;
export const MAX_NOTE_IMAGE_BYTES = 15 * 1024 * 1024;

const IMAGE_EXT = /\.(png|jpe?g|webp|heic|heif)$/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WIKI_EMBED = /!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
const MD_EMBED = /!\[[^\]]*\]\(\s*<?([^\s)>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

/** One vault image ready to send as Gemini `inlineData`. `data` is Base64. */
export interface NoteImage {
  mimeType: string;
  data: string;
  bytes: number;
  name: string;
}

export interface LoadedNoteImages {
  images: NoteImage[];
  /** Image embeds that were found but not sent (missing, unreadable, or over the budget). */
  skipped: number;
}

export function isImagePath(path: string): boolean {
  return IMAGE_EXT.test(path.split("?")[0] ?? "");
}

export function mimeTypeForImage(path: string): string | undefined {
  const ext = (path.split("?")[0] ?? "").split(".").pop()?.toLowerCase();
  return ext ? MIME_BY_EXT[ext] : undefined;
}

function decodeTarget(raw: string): string {
  const trimmed = raw.trim();
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

function isLocalImageTarget(target: string): boolean {
  return target.length > 0 && !SCHEME.test(target) && isImagePath(target);
}

/** Vault image targets in the order they appear. Duplicates are kept; the loader sends each file once. */
export function findImageTargets(text: string): string[] {
  const hits: { index: number; target: string }[] = [];
  for (const m of text.matchAll(WIKI_EMBED)) {
    const target = (m[1] ?? "").trim();
    if (isLocalImageTarget(target)) hits.push({ index: m.index ?? 0, target });
  }
  for (const m of text.matchAll(MD_EMBED)) {
    const target = decodeTarget(m[1] ?? "");
    if (isLocalImageTarget(target)) hits.push({ index: m.index ?? 0, target });
  }
  hits.sort((a, b) => a.index - b.index);
  return hits.map((h) => h.target);
}

/** Removes local image embeds so a photo-only note can be measured as text. */
export function stripImageEmbeds(text: string): string {
  return text
    .replace(WIKI_EMBED, (full, path: string) => (isLocalImageTarget((path ?? "").trim()) ? " " : full))
    .replace(MD_EMBED, (full, path: string) => (isLocalImageTarget(decodeTarget(path ?? "")) ? " " : full))
    .replace(/\s+/g, " ")
    .trim();
}

/** Base64 without Node Buffer, for desktop and mobile. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Resolves image embeds in `text` against the vault and reads the files that fit the budget.
 * Missing or oversized files are skipped, never thrown: the banter still runs on the note text.
 */
export async function loadNoteImages(
  notes: Pick<NoteStore, "resolveLink" | "readBinary">,
  fromPath: string,
  text: string,
): Promise<LoadedNoteImages> {
  const targets = findImageTargets(text);
  const images: NoteImage[] = [];
  const seen = new Set<string>();
  let used = 0;
  let skipped = 0;

  for (const target of targets) {
    const file = notes.resolveLink(target, fromPath);
    if (!file) {
      skipped++;
      continue;
    }
    if (seen.has(file.path)) continue;
    seen.add(file.path);

    const mimeType = mimeTypeForImage(file.path);
    if (!mimeType) {
      skipped++;
      continue;
    }
    if (images.length >= MAX_NOTE_IMAGES) {
      skipped++;
      continue;
    }

    let bytes: Uint8Array;
    try {
      bytes = await notes.readBinary(file);
    } catch {
      skipped++;
      continue;
    }
    if (bytes.byteLength === 0 || used + bytes.byteLength > MAX_NOTE_IMAGE_BYTES) {
      skipped++;
      continue;
    }
    used += bytes.byteLength;
    images.push({ mimeType, data: bytesToBase64(bytes), bytes: bytes.byteLength, name: file.path });
  }

  return { images, skipped };
}

/** Gemini user-message parts: images first, then the text prompt (Gemini image-understanding guidance). */
export function userContentParts(
  text: string,
  images: readonly NoteImage[] | undefined,
): Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> {
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  for (const image of images ?? []) {
    parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
  }
  parts.push({ text });
  return parts;
}
