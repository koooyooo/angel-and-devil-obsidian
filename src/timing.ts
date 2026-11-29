/**
 * Timing log for finding out where the read-aloud wait goes. No Obsidian here: the file access sits behind
 * LogFileStore (src/platform/obsidian/logfile.ts). Lines carry only labels, counts and milliseconds, never
 * note text, spoken text or the API key.
 */

/** Where trace lines go. write() never throws and never blocks the caller. */
export interface TimingLog {
  write(line: string): void;
}

/** The few file operations RotatingLog needs. Paths are vault-adapter paths. */
export interface LogFileStore {
  /** Size in bytes, or null when the file does not exist. */
  size(path: string): Promise<number | null>;
  /** Appends to the file, creating it when missing. */
  append(path: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/** The current file never grows past this; with the one backup the log takes twice this at most. */
export const LOG_MAX_BYTES = 64 * 1024;

const encoder = new TextEncoder();

/**
 * Size-rotated log file: when the next line would push `path` past `maxBytes`, `path` becomes `path.1`
 * (replacing the older backup) and a fresh file starts. Writes run one after another; a failure drops that
 * line and nothing else (a log must not break the banter).
 */
export class RotatingLog implements TimingLog {
  private queue: Promise<void> = Promise.resolve();
  /** Size of the current file as far as we know; null = ask the store. */
  private size: number | null = null;

  constructor(
    private readonly store: LogFileStore,
    private readonly path: string,
    private readonly maxBytes = LOG_MAX_BYTES,
  ) {}

  write(line: string): void {
    this.queue = this.queue.then(() => this.append(line)).catch(() => {
      this.size = null;
    });
  }

  /** Resolves when everything written so far has reached the file (for tests). */
  flush(): Promise<void> {
    return this.queue;
  }

  private async append(line: string): Promise<void> {
    const text = line.endsWith("\n") ? line : `${line}\n`;
    const bytes = encoder.encode(text).length;
    if (this.size === null) this.size = (await this.store.size(this.path)) ?? 0;
    if (this.size > 0 && this.size + bytes > this.maxBytes) await this.rotate();
    await this.store.append(this.path, text);
    this.size += bytes;
  }

  private async rotate(): Promise<void> {
    const backup = `${this.path}.1`;
    if ((await this.store.size(backup)) !== null) await this.store.remove(backup);
    await this.store.rename(this.path, backup);
    this.size = 0;
  }
}

/**
 * One timed run (a launch, a 🔊 press, a reply): every mark() writes a line with the time since the trace began.
 * Without a log it does nothing, so callers need no checks.
 */
export class TimingTrace {
  private readonly startedAt = performance.now();

  constructor(
    private readonly log: TimingLog | undefined,
    private readonly name: string,
    private readonly id: number,
  ) {
    this.mark("begin");
  }

  mark(label: string, detail = ""): void {
    if (!this.log) return;
    const elapsed = Math.round(performance.now() - this.startedAt);
    const suffix = detail ? ` ${detail}` : "";
    this.log.write(`${new Date().toISOString()} #${this.id} ${this.name} +${elapsed}ms ${label}${suffix}`);
  }
}
