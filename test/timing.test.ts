import { describe, expect, it } from "vitest";
import { type LogFileStore, RotatingLog, TimingTrace } from "../src/timing";

/** In-memory files, with the same semantics as the adapter (append creates, rename replaces nothing). */
class MemoryFiles implements LogFileStore {
  readonly files = new Map<string, string>();
  failAppend = false;

  async size(path: string): Promise<number | null> {
    const text = this.files.get(path);
    return text === undefined ? null : new TextEncoder().encode(text).length;
  }
  async append(path: string, text: string): Promise<void> {
    if (this.failAppend) throw new Error("disk full");
    this.files.set(path, (this.files.get(path) ?? "") + text);
  }
  async rename(from: string, to: string): Promise<void> {
    const text = this.files.get(from);
    if (text === undefined) throw new Error("missing");
    if (this.files.has(to)) throw new Error("exists");
    this.files.set(to, text);
    this.files.delete(from);
  }
  async remove(path: string): Promise<void> {
    this.files.delete(path);
  }
}

const PATH = "plugins/aad/timing.log";

describe("RotatingLog", () => {
  it("appends one line per write, adding the newline", async () => {
    const files = new MemoryFiles();
    const log = new RotatingLog(files, PATH, 1000);
    log.write("a");
    log.write("b\n");
    await log.flush();
    expect(files.files.get(PATH)).toBe("a\nb\n");
  });

  it("moves the file to .1 before it would pass the limit, and starts a new one", async () => {
    const files = new MemoryFiles();
    const log = new RotatingLog(files, PATH, 10);
    for (const line of ["aaaa", "bbbb", "cccc"]) log.write(line); // 5 bytes each
    await log.flush();
    expect(files.files.get(`${PATH}.1`)).toBe("aaaa\nbbbb\n");
    expect(files.files.get(PATH)).toBe("cccc\n");
  });

  it("keeps one backup: the older one is replaced, so the log stays bounded", async () => {
    const files = new MemoryFiles();
    const log = new RotatingLog(files, PATH, 10);
    for (let i = 0; i < 20; i++) log.write(`line${String(i).padStart(2, "0")}`); // 7 bytes each
    await log.flush();
    expect([...files.files.keys()].sort()).toEqual([PATH, `${PATH}.1`]);
    for (const text of files.files.values()) expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(10);
    expect(files.files.get(PATH)).toBe("line19\n");
    expect(files.files.get(`${PATH}.1`)).toBe("line18\n");
  });

  it("counts bytes, not characters, for multi-byte text", async () => {
    const files = new MemoryFiles();
    const log = new RotatingLog(files, PATH, 12);
    log.write("あいう"); // 9 bytes + newline = 10
    log.write("えお"); // 6 + 1 = 7 -> would pass 12
    await log.flush();
    expect(files.files.get(`${PATH}.1`)).toBe("あいう\n");
    expect(files.files.get(PATH)).toBe("えお\n");
  });

  it("continues from the size of an existing file", async () => {
    const files = new MemoryFiles();
    files.files.set(PATH, "12345678\n"); // 9 bytes already there
    const log = new RotatingLog(files, PATH, 12);
    log.write("abcd"); // 5 bytes -> 14 > 12
    await log.flush();
    expect(files.files.get(`${PATH}.1`)).toBe("12345678\n");
    expect(files.files.get(PATH)).toBe("abcd\n");
  });

  it("writes a line longer than the limit into an empty file rather than looping", async () => {
    const files = new MemoryFiles();
    const log = new RotatingLog(files, PATH, 4);
    log.write("this is longer than the limit");
    await log.flush();
    expect(files.files.get(PATH)).toBe("this is longer than the limit\n");
    expect(files.files.has(`${PATH}.1`)).toBe(false);
  });

  it("drops a line that cannot be written and goes on with the next", async () => {
    const files = new MemoryFiles();
    const log = new RotatingLog(files, PATH, 1000);
    files.failAppend = true;
    log.write("lost");
    await log.flush();
    files.failAppend = false;
    log.write("kept");
    await log.flush();
    expect(files.files.get(PATH)).toBe("kept\n");
  });
});

describe("TimingTrace", () => {
  const lines = () => {
    const out: string[] = [];
    return { out, log: { write: (line: string) => void out.push(line) } };
  };

  it("writes a begin line and then each mark with the time since the start", () => {
    const { out, log } = lines();
    const trace = new TimingTrace(log, "generate:voice", 7);
    trace.mark("llm_done", "turns=5");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z #7 generate:voice \+\d+ms begin$/);
    expect(out[1]).toMatch(/ #7 generate:voice \+\d+ms llm_done turns=5$/);
  });

  it("does nothing without a log", () => {
    expect(() => new TimingTrace(undefined, "x", 1).mark("y")).not.toThrow();
  });
});
