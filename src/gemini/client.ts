import type { HttpClient } from "../ports";
import { GeminiError, extractText, mapHttpError } from "./errors";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
export const REQUEST_TIMEOUT_MS = 60_000;
/** Audio generation is slower than text. */
export const TTS_TIMEOUT_MS = 180_000;

/** Token counts of one generateContent call, from usageMetadata. Numbers only. */
export interface GenerateUsage {
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
}

export function extractUsage(body: unknown): GenerateUsage | undefined {
  const u = (body as { usageMetadata?: Record<string, number | undefined> } | undefined)?.usageMetadata;
  if (!u) return undefined;
  return {
    promptTokens: u.promptTokenCount ?? 0,
    outputTokens: u.candidatesTokenCount ?? 0,
    thoughtsTokens: u.thoughtsTokenCount ?? 0,
  };
}

/**
 * Thin client for the Gemini REST API (design doc §5.5), over the app's HttpClient (requestUrl in Obsidian,
 * which avoids CORS and works on mobile). The key goes in a header, never in the URL.
 */
export class GeminiClient {
  constructor(
    private readonly http: HttpClient,
    private readonly getApiKey: () => string,
  ) {}

  async generateContent(model: string, body: unknown, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
    return this.request("POST", `/models/${encodeURIComponent(model)}:generateContent`, body, timeoutMs);
  }

  /** `onUsage` is called with the token counts before the text is read, so a malformed answer is still counted. */
  async generateText(model: string, body: unknown, onUsage?: (usage: GenerateUsage) => void): Promise<string> {
    const json = await this.generateContent(model, body);
    const usage = extractUsage(json);
    if (usage && onUsage) onUsage(usage);
    return extractText(json);
  }

  /** Used by the settings tab to check that the key works. */
  async listModels(): Promise<void> {
    await this.request("GET", "/models?pageSize=1");
  }

  private async request(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<unknown> {
    const apiKey = this.getApiKey().trim();
    if (!apiKey) throw new GeminiError("invalid_key");

    const call = this.http
      .request({
        url: `${BASE}${path}`,
        method,
        headers: { "x-goog-api-key": apiKey },
        contentType: body === undefined ? undefined : "application/json",
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      .then(
        (res) => {
          let json: unknown;
          try {
            json = JSON.parse(res.text) as unknown;
          } catch {
            json = undefined;
          }
          if (res.status >= 400) throw mapHttpError(res.status, json);
          return json;
        },
        () => {
          throw new GeminiError("network");
        },
      );

    // HttpClient has no timeout or abort (requestUrl has neither); stop waiting after the limit (design doc §5.5).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new GeminiError("timeout")), timeoutMs);
    });
    try {
      return await Promise.race([call, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
