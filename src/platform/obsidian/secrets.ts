import { type App, type SecretStorage } from "obsidian";
import type { SecretStore, SettingsStore } from "../../ports";

const SECRET_ID = "angel-and-devil-gemini-api-key";

/**
 * API key storage (design doc §5.3): Obsidian's SecretStorage (`minAppVersion` is 1.11.4+,
 * when this API was exposed). A plaintext `apiKey` in data.json is only kept long enough to
 * migrate keys saved by older plugin builds.
 */
export class ObsidianSecretStore implements SecretStore {
  constructor(
    private readonly app: App,
    private readonly settings: SettingsStore,
  ) {}

  private get secrets(): SecretStorage {
    return this.app.secretStorage;
  }

  get secure(): boolean {
    return true;
  }

  /**
   * Moves a plaintext key left in data.json (from an older plugin build) into SecretStorage
   * and clears it from data.json. Runs on every load; a no-op once migrated.
   */
  async migrate(): Promise<void> {
    const secrets = this.secrets;
    const settings = this.settings.get();
    const plain = settings.apiKey;
    if (!plain) return;
    // A key already in SecretStorage wins: it was entered later than the plaintext one.
    if (!secrets.getSecret(SECRET_ID)) secrets.setSecret(SECRET_ID, plain);
    settings.apiKey = "";
    await this.settings.save();
  }

  get(): string {
    return this.secrets.getSecret(SECRET_ID) ?? "";
  }

  async set(value: string): Promise<void> {
    const secrets = this.secrets;
    const settings = this.settings.get();
    secrets.setSecret(SECRET_ID, value);
    // Never keep a plaintext copy once the secret store is available.
    if (settings.apiKey) {
      settings.apiKey = "";
      await this.settings.save();
    }
  }

  /** SecretStorage has no delete; an empty value means "not set". */
  async clear(): Promise<void> {
    await this.set("");
  }
}
