/**
 * Illustration A stills, bundled into main.js as data URLs (design: doc/feature/avatar-style/design.md).
 * A character without an entry keeps its symbol even when the setting asks for the illustration.
 */
import angelIllustrationA from "./angel/illustration-a.jpg";
import devilIllustrationA from "./devil/illustration-a.jpg";

const ILLUSTRATION_A: Record<string, string> = {
  angel: angelIllustrationA,
  devil: devilIllustrationA,
};

export function illustrationASrc(id: string): string | undefined {
  return ILLUSTRATION_A[id];
}
