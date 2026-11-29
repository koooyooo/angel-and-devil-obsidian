#!/usr/bin/env node
/**
 * Local latency benchmark for angel-and-devil-obsidian (LLM thinking ON/OFF + TTS).
 * Calls the real Gemini API directly using the plugin's actual request builders.
 * Never logs the API key. Not run by `npm test`.
 *
 * Usage:
 *   GEMINI_API_KEY=... node scripts/bench-voice.mjs
 *
 * Optional env vars / flags:
 *   RUNS=5                  Number of runs per condition (default: 5)
 *   TEXT_MODEL=...          Override text model (default: DEFAULT_SETTINGS.textModel)
 *   TTS_MODEL=...           Override TTS model (default: DEFAULT_SETTINGS.tts.model)
 *   --skip-llm              Skip LLM benchmark
 *   --skip-tts              Skip TTS benchmark
 *   --skip-stream           Skip SSE streaming TTS probe
 */

import esbuild from "esbuild";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, "..");

const args = new Set(process.argv.slice(2));
const skipLlm = args.has("--skip-llm");
const skipTts = args.has("--skip-tts");
const skipStream = args.has("--skip-stream");

const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
if (!apiKey) {
  console.error("Error: GEMINI_API_KEY environment variable is required.");
  process.exit(1);
}

const runs = Math.max(1, Number.parseInt(process.env.RUNS ?? "5", 10) || 5);

const SAMPLE_NOTE = [
  "今日は朝7時に起きた。昨日やり残した設計メモを午前中に片付けるつもりだったが、",
  "メールやチャットの返信をしていたら気づけば昼になっていた。",
  "午後からは気を取り直して2時間ほど集中できたので、骨格だけは書き終えた。",
  "明日こそ細かいエッジケースまで詰めたい。",
].join("\n");

const FALLBACK_TURNS = [
  { speaker: "angel", text: "午後に2時間も集中して骨格を書き終えたの、とても素晴らしいですね！" },
  { speaker: "devil", text: "午前中まるまるメール返信で溶かしておいて、よく自分を褒められるな。" },
  { speaker: "angel", text: "切り替えられたことが大事ですよ。明日はエッジケースもきっと進みます！" },
  { speaker: "devil", text: "その『明日こそ』ってセリフ、今週もう何回言ったか覚えてるか？" },
  { speaker: "angel", text: "まずは朝一番に15分だけ設計メモを開くところから始めてみましょう！" },
];

async function loadPluginModules() {
  const result = await esbuild.build({
    stdin: {
      contents: `
        export { buildRequest, DEFAULT_THINKING_CONFIG } from "./src/gemini/generator.ts";
        export { parseDialogue } from "./src/gemini/schema.ts";
        export { buildTtsRequest, chunkTurns, extractAudio, stripMarkup, VOICE_CONSISTENCY_DIRECTIVE } from "./src/gemini/tts.ts";
        export { extractText, mapHttpError, GeminiError } from "./src/gemini/errors.ts";
        export { DEFAULT_SETTINGS } from "./src/settings-model.ts";
        export { DEFAULT_LINEUP } from "./src/characters/index.ts";
      `,
      resolveDir: projectRoot,
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    loader: { ".md": "text" },
    logLevel: "silent",
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, "utf8").toString("base64")}`;
  return import(dataUrl);
}

const BASE = "https://generativelanguage.googleapis.com/v1beta";

async function postGemini(model, body, timeoutMs = 180_000) {
  const url = `${BASE}/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, json, rawText: text };
}

