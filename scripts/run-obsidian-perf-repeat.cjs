#!/usr/bin/env node
"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const profiler = require("./obsidian-perf.cjs");
const support = require("./obsidian-perf-support.cjs");

const repoRoot = path.resolve(__dirname, "..");
const RUNS = 10;
const WARMUPS = 3;
const MAX_LOAD = 5;
const LOAD_CHECK_INTERVAL_MS = 60_000;
const REQUIRED_LOW_LOAD_CHECKS = 3;
const MAX_LOAD_WAIT_MS = 120 * 60_000;
const PROCESS_STOP_BOUND_MS = 10_000;
const OUTPUT_STEM = "obsidian-perf-repeat";
const IDENTITY_FIELDS = Object.freeze([
  "input.effectiveDay",
  "input.fingerprint",
  "input.sourceConfigurationFingerprint",
  "input.configurationFingerprint",
  "input.profileFixtureFingerprint",
  "input.dataviewPillsEnabled",
  "provenance.nodeVersion",
  "provenance.obsidianVersion",
  "provenance.bobVersion",
  "provenance.bobExecutableSha256",
  "provenance.pluginSourceSha",
  "provenance.pluginSourceDirty",
  "provenance.toolSourceSha256",
  "provenance.managedBuildHashes",
  "configuration.measurementRuns",
  "configuration.warmups",
]);
const HELP = [
  "Usage: node scripts/run-obsidian-perf-repeat.cjs OPTIONS",
  "",
  "Run two comparable, full three-scenario Obsidian profiler matrices.",
  "The driver freezes one private vault snapshot and fixture date for both runs.",
  "It publishes nothing unless both matrices pass and their provenance matches.",
  "",
  "Options:",
  "  -b, --bob-binary PATH     Bob executable (required)",
  "  -e, --executable PATH     Obsidian Electron executable (required)",
  "  -f, --fixture-date DATE   Freeze the daily-note date (default: today)",
  "  -h, --help                Print this help and exit",
  "  -o, --output-dir PATH     Destination for sanitized reports (required)",
  "  -v, --vault PATH          Source Obsidian vault (required; copied read-only)",
  "",
  `Each run uses ${RUNS} measured samples and ${WARMUPS} warmups per supported operation.`,
  `Before each matrix, the 1-minute host load average must remain below ${MAX_LOAD} for ${REQUIRED_LOW_LOAD_CHECKS} checks; waiting is bounded to 120 minutes.`,
].join("\n");

function parseArgs(argv) {
  const args = { bobBinary: null, executable: null, fixtureDate: null, help: false, outputDir: null, vault: null };
  const list = Array.isArray(argv) ? argv : [];
  for (let i = 0; i < list.length; i += 1) {
    const token = list[i];
    const value = (name) => {
      const result = list[++i];
      if (!result || result.startsWith("-")) throw new Error(`${name} requires a value`);
      return result;
    };
    if (token === "-b" || token === "--bob-binary") args.bobBinary = value("--bob-binary");
    else if (token === "-e" || token === "--executable") args.executable = value("--executable");
    else if (token === "-f" || token === "--fixture-date") args.fixtureDate = value("--fixture-date");
    else if (token === "-h" || token === "--help") args.help = true;
    else if (token === "-o" || token === "--output-dir") args.outputDir = value("--output-dir");
    else if (token === "-v" || token === "--vault") args.vault = value("--vault");
    else throw new Error(`unknown option ${token}`);
  }
  if (args.fixtureDate && !profiler.isValidDateStamp(args.fixtureDate)) throw new Error("--fixture-date must be a real date in YYYY-MM-DD format");
  if (!args.help) {
    for (const key of ["bobBinary", "executable", "outputDir", "vault"]) if (!args[key]) throw new Error(`--${key === "bobBinary" ? "bob-binary" : key === "outputDir" ? "output-dir" : key} is required`);
  }
  return args;
}

function getPath(object, dotted) {
  return dotted.split(".").reduce((value, key) => value && value[key], object);
}

function identityFor(report) {
  return Object.fromEntries(IDENTITY_FIELDS.map((field) => [field, getPath(report, field)]));
}

