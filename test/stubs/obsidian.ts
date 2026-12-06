// Minimal stand-in for the `obsidian` module so pure modules can be imported in Node tests.
export function getLanguage(): string {
  return "en";
}
/** Tests control availability via the fake `app.secretStorage`; treat the API as present. */
export function requireApiVersion(_version: string): boolean {
  return true;
}
export function requestUrl(): never {
  throw new Error("requestUrl is not available in tests");
}
export class Notice {}
export class Modal {}
export class PluginSettingTab {}
export class Setting {}
export const Platform = { isMobile: false };