async function streamGeminiSse(model, body, timeoutMs = 180_000) {
  const url = `${BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const started = performance.now();
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status >= 400) {
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { ok: false, status: res.status, message: json?.error?.message ?? text.slice(0, 200) };
  }
  if (!res.body) return { ok: false, status: res.status, message: "empty stream body" };

  const decoder = new TextDecoder();
  let buffer = "";
  let firstAudioMs = null;
  let pieces = 0;
  let totalBytes = 0;

  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    while (true) {
      const lf = buffer.indexOf("\n\n");
      const crlf = buffer.indexOf("\r\n\r\n");
      let idx = -1;
      let len = 0;
      if (lf !== -1 && (crlf === -1 || lf < crlf)) {
        idx = lf;
        len = 2;
      } else if (crlf !== -1) {
        idx = crlf;
        len = 4;
      }
      if (idx === -1) break;
      const event = buffer.slice(0, idx);
      buffer = buffer.slice(idx + len);
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!data || data === "[DONE]") continue;
      let parsed;
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }
      const inline = parsed?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (inline?.data) {
        if (firstAudioMs === null) firstAudioMs = performance.now() - started;
        pieces++;
        totalBytes += Buffer.from(inline.data, "base64").byteLength;
      }
    }
  }
  const totalMs = performance.now() - started;
  return { ok: true, firstAudioMs, totalMs, pieces, totalBytes };
}

function median(values) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function fmtMs(ms) {
  if (!Number.isFinite(ms)) return "N/A";
  return `${(ms / 1000).toFixed(2)}s (${Math.round(ms)}ms)`;
}

function statsLine(label, values) {
  if (values.length === 0) return `${label}: N/A`;
  const min = Math.min(...values);
  const max = Math.max(...values);
  return `${label}: median ${fmtMs(median(values))} | min ${fmtMs(min)} | max ${fmtMs(max)}`;
}

async function main() {
  const mod = await loadPluginModules();
  const textModel = process.env.TEXT_MODEL || mod.DEFAULT_SETTINGS.textModel;
  const ttsModel = process.env.TTS_MODEL || mod.DEFAULT_SETTINGS.tts.model;
  const ttsCfg = { ...mod.DEFAULT_SETTINGS.tts, model: ttsModel };

  console.log("=== angel-and-devil-obsidian latency benchmark ===");
  console.log(`runs: ${runs}`);
  console.log(`textModel: ${textModel}`);
  console.log(`ttsModel:  ${ttsModel}`);
  console.log("");

  let sampleTurns = FALLBACK_TURNS;

  if (!skipLlm) {
    console.log("--- 1. LLM: thinking ON vs OFF (memory OFF, rounds=auto) ---");
    for (const thinkingOn of [true, false]) {
      const label = thinkingOn ? "thinking ON (no thinkingConfig)" : "thinking OFF (thinkingBudget: 0)";
      console.log(`\n[${label}]`);
      const times = [];
      let sampleDialogue = null;

      for (let i = 0; i < runs; i++) {
        const { body, language } = mod.buildRequest({
          text: SAMPLE_NOTE,
          language: "auto",
          rounds: "auto",
          model: textModel,
          lineup: mod.DEFAULT_LINEUP,
        });
        const reqBody = structuredClone(body);
        if (thinkingOn) {
          delete reqBody.generationConfig.thinkingConfig;
        }
        const t0 = performance.now();
        const res = await postGemini(textModel, reqBody);
        const dt = performance.now() - t0;

        if (res.status >= 400) {
          const msg = res.json?.error?.message ?? res.rawText.slice(0, 200);
          console.log(`  run ${i + 1}: HTTP ${res.status} (${fmtMs(dt)}) - ${msg}`);
          continue;
        }
        const u = res.json?.usageMetadata ?? {};
        const text = mod.extractText(res.json);
        const dialogue = mod.parseDialogue(text, language, mod.DEFAULT_LINEUP);
        const turnsCount = dialogue?.turns.length ?? 0;
        const chars = dialogue ? dialogue.turns.reduce((s, t) => s + t.text.length, 0) : 0;
        times.push(dt);
        if (!sampleDialogue && dialogue) sampleDialogue = dialogue;
        console.log(
          `  run ${i + 1}: ${fmtMs(dt)} | turns=${turnsCount} chars=${chars} | thoughtsTok=${u.thoughtsTokenCount ?? 0} outTok=${u.candidatesTokenCount ?? 0}`,
        );
      }

      console.log(`  => ${statsLine(label, times)}`);
      if (sampleDialogue) {
        if (!thinkingOn) sampleTurns = sampleDialogue.turns;
        console.log("  sample turns (run 1):");
        for (const t of sampleDialogue.turns) {
          console.log(`    [${t.speaker}] ${t.text}`);
        }
      }
    }
    console.log("");
  }

  if (!skipTts) {
    const chunks = mod.chunkTurns(sampleTurns);
    console.log(`--- 2. TTS: ${sampleTurns.length} turns (${chunks.length} chunks of 2) ---`);

    // 2a. Probe shape (metadata vs transcript)
    let activeShape = "metadata";
    {
      const t0 = performance.now();
      const body = mod.buildTtsRequest(chunks[0], ttsCfg, "metadata", mod.DEFAULT_LINEUP);
      const res = await postGemini(ttsModel, body);
      const dt = performance.now() - t0;
      if (res.status === 400) {
        console.log(`shape probe: "metadata" rejected with HTTP 400 (${fmtMs(dt)}) -> fallback to "transcript"`);
        console.log(`  reason: ${res.json?.error?.message ?? res.rawText.slice(0, 160)}`);
        activeShape = "transcript";
      } else if (res.status >= 400) {
        console.log(`shape probe: HTTP ${res.status} (${fmtMs(dt)}) - ${res.json?.error?.message ?? res.rawText.slice(0, 160)}`);
        return;
      } else {
        console.log(`shape probe: "metadata" accepted (${fmtMs(dt)})`);
      }
    }

    // 2b. Current flow: chunk 0 serial, then rest in parallel, wait for all
    console.log(`\n[Current TTS flow: chunk 0 serial -> rest parallel (shape=${activeShape})]`);
    const serialFirstTimes = [];
    const serialAllTimes = [];
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      const firstRes = await postGemini(
        ttsModel,
        mod.buildTtsRequest(chunks[0], ttsCfg, activeShape, mod.DEFAULT_LINEUP),
      );
      const tFirst = performance.now() - t0;
      if (firstRes.status >= 400) {
        console.log(`  run ${i + 1}: chunk0 HTTP ${firstRes.status} - ${firstRes.json?.error?.message ?? ""}`);
        continue;
      }
      const restRes = await Promise.all(
        chunks.slice(1).map((c) => postGemini(ttsModel, mod.buildTtsRequest(c, ttsCfg, activeShape, mod.DEFAULT_LINEUP))),
      );
      const tAll = performance.now() - t0;
      const failed = restRes.find((r) => r.status >= 400);
      if (failed) {
        console.log(`  run ${i + 1}: rest HTTP ${failed.status} - ${failed.json?.error?.message ?? ""}`);
        continue;
      }
      serialFirstTimes.push(tFirst);
      serialAllTimes.push(tAll);
      console.log(`  run ${i + 1}: chunk0=${fmtMs(tFirst)} | all=${fmtMs(tAll)}`);
    }
    console.log(`  => ${statsLine("chunk 0 ready", serialFirstTimes)}`);
    console.log(`  => ${statsLine("all chunks ready (current play start)", serialAllTimes)}`);

    // 2c. Single-turn single-speaker TTS (non-stream vs SSE stream) for turn 0
    if (!skipStream) {
      const firstTurn = sampleTurns[0];
      const spec = mod.DEFAULT_LINEUP.find((c) => c.id === firstTurn.speaker) ?? mod.DEFAULT_LINEUP[0];
      const voiceName = ttsCfg.voices[spec.id] ?? spec.defaultVoice;
      const style = ttsCfg.styles[spec.id] ?? spec.defaultStyle;
      const singleBody = {
        contents: [
          {
            role: "user",
            parts: [
              {
                text: mod.stripMarkup(firstTurn.text),
                speechMetadata: { style: `${style}; ${mod.VOICE_CONSISTENCY_DIRECTIVE}` },
              },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
        },
      };

      console.log(`\n[Single-turn SSE stream probe: turn 0 (${firstTurn.text.length} chars, voice=${voiceName})]`);
      const ttfaTimes = [];
      const streamTotalTimes = [];
      for (let i = 0; i < runs; i++) {
        const r = await streamGeminiSse(ttsModel, singleBody);
        if (!r.ok) {
          console.log(`  run ${i + 1}: HTTP ${r.status} - ${r.message}`);
          break;
        }
        ttfaTimes.push(r.firstAudioMs);
        streamTotalTimes.push(r.totalMs);
        console.log(
          `  run ${i + 1}: firstAudio=${fmtMs(r.firstAudioMs)} | total=${fmtMs(r.totalMs)} | pieces=${r.pieces} bytes=${r.totalBytes}`,
        );
      }
      if (ttfaTimes.length > 0) {
        console.log(`  => ${statsLine("single-turn SSE first audio", ttfaTimes)}`);
        console.log(`  => ${statsLine("single-turn SSE total", streamTotalTimes)}`);
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
