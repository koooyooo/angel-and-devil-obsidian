import { AudioPlayer } from "./audio/player";
import { pcmToWav } from "./audio/wav";
import { resolveLineup } from "./characters";
import { spokenTurns, toMarkdown } from "./format";
import type { GenerateUsage } from "./gemini/client";
import { toGeminiError } from "./gemini/errors";
import type { DialogueGenerator, GenerateInput, ReplyResult } from "./gemini/generator";
import { MAX_TURNS, MIN_TURNS, REPLY_TURNS } from "./gemini/schema";
import type { TtsService } from "./gemini/tts";
import { runtimeLanguage, stringsFor } from "./i18n";
import { loadNoteImages, stripImageEmbeds, type NoteImage } from "./images";
import { MIN_INPUT_CHARS, normalizeReply, prepareInput } from "./input";
import type { LoadedMemory, MemoryStore, MemoryUse } from "./memory-store";
import type { DialogueUi, Environment, LaunchSource, NoteRef, NoteStore, Notifier, SecretStore, SettingsStore } from "./ports";
import type { ImageConfirmChoice } from "./ui/types";
import type { Strings } from "./i18n";
import { TimingTrace, type TimingLog } from "./timing";
import type { CharacterSpec, Dialogue, Lang, Turn } from "./types";
import type { DialogueView } from "./ui/types";
import type { NoteWriter } from "./writer";

/**
 * - "text": show the banter first; reading aloud is an optional extra.
 * - "voice": read-aloud launch — wait on a loading screen until the voice is ready, then reveal the
 *   bubbles in step with the audio.
 */
export type LaunchMode = "text" | "voice";

interface DialogueSession {
  /** Bumped on every generation; late results with an old id are discarded (design doc §5.2). */
  id: number;
  mode: LaunchMode;
  sourceFile: NoteRef;
  input: string;
  truncated: boolean;
  /** Sendable vault images found in the input. Empty when the note has none. */
  images: NoteImage[];
  /** Whether this generation may send `images`. Set by the photo confirmation. */
  includeImages: boolean;
  lineup: readonly [CharacterSpec, CharacterSpec];
  /** Memory folder and note kind for this banter, or null when memory is off (or the note is inside that folder). */
  memory: MemoryUse | null;
  dialogue?: Dialogue;
  /**
   * The input the current banter was generated from, memory snapshot included. The reply reuses it as is:
   * reading memory again would pick up today's record written by this very banter, and an identical prompt
   * prefix can hit Gemini's implicit cache (feature: reply, dd §3).
   */
  lastInput?: GenerateInput;
  /** A reply is being generated (R-2: no second one meanwhile). */
  replying: boolean;
  saved: boolean;
  /** The block written by save(), and when: replaced by the version with the reply (R-9). */
  savedBlock?: string;
  savedAt?: Date;
  /** Per-turn WAV clips for the current dialogue (F-6.7). Cleared on regenerate. */
  audio?: { key: string; clips: Uint8Array[] };
}

/** What the controller works with (doc/feature/platform-ports/dd.md §5). The plugin builds it in main.ts. */
export interface ControllerDeps {
  settings: SettingsStore;
  secrets: Pick<SecretStore, "get">;
  generator: DialogueGenerator;
  tts: TtsService;
  writer: NoteWriter;
  memory: MemoryStore;
  notes: Pick<NoteStore, "resolveLink" | "readBinary">;
  ui: DialogueUi;
  notifier: Notifier;
  env: Environment;
  /** Replaced in tests. Defaults to new AudioPlayer(). */
  createPlayer?: () => AudioPlayer;
  /** Where the wait-time marks go (a rotated file in the plugin). Nothing is recorded when absent. */
  timing?: TimingLog;
}

/** One `llm_usage` line per model call: token counts only, so input and output cost can be told apart. */
function recordUsage(trace: TimingTrace, label = "llm_usage"): (usage: GenerateUsage) => void {
  let attempt = 0;
  return (u) =>
    trace.mark(label, `attempt=${++attempt} in=${u.promptTokens} out=${u.outputTokens} thoughts=${u.thoughtsTokens}`);
}