function assertComparableReports(first, second) {
  const left = identityFor(first);
  const right = identityFor(second);
  const required = ["input.effectiveDay", "input.fingerprint", "input.configurationFingerprint", "input.profileFixtureFingerprint", "provenance.obsidianVersion", "provenance.bobExecutableSha256", "provenance.pluginSourceSha", "provenance.toolSourceSha256", "provenance.managedBuildHashes"];
  if (required.some((key) => left[key] == null || left[key] === "")) throw new Error("repeat matrices are missing required provenance fields");
  const mismatches = Object.keys(left).filter((key) => JSON.stringify(left[key]) !== JSON.stringify(right[key]));
  if (mismatches.length) throw new Error(`repeat matrices do not share provenance: ${mismatches.join(", ")}`);
  if (first.schemaVersion !== 1 || second.schemaVersion !== 1) throw new Error("repeat matrices must use report schema v1");
  const expectedScenarios = support.SCENARIO_NAMES;
  for (const [index, report] of [first, second].entries()) {
    if (!Array.isArray(report.scenarios) || JSON.stringify(report.scenarios.map((scenario) => scenario.id)) !== JSON.stringify(expectedScenarios)) {
      throw new Error(`matrix ${index + 1} is missing the full scenario set`);
    }
    for (const scenario of report.scenarios) {
      for (const operation of scenario.operations.supported) {
        const row = scenario.measurements.steadyState[operation];
        if (!row || !Array.isArray(row.samplesMs) || row.samplesMs.length < RUNS || row.summary.count !== row.samplesMs.length) {
          throw new Error(`matrix ${index + 1} has incomplete samples for ${scenario.id}/${operation}`);
        }
      }
    }
    const privacy = report.privacy || {};
    if (Object.values(privacy).some((value) => value !== false)) throw new Error(`matrix ${index + 1} did not affirm all report privacy checks`);
  }
  return left;
}

function comparisonSummary(first, second) {
  const rows = [];
  for (let scenarioIndex = 0; scenarioIndex < first.scenarios.length; scenarioIndex += 1) {
    const a = first.scenarios[scenarioIndex];
    const b = second.scenarios[scenarioIndex];
    for (const operation of a.operations.supported) {
      const firstStats = a.measurements.steadyState[operation].summary;
      const secondStats = b.measurements.steadyState[operation].summary;
      const delta = firstStats.medianMs === 0 ? null : Number(((secondStats.medianMs - firstStats.medianMs) / firstStats.medianMs * 100).toFixed(2));
      rows.push({ scenario: a.id, operation, run1: firstStats, run2: secondStats, medianDeltaPercent: delta });
    }
  }
  return rows;
}

function reportMarkdown(report) {
  return profiler.makeMarkdown(report);
}

function comparisonMarkdown(identity, rows, reports) {
  const lines = [
    "# Obsidian profiler repeat comparison",
    "",
    `Fixture date: ${identity["input.effectiveDay"]}; fixture fingerprint: ${identity["input.profileFixtureFingerprint"]}.`,
    `Input: ${identity["input.fingerprint"]}; config: ${identity["input.configurationFingerprint"]}; Bob: ${identity["provenance.bobVersion"]}; Obsidian: ${identity["provenance.obsidianVersion"]}.`,
    `Both matrices use ${RUNS} measured samples and ${WARMUPS} warmups. CPU and Long Task values include profiler and CDP overhead.`,
    "",
    "| Scenario | Operation | Run 1 median (ms) | Run 2 median (ms) | Median change |",
    "| --- | --- | ---: | ---: | ---: |",
  ];
  for (const row of rows) lines.push(`| ${row.scenario} | ${row.operation} | ${row.run1.medianMs.toFixed(2)} | ${row.run2.medianMs.toFixed(2)} | ${row.medianDeltaPercent == null ? "n/a" : `${row.medianDeltaPercent}%`} |`);
  lines.push("", "## Startup, idle, and Long Tasks", "");
  for (const report of reports) {
    lines.push(`### ${report.runLabel}`, "", "| Scenario | Cold process (ms) | Renderer reload (ms) | Idle CPU (ms) | Long Tasks >50 ms |", "| --- | ---: | ---: | ---: | ---: |");
    for (const scenario of report.report.scenarios) {
      const idle = (scenario.startup.idleCpuAttribution || []).reduce((sum, item) => sum + item.selfTimeMs, 0);
      lines.push(`| ${scenario.id} | ${scenario.startup.coldProcessLaunchMs.toFixed(2)} | ${scenario.startup.rendererReloadToPluginsReadyMs.toFixed(2)} | ${idle.toFixed(2)} | ${scenario.longTasks.overall.count} |`);
    }
    lines.push("");
  }
  const baseline = reports[0].report.scenarios.find((scenario) => scenario.id === "all-enabled");
  const ablated = reports[0].report.scenarios.find((scenario) => scenario.id === "without-metadata-menu-and-copy-chips");
  if (baseline && ablated) {
    const removed = baseline.enablement.enabledPluginIds.filter((id) => !ablated.enablement.enabledPluginIds.includes(id));
    lines.push("## Actual ablation", "", `The enabled-plugin difference from all-enabled to the ablation is: ${removed.join(", ") || "none"}. Absent-by-design plugins: ${ablated.enablement.absentByDesignIds.join(", ") || "none"}. This reports scenario composition only; it does not attribute a speedup to plugin removal.`, "");
  }
  lines.push("## Attribution and limitations", "", "CPU attribution is leaf-frame self time. The rows below show the first run's steady-state CPU totals by bucket; `unknown` remains explicitly unassigned.", "");
  for (const scenario of reports[0].report.scenarios) {
    const totals = new Map();
    for (const sample of scenario.cpuAttributionByWindow.filter((item) => item.phase === "steady-state")) {
      for (const bucket of sample.selfTime) totals.set(bucket.bucket, (totals.get(bucket.bucket) || 0) + bucket.selfTimeMs);
    }
    const ordered = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const total = ordered.reduce((sum, [, ms]) => sum + ms, 0);
    const unknown = totals.get("unknown") || 0;
    lines.push(`- **${scenario.id}:** ${ordered.slice(0, 8).map(([bucket, ms]) => `${bucket} ${ms.toFixed(2)} ms`).join(", ") || "no CPU samples"}; unknown ${total ? (unknown / total * 100).toFixed(1) : "0.0"}% by self time.`);
  }
  const variation = rows.map((row) => Math.abs(row.medianDeltaPercent || 0));
  lines.push("", `Largest absolute median difference across measured operations: ${Math.max(0, ...variation).toFixed(2)}%.`, "", "These measurements compare two runs on the same host and frozen input. They do not claim a product speedup or predict Mac memory-pressure behavior.", "");
  return `${lines.join("\n")}\n`;
}

