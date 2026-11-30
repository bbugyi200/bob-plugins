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

async function stopProcess(child) {
  if (!child || child.exitCode != null || child.signalCode != null) return;
  try { process.kill(-child.pid, "SIGTERM"); } catch {}
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && child.exitCode == null && child.signalCode == null) await sleep(100);
  if (child.exitCode == null && child.signalCode == null) {
    try { process.kill(-child.pid, "SIGKILL"); } catch {}
    while (child.exitCode == null && child.signalCode == null) await sleep(100);
  }
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "obsidian-perf-smoke-"));
  fs.chmodSync(root, 0o700);
  try {
    const source = path.join(root, "synthetic-vault");
    const output = path.join(root, "report.json");
    const managed = readManagedPlugins();
    const fixture = support.writeSyntheticVault(source, managed);
    fs.appendFileSync(path.join(source, fixture.otherPath), `\n${SENTINEL}\n`);
    const nodeMajor = Number(process.versions.node.split(".")[0]);
    const nodeFlags = nodeMajor === 20 ? ["--experimental-websocket"] : [];
    const script = path.join(repoRoot, "scripts", "obsidian-perf.cjs");
    const args = ["-a", process.execPath, ...nodeFlags, script, "--executable", "/snap/obsidian/current/app/obsidian", "--vault", source, "--output", output, "--runs", "1", "--warmups", "0"];
    const child = spawn("xvfb-run", args, { cwd: repoRoot, detached: true, stdio: "inherit" });
    processes.add(child);
    const outcome = await new Promise((resolve, reject) => {
      const timer = setTimeout(async () => { await stopProcess(child); reject(new Error("synthetic profile smoke exceeded its 16 minute bound")); }, 16 * 60_000);
      child.once("error", reject);
      child.once("close", (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
    }).finally(() => processes.delete(child));
    if (outcome.code !== 0) throw new Error("synthetic profile smoke failed");
    const report = JSON.parse(fs.readFileSync(output, "utf8"));
    const serialized = JSON.stringify(report);
    if (report.schemaVersion !== 1 || report.scenarios.length !== 3) throw new Error("synthetic report did not contain the full schema-v1 scenario matrix");
    if (serialized.includes(SENTINEL) || serialized.includes(source) || serialized.includes("Bob profiler fixed sentence.")) throw new Error("synthetic report contains private fixture or gesture text");
    for (const scenario of report.scenarios) {
      if (!scenario.startup.coldProcessLaunchMs || !scenario.startup.rendererReloadToPluginsReadyMs) throw new Error("synthetic report is missing startup timing");
      for (const operation of scenario.operations.supported) {
        if (!scenario.measurements.steadyState[operation] || scenario.measurements.steadyState[operation].summary.count !== 1) throw new Error("synthetic report is missing a supported gesture sample");
      }
    }
    console.log("Synthetic real-Obsidian profile passed: three scenarios, gesture postconditions, schema and sentinel checks.");
    console.log(`Instrumentation incomplete hooks: ${[...new Set(report.scenarios.flatMap((scenario) => scenario.instrumentation.incomplete))].join(", ") || "none"}`);
  } finally {
    await Promise.all([...processes].map((child) => stopProcess(child)));
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    catch { throw new Error(`could not remove the synthetic smoke fixture at ${root}`); }
  }
}

process.once("SIGINT", () => { for (const child of processes) { try { process.kill(-child.pid, "SIGINT"); } catch {} } });
process.once("SIGTERM", () => { for (const child of processes) { try { process.kill(-child.pid, "SIGTERM"); } catch {} } });

main().catch((error) => {
  console.error(error && error.message ? error.message : "synthetic profile smoke failed");
  process.exitCode = 1;
});
