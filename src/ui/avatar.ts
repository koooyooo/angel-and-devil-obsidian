/**
 * Draws either the character's symbol or Illustration A into the card frame.
 * Both use `.aad-symbol`, so the hop, thinking tilt, and loudness lift stay the same.
 */
import { illustrationASrc } from "../characters/illustrations";
import type { AvatarStyle } from "../settings-model";
import type { CharacterSpec } from "../types";

export function renderCharacterAvatar(
  parent: HTMLElement,
  spec: CharacterSpec,
  label: string,
  style: AvatarStyle,
): void {
  const src = style === "illustration-a" ? illustrationASrc(spec.id) : undefined;
  if (!src) {
    spec.renderAvatar(parent, label);
    return;
  }
  parent.classList.add("is-illustration");
  // The layer is larger than the clipping frame, so hop / tilt / loudness never uncover an edge.
  const layer = document.createElement("div");
  layer.className = "aad-symbol aad-illustration-layer";
  const img = document.createElement("img");
  img.className = "aad-illustration";
  img.src = src;
  img.alt = label;
  layer.appendChild(img);
  parent.appendChild(layer);
}