function assertNoPrivateData(serialized, forbiddenValues) {
  const leaks = forbiddenValues.filter((value) => value && value.length > 2 && serialized.includes(value));
  if (leaks.length) throw new Error("sanitized reports contain a private path or fixture marker; no files were published");
}

function assertOutputFilesAvailable(outputDir) {
  fs.mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  const files = [
    `${OUTPUT_STEM}-1.json`, `${OUTPUT_STEM}-1.md`,
    `${OUTPUT_STEM}-2.json`, `${OUTPUT_STEM}-2.md`,
    `${OUTPUT_STEM}-comparison.json`, `${OUTPUT_STEM}-comparison.md`,
  ].map((name) => path.join(outputDir, name));
  const existing = files.filter((file) => fs.existsSync(file));
  if (existing.length) throw new Error("output directory already contains one or more repeat report files; choose a new directory");
  return files;
}

function writePublishedFiles(files, contents) {
  const created = [];
  try {
    for (let i = 0; i < files.length; i += 1) {
      fs.writeFileSync(files[i], contents[i], { flag: "wx", mode: 0o600 });
      created.push(files[i]);
    }
  } catch (error) {
    for (const file of created) fs.rmSync(file, { force: true });
    throw error;
  }
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function waitForStableLoad(options = {}) {
  const readLoad = options.readLoad || (() => os.loadavg()[0]);
  const sleepFor = options.sleep || sleep;
  const interval = options.intervalMs ?? LOAD_CHECK_INTERVAL_MS;
  const required = options.requiredChecks ?? REQUIRED_LOW_LOAD_CHECKS;
  const maxWait = options.maxWaitMs ?? MAX_LOAD_WAIT_MS;
  const deadline = Date.now() + maxWait;
  let consecutive = 0;
  while (Date.now() <= deadline) {
    const load = Number(readLoad());
    if (!Number.isFinite(load) || load < 0) throw new Error("host load could not be measured");
    consecutive = load < MAX_LOAD ? consecutive + 1 : 0;
    console.log(`Load gate: ${load.toFixed(2)}; low-load checks ${consecutive}/${required}.`);
    if (consecutive >= required) return { maxLoad: MAX_LOAD, checks: consecutive };
    if (Date.now() + interval > deadline) break;
    await sleepFor(interval);
  }
  throw new Error("host load did not remain below the repeat-run limit within 120 minutes");
}

function safePrivateRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bob-obsidian-perf-repeat-"));
  fs.chmodSync(root, 0o700);
  fs.writeFileSync(path.join(root, ".bob-obsidian-perf-repeat-owned"), "1\n", { mode: 0o600 });
  return root;
}

