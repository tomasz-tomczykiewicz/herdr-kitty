// Parsing and buffering of `simctl spawn <udid> log show --style compact` output.
// Plain ES module: runs in QuickJS inside Herdr and in Node.

const LINE = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3})\s+\S+\s+(.*?)\[\d+:[0-9a-fA-F]+\]\s?(.*)$/;
const PREFIX = /^(?:\([^)]*\)\s+)?flutter: ?/;
// Color codes (logger packages): `log show` prints ESC as the text \134^[; a raw ESC too.
const COLOR = /(?:\\134\^\[|\x1b)\[[0-9;]*[A-Za-z]/g;
// Other bytes come as \NNN octal (a backslash is \134); a run of them may be one UTF-8 character.
const OCTAL = /(?:\\[0-7]{3})+/g;

function decodeOctal(s) {
  return s.replace(OCTAL, (run) => {
    const bytes = run.slice(1).split("\\").map((o) => parseInt(o, 8));
    try {
      return decodeURIComponent(bytes.map((b) => "%" + b.toString(16).padStart(2, "0")).join(""));
    } catch {
      return String.fromCharCode(...bytes); // not valid UTF-8: one character per byte
    }
  });
}
const clean = (s) => decodeOctal(s.replace(COLOR, ""));

export function parseLog(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (m) {
      out.push({ ts: m[1], time: m[1].slice(11, 19), proc: m[2].trim(), text: clean(m[3]).replace(PREFIX, "") });
    } else if (out.length) {
      out[out.length - 1].text += "\n" + clean(line);
    } // else: header or noise before the first entry
  }
  // Blank lines between entries (and the final newline) are not part of a message.
  for (const e of out) e.text = e.text.replace(/\s+$/, "");
  return out;
}

export function createBuffer(cap = 2000) {
  let list = [];
  let last = null; // survives clear() as a floor
  let seen = new Map(); // proc+text key at `last` → how many were appended; survives clear() too
  const key = (e) => e.proc + "\u0000" + e.text;

  return {
    // A poll repeats the lines at `last`; identical lines in one millisecond are still distinct,
    // so the n-th copy of a key in this batch is new only when fewer than n were appended before.
    append(entries) {
      let batch = new Map(); // key → copies at `last` met in this call
      for (const e of entries) {
        if (last !== null && e.ts < last) continue;
        if (e.ts !== last) {
          last = e.ts;
          seen = new Map();
          batch = new Map();
        }
        const k = key(e), n = (batch.get(k) ?? 0) + 1;
        batch.set(k, n);
        if (n <= (seen.get(k) ?? 0)) continue;
        seen.set(k, n);
        list.push(e);
      }
      if (list.length > cap) list = list.slice(list.length - cap);
    },
    clear() {
      list = [];
    },
    entries: () => list,
    lastTs: () => last,
    processes: () => [...new Set(list.map((e) => e.proc))], // from current entries, first-seen order
    view({ query, proc } = {}) {
      const q = (query || "").toLowerCase();
      return list.filter((e) => (!proc || e.proc === proc) && (!q || e.text.toLowerCase().includes(q)));
    },
  };
}

const pad = (n) => String(n).padStart(2, "0");

function fmt(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// Local-time `--start` argument: the later of lastTs (whole seconds) and now - 2 min.
export function startArg(lastTs, nowMs) {
  const floor = fmt(nowMs - 120000);
  const last = lastTs ? lastTs.slice(0, 19) : null;
  return last && last > floor ? last : floor;
}

// How many rows `text` takes when wrapped at `cols` characters (a list row's height).
// cols <= 0 (Wrap off, or width not known yet): one row per line, never cut.
export function rowLines(text, cols) {
  let n = 0;
  for (const line of String(text).split("\n")) n += cols > 0 ? Math.max(1, Math.ceil(line.length / cols)) : 1;
  return n;
}

// The rows themselves: each line cut every `cols` characters (same count as rowLines).
export function wrapLines(text, cols) {
  const out = [];
  for (const line of String(text).split("\n")) {
    if (!(cols > 0) || line.length <= cols) { out.push(line); continue; }
    for (let i = 0; i < line.length; i += cols) out.push(line.slice(i, i + cols));
  }
  return out;
}

// Characters in the widest line of any of `texts` (how wide an unwrapped list must be).
export function longestLine(texts) {
  let n = 0;
  for (const t of texts) for (const line of String(t).split("\n")) if (line.length > n) n = line.length;
  return n;
}
