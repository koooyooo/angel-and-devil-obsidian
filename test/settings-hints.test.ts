import { describe, expect, it } from "vitest";
import { stringsFor } from "../src/i18n";
import { hintPlanByName, settingHintPlans } from "../src/settings-hints";

describe("settingHintPlans", () => {
  const t = stringsFor("ja");
  const plans = settingHintPlans(t, ["天使の話し方", "悪魔の話し方"]);
  const byName = hintPlanByName(plans);

  it("keeps cost and privacy marks on the settings that change charges or sending", () => {
    expect(byName.get(t.setMemoryEnabled)).toMatchObject({ cost: true, privacy: true, help: t.setMemoryEnabledDesc });
    expect(byName.get(t.setReply)).toMatchObject({ cost: true, privacy: true });
    expect(byName.get(t.setTtsEnabled)).toMatchObject({ cost: true, privacy: true });
    expect(byName.get(t.setTtsConfirm)).toMatchObject({ cost: true });
    expect(byName.get(t.setTtsAutoplay)).toMatchObject({ cost: true });
    expect(byName.get(t.setApiKey)).toMatchObject({ privacy: true, help: t.setApiKeyDesc });
  });

  it("moves long explanations onto the help text and keeps search terms", () => {
    expect(byName.get(t.setLanguage)?.help).toBe(t.setLanguageDesc);
    expect(byName.get(t.setMemoryEnabled)?.searchText).toContain(t.setMemoryEnabledShort);
    expect(byName.get(t.setHeading)?.help).toBeUndefined();
    expect(byName.get(t.setMemoryFolder)?.help).toBeUndefined();
    expect(byName.get("天使の話し方")?.help).toBe(t.setTtsStyleDesc);
  });
});