function cleanupPrivateRoot(root) {
  if (!root || !path.basename(root).startsWith("bob-obsidian-perf-repeat-")) return "repeat root ownership could not be verified";
  try {
    if (!fs.readFileSync(path.join(root, ".bob-obsidian-perf-repeat-owned"), "utf8").startsWith("1")) return "repeat root ownership marker is missing";
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    return fs.existsSync(root) ? "repeat root could not be removed" : null;
  } catch { return "repeat root could not be removed"; }
}

function validatePrerequisites(args) {
  for (const [name, file] of [["Bob executable", args.bobBinary], ["Obsidian executable", args.executable]]) {
    try { fs.accessSync(file, fs.constants.X_OK); } catch { throw new Error(`${name} is unavailable`); }
  }
  const probe = spawnSync("bwrap", ["--ro-bind", "/", "/", "--unshare-net", "--", "true"], { encoding: "utf8", timeout: 10_000 });
  if (probe.status !== 0) throw new Error("bubblewrap with a private network namespace is required");
  const obsidian = spawnSync(args.executable, ["--help"], { encoding: "utf8", timeout: 20_000, maxBuffer: 1024 * 1024 });
  if (/unable to find Obsidian/i.test(`${obsidian.stdout || ""}\n${obsidian.stderr || ""}`)) throw new Error("pass the Obsidian Electron executable, not the CLI shim");
}

function launchMatrix(args, snapshot, reportPath, runNumber) {
  const profilerPath = path.join(repoRoot, "scripts", "obsidian-perf.cjs");
  const fixtureDate = args.fixtureDate;
  const argv = [
    "-a", process.execPath, "--experimental-websocket", profilerPath,
    "--vault", snapshot, "--bob-binary", args.bobBinary, "--executable", args.executable,
    "--output", reportPath, "--runs", String(RUNS), "--warmups", String(WARMUPS), "--fixture-date", fixtureDate,
  ];
  console.log(`Starting full profiler matrix ${runNumber} of 2 (${RUNS} measured samples, ${WARMUPS} warmups).`);
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn("xvfb-run", argv, { cwd: repoRoot, stdio: "inherit", detached: true }); }
    catch (error) { reject(new Error(`profiler matrix ${runNumber} could not start (${error.code || "spawn-error"})`)); return; }
    let settled = false;
    const finish = async (error, value) => {
      if (settled) return;
      settled = true;
      child.removeListener("error", onError);
      child.removeListener("close", onClose);
      process.removeListener("SIGINT", onInterrupt);
      process.removeListener("SIGTERM", onTerminate);
      const stopError = await stopChild(child);
      if (stopError) reject(new Error(error ? `${error.message}; ${stopError}` : stopError));
      else if (error) reject(error);
      else resolve(value);
    };
    const onError = (error) => { void finish(new Error(`profiler matrix ${runNumber} could not start (${error.code || "spawn-error"})`)); };
    const onClose = (code, signal) => code === 0
      ? void finish(null, { code, signal })
      : void finish(new Error(`profiler matrix ${runNumber} failed (exit=${code == null ? "none" : code}, signal=${signal || "none"})`));
    const onInterrupt = () => { try { process.kill(-child.pid, "SIGINT"); } catch {} void finish(new Error("repeat profiling was interrupted by SIGINT")); };
    const onTerminate = () => { try { process.kill(-child.pid, "SIGTERM"); } catch {} void finish(new Error("repeat profiling was interrupted by SIGTERM")); };
    child.once("error", onError);
    child.once("close", onClose);
    process.once("SIGINT", onInterrupt);
    process.once("SIGTERM", onTerminate);
  });
}

async function stopChild(child) {
  if (!child || !child.pid) return null;
  const alive = () => {
    try { process.kill(-child.pid, 0); return true; }
    catch (error) { return Boolean(error && error.code === "EPERM"); }
  };
  const signal = (name) => { try { process.kill(-child.pid, name); } catch {} };
  if (alive() || (child.exitCode == null && child.signalCode == null)) signal("SIGTERM");
  const deadline = Date.now() + PROCESS_STOP_BOUND_MS / 2;
  while (Date.now() < deadline && (alive() || (child.exitCode == null && child.signalCode == null))) await sleep(100);
  if (alive() || (child.exitCode == null && child.signalCode == null)) signal("SIGKILL");
  const killDeadline = Date.now() + PROCESS_STOP_BOUND_MS / 2;
  while (Date.now() < killDeadline && (alive() || (child.exitCode == null && child.signalCode == null))) await sleep(100);
  return alive() || (child.exitCode == null && child.signalCode == null) ? "owned profiler process group did not exit within the cleanup bound" : null;
}

