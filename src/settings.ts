import { App, Notice, Platform, PluginSettingTab, Setting, requireApiVersion, type SettingDefinitionItem } from "obsidian";
import { charName, resolveLineup } from "./characters";
import { GeminiClient } from "./gemini/client";
import { toGeminiError } from "./gemini/errors";
import { LANGUAGES, isSupportedLanguage } from "./lang";
import { DEFAULT_MEMORY_FOLDER, normalizeMemoryFolder } from "./memory";
import type AngelDevilPlugin from "./main";
import { t, uiLang } from "./platform/obsidian/environment";
import { hintPlanByName, settingHintPlans, type SettingHintPlan } from "./settings-hints";
import { type AvatarStyle, DEFAULT_SETTINGS, VOICES, apiKeyHint, hasApiKey } from "./settings-model";
import type { RevealSpeed } from "./types";
import { renderAvatarStylePicker } from "./ui/avatar-picker";
import { attachSettingHints, clearSettingHints, closeHintPopover } from "./ui/setting-hints";

function isRevealSpeed(value: string): value is RevealSpeed {
  return value === "slow" || value === "normal" || value === "fast";
}

export class AadSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: AngelDevilPlugin,
  ) {
    super(app, plugin);
  }

  /**
   * Declarative settings for Obsidian 1.13+. Older versions keep using display().
   * Returning a non-empty array makes 1.13 skip display().
   */
  override getSettingDefinitions(): SettingDefinitionItem[] {
    const s = this.plugin.settings;
    const languageOptions: Record<string, string> = { auto: t.setLanguageAuto };
    for (const l of LANGUAGES) languageOptions[l.code] = l.native;

    const items: SettingDefinitionItem[] = [
      {
        name: t.setApiKey,
        aliases: [t.setGetKey, t.setCheckKey, t.setApiKeySave, t.setApiKeyDelete, t.setApiKeyDesc],
        render: (setting) => {
          setting.setName(t.setApiKey);
          return this.renderApiKey(setting);
        },
      },
      {
        name: t.setModel,
        aliases: [t.setModelDesc],
        control: { type: "text", key: "textModel", placeholder: DEFAULT_SETTINGS.textModel },
      },
      {
        name: t.setLanguage,
        aliases: [t.setLanguageDesc],
        control: { type: "dropdown", key: "language", options: languageOptions },
      },
      {
        name: t.setRounds,
        control: {
          type: "dropdown",
          key: "rounds",
          options: { auto: t.setRoundsAuto, "2": t.setRounds2, "3": t.setRounds3 },
        },
      },
      {
        name: t.setAvatarStyle,
        aliases: [t.setAvatarStyleDesc],
        render: (setting) => {
          setting.setName(t.setAvatarStyle);
          const picker = renderAvatarStylePicker(setting.settingEl, {
            selected: s.avatarStyle,
            lineup: resolveLineup(s.lineup),
            labels: { symbol: t.setAvatarStyleSymbol, "illustration-a": t.setAvatarStyleIllustrationA },
            characterLabel: (spec) => charName(spec, uiLang),
            onSelect: (style: AvatarStyle) => {
              s.avatarStyle = style;
              void this.plugin.saveSettings();
            },
          });
          return () => picker.remove();
        },
      },
      {
        name: t.setAnimation,
        aliases: [t.setAnimationDesc],
        control: { type: "toggle", key: "animation" },
      },
      {
        name: t.setSpeed,
        control: {
          type: "dropdown",
          key: "revealSpeed",
          options: { slow: t.setSpeedSlow, normal: t.setSpeedNormal, fast: t.setSpeedFast },
        },
      },
      {
        name: t.setHeading,
        desc: t.setHeadingDesc,
        control: { type: "text", key: "headingTemplate" },
      },
      {
        name: t.setRibbon,
        control: { type: "toggle", key: "showRibbon" },
      },
      {
        name: t.setStatusBar,
        control: { type: "toggle", key: "showStatusBar" },
        visible: () => !Platform.isMobile,
      },
      {
        name: t.setReply,
        aliases: [t.setReplyDesc],
        control: { type: "toggle", key: "reply.enabled" },
      },
      {
        name: t.setMaxChars,
        aliases: [t.setMaxCharsDesc],
        control: {
          type: "number",
          key: "maxInputChars",
          min: 500,
          validate: (value) => (Number.isFinite(value) && value >= 500 ? undefined : t.setMaxCharsDesc),
        },
      },
      {
        type: "group",
        heading: t.setMemoryHeading,
        items: [
          {
            name: t.setMemoryEnabled,
            desc: t.setMemoryEnabledShort,
            aliases: [t.setMemoryEnabledDesc],
            control: { type: "toggle", key: "memory.enabled" },
          },
          {
            name: t.setMemoryFolder,
            desc: t.setMemoryFolderDesc,
            visible: () => this.plugin.settings.memory.enabled,
            control: {
              type: "text",
              key: "memory.folder",
              placeholder: DEFAULT_MEMORY_FOLDER,
              validate: (value) => {
                const folder = value.trim() ? normalizeMemoryFolder(value) : DEFAULT_MEMORY_FOLDER;
                return folder ? undefined : t.setMemoryFolderInvalid;
              },
            },
          },
        ],
      },
      {
        type: "group",
        heading: t.setTtsHeading,
        items: [
          {
            name: t.setTtsEnabled,
            aliases: [t.setTtsEnabledDesc],
            control: { type: "toggle", key: "tts.enabled" },
          },
          {
            name: t.setTtsModel,
            visible: () => this.plugin.settings.tts.enabled,
            control: { type: "text", key: "tts.model", placeholder: DEFAULT_SETTINGS.tts.model },
          },
          {
            name: t.setTtsConfirm,
            aliases: [t.setTtsConfirmDesc],
            visible: () => this.plugin.settings.tts.enabled,
            control: { type: "toggle", key: "tts.confirmEveryTime" },
          },
          {
            name: t.setTtsAutoplay,
            aliases: [t.setTtsAutoplayDesc],
            visible: () => this.plugin.settings.tts.enabled,
            control: { type: "toggle", key: "tts.autoplay" },
          },
          {
            name: t.setTtsSpeedJa,
            visible: () => this.plugin.settings.tts.enabled,
            control: { type: "slider", key: "tts.speed.ja", min: 0.8, max: 2.0, step: 0.05 },
          },
          {
            name: t.setTtsSpeedEn,
            visible: () => this.plugin.settings.tts.enabled,
            control: { type: "slider", key: "tts.speed.en", min: 0.8, max: 2.0, step: 0.05 },
          },
          ...resolveLineup(s.lineup).flatMap((spec) => {
            const name = charName(spec, uiLang);
            const voiceOptions: Record<string, string> = {};
            for (const v of VOICES) voiceOptions[v] = v;
            const currentVoice = s.tts.voices[spec.id] ?? spec.defaultVoice;
            if (!VOICES.includes(currentVoice as (typeof VOICES)[number])) voiceOptions[currentVoice] = currentVoice;
            return [
              {
                name: t.setTtsVoice(name),
                visible: () => this.plugin.settings.tts.enabled,
                control: { type: "dropdown" as const, key: `tts.voices.${spec.id}`, options: voiceOptions },
              },
              {
                name: t.setTtsStyle(name),
                aliases: [t.setTtsStyleDesc],
                visible: () => this.plugin.settings.tts.enabled,
                control: { type: "text" as const, key: `tts.styles.${spec.id}` },
              },
            ];
          }),
        ],
      },
    ];
    this.decorateHintsSoon();
    return items;
  }

  override getControlValue(key: string): unknown {
    const s = this.plugin.settings;
    switch (key) {
      case "textModel":
        return s.textModel;
      case "language":
        return s.language;
      case "rounds":
        return String(s.rounds);
      case "animation":
        return s.animation;
      case "revealSpeed":
        return s.revealSpeed;
      case "headingTemplate":
        return s.headingTemplate;
      case "showRibbon":
        return s.showRibbon;
      case "showStatusBar":
        return s.showStatusBar;
      case "reply.enabled":
        return s.reply.enabled;
      case "maxInputChars":
        return s.maxInputChars;
      case "memory.enabled":
        return s.memory.enabled;
      case "memory.folder":
        return s.memory.folder;
      case "tts.enabled":
        return s.tts.enabled;
      case "tts.model":
        return s.tts.model;
      case "tts.confirmEveryTime":
        return s.tts.confirmEveryTime;
      case "tts.autoplay":
        return s.tts.autoplay;
      case "tts.speed.ja":
        return s.tts.speed.ja ?? DEFAULT_SETTINGS.tts.speed.ja;
      case "tts.speed.en":
        return s.tts.speed.en ?? DEFAULT_SETTINGS.tts.speed.en;
      default: {
        const voice = key.startsWith("tts.voices.") ? key.slice("tts.voices.".length) : "";
        if (voice) return s.tts.voices[voice] ?? "";
        const style = key.startsWith("tts.styles.") ? key.slice("tts.styles.".length) : "";
        if (style) return s.tts.styles[style] ?? "";
        return undefined;
      }
    }
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.plugin.settings;
    switch (key) {
      case "textModel":
        if (typeof value === "string") s.textModel = value.trim() || DEFAULT_SETTINGS.textModel;
        break;
      case "language":
        if (value === "auto" || isSupportedLanguage(value)) s.language = value;
        break;
      case "rounds":
        s.rounds = value === "2" ? 2 : value === "3" ? 3 : "auto";
        break;
      case "animation":
        if (typeof value === "boolean") s.animation = value;
        break;
      case "revealSpeed":
        if (typeof value === "string" && isRevealSpeed(value)) s.revealSpeed = value;
        break;
      case "headingTemplate":
        if (typeof value === "string") s.headingTemplate = value;
        break;
      case "showRibbon":
        if (typeof value === "boolean") s.showRibbon = value;
        break;
      case "showStatusBar":
        if (typeof value === "boolean") s.showStatusBar = value;
        break;
      case "reply.enabled":
        if (typeof value === "boolean") s.reply.enabled = value;
        break;
      case "maxInputChars":
        if (typeof value === "number" && Number.isFinite(value) && value >= 500) s.maxInputChars = Math.floor(value);
        break;
      case "memory.enabled":
        if (typeof value === "boolean") s.memory.enabled = value;
        break;
      case "memory.folder":
        if (typeof value === "string") {
          const folder = value.trim() ? normalizeMemoryFolder(value) : DEFAULT_MEMORY_FOLDER;
          if (folder) s.memory.folder = folder;
        }
        break;
      case "tts.enabled":
        if (typeof value === "boolean") s.tts.enabled = value;
        break;
      case "tts.model":
        if (typeof value === "string") s.tts.model = value.trim() || DEFAULT_SETTINGS.tts.model;
        break;
      case "tts.confirmEveryTime":
        if (typeof value === "boolean") s.tts.confirmEveryTime = value;
        break;
      case "tts.autoplay":
        if (typeof value === "boolean") s.tts.autoplay = value;
        break;
      case "tts.speed.ja":
        if (typeof value === "number") s.tts.speed.ja = value;
        break;
      case "tts.speed.en":
        if (typeof value === "number") s.tts.speed.en = value;
        break;
      default: {
        if (typeof value !== "string") break;
        if (key.startsWith("tts.voices.")) s.tts.voices[key.slice("tts.voices.".length)] = value;
        else if (key.startsWith("tts.styles.")) {
          const id = key.slice("tts.styles.".length);
          const spec = resolveLineup(s.lineup).find((c) => c.id === id);
          s.tts.styles[id] = value.trim() || spec?.defaultStyle || value;
        }
      }
    }
    await this.plugin.saveSettings();
    if (key === "showRibbon" || key === "showStatusBar") this.plugin.refreshLaunchers();
    if (key === "tts.enabled") this.plugin.attachHeaderActions();
    if (key === "memory.enabled" || key === "tts.enabled") this.refreshVisibility();
  }

  override display(): void {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();

    const keySetting = new Setting(containerEl).setName(t.setApiKey);
    this.renderApiKey(keySetting);

    new Setting(containerEl)
      .setName(t.setModel)
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_SETTINGS.textModel)
          .setValue(s.textModel)
          .onChange(async (value) => {
            s.textModel = value.trim() || DEFAULT_SETTINGS.textModel;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl).setName(t.setLanguage).addDropdown((d) => {
      d.addOption("auto", t.setLanguageAuto);
      for (const l of LANGUAGES) d.addOption(l.code, l.native);
      d.setValue(s.language).onChange(async (value) => {
        if (value === "auto" || isSupportedLanguage(value)) s.language = value;
        await this.plugin.saveSettings();
      });
    });

    new Setting(containerEl).setName(t.setRounds).addDropdown((d) =>
      d
        .addOption("auto", t.setRoundsAuto)
        .addOption("2", t.setRounds2)
        .addOption("3", t.setRounds3)
        .setValue(String(s.rounds))
        .onChange(async (value) => {
          s.rounds = value === "auto" ? "auto" : (Number(value) as 2 | 3);
          await this.plugin.saveSettings();
        }),
    );

    new Setting(containerEl).setName(t.setAvatarStyle);
    renderAvatarStylePicker(containerEl, {
      selected: s.avatarStyle,
      lineup: resolveLineup(s.lineup),
      labels: { symbol: t.setAvatarStyleSymbol, "illustration-a": t.setAvatarStyleIllustrationA },
      characterLabel: (spec) => charName(spec, uiLang),
      onSelect: (style: AvatarStyle) => {
        s.avatarStyle = style;
        void this.plugin.saveSettings();
      },
    });

    new Setting(containerEl)
      .setName(t.setAnimation)
      .addToggle((tg) =>
        tg.setValue(s.animation).onChange(async (value) => {
          s.animation = value;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl).setName(t.setSpeed).addDropdown((d) =>
      d
        .addOption("slow", t.setSpeedSlow)
        .addOption("normal", t.setSpeedNormal)
        .addOption("fast", t.setSpeedFast)
        .setValue(s.revealSpeed)
        .onChange(async (value) => {
          if (isRevealSpeed(value)) s.revealSpeed = value;
          await this.plugin.saveSettings();
        }),
    );

    new Setting(containerEl)
      .setName(t.setHeading)
      .setDesc(t.setHeadingDesc)
      .addText((text) =>
        text.setValue(s.headingTemplate).onChange(async (value) => {
          s.headingTemplate = value;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl).setName(t.setRibbon).addToggle((tg) =>
      tg.setValue(s.showRibbon).onChange(async (value) => {
        s.showRibbon = value;
        await this.plugin.saveSettings();
        this.plugin.refreshLaunchers();
      }),
    );

    if (!Platform.isMobile) {
      new Setting(containerEl).setName(t.setStatusBar).addToggle((tg) =>
        tg.setValue(s.showStatusBar).onChange(async (value) => {
          s.showStatusBar = value;
          await this.plugin.saveSettings();
          this.plugin.refreshLaunchers();
        }),
      );
    }

    new Setting(containerEl)
      .setName(t.setReply)
      .addToggle((tg) =>
        tg.setValue(s.reply.enabled).onChange(async (value) => {
          s.reply.enabled = value;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName(t.setMaxChars)
      .addText((text) => {
        text.inputEl.type = "number";
        text.setValue(String(s.maxInputChars)).onChange(async (value) => {
          const n = Number(value);
          if (Number.isFinite(n) && n >= 500) {
            s.maxInputChars = Math.floor(n);
            await this.plugin.saveSettings();
          }
        });
      });

    this.displayMemory(containerEl);
    this.displayTts(containerEl);
    this.decorateHints();
  }

  override update(): void {
    if (requireApiVersion("1.13.0")) super.update();
    this.decorateHintsSoon();
  }

  override refreshDomState(): void {
    if (requireApiVersion("1.13.0")) super.refreshDomState();
    this.decorateHintsSoon();
  }

  override hide(): void {
    closeHintPopover();
    clearSettingHints(this.containerEl);
    super.hide();
  }

  /** Declarative rows can be filled after the current render turn. */
  private decorateHintsSoon(): void {
    this.decorateHints();
    const view = this.containerEl.ownerDocument.defaultView;
    view?.queueMicrotask(() => this.decorateHints());
    view?.requestAnimationFrame(() => this.decorateHints());
  }

  private hintPlans(): SettingHintPlan[] {
    const styleNames = resolveLineup(this.plugin.settings.lineup).map((spec) => t.setTtsStyle(charName(spec, uiLang)));
    return settingHintPlans(t, styleNames);
  }

  private decorateHints(): void {
    const plans = hintPlanByName(this.hintPlans());
    for (const row of Array.from(this.containerEl.querySelectorAll(".setting-item"))) {
      if (!(row instanceof HTMLElement) || row.hasClass("setting-item-heading")) continue;
      const nameEl = row.querySelector(".setting-item-name");
      if (!(nameEl instanceof HTMLElement)) continue;
      const plan = plans.get(settingRowName(nameEl));
      if (!plan || (!plan.help && !plan.cost && !plan.privacy)) continue;
      attachSettingHints(
        nameEl,
        { help: plan.help, cost: plan.cost, privacy: plan.privacy },
        { help: t.setHintHelp, cost: t.setHintCost, privacy: t.setHintPrivacy },
      );
    }
  }

  /** 1.13+ re-reads definitions; older versions redraw the imperative tab. */
  private refreshTab(): void {
    if (requireApiVersion("1.13.0")) this.update();
    else this.display();
  }

  /** Show or hide rows whose `visible` predicate depends on the saved toggle. */
  private refreshVisibility(): void {
    if (requireApiVersion("1.13.0")) this.refreshDomState();
    else this.display();
  }

  /** Actions and the note sit after the row; a reused row would otherwise keep the old pair. */
  private clearApiKeyExtras(settingEl: HTMLElement): void {
    let next = settingEl.nextElementSibling;
    while (next instanceof HTMLElement && (next.hasClass("aad-key-actions") || next.hasClass("aad-key-note"))) {
      const current = next;
      next = next.nextElementSibling;
      current.remove();
    }
  }

  private renderApiKey(setting: Setting): () => void {
    const keys = this.plugin.keys;
    const saved = hasApiKey(keys.get());
    setting.settingEl.addClass("aad-key-setting");
    this.clearApiKeyExtras(setting.settingEl);
    const keyActions = createDiv({ cls: "aad-key-actions" });
    const keyNote = createDiv({ cls: "aad-key-note setting-item-description" });
    setting.settingEl.after(keyActions, keyNote);
    keyNote.createDiv({
      cls: "aad-key-status",
      text: saved ? t.setApiKeySaved(apiKeyHint(keys.get())) : t.setApiKeyNotSaved,
    });
    const keyInfo = keyNote.createDiv();
    keyInfo.createEl("a", { text: t.setGetKey, href: "https://aistudio.google.com/apikey" });
    keyInfo.appendText(` · ${t.setApiKeyDesc} · `);
    keyInfo.appendText(keys.secure ? t.setApiKeyStoredSecret : t.setApiKeyStoredPlain);
    let input: HTMLInputElement | null = null;
    const saveKey = async () => {
      const value = input?.value.trim() ?? "";
      if (!value) {
        new Notice(t.setApiKeyEmpty);
        return;
      }
      await keys.set(value);
      if (input) input.value = "";
      new Notice(t.setApiKeySavedNotice);
      this.refreshTab();
    };
    setting.addText((text) => {
      input = text.inputEl;
      text.inputEl.type = "password";
      text.inputEl.autocomplete = "off";
      text.inputEl.spellcheck = false;
      text.setPlaceholder(saved ? t.setApiKeyPlaceholderReplace : "AIza…");
      text.inputEl.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter") {
          evt.preventDefault();
          void saveKey();
        }
      });
    });
    const saveButton = keyActions.createEl("button", { text: t.setApiKeySave, cls: "mod-cta" });
    saveButton.addEventListener("click", () => {
      void saveKey();
    });
    if (saved) {
      const checkButton = keyActions.createEl("button", { text: t.setCheckKey });
      checkButton.addEventListener("click", () => {
        void (async () => {
          checkButton.disabled = true;
          try {
            await new GeminiClient(this.plugin.http, () => keys.get()).listModels();
            new Notice(t.setCheckOk);
          } catch (e) {
            new Notice(t[`err_${toGeminiError(e).kind}`]);
          } finally {
            checkButton.disabled = false;
          }
        })();
      });
      const deleteButton = keyActions.createEl("button", { text: t.setApiKeyDelete, cls: "mod-warning" });
      deleteButton.addEventListener("click", () => {
        void (async () => {
          await keys.clear();
          new Notice(t.setApiKeyDeletedNotice);
          this.refreshTab();
        })();
      });
    }
    return () => {
      keyActions.remove();
      keyNote.remove();
    };
  }

  private displayMemory(containerEl: HTMLElement): void {
    const memory = this.plugin.settings.memory;
    new Setting(containerEl).setName(t.setMemoryHeading).setHeading();

    new Setting(containerEl)
      .setName(t.setMemoryEnabled)
      .setDesc(t.setMemoryEnabledShort)
      .addToggle((tg) =>
        tg.setValue(memory.enabled).onChange(async (value) => {
          memory.enabled = value;
          await this.plugin.saveSettings();
          this.display();
        }),
      );
    if (!memory.enabled) return;

    new Setting(containerEl)
      .setName(t.setMemoryFolder)
      .setDesc(t.setMemoryFolderDesc)
      .addText((text) => {
        text.setPlaceholder(DEFAULT_MEMORY_FOLDER).setValue(memory.folder);
        // Saved when the field loses focus, so half-typed paths are never used.
        text.inputEl.addEventListener("blur", () => {
          void (async () => {
            const raw = text.getValue();
            const folder = raw.trim() ? normalizeMemoryFolder(raw) : DEFAULT_MEMORY_FOLDER;
            if (!folder) {
              new Notice(t.setMemoryFolderInvalid);
              text.setValue(memory.folder);
              return;
            }
            text.setValue(folder);
            if (folder === memory.folder) return;
            memory.folder = folder;
            await this.plugin.saveSettings();
          })();
        });
      });
  }

  private displayTts(containerEl: HTMLElement): void {
    const tts = this.plugin.settings.tts;
    const save = () => this.plugin.saveSettings();
    new Setting(containerEl).setName(t.setTtsHeading).setHeading();

    new Setting(containerEl)
      .setName(t.setTtsEnabled)
      .addToggle((tg) =>
        tg.setValue(tts.enabled).onChange(async (value) => {
          tts.enabled = value;
          await save();
          this.plugin.attachHeaderActions();
          this.display();
        }),
      );
    if (!tts.enabled) return;

    new Setting(containerEl).setName(t.setTtsModel).addText((text) =>
      text
        .setPlaceholder(DEFAULT_SETTINGS.tts.model)
        .setValue(tts.model)
        .onChange(async (value) => {
          tts.model = value.trim() || DEFAULT_SETTINGS.tts.model;
          await save();
        }),
    );

    new Setting(containerEl)
      .setName(t.setTtsConfirm)
      .addToggle((tg) =>
        tg.setValue(tts.confirmEveryTime).onChange(async (value) => {
          tts.confirmEveryTime = value;
          await save();
        }),
      );

    new Setting(containerEl)
      .setName(t.setTtsAutoplay)
      .addToggle((tg) =>
        tg.setValue(tts.autoplay).onChange(async (value) => {
          tts.autoplay = value;
          await save();
        }),
      );

    for (const [lang, name] of [
      ["ja", t.setTtsSpeedJa],
      ["en", t.setTtsSpeedEn],
    ] as const) {
      new Setting(containerEl).setName(name).addSlider((sl) =>
        sl
          .setLimits(0.8, 2.0, 0.05)
          .setValue(tts.speed[lang] ?? DEFAULT_SETTINGS.tts.speed[lang])
          .setDynamicTooltip()
          .onChange(async (value) => {
            tts.speed[lang] = value;
            await save();
          }),
      );
    }

    for (const spec of resolveLineup(this.plugin.settings.lineup)) {
      const who = spec.id;
      const name = charName(spec, uiLang);
      const currentVoice = tts.voices[who] ?? spec.defaultVoice;
      const currentStyle = tts.styles[who] ?? spec.defaultStyle;
      new Setting(containerEl).setName(t.setTtsVoice(name)).addDropdown((d) => {
        for (const v of VOICES) d.addOption(v, v);
        if (!VOICES.includes(currentVoice as (typeof VOICES)[number])) d.addOption(currentVoice, currentVoice);
        d.setValue(currentVoice).onChange(async (value) => {
          tts.voices[who] = value;
          await save();
        });
      });
      new Setting(containerEl)
        .setName(t.setTtsStyle(name))
        .addText((text) =>
          text.setValue(currentStyle).onChange(async (value) => {
            tts.styles[who] = value.trim() || spec.defaultStyle;
            await save();
          }),
        );
    }
    this.decorateHints();
  }
}

function settingRowName(nameEl: HTMLElement): string {
  const clone = nameEl.cloneNode(true);
  if (!(clone instanceof HTMLElement)) return nameEl.textContent?.trim() ?? "";
  for (const hints of Array.from(clone.querySelectorAll(".aad-setting-hints"))) hints.remove();
  return clone.textContent?.trim() ?? "";
}