/** Plugin-wide cache of the latest clips, keyed by dialogue + voice settings (design doc §5.9). */
const AUDIO_CACHE_SIZE = 5;

/**
 * DialogueController (design doc §2.2): runs one banter from start to close.
 * Owns the session; tells the modal what to show; asks the generator / TTS / writer to do the work.
 */
export class DialogueController {
  private session: DialogueSession | null = null;
  private modal: DialogueView | null = null;
  private nextId = 1;
  private player: AudioPlayer | null = null;
  private speakToken = 0;
  private readonly audioCache = new Map<string, Uint8Array[]>();
  private memoryWrites: Promise<void> = Promise.resolve();
  private nextTrace = 1;

  constructor(private readonly deps: ControllerDeps) {}

  /** A new timed run. Started after the billing confirm, so the wait for the user's click is not counted. */
  private trace(name: string): TimingTrace {
    return new TimingTrace(this.deps.timing, name, this.nextTrace++);
  }

  private get settings() {
    return this.deps.settings.get();
  }

  /** Language of everything a launch shows (the plugin's language setting; see runtimeLanguage). */
  private get lang(): Lang {
    return runtimeLanguage(this.settings.language, this.deps.env.uiLanguage);
  }

  private get rt(): Strings {
    return stringsFor(this.lang);
  }

  async start(source: LaunchSource, mode: LaunchMode = "text"): Promise<void> {
    const file = source.note;
    const selection = source.selection;
    const prepared = prepareInput(selection || source.text, {
      fromSelection: selection.length > 0,
      maxChars: this.settings.maxInputChars,
    });
    if (!prepared.ok) {
      this.deps.notifier.notify(this.rt.tooShort);
      return;
    }
    if (!this.deps.secrets.get().trim()) {
      this.deps.notifier.notify(this.rt.noKey);
      this.openSettings();
      return;
    }
    if (mode === "voice" && !this.settings.tts.enabled) {
      this.deps.notifier.notify(this.rt.ttsOff);
      return;
    }

    const loaded = await loadNoteImages(this.deps.notes, file.path, prepared.text);
    if (loaded.skipped > 0) this.deps.notifier.notify(this.rt.imagesSkipped(loaded.skipped));

    let includeImages = false;
    if (loaded.images.length > 0) {
      const choice = await this.deps.ui.confirmImages({ count: loaded.images.length }, this.rt);
      if (choice === "cancel") return;
      includeImages = choice === "photos";
      if (!includeImages && stripImageEmbeds(prepared.text).length < MIN_INPUT_CHARS) {
        this.deps.notifier.notify(this.rt.tooShort);
        return;
      }
    }

    this.close();
    if (mode === "voice" && !(await this.approveVoice(`${MIN_TURNS}–${MAX_TURNS}`))) return;

    const lineup = resolveLineup(this.settings.lineup);
    const memoryUse = await this.deps.memory.useFor(file).catch((e: unknown) => {
      console.warn("[angel-and-devil] could not decide whether to use memory", e);
      return null;
    });
    this.session = {
      id: 0,
      mode,
      sourceFile: file,
      input: prepared.text,
      truncated: prepared.truncated,
      images: loaded.images,
      includeImages,
      lineup,
      memory: memoryUse,
      replying: false,
      saved: false,
    };
    this.modal = this.deps.ui.openDialogue(
      {
        onSave: () => void this.save(),
        onRetry: () => void this.generate(),
        onRegenerate: () => void this.generate(),
        onOpenSettings: () => this.openSettings(),
        onSpeak: () => void this.speak(),
        onStopAudio: () => this.stopAudio(),
        onReply: (text) => void this.reply(text),
        onClose: () => this.discard(),
      },
      {
        animation: this.settings.animation,
        avatarStyle: this.settings.avatarStyle,
        revealSpeed: this.settings.revealSpeed,
        tts: this.settings.tts.enabled,
        reply: this.settings.reply.enabled,
        lineup,
        strings: this.rt,
        lang: this.lang,
      },
    );
    await this.generate({ voiceApproved: mode === "voice", imagesApproved: true });
  }

