import type { Strings } from "./i18n";

/** Which marks a settings row shows, and the longer help moved off the row. */
export interface SettingHintPlan {
  name: string;
  help?: string;
  searchText?: string;
  cost?: boolean;
  privacy?: boolean;
}

/**
 * Hint plan for the plugin settings tab. Visible one-liners stay in the row
 * descriptions; longer explanations live on the help icon.
 */
export function settingHintPlans(t: Strings, ttsStyleNames: readonly string[]): SettingHintPlan[] {
  return [
    { name: t.setApiKey, help: t.setApiKeyDesc, searchText: t.setApiKeyDesc, privacy: true },
    { name: t.setModel, help: t.setModelDesc, searchText: t.setModelDesc },
    { name: t.setLanguage, help: t.setLanguageDesc, searchText: t.setLanguageDesc },
    { name: t.setAvatarStyle, help: t.setAvatarStyleDesc, searchText: t.setAvatarStyleDesc },
    { name: t.setAnimation, help: t.setAnimationDesc, searchText: t.setAnimationDesc },
    { name: t.setHeading, searchText: t.setHeadingDesc },
    { name: t.setReply, help: t.setReplyDesc, searchText: t.setReplyDesc, cost: true, privacy: true },
    { name: t.setMaxChars, help: t.setMaxCharsDesc, searchText: t.setMaxCharsDesc },
    {
      name: t.setMemoryEnabled,
      help: t.setMemoryEnabledDesc,
      searchText: `${t.setMemoryEnabledShort} ${t.setMemoryEnabledDesc}`,
      cost: true,
      privacy: true,
    },
    { name: t.setMemoryFolder, searchText: t.setMemoryFolderDesc },
    { name: t.setTtsEnabled, help: t.setTtsEnabledDesc, searchText: t.setTtsEnabledDesc, cost: true, privacy: true },
    { name: t.setTtsConfirm, help: t.setTtsConfirmDesc, searchText: t.setTtsConfirmDesc, cost: true },
    { name: t.setTtsAutoplay, help: t.setTtsAutoplayDesc, searchText: t.setTtsAutoplayDesc, cost: true },
    ...ttsStyleNames.map((name) => ({ name, help: t.setTtsStyleDesc, searchText: t.setTtsStyleDesc })),
  ];
}

export function hintPlanByName(plans: readonly SettingHintPlan[]): Map<string, SettingHintPlan> {
  return new Map(plans.map((plan) => [plan.name, plan]));
}
