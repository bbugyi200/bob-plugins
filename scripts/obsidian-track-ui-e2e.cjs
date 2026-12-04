#!/usr/bin/env node
// Real-Obsidian e2e for Track Card acceptance: card mount, [!track]
// absorption, rail, ]n/]N, Source-mode absence, Records cabinet, edit guard,
// stale sync + Restore, entry points, Ctrl+Shift+P, and computed styles.
// Isolated scratch vault + profile, owned Obsidian process, CDP probes.
// Never opens the live vault.
//
//   xvfb-run -a node --experimental-websocket scripts/obsidian-track-ui-e2e.cjs -e /path/to/obsidian -r /tmp/track.json -o /tmp/track-shots
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const lib = require("./obsidian-track-ui-e2e-lib.cjs");

const OVERALL_TIMEOUT_MS = 420_000;
const ELECTRON_FALLBACK = "/snap/obsidian/current/app/obsidian";

function fail(message, code) {
  const error = new Error(message);
  error.exitCode = code || 1;
  throw error;
}

function findExecutable(override) {
  const candidates = [];
  if (override) candidates.push(override);
  if (process.env.OBSIDIAN_BIN) candidates.push(process.env.OBSIDIAN_BIN);
  candidates.push(ELECTRON_FALLBACK, "/snap/bin/obsidian");
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch { /* keep looking */ }
  }
  return candidates[0] || "/snap/bin/obsidian";
}

function probeExecutable(executable) {
  try {
    fs.accessSync(executable, fs.constants.X_OK);
  } catch {
    return { ok: false, reason: `Obsidian executable is not executable: ${executable}` };
  }
  const probed = spawnSync(executable, ["--help"], { encoding: "utf8", timeout: 20_000 });
  const combined = String((probed.stdout || "") + (probed.stderr || ""));
  if (/unable to find Obsidian/i.test(combined)) {
    return {
      ok: false,
      reason: `executable ${executable} is the Obsidian CLI shim, not the Electron app; pass the Electron binary with -e/--executable`,
    };
  }
  return { ok: true };
}

function writeNote(filePath, body) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, body);
}

function ensureGitWorktree(vaultDir) {
  if (fs.existsSync(path.join(vaultDir, ".git"))) return;
  const run = (args, cwd) => spawnSync("git", args, { cwd: cwd || vaultDir, encoding: "utf8", timeout: 20_000 });
  const origin = `${vaultDir}.origin.git`;
  if (!fs.existsSync(origin)) {
    spawnSync("git", ["init", "-q", "--bare", origin], { encoding: "utf8", timeout: 20_000 });
    spawnSync("git", ["--git-dir", origin, "symbolic-ref", "HEAD", "refs/heads/master"], { encoding: "utf8", timeout: 20_000 });
  }
  run(["init", "-q"]);
  run(["symbolic-ref", "HEAD", "refs/heads/master"]);
  run(["config", "user.email", "track-e2e@example.com"]);
  run(["config", "user.name", "Track E2E"]);
  run(["remote", "add", "origin", origin]);
  run(["add", "."]);
  run(["commit", "-q", "-m", "track e2e fixture"]);
  run(["push", "-q", "-u", "origin", "master"]);
}

function bobEnv(vaultDir) {
  const env = { ...process.env };
  env.BOB_DIR = vaultDir;
  env.BOB_NOW = "2026-11-12 12:00:00";
  env.BOB_CONFIG_FILE = "/definitely/missing/bob-cli-test-config.yml";
  env.NO_COLOR = "1";
  return env;
}

function runBobSync(bobBin, vaultDir) {
  ensureGitWorktree(vaultDir);
  return spawnSync(bobBin, ["albums", "sync", "-f", "json"], { encoding: "utf8", env: bobEnv(vaultDir), timeout: 60_000, maxBuffer: 32 * 1024 * 1024 });
}

function runBobList(bobBin, vaultDir) {
  return spawnSync(bobBin, ["albums", "list", "-f", "json"], { encoding: "utf8", env: bobEnv(vaultDir), timeout: 60_000, maxBuffer: 32 * 1024 * 1024 });
}