  /**
   * ② / ③ / ⑥: (re)generates for the current session. In voice mode the voice is prepared too
   * before anything is shown. `voiceApproved` / `imagesApproved` skip the confirm when the launch already asked.
   */
  async generate(options: { voiceApproved?: boolean; imagesApproved?: boolean } = {}): Promise<void> {
    const session = this.session;
    const modal = this.modal;
    if (!session || !modal) return;

    if (session.images.length > 0 && !options.imagesApproved) {
      const choice = await this.askImages(session.images.length);
      if (this.session !== session) return;
      if (choice === "cancel") return;
      session.includeImages = choice === "photos";
    }

    let voice = session.mode === "voice";
    // Again / Retry in voice mode are new TTS calls: ask again (inside this click), or fall back to text.
    if (voice && !options.voiceApproved) voice = await this.approveVoice(`${MIN_TURNS}–${MAX_TURNS}`);
    if (this.session !== session) return;

    const trace = this.trace(voice ? "generate:voice" : "generate:text");
    const id = (session.id = this.nextId++);
    this.stopAudio();
    session.dialogue = undefined;
    session.lastInput = undefined;
    session.replying = false;
    session.saved = false;
    session.savedBlock = undefined;
    session.savedAt = undefined;
    session.audio = undefined;
    modal.showLoading({ voice });

    const s = this.settings;
    let memory: LoadedMemory | undefined;
    if (session.memory) {
      try {
        memory = await this.deps.memory.load(session.memory, session.sourceFile, session.lineup);
      } catch (e) {
        // Unreadable memory should not block the banter: go on without earlier memos.
        console.warn("[angel-and-devil] could not read memory", e);
        memory = { memos: {}, impressions: {}, count: 0 };
      }
      if (this.session?.id !== id) return;
      trace.mark("memory_loaded", `memos=${memory.count}`);
    }
    const input: GenerateInput = {
      text: session.input,
      language: s.language,
      rounds: s.rounds,
      model: s.textModel,
      lineup: session.lineup,
      memory:
        memory && session.memory
          ? { kind: session.memory.kind, memos: memory.memos, impressions: memory.impressions }
          : undefined,
      images: session.includeImages ? session.images : undefined,
    };
    let dialogue: Dialogue;
    trace.mark(
      "llm_start",
      `model=${s.textModel} memory=${input.memory ? "on" : "off"} noteChars=${session.input.length}`,
    );
    try {
      dialogue = await this.deps.generator.generate(input, { onUsage: recordUsage(trace) });
    } catch (e) {
      if (this.session?.id !== id) return;
      trace.mark("llm_failed", `kind=${toGeminiError(e).kind}`);
      modal.showError(toGeminiError(e));
      return;
    }
    if (this.session?.id !== id) return;
    trace.mark("llm_done", `turns=${dialogue.turns.length}`);
    session.dialogue = dialogue;
    session.lastInput = input;
    this.writeMemoryLater(session, input, dialogue, trace);
    const shown = { truncated: session.truncated, memoryCount: memory?.count ?? 0 };

    if (!voice) {
      modal.showDialogue(dialogue, { ...shown, reveal: "timer" });
      trace.mark("shown");
      if (s.tts.enabled && s.tts.autoplay) void this.speak();
      return;
    }

    // Voice mode: stay on the loading screen until the first turn's audio is ready.
    modal.setLoadingStep("voice");
    const token = ++this.speakToken;
    const clipPromises = await this.startDialogueAudio(session, dialogue, trace);
    if (this.session?.id !== id || this.speakToken !== token) return;
    const firstWav = await this.awaitFirstClip(clipPromises[0]);
    if (this.session?.id !== id || this.speakToken !== token) return;
    if (!firstWav) {
      // TTS failed (a notice was shown): fall back to the text banter.
      trace.mark("tts_failed");
      modal.showDialogue(dialogue, { ...shown, reveal: "timer" });
      return;
    }
    modal.showDialogue(dialogue, { ...shown, reveal: "audio" });
    await this.playSequence(session, dialogue, firstWav, clipPromises.slice(1), token, 0, trace);
  }

