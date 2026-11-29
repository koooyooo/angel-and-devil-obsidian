import type { App } from "obsidian";
import type { LogFileStore } from "../../timing";

/** LogFileStore over the vault adapter, so it works for files in the plugin folder (outside the vault's notes). */
export class ObsidianLogFileStore implements LogFileStore {
  constructor(private readonly app: App) {}

  async size(path: string): Promise<number | null> {
    const stat = await this.app.vault.adapter.stat(path);
    return stat ? stat.size : null;
  }

  async append(path: string, text: string): Promise<void> {
    const adapter = this.app.vault.adapter;
    if (await adapter.exists(path)) await adapter.append(path, text);
    else await adapter.write(path, text);
  }

  rename(from: string, to: string): Promise<void> {
    return this.app.vault.adapter.rename(from, to);
  }

  remove(path: string): Promise<void> {
    return this.app.vault.adapter.remove(path);
  }
}
