import { describe, expect, it } from "vitest";
import { illustrationASrc } from "../src/characters/illustrations";

describe("illustrationASrc", () => {
  it("returns a bundled still for the angel and the devil", () => {
    expect(illustrationASrc("angel")).toMatch(/illustration-a\.jpg$/);
    expect(illustrationASrc("devil")).toMatch(/illustration-a\.jpg$/);
  });
  it("returns nothing for a character without Illustration A", () => {
    expect(illustrationASrc("sage")).toBeUndefined();
  });
});