  /** ④: appends the banter to the note it was generated from. */
  async save(): Promise<void> {
    const session = this.session;
    if (!session?.dialogue || session.saved || session.savedBlock) return;
    const now = new Date();
    const block = toMarkdown(session.dialogue, this.settings.headingTemplate, now, session.lineup);
    // Remembered before the write, so a reply that lands meanwhile still finds the block to replace.
    session.savedBlock = block;
    session.savedAt = now;
    const result = await this.deps.writer.append(session.sourceFile, block);
    if (result === "not_found") {
      session.savedBlock = undefined;
      session.savedAt = undefined;
      this.deps.notifier.notify(this.rt.sourceMissing);
      return;
    }
    session.saved = true;
    this.modal?.setSaved();
    this.deps.notifier.notify(this.rt.savedNotice);
  }

  /**
   * Feature: reply. The user's one line after the banter; the pair answers with Counter → Lead.
   * Memory is rewritten (replacing today's record), a saved block is replaced, and audio is stitched on.
   */
  async reply(raw: string): Promise<void> {
    const session = this.session;
    const modal = this.modal;
    const before = session?.dialogue;
    if (!session || !modal || !before || !session.lastInput || before.reply || session.replying) return;
    const text = normalizeReply(raw);
    if (!text) return;
    session.replying = true;

    const s = this.settings;
    // Read-aloud launch: ask (and unlock audio on iOS) inside this click, before any other await.
    let voice = session.mode === "voice" && s.tts.enabled;
    if (voice) voice = await this.approveVoice(String(REPLY_TURNS));
    if (this.session !== session || session.dialogue !== before) return;

    const id = session.id;
    const trace = this.trace(voice ? "reply:voice" : "reply:text");
    this.stopAudio();
    modal.showReplyLoading(text);
    let result: ReplyResult;
    const base = session.lastInput;
    trace.mark("llm_start", `model=${base.model}`);
    try {
      result = await this.deps.generator.reply(
        { base, dialogue: before, replyText: text },
        { onUsage: recordUsage(trace) },
      );
    } catch (e) {
      if (this.session?.id !== id) return;
      session.replying = false;
      trace.mark("llm_failed", `kind=${toGeminiError(e).kind}`);
      modal.showReplyError(toGeminiError(e), text);
      return;
    }
    if (this.session?.id !== id) return;
    trace.mark("llm_done");

    const dialogue: Dialogue = { ...before, reply: { text, turns: result.turns } };
    session.dialogue = dialogue;
    session.replying = false;
    this.writeMemoryLater(session, base, dialogue, trace);
    if (session.savedBlock) void this.resave(session, dialogue);

    if (!voice) {
      modal.showReply(dialogue, { reveal: "timer" });
      if (s.tts.enabled && s.tts.autoplay) void this.speakReply(session, before, dialogue);
      return;
    }

    // Read-aloud launch: keep "thinking" until the first answer turn's voice is ready, then reveal with audio.
    const token = ++this.speakToken;
    const clipPromises = this.startReplyAudio(session, before, dialogue, trace);
    const firstWav = await this.awaitFirstClip(clipPromises[0]);
    if (this.session?.id !== id || session.dialogue !== dialogue || this.speakToken !== token) return;
    if (!firstWav) {
      trace.mark("tts_failed");
      modal.showReply(dialogue, { reveal: "timer" });
      return;
    }
    modal.showReply(dialogue, { reveal: "audio" });
    await this.playSequence(session, dialogue, firstWav, clipPromises.slice(1), token, dialogue.turns.length, trace);
  }

