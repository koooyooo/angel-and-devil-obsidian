/**
 * Settings preview for the character-art choice. Uses the same drawing as the modal,
 * so the two options can be compared before saving. DOM APIs only (design doc §5.3).
 */
import type { AvatarStyle } from "../settings-model";
import type { CharacterSpec } from "../types";
import { renderCharacterAvatar } from "./avatar";

export const AVATAR_STYLE_CHOICES: readonly AvatarStyle[] = ["symbol", "illustration-a"];

export interface AvatarPickerOptions {
  selected: AvatarStyle;
  lineup: readonly [CharacterSpec, CharacterSpec];
  labels: Record<AvatarStyle, string>;
  characterLabel: (spec: CharacterSpec) => string;
  onSelect: (style: AvatarStyle) => void;
}

/** Draws one choice button per art style, with the current lineup as a small preview. */
export function renderAvatarStylePicker(parent: HTMLElement, options: AvatarPickerOptions): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "aad-avatar-picker";
  panel.setAttribute("role", "radiogroup");

  for (const style of AVATAR_STYLE_CHOICES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "aad-avatar-option";
    button.dataset.style = style;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", style === options.selected ? "true" : "false");
    if (style === options.selected) button.classList.add("is-selected");

    const preview = document.createElement("div");
    preview.className = "aad-avatar-preview";
    for (const spec of options.lineup) {
      const card = document.createElement("div");
      card.className = `aad-char is-${spec.id}`;
      card.style.setProperty("--aad-char-frame-bg", spec.theme.frameBg);
      const frame = document.createElement("div");
      frame.className = "aad-char-frame";
      renderCharacterAvatar(frame, spec, options.characterLabel(spec), style);
      card.appendChild(frame);
      preview.appendChild(card);
    }

    const name = document.createElement("span");
    name.className = "aad-avatar-option-name";
    name.textContent = options.labels[style];

    button.append(preview, name);
    button.addEventListener("click", () => {
      if (button.classList.contains("is-selected")) return;
      for (const other of panel.querySelectorAll<HTMLButtonElement>(".aad-avatar-option")) {
        const on = other === button;
        other.classList.toggle("is-selected", on);
        other.setAttribute("aria-checked", on ? "true" : "false");
      }
      options.onSelect(style);
    });
    panel.appendChild(button);
  }

  parent.appendChild(panel);
  return panel;
}