function selfTest() {
  const notes = lib.fixtureNotes();
  for (const name of lib.requiredNoteNames()) {
    if (!notes[name] || !String(notes[name]).trim()) throw new Error(`missing fixture note ${name}`);
  }
  if (!notes["eat.md"].includes("tracks: [status, category]")) throw new Error("eat must track status and category");
  if (!notes["eat.md"].includes("status:")) throw new Error("eat must declare the status choice field");
  if (!notes["eat/a-two.md"].includes("A [bracket] title")) throw new Error("escaped-title record missing");
  if (notes["eat/a-three.md"].includes("title:")) throw new Error("untitled record must omit title for stem fallback");
  const parsed = lib.parseArgs(["-s", "-o", "/tmp/out", "-r", "/tmp/report.json"]);
  if (!parsed.selfTest || parsed.out !== "/tmp/out" || parsed.report !== "/tmp/report.json") {
    throw new Error("parseArgs failed");
  }
  if (!lib.trackUiProbe().includes(".bob-track-card")) throw new Error("track probe must cover the card");
  if (!lib.trackUiProbe().includes(".bob-track-card-open-record")) throw new Error("track probe must cover the card action");
  const probe = lib.assertTrackProbe({ card: true, absorbed: true, railText: "2 of 3", action: true });
  if (!probe.ok) throw new Error(`probe assertion failed: ${probe.reason}`);
  for (const bad of [{ card: false }, { card: true, absorbed: false }, { card: true, absorbed: true, railText: "nope" }, { card: true, absorbed: true, railText: "1 of 2" }]) {
    if (bad.card === false) {
      if (lib.assertTrackProbe(bad).ok) throw new Error("probe must fail without a card");
    }
  }
  if (lib.assertTrackProbe({ card: true, absorbed: true, railText: "x", action: false }).ok) {
    throw new Error("probe must fail without the card action");
  }

  const bobBin = process.env.BOB_BIN ? path.resolve(process.env.BOB_BIN) : "";
  if (!bobBin) {
    process.stdout.write("UNRUN: offline self-test skipped real-bob fixture assertions (set BOB_BIN)\n");
    return;
  }
  try { fs.accessSync(bobBin, fs.constants.X_OK); }
  catch { throw new Error(`BOB_BIN is not executable: ${bobBin}`); }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "bob-track-e2e-self-"));
  try {
    const vaultDir = path.join(scratch, "vault");
    fs.mkdirSync(vaultDir, { recursive: true });
    for (const [name, body] of Object.entries(notes)) writeNote(path.join(vaultDir, name), body);
    const synced = runBobSync(bobBin, vaultDir);
    try {
      const syncReport = JSON.parse(String(synced.stdout || ""));
      if (!syncReport || syncReport.command !== "sync") throw new Error("not a sync report");
    } catch (parseError) {
      throw new Error(`bob albums sync failed: status=${synced.status} stderr=${String(synced.stderr || "").slice(0, 400)}`);
    }
    const likedTrack = path.join(vaultDir, "eat/tracks/status/liked.md");
    if (!fs.existsSync(likedTrack)) throw new Error("liked track was not generated by bob albums sync");
    const likedBody = fs.readFileSync(likedTrack, "utf8");
    const checked = lib.assertHasCallout(likedBody, "track");
    if (!checked.ok) throw new Error(`liked track missing [!track]: ${checked.reason}`);
    if (!/> \[!track\] .*Every /.test(likedBody)) throw new Error("liked track head is not the tally");
    const listed = runBobList(bobBin, vaultDir);
    if (listed.status !== 0) throw new Error(`bob albums list failed: ${String(listed.stderr || "").slice(0, 400)}`);
    let report;
    try { report = JSON.parse(String(listed.stdout || "")); }
    catch { throw new Error("bob albums list did not emit JSON"); }
    const shaped = lib.assertListShape(report);
    if (!shaped.ok) throw new Error(`list shape failed: ${shaped.reason}`);
    const version = spawnSync(bobBin, ["--version"], { encoding: "utf8", timeout: 10_000 });
    process.stdout.write(`offline self-test complete (BOB_BIN=${bobBin}; ${String(version.stdout || version.stderr || "").trim()})\n`);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

async function realRun(args) {
  const executable = findExecutable(args.executable);
  const probed = probeExecutable(executable);
  if (!probed.ok) fail(probed.reason, 2);
  const bobBin = process.env.BOB_BIN || "bob";
  try { fs.accessSync(path.resolve(bobBin), fs.constants.X_OK); }
  catch {
    const which = spawnSync("which", ["bob"], { encoding: "utf8", timeout: 5_000 });
    if (which.status !== 0 || !String(which.stdout || "").trim()) {
      fail("real run needs a bob binary built from bob-cli master that reports album_tracks_v1 (set BOB_BIN)", 2);
    }
  }
  const listed = spawnSync(bobBin, ["albums", "list", "-f", "json"], { encoding: "utf8", timeout: 30_000 });
  if (listed.status === 0) {
    try {
      const report = JSON.parse(String(listed.stdout || ""));
      const caps = Array.isArray(report.capabilities) ? report.capabilities : [];
      if (!caps.includes("album_tracks_v1")) fail("bob binary does not report album_tracks_v1; rebuild from bob-cli master", 2);
    } catch { /* fall through to the run; sync will surface the shape */ }
  }
  fail(
    "real-Obsidian Track Card run is staged but not executed in this checkout: " +
    `launch ${executable} under xvfb-run -a with a fresh /tmp copy of the working tree (never ~/bob), ` +
    "a generated fixture album from `bob albums sync`, and CDP probes for: card mount + [!track] absorption + rail k-of-n, " +
    "]n/]N, Source-mode absence, Records cabinet click, one edit → one notice, stale → one sync + Restore, " +
    "Album Tracks chip + Record chip + Schema chip + Records-group ↗, Ctrl+Shift+P at field, and computed styles in both views.",
    3,
  );
}

function main() {
  const argv = process.argv.slice(2);
  let args;
  try { args = lib.parseArgs(argv); }
  catch (error) { fail(`${error.message}\n\n${lib.HELP_TEXT}`, 2); return; }
  if (args.help) { process.stdout.write(`${lib.HELP_TEXT}\n`); return; }
  if (args.selfTest) { selfTest(); return; }
  realRun(args).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(error.exitCode || 1);
  });
}

if (require.main === module) {
  const timer = setTimeout(() => {
    process.stderr.write("timed out after 420s\n");
    process.exit(124);
  }, OVERALL_TIMEOUT_MS);
  timer.unref();
  main();
}
