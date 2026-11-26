// Scans a Claude Code transcript for PR mentions outside the Herdr window (run with node),
// so multi-MB transcripts never reach the UI thread. Resumes from <state file>: reads only
// bytes added since the last run, up to the last complete line.
//
//   node scan-cli.mjs <transcript.jsonl> <state.json>   →  {"state": <scanner state>}

import { openSync, readSync, fstatSync, closeSync, readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createScanner } from "./prs.js";

// Bump when the scanner's rules change: saved states from older rules are rescanned.
const VERSION = 4;

const [transcript, stateFile] = process.argv.slice(2);
let saved = null;
try { saved = JSON.parse(readFileSync(stateFile, "utf8")); } catch { saved = null; }

let fd;
try { fd = openSync(transcript, "r"); } catch {
  process.stdout.write(JSON.stringify({ state: createScanner().state() }));
  process.exit(0);
}
const size = fstatSync(fd).size;
const resume = saved && saved.v === VERSION && saved.path === transcript && saved.offset <= size;
const scanner = createScanner(resume ? saved.scanner : null);
let offset = resume ? saved.offset : 0;

// Read new bytes in chunks; feed complete lines only.
const CHUNK = 8 * 1024 * 1024;
let pending = Buffer.alloc(0);
let pos = offset;
while (pos < size) {
  const buf = Buffer.alloc(Math.min(CHUNK, size - pos));
  const n = readSync(fd, buf, 0, buf.length, pos);
  if (n <= 0) break;
  pos += n;
  const data = Buffer.concat([pending, buf.subarray(0, n)]);
  const cut = data.lastIndexOf(0x0a);
  if (cut < 0) { pending = data; continue; }
  scanner.feed(data.subarray(0, cut).toString("utf8"));
  pending = data.subarray(cut + 1);
}
closeSync(fd);
offset = pos - pending.length; // everything before the unfinished line is done

const state = scanner.state();
try {
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile + ".tmp", JSON.stringify({ v: VERSION, path: transcript, offset, scanner: state }));
  renameSync(stateFile + ".tmp", stateFile);
} catch {}
process.stdout.write(JSON.stringify({ state }));
