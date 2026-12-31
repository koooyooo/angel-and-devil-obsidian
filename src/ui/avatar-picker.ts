/**
 * Settings preview for the character-art choice. Uses the same drawing as the modal,
 * so the two options can be compared before saving.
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
  // Declarative settings reuse the row and only clear the control slot. Drop a
  // picker left on the setting row so a redraw cannot stack a second copy.
  for (const existing of Array.from(parent.children)) {
    if (existing.classList.contains("aad-avatar-picker")) existing.remove();
  }

  const panel = parent.createDiv({ cls: "aad-avatar-picker", attr: { role: "radiogroup" } });
  const buttons: HTMLButtonElement[] = [];

  for (const style of AVATAR_STYLE_CHOICES) {
    const selected = style === options.selected;
    const button = panel.createEl("button", {
      cls: selected ? "aad-avatar-option is-selected" : "aad-avatar-option",
      attr: { type: "button", role: "radio", "aria-checked": selected ? "true" : "false" },
    });
    button.dataset.style = style;
    buttons.push(button);

    const preview = button.createDiv({ cls: "aad-avatar-preview" });
    for (const spec of options.lineup) {
      const card = preview.createDiv({ cls: `aad-char is-${spec.id}` });
      card.style.setProperty("--aad-char-frame-bg", spec.theme.frameBg);
      const frame = card.createDiv({ cls: "aad-char-frame" });
      renderCharacterAvatar(frame, spec, options.characterLabel(spec), style);
    }

    button.createSpan({ cls: "aad-avatar-option-name", text: options.labels[style] });
    button.addEventListener("click", () => {
      if (button.classList.contains("is-selected")) return;
      for (const other of buttons) {
        const on = other === button;
        other.classList.toggle("is-selected", on);
        other.setAttribute("aria-checked", on ? "true" : "false");
      }
      options.onSelect(style);
    });
  }

  return panel;
}