  /** ⑤: reads the current banter aloud (the 🔊 button), from the cache when possible. */
  async speak(): Promise<void> {
    const session = this.session;
    const dialogue = session?.dialogue;
    if (!session || !this.modal || !dialogue) return;
    const token = ++this.speakToken;
    const player = this.ensurePlayer();
    player.stop();
    // Unlock before the first await so it still counts as part of the click (iOS). With confirmation on,
    // the confirm dialog's OK click unlocks instead.
    if (!this.settings.tts.confirmEveryTime) player.unlock();

    const cached = await this.getCachedClips(session, dialogue);
    if (!cached && !(await this.approveVoice(String(spokenTurns(dialogue).length)))) return;
    if (this.session !== session || this.speakToken !== token) return;

    const trace = this.trace("speak");
    trace.mark("source", cached ? "cache" : "tts");
    if (!cached) this.modal.setAudioState("loading");
    const clipPromises = cached
      ? cached.map((wav) => Promise.resolve(wav))
      : await this.startDialogueAudio(session, dialogue, trace);
    if (this.session !== session || this.speakToken !== token) return;
    const firstWav = await this.awaitFirstClip(clipPromises[0]);
    if (this.session !== session || this.speakToken !== token) return;
    if (!firstWav) {
      trace.mark("tts_failed");
      this.modal.setAudioState("idle");
      return;
    }
    await this.playSequence(session, dialogue, firstWav, clipPromises.slice(1), token, 0, trace);
  }

  stopAudio(): void {
    this.speakToken++;
    this.player?.stop();
    this.modal?.setAudioState(this.session?.audio ? "ended" : "idle");
  }

  /** ⑥: closes the modal (if open) and forgets the session. */
  close(): void {
    const modal = this.modal;
    this.discard();
    modal?.dismiss();
  }

  // --- internals ---

  private ensurePlayer(): AudioPlayer {
    return (this.player ??= this.deps.createPlayer?.() ?? new AudioPlayer());
  }

  /**
   * Billing confirmation (F-6.2) and the iOS audio unlock. Call it before any other await in a click
   * handler where possible, so the unlock still counts as part of the user gesture.
   */
  private askImages(count: number): Promise<ImageConfirmChoice> {
    return this.deps.ui.confirmImages({ count }, this.rt);
  }

  private async approveVoice(turns: string): Promise<boolean> {
    const tts = this.settings.tts;
    const player = this.ensurePlayer();
    if (!tts.confirmEveryTime) {
      player.unlock();
      return true;
    }
    const { approved, dontAskAgain } = await this.deps.ui.confirmTts(
      { model: tts.model, turns },
      () => player.unlock(),
      this.rt,
    );
    if (approved && dontAskAgain) {
      // Same effect as turning off "Confirm every time" in the settings tab, where it can be turned back on.
      tts.confirmEveryTime = false;
      await this.deps.settings.save();
    }
    return approved;
  }

  private async getCachedClips(session: DialogueSession, dialogue: Dialogue): Promise<Uint8Array[] | undefined> {
    const key = await audioKey(dialogue, this.settings.tts);
    const cached = session.audio?.key === key ? session.audio.clips : this.audioCache.get(key);
    if (cached && cached.length > 0) {
      session.audio = { key, clips: cached };
      return cached;
    }
    return undefined;
  }

  /** Fires one TTS request per turn in parallel and wraps each result as WAV bytes. */
  private startTurnWavs(
    turns: Turn[],
    lineup: readonly [CharacterSpec, CharacterSpec],
    trace?: TimingTrace,
  ): Promise<Uint8Array>[] {
    trace?.mark("tts_start", `turns=${turns.length} model=${this.settings.tts.model}`);
    const promises = this.deps.tts.synthesizeTurns(turns, this.settings.tts, lineup).map((p, i) =>
      p.then(
        (clip) => {
          trace?.mark("tts_turn_ready", `turn=${i} pcmBytes=${clip.pcm.length}`);
          return pcmToWav(clip.pcm, clip.sampleRate, clip.channels);
        },
        (e: unknown) => {
          trace?.mark("tts_turn_failed", `turn=${i} kind=${toGeminiError(e).kind}`);
          throw e;
        },
      ),
    );
    // Prevent unhandled rejections if playback stops or an earlier turn fails before later promises are awaited.
    for (const p of promises) void p.catch(() => undefined);
    return promises;
  }

