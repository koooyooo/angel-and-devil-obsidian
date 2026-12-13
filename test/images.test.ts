import { describe, expect, it } from "vitest";
import {
  MAX_NOTE_IMAGE_BYTES,
  MAX_NOTE_IMAGES,
  bytesToBase64,
  findImageTargets,
  loadNoteImages,
  mimeTypeForImage,
  stripImageEmbeds,
  userContentParts,
} from "../src/images";
import { FakeNoteStore } from "./fakes/notes";

describe("findImageTargets", () => {
  it("collects wiki and markdown image embeds in order", () => {
    const text = [
      "today",
      "![[Pasted image 1.png]]",
      "![scan](attachments/diary.jpg)",
      "![[notes/page.webp|300]]",
    ].join("\n");
    expect(findImageTargets(text)).toEqual(["Pasted image 1.png", "attachments/diary.jpg", "notes/page.webp"]);
  });

  it("skips remote URLs, note embeds, and non-image files", () => {
    const text = "![[other.md]] ![](https://example.com/a.png) ![[drawing.excalidraw]] ![[ok.heic]]";
    expect(findImageTargets(text)).toEqual(["ok.heic"]);
  });

  it("decodes markdown paths with escaped spaces", () => {
    expect(findImageTargets("![x](folder/my%20photo.jpeg)")).toEqual(["folder/my photo.jpeg"]);
  });
});

describe("stripImageEmbeds", () => {
  it("removes local image embeds and keeps surrounding text", () => {
    expect(stripImageEmbeds("hello ![[a.png]] world ![b](b.jpg)")).toBe("hello world");
  });
  it("leaves a photo-only note empty", () => {
    expect(stripImageEmbeds("![[Pasted image.png]]")).toBe("");
  });
  it("keeps remote image markdown", () => {
    expect(stripImageEmbeds("see ![](https://example.com/a.png)")).toContain("https://example.com/a.png");
  });
});

describe("mimeTypeForImage", () => {
  it("maps supported extensions", () => {
    expect(mimeTypeForImage("a.PNG")).toBe("image/png");
    expect(mimeTypeForImage("a.jpg")).toBe("image/jpeg");
    expect(mimeTypeForImage("a.jpeg")).toBe("image/jpeg");
    expect(mimeTypeForImage("a.webp")).toBe("image/webp");
    expect(mimeTypeForImage("a.heic")).toBe("image/heic");
  });
});

describe("bytesToBase64", () => {
  it("round-trips through atob", () => {
    const bytes = new Uint8Array([1, 2, 3, 250]);
    expect(Uint8Array.from(atob(bytesToBase64(bytes)), (c) => c.charCodeAt(0))).toEqual(bytes);
  });
});

describe("loadNoteImages", () => {
  it("reads vault images and skips missing ones", async () => {
    const notes = new FakeNoteStore();
    notes.add("daily/today.md", "see photo");
    notes.addBinary("Pasted image.png", new Uint8Array([9, 8, 7]));
    const loaded = await loadNoteImages(notes, "daily/today.md", "![[Pasted image.png]] ![[gone.png]]");
    expect(loaded.images).toHaveLength(1);
    expect(loaded.images[0]).toMatchObject({ mimeType: "image/png", name: "Pasted image.png", bytes: 3 });
    expect(loaded.skipped).toBe(1);
  });

  it("sends each file once and respects the count and size budget", async () => {
    const notes = new FakeNoteStore();
    for (let i = 1; i <= 5; i++) notes.addBinary(`p${i}.png`, new Uint8Array([i]));
    notes.addBinary("huge.png", new Uint8Array(MAX_NOTE_IMAGE_BYTES + 1));
    const text = ["![[huge.png]]", ...[1, 2, 3, 4, 5].map((i) => `![[p${i}.png]]`), "![[p1.png]]"].join("\n");
    const loaded = await loadNoteImages(notes, "n.md", text);
    expect(loaded.images.map((img) => img.name)).toEqual(["p1.png", "p2.png", "p3.png", "p4.png"]);
    expect(loaded.images).toHaveLength(MAX_NOTE_IMAGES);
    expect(loaded.skipped).toBeGreaterThanOrEqual(2);
  });
});

describe("userContentParts", () => {
  it("puts images before the text part", () => {
    const parts = userContentParts("hello", [{ mimeType: "image/png", data: "abc", bytes: 1, name: "a.png" }]);
    expect(parts[0]).toEqual({ inlineData: { mimeType: "image/png", data: "abc" } });
    expect(parts[1]).toEqual({ text: "hello" });
  });
  it("is text-only when there are no images", () => {
    expect(userContentParts("hello", undefined)).toEqual([{ text: "hello" }]);
  });
});
