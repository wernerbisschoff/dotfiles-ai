/**
 * Shared paths, identity, and small readers for pi-timeline.
 *
 * Imported by both `index.ts` (inside Pi) and `cli.mjs` (plain node), so this
 * module stays dependency-free and side-effect-free: nothing here touches disk
 * until a caller asks for it.
 */

import { execFileSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** 5 minutes: enough to bound a killed session, cheap enough to ignore. */
export const HEARTBEAT_MS =
  Number(process.env.PI_TIMELINE_HEARTBEAT_MS) || 5 * 60 * 1000;

export const DATA_DIR =
  process.env.PI_TIMELINE_DIR ??
  path.join(
    process.env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share"),
    "pi-timeline",
  );

export const DISABLED_FILE = path.join(DATA_DIR, "disabled");
export const IDENTITY_FILE = path.join(DATA_DIR, "identity.json");
export const PROJECTS_FILE = path.join(DATA_DIR, "projects.json");
const BRANCHES_DIR = path.join(DATA_DIR, "branches");
/** Review notes sit beside the events, but `purge --all` never deletes them. */
export const REVIEWS_DIR = "reviews";

/** Capture day directories are named by UTC date. */
export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

let identity;

/**
 * Device id and project-hash salt, created once on first use.
 *
 * The salt is what keeps the log from leaking directory names: without it the
 * project hashes cannot be reversed by hashing candidate paths.
 */
export function loadIdentity() {
  if (identity) return identity;
  try {
    const parsed = JSON.parse(readFileSync(IDENTITY_FILE, "utf8"));
    if (typeof parsed?.deviceId === "string" && typeof parsed?.salt === "string") {
      identity = { deviceId: parsed.deviceId, salt: parsed.salt };
      return identity;
    }
  } catch {
    // First run, or a truncated identity: fall through and write a fresh one.
  }
  const created = { deviceId: randomUUID(), salt: randomBytes(32).toString("hex") };
  writeAtomic(IDENTITY_FILE, `${JSON.stringify(created, null, 2)}\n`);
  identity = created;
  return identity;
}

/** Opaque, salted project id. The raw directory never leaves this function. */
export function projectIdFor(cwd) {
  return createHmac("sha256", loadIdentity().salt).update(cwd).digest("hex").slice(0, 16);
}

/** Snapshot a Git branch without putting its name or path into the event log. */
export function branchIdFor(cwd) {
  let ref;
  try {
    ref = execFileSync("git", ["symbolic-ref", "--quiet", "HEAD"], {
      cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 500,
    }).trim();
  } catch {
    return undefined; // Detached HEAD, missing Git, or a directory outside a repo.
  }
  if (!ref.startsWith("refs/heads/")) return undefined;
  const name = ref.slice("refs/heads/".length);
  const id = createHmac("sha256", loadIdentity().salt).update(`branch\0${name}`).digest("hex").slice(0, 16);
  const file = path.join(BRANCHES_DIR, `${id}.json`);
  try {
    // One file per ID so simultaneous writers cannot lose other branch labels.
    if (!existsSync(file)) writeAtomic(file, `${JSON.stringify(name)}\n`);
  } catch {
    // A missing label must not suppress the run event.
  }
  return id;
}

export function branchLabel(id) {
  if (!/^[0-9a-f]{16}$/.test(id)) return undefined;
  try {
    const name = JSON.parse(readFileSync(path.join(BRANCHES_DIR, `${id}.json`), "utf8"));
    if (typeof name === "string" && !/[\x00-\x1f\x7f]/.test(name)) return name;
  } catch {
    // A copied or partially purged log may not have its label files.
  }
  return `branch:${id.slice(0, 6)}`;
}

/**
 * Display name for a project, taken from its directory so nobody has to
 * aliase by hand: the enclosing repo's folder if there is one, else the
 * session's own folder. Like the hash, this stays out of the event log.
 */
export function projectNameFor(cwd) {
  let dir = cwd;
  // A .git entry is a directory in a clone and a file in a worktree; either
  // way the repo is the folder that holds it.
  for (let depth = 0; depth < 32; depth += 1) {
    if (existsSync(path.join(dir, ".git"))) return cleanName(path.basename(dir));
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return cleanName(path.basename(cwd));
}

function cleanName(name) {
  return name.replace(/^\.+/, "").trim().slice(0, 40) || undefined;
}

/** Capture on unless the env kill switch or the sentinel file says otherwise. */
export function captureEnabled() {
  if (process.env.PI_TIMELINE === "off") return false;
  return !existsSync(DISABLED_FILE);
}

/** Display map only: a project without an alias still captures, as `proj:xxxxxx`. */
export function readProjects() {
  try {
    const parsed = JSON.parse(readFileSync(PROJECTS_FILE, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function projectLabel(hash) {
  return readProjects()[hash] ?? `proj:${hash.slice(0, 6)}`;
}

/**
 * Remember the directory-derived name once. An explicit `alias` always wins,
 * and a read-only data dir must never break capture, so failures are silent.
 */
export function rememberProject(hash, name) {
  if (!name) return;
  try {
    const projects = readProjects();
    if (projects[hash]) return;
    projects[hash] = name;
    writeAtomic(PROJECTS_FILE, `${JSON.stringify(projects, null, 2)}\n`);
  } catch {
    // Naming is cosmetic; losing it costs a `proj:xxxxxx` label, nothing more.
  }
}

export function writeAtomic(file, contents) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, contents, { mode: 0o600 });
  renameSync(tmp, file);
}

export function dayDir(day) {
  return path.join(DATA_DIR, day);
}

export function readJsonl(file) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const records = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // A killed process can leave a partial last line. Skip it; the event is
      // simply not observed rather than guessed at.
    }
  }
  return records;
}

/** Every captured record, oldest file first. Small enough to read whole. */
export function readAll() {
  let days;
  try {
    days = readdirSync(DATA_DIR).filter((name) => DAY_PATTERN.test(name)).sort();
  } catch {
    return [];
  }
  const records = [];
  for (const day of days) {
    let names;
    try {
      names = readdirSync(dayDir(day)).filter((name) => name.endsWith(".jsonl")).sort();
    } catch {
      continue;
    }
    for (const name of names) records.push(...readJsonl(path.join(dayDir(day), name)));
  }
  return records;
}

export function todayEventCount(now = new Date()) {
  return readAll().filter((record) => record.ts?.startsWith(now.toISOString().slice(0, 10)))
    .length;
}