async function run(args) {
  const sourceVault = fs.realpathSync(args.vault);
  if (!fs.statSync(sourceVault).isDirectory()) throw new Error("source vault is not a directory");
  args.bobBinary = fs.realpathSync(args.bobBinary);
  args.executable = fs.realpathSync(args.executable);
  const outputDir = path.resolve(args.outputDir);
  const outputFiles = assertOutputFilesAvailable(outputDir);
  validatePrerequisites(args);
  args.fixtureDate ||= profiler.dateStamp(new Date());
  const root = safePrivateRoot();
  let error = null;
  try {
    const snapshot = path.join(root, "input");
    const frozen = profiler.prepareFrozenInput(sourceVault, root, args.fixtureDate);
    if (frozen.vault !== snapshot) throw new Error("profiler frozen input path did not match the private repeat root");
    const frozenBefore = support.hashFiles(snapshot, () => true);
    const runs = [];
    for (let index = 0; index < 2; index += 1) {
      await waitForStableLoad();
      const reportPath = path.join(root, `matrix-${index + 1}.json`);
      await launchMatrix(args, snapshot, reportPath, index + 1);
      const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
      const markdownPath = path.join(root, `matrix-${index + 1}.md`);
      const markdown = fs.readFileSync(markdownPath, "utf8");
      runs.push({ runLabel: `Run ${index + 1}`, report, markdown });
      const frozenAfter = support.hashFiles(snapshot, () => true);
      if (frozenBefore.sha256 !== frozenAfter.sha256 || frozenBefore.fileCount !== frozenAfter.fileCount) throw new Error(`frozen vault input changed during matrix ${index + 1}`);
      if (index === 0) console.log("First matrix passed; its sanitized report remains private until the repeat comparison passes.");
    }
    const identity = assertComparableReports(runs[0].report, runs[1].report);
    const comparison = comparisonSummary(runs[0].report, runs[1].report);
    const comparisonReport = {
      schemaVersion: 1,
      tool: "obsidian-perf-repeat",
      generatedAt: new Date().toISOString(),
      sharedIdentity: identity,
      loadGate: { threshold: MAX_LOAD, consecutiveChecks: REQUIRED_LOW_LOAD_CHECKS, intervalMs: LOAD_CHECK_INTERVAL_MS },
      reports: runs.map((item) => ({ run: item.runLabel, generatedAt: item.report.generatedAt, elapsedMs: item.report.elapsedMs })),
      measurements: comparison,
      privacy: { noteTextIncluded: false, noteNamesIncluded: false, absolutePrivatePathsIncluded: false, rawProfilesIncluded: false, errorsIncluded: false },
    };
    const comparisonMd = comparisonMarkdown(identity, comparison, runs);
    const forbidden = [sourceVault, root, os.homedir(), os.tmpdir(), "PRIVATE_SYNTHETIC_OBSIDIAN_PERF_SENTINEL", "Bob profiler fixed sentence."];
    const outputs = [
      JSON.stringify(runs[0].report, null, 2), runs[0].markdown,
      JSON.stringify(runs[1].report, null, 2), runs[1].markdown,
      JSON.stringify(comparisonReport, null, 2), comparisonMd,
    ];
    for (const content of outputs) assertNoPrivateData(content, forbidden);
    writePublishedFiles(outputFiles, outputs);
    console.log(`Published two comparable matrices and their comparison to ${outputDir}.`);
    return { files: outputFiles, identity, comparison };
  } catch (caught) {
    error = caught;
    throw caught;
  } finally {
    const cleanupError = cleanupPrivateRoot(root);
    if (cleanupError && !error) throw new Error(cleanupError);
    if (cleanupError && error) console.error(cleanupError);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return 0; }
  await run(args);
  return 0;
}

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    const safe = support.sanitizeReport(String(error && error.message || "repeat profiler failed"), [os.homedir(), os.tmpdir(), "/tmp"]);
    console.error(`repeat profiler failed; no reports were published (${safe})`);
    process.exitCode = 1;
  });
}

module.exports = {
  HELP,
  IDENTITY_FIELDS,
  MAX_LOAD,
  RUNS,
  WARMUPS,
  assertComparableReports,
  assertNoPrivateData,
  comparisonMarkdown,
  comparisonSummary,
  identityFor,
  parseArgs,
  waitForStableLoad,
};