  /** Returns per-turn WAV promises for the dialogue (cache first), caching the full set once all turns arrive. */
  private async startDialogueAudio(
    session: DialogueSession,
    dialogue: Dialogue,
    trace?: TimingTrace,
  ): Promise<Promise<Uint8Array>[]> {
    const cached = await this.getCachedClips(session, dialogue);
    if (cached) {
      trace?.mark("tts_cache_hit");
      return cached.map((wav) => Promise.resolve(wav));
    }
    const key = await audioKey(dialogue, this.settings.tts);
    const promises = this.startTurnWavs(spokenTurns(dialogue), session.lineup, trace);
    void Promise.all(promises)
      .then((clips) => {
        this.remember(key, clips);
        if (this.session === session && session.dialogue === dialogue) {
          session.audio = { key, clips };
        }
      })
      .catch(() => undefined);
    return promises;
  }

  private async awaitFirstClip(first: Promise<Uint8Array> | undefined): Promise<Uint8Array | null> {
    if (!first) return null;
    try {
      return await first;
    } catch (e) {
      this.deps.notifier.notify(this.rt[`err_${toGeminiError(e).kind}`]);
      return null;
    }
  }

  /**
   * Plays `firstWav` immediately and queues `restPromises` in order as each turn finishes,
   * driving the modal by spoken-turn index (`offset + i`).
   */
  private async playSequence(
    session: DialogueSession,
    dialogue: Dialogue,
    firstWav: Uint8Array,
    restPromises: Promise<Uint8Array>[],
    token: number,
    offset = 0,
    trace?: TimingTrace,
  ): Promise<void> {
    const modal = this.modal;
    if (!modal) return;
    const current = () => this.session === session && session.dialogue === dialogue && this.speakToken === token;
    const speedMap = this.settings.tts.speed;
    const speed = speedMap[dialogue.language] ?? speedMap.en ?? 1.0;

    const playOne = async (wav: Uint8Array, turnIndex: number, onDone: () => void): Promise<boolean> => {
      try {
        await this.ensurePlayer().play(wav, speed, {
          onFrame: (level) => {
            if (current()) modal.setActiveTurn(offset + turnIndex, level);
          },
          onEnded: () => {
            if (current()) onDone();
          },
        });
        return true;
      } catch {
        // Playback refused (e.g. no user gesture on iOS): show the text instead.
        if (current()) modal.setAudioState("idle");
        return false;
      }
    };

    const advance = async (nextIndex: number): Promise<void> => {
      if (!current()) return;
      if (nextIndex > restPromises.length) {
        trace?.mark("play_ended");
        modal.setAudioState("ended");
        return;
      }
      modal.setActiveTurn(offset + nextIndex - 1, 0);
      let nextWav: Uint8Array;
      const waitStart = performance.now();
      try {
        nextWav = await restPromises[nextIndex - 1];
      } catch (e) {
        if (!current()) return;
        this.deps.notifier.notify(this.rt[`err_${toGeminiError(e).kind}`]);
        modal.setAudioState("idle");
        return;
      }
      if (!current()) return;
      // A gap between turns shows up here: how long playback waited for the next turn's audio.
      trace?.mark("play_turn", `turn=${nextIndex} waitedMs=${Math.round(performance.now() - waitStart)}`);
      await playOne(nextWav, nextIndex, () => void advance(nextIndex + 1));
    };

    const started = await playOne(firstWav, 0, () => void advance(1));
    if (started && current()) {
      trace?.mark("play_started", "FIRST SOUND");
      modal.setAudioState("playing");
    }
  }

  /**
   * Writes the memory of a banter (and of its reply, once there is one) with a call of its own, so it never
   * delays the audio. Runs after the banter is shown; no save needed. Writes run one after another, so a quick
   * "Again" or a reply replaces the earlier record instead of racing it.
   */
  private writeMemoryLater(session: DialogueSession, base: GenerateInput, dialogue: Dialogue, trace: TimingTrace): void {
    const use = session.memory;
    if (!use) return;
    const now = new Date();
    const lang = this.lang;
    const { sourceFile, lineup } = session;
    const generator = this.deps.generator;
    this.memoryWrites = this.memoryWrites
      .then(async () => {
        trace.mark("memo_start");
        const memory = await generator
          .writeMemory({ base, dialogue }, { onUsage: recordUsage(trace, "memo_usage") })
          .catch((e: unknown) => {
            console.warn("[angel-and-devil] could not write memory", e);
            return null;
          });
        if (!memory) {
          trace.mark("memo_failed");
          return;
        }
        trace.mark("memo_done");
        await this.deps.memory.record(use, sourceFile, lineup, memory, now, lang);
      })
      .catch((e: unknown) => {
        console.warn("[angel-and-devil] could not write memory", e);
        this.deps.notifier.notify(this.rt.memoryWriteFailed);
      });
  }

