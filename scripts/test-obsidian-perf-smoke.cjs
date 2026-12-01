#!/usr/bin/env node
"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readManagedPlugins } = require("./obsidian-perf.cjs");
const support = require("./obsidian-perf-support.cjs");

const repoRoot = path.resolve(__dirname, "..");
const SENTINEL = "PRIVATE_SYNTHETIC_OBSIDIAN_PERF_SENTINEL";
const processes = new Set();

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function processGroupAlive(pid) {
  if (!pid) return false;
  try { process.kill(-pid, 0); return true; }
  catch (error) { return Boolean(error && error.code === "EPERM"); }
}

async function stopProcess(child, options = {}) {
  if (!child || !child.pid) return null;
  const pid = child.pid;
  const termMs = Number.isFinite(options.termMs) ? options.termMs : 5000;
  const killMs = Number.isFinite(options.killMs) ? options.killMs : 3000;
  const signalGroup = (signal) => {
    try { process.kill(-pid, signal); }
    catch { try { child.kill(signal); } catch {} }
  };
  if (processGroupAlive(pid) || (child.exitCode == null && child.signalCode == null)) signalGroup("SIGTERM");
  let deadline = Date.now() + termMs;
  while (Date.now() < deadline && (processGroupAlive(pid) || (child.exitCode == null && child.signalCode == null))) await sleep(50);
  if (processGroupAlive(pid) || (child.exitCode == null && child.signalCode == null)) {
    signalGroup("SIGKILL");
    deadline = Date.now() + killMs;
    while (Date.now() < deadline && (processGroupAlive(pid) || (child.exitCode == null && child.signalCode == null))) await sleep(50);
  }
  return processGroupAlive(pid) || (child.exitCode == null && child.signalCode == null)
    ? "owned process group did not exit within the cleanup bound"
    : null;
}

async function runOwnedProcess(command, args, options = {}, timeoutMs = 16 * 60_000) {
  let child;
  try { child = spawn(command, args, { ...options, detached: true }); }
  catch (error) { throw new Error(`smoke child could not be started (${error.code || "spawn-error"})`); }
  processes.add(child);
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const clean = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      child.removeListener("error", onError);
      child.removeListener("close", onClose);
      process.removeListener("SIGINT", onInterrupt);
      process.removeListener("SIGTERM", onTerminate);
      processes.delete(child);
    };
    const finish = async (error, outcome) => {
      if (settled) return;
      settled = true;
      clean();
      const cleanupError = await stopProcess(child);
      if (cleanupError) {
        reject(new Error(error ? `${error.message}; ${cleanupError}` : cleanupError));
      } else if (error) reject(error);
      else resolve(outcome);
    };
    const onError = (error) => { void finish(new Error(`smoke child could not be started (${error.code || "spawn-error"})`)); };
    const onClose = (code, signal) => {
      if (code === 0) void finish(null, { code, signal });
      else void finish(new Error(`smoke child failed (exit=${code == null ? "none" : code}, signal=${signal || "none"})`));
    };
    const onInterrupt = () => { void finish(new Error("smoke child interrupted by SIGINT")); };
    const onTerminate = () => { void finish(new Error("smoke child interrupted by SIGTERM")); };
    child.once("error", onError);
    child.once("close", onClose);
    process.once("SIGINT", onInterrupt);
    process.once("SIGTERM", onTerminate);
    timer = setTimeout(() => { void finish(new Error(`synthetic profile smoke exceeded its ${Math.round(timeoutMs / 60_000)} minute bound`)); }, timeoutMs);
  });
}

async function withPrivateRoot(work) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "obsidian-perf-smoke-"));
  fs.chmodSync(root, 0o700);
  let result;
  let workError = null;
  try { result = await work(root); }
  catch (error) { workError = error; }
  let cleanupError = null;
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
  catch { cleanupError = new Error("synthetic smoke scratch root could not be removed"); }
  if (workError && cleanupError) throw new Error(`${workError.message}; ${cleanupError.message}`);
  if (workError) throw workError;
  if (cleanupError) throw cleanupError;
  return result;
}

async function main() {
  return withPrivateRoot(async (root) => {
    const source = path.join(root, "synthetic-vault");
    const output = path.join(root, "report.json");
    const managed = readManagedPlugins();
    const fixture = support.writeSyntheticVault(source, managed);
    if (!fixture.vimrcPlugin) throw new Error("synthetic profile smoke requires the installed obsidian-vimrc-support plugin to exercise the public ]s mapping");
    fs.appendFileSync(path.join(source, fixture.otherPath), `\n${SENTINEL}\n`);
    const nodeMajor = Number(process.versions.node.split(".")[0]);
    const nodeFlags = nodeMajor === 20 ? ["--experimental-websocket"] : [];
    const script = path.join(repoRoot, "scripts", "obsidian-perf.cjs");
    const args = ["-a", process.execPath, ...nodeFlags, script, "--executable", "/snap/obsidian/current/app/obsidian", "--vault", source, "--output", output, "--runs", "1", "--warmups", "0"];
    await runOwnedProcess("xvfb-run", args, { cwd: repoRoot, stdio: "inherit" }, 16 * 60_000);
    const report = JSON.parse(fs.readFileSync(output, "utf8"));
    const serialized = JSON.stringify(report);
    if (report.schemaVersion !== 1 || report.scenarios.length !== 3) throw new Error("synthetic report did not contain the full schema-v1 scenario matrix");
    if (serialized.includes(SENTINEL) || serialized.includes(source) || serialized.includes("Bob profiler fixed sentence.")) throw new Error("synthetic report contains private fixture or gesture text");
    for (const scenario of report.scenarios) {
      if (!scenario.startup.coldProcessLaunchMs || !scenario.startup.rendererReloadToPluginsReadyMs || !scenario.startup.obsidianVersion) throw new Error("synthetic report is missing startup timing or Obsidian version");
      if (!scenario.scratchFixture.fingerprint || scenario.scratchFixture.fingerprint !== report.input.profileFixtureFingerprint) throw new Error("synthetic scenarios did not share the frozen fixture");
      for (const operation of scenario.operations.supported) {
        if (!scenario.measurements.steadyState[operation] || scenario.measurements.steadyState[operation].summary.count !== 1) throw new Error("synthetic report is missing a supported gesture sample");
      }
    }
    console.log("Synthetic real-Obsidian profile passed: three scenarios, public gesture postconditions, frozen input, schema and sentinel checks.");
    console.log(`Instrumentation incomplete hooks: ${[...new Set(report.scenarios.flatMap((scenario) => scenario.instrumentation.incomplete))].join(", ") || "none"}`);
  });
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : "synthetic profile smoke failed");
    process.exitCode = 1;
  });
}

module.exports = { main, processGroupAlive, runOwnedProcess, stopProcess, withPrivateRoot };