  /** Text mode with autoplay: reads just the answer to the reply aloud (R-11). */
  private async speakReply(session: DialogueSession, before: Dialogue, dialogue: Dialogue): Promise<void> {
    const modal = this.modal;
    if (!modal) return;
    const token = ++this.speakToken;
    const player = this.ensurePlayer();
    player.stop();
    if (!this.settings.tts.confirmEveryTime) player.unlock();
    if (!(await this.approveVoice(String(REPLY_TURNS)))) return;
    const current = () => this.session === session && session.dialogue === dialogue && this.speakToken === token;
    if (!current()) return;
    const trace = this.trace("speakReply");
    modal.setAudioState("loading");
    const clipPromises = this.startReplyAudio(session, before, dialogue, trace);
    const firstWav = await this.awaitFirstClip(clipPromises[0]);
    if (!current()) return;
    if (!firstWav) {
      trace.mark("tts_failed");
      modal.setAudioState("idle");
      return;
    }
    await this.playSequence(session, dialogue, firstWav, clipPromises.slice(1), token, dialogue.turns.length, trace);
  }

  /**
   * Synthesizes only the answer to the reply (two turns in parallel).
   * When the banter's audio is cached, appends the answer clips and caches the combined exchange,
   * so 🔊 replays everything without another call (R-11).
   */
  private startReplyAudio(
    session: DialogueSession,
    before: Dialogue,
    dialogue: Dialogue,
    trace?: TimingTrace,
  ): Promise<Uint8Array>[] {
    const reply = dialogue.reply;
    if (!reply) return [];
    const tts = this.settings.tts;
    const promises = this.startTurnWavs(reply.turns, session.lineup, trace);
    void Promise.all(promises)
      .then(async (replyClips) => {
        const beforeKey = await audioKey(before, tts);
        const banterClips = session.audio?.key === beforeKey ? session.audio.clips : this.audioCache.get(beforeKey);
        if (!banterClips) return;
        const whole = [...banterClips, ...replyClips];
        const key = await audioKey(dialogue, tts);
        this.remember(key, whole);
        if (this.session === session && session.dialogue === dialogue) session.audio = { key, clips: whole };
      })
      .catch(() => undefined);
    return promises;
  }

  /** Swaps the saved block for the version with the reply, keeping its heading time (R-9). */
  private async resave(session: DialogueSession, dialogue: Dialogue): Promise<void> {
    const old = session.savedBlock;
    if (!old) return;
    const block = toMarkdown(dialogue, this.settings.headingTemplate, session.savedAt ?? new Date(), session.lineup);
    session.savedBlock = block;
    const result = await this.deps.writer.replace(session.sourceFile, old, block);
    if (result === "not_found") {
      this.deps.notifier.notify(this.rt.sourceMissing);
      return;
    }
    this.deps.notifier.notify(result === "appended" ? this.rt.replyResaveAppended : this.rt.replySavedNotice);
  }

  private remember(key: string, clips: Uint8Array[]): void {
    this.audioCache.delete(key);
    this.audioCache.set(key, clips);
    while (this.audioCache.size > AUDIO_CACHE_SIZE) {
      const oldest = this.audioCache.keys().next().value;
      if (oldest === undefined) break;
      this.audioCache.delete(oldest);
    }
  }

  private discard(): void {
    this.speakToken++;
    this.player?.dispose();
    this.player = null;
    this.session = null;
    this.modal = null;
  }

  private openSettings(): void {
    this.close();
    this.deps.ui.openSettings();
  }
}

/** SHA-256 of everything that changes the audio (design doc §5.9). */
async function audioKey(dialogue: Dialogue, tts: { model: string; voices: object; styles: object }): Promise<string> {
  const text = JSON.stringify([tts.model, tts.voices, tts.styles, spokenTurns(dialogue)]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
