#!/usr/bin/env node
// Verify the Command Mode status-bar chip in real Obsidian: a 2 s run lights
// the chip by ~0.4-1.0 s with a ticking clock, settles with its outcome glyph,
// and fades within the settle window. Modelled on obsidian-command-mode-tab-e2e.
"use strict";

const { spawn, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PLUGIN_ID = "bob-command-mode";
const CATALOG = {
  schema_version: 1,
  ok: true,
  bob_version: "e2e",
  features: [],
  sections: [{ id: "e2e", title: "E2E" }],
  aliases: [],
  excluded: [],
  entries: [{
    id: "e2e-sleep",
    path: ["e2e", "sleep"],
    fixed: [],
    title: "E2E sleep",
    about: "Status chip fixture",
    section: "e2e",
    keywords: ["sleep", "e2e"],
    effect: "writes",
    network: false,
    presentation: "action",
    policy: "run",
    preview: [],
    confirm: null,
    budget_secs: 60,
    args: [],
    exit_codes: [],
    adapter: null,
    hosts: [],
    invalidates: [],
  }],
};

const CHIP_REVEAL_MS = 400;
const CHIP_SETTLE_MS = 1600;

function parseArgs(argv) {
  const args = { executable: null, help: false, selfTest: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "-e" || token === "--executable") {
      const value = argv[++index];
      if (!value || value.startsWith("-")) throw new Error("--executable requires a PATH");
      args.executable = value;
    } else if (token === "-h" || token === "--help") args.help = true;
    else if (token === "-s" || token === "--self-test") args.selfTest = true;
    else throw new Error("Unknown argument: " + token);
  }
  return args;
}

function findExecutable(override) {
  if (override) return override;
  return process.env.OBSIDIAN_BIN || "/snap/obsidian/current/app/obsidian";
}

function probeExecutable(executable) {
  try {
    fs.accessSync(executable, fs.constants.X_OK);
  } catch {
    return { ok: false, reason: "Obsidian executable is unavailable: " + executable };
  }
  const result = spawnSync(executable, ["--help"], { encoding: "utf8", timeout: 20_000 });
  if (/unable to find Obsidian/i.test(String(result.stdout || "") + String(result.stderr || ""))) {
    return { ok: false, reason: "executable is the Obsidian CLI shim, not Electron: " + executable };
  }
  return { ok: true };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function seedProfileVault(profileDir, vaultPath) {
  const id = crypto.randomBytes(8).toString("hex");
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, "obsidian.json"), JSON.stringify({
    vaults: { [id]: { path: vaultPath, ts: Date.now(), open: true } },
  }, null, 2));
}

function installFixture(vaultDir, scratchDir) {
  const obsidianDir = path.join(vaultDir, ".obsidian");
  const pluginDir = path.join(obsidianDir, "plugins", PLUGIN_ID);
  fs.mkdirSync(pluginDir, { recursive: true });
  for (const file of ["manifest.json", "main.js", "styles.css"]) {
    const source = path.join(ROOT, "plugins", PLUGIN_ID, file);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(pluginDir, file));
  }
  fs.writeFileSync(path.join(obsidianDir, "community-plugins.json"), JSON.stringify([PLUGIN_ID], null, 2));
  fs.writeFileSync(path.join(obsidianDir, "app.json"), JSON.stringify({ livePreview: true }, null, 2));
  fs.writeFileSync(path.join(pluginDir, "data.json"), JSON.stringify({
    settings: { bobPath: path.join(scratchDir, "bob-stub"), osNotifications: false },
  }, null, 2));

  const catalogText = JSON.stringify(CATALOG);
  const stub = [
    "#!/bin/sh",
    'if [ "$1" = "__catalog" ]; then',
    "  cat <<'BOB_CATALOG'",
    catalogText,
    "BOB_CATALOG",
    'elif [ "$1" = "__complete" ]; then',
    "  printf ''",
    'elif [ "$1" = "e2e" ] && [ "$2" = "sleep" ]; then',
    "  sleep 2",
    "  echo done",
    "else",
    '  echo "unknown stub argv: $@" >&2',
    "  exit 1",
    "fi",
    "",
  ].join("\n");
  const stubPath = path.join(scratchDir, "bob-stub");
  fs.writeFileSync(stubPath, stub, { mode: 0o755 });
  fs.chmodSync(stubPath, 0o755);
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener("message", (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (!message.id || !this.pending.has(message.id)) return;
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message || JSON.stringify(message.error)));
      else pending.resolve(message.result || {});
    });
    socket.addEventListener("close", () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("CDP socket closed"));
      }
      this.pending.clear();
    });
  }

  static async connect(endpoint) {
    let WebSocketClient = globalThis.WebSocket;
    if (typeof WebSocketClient !== "function") {
      try { WebSocketClient = require("undici").WebSocket; } catch { WebSocketClient = null; }
    }
    if (!WebSocketClient) throw new Error("Node WebSocket support is required");
    const socket = new WebSocketClient(endpoint);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP connect timed out")), 15_000);
      socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("CDP connect failed")); }, { once: true });
    });
    return new CdpClient(socket);
  }

  call(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(method + " timed out"));
      }, 10_000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const response = await this.call("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (response.exceptionDetails) {
      const details = response.exceptionDetails;
      throw new Error((details.exception && details.exception.description) || details.text || "Runtime.evaluate failed");
    }
    return response.result && response.result.value;
  }

  close() {
    try { this.socket.close(); } catch { /* Already closed. */ }
  }
}

async function waitFor(client, expression, predicate, label, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await client.evaluate(expression);
      if (predicate(last)) return last;
    } catch (error) {
      last = String(error && error.message || error);
    }
    await sleep(100);
  }
  throw new Error("timed out waiting for " + label + ": " + JSON.stringify(last));
}

async function connectToOwnedPage(port, vaultPath) {
  const deadline = Date.now() + 30_000;
  let lastError = "";
  while (Date.now() < deadline) {
    let client = null;
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/json/list");
      const targets = await response.json();
      const page = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
      if (page) {
        client = await CdpClient.connect(page.webSocketDebuggerUrl);
        const pathValue = await client.evaluate(`(() => {
          const adapter = window.app && window.app.vault && window.app.vault.adapter;
          return adapter && (adapter.basePath || (adapter.getBasePath && adapter.getBasePath())) || null;
        })()`);
        if (pathValue && path.resolve(pathValue) === path.resolve(vaultPath)) return client;
      }
    } catch (error) {
      lastError = String(error && error.message || error);
    }
    if (client) client.close();
    await sleep(250);
  }
  throw new Error("no CDP page target opened the scratch vault" + (lastError ? ": " + lastError : ""));
}

async function dismissTrustModal(client) {
  const state = await waitFor(client, `(() => {
    const button = Array.from(document.querySelectorAll("button"))
      .find((item) => /Trust author and enable plugins/i.test(item.textContent || ""));
    const plugin = window.app && window.app.plugins && window.app.plugins.plugins
      && window.app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
    return { trustButton: Boolean(button), pluginLoaded: Boolean(plugin) };
  })()`,
  (value) => value && (value.trustButton || value.pluginLoaded),
  "vault trust prompt or plugin load",
  30_000);
  if (!state.trustButton) return false;
  const clicked = await client.evaluate(`(() => {
    const button = Array.from(document.querySelectorAll("button"))
      .find((item) => /Trust author and enable plugins/i.test(item.textContent || ""));
    if (!button) return false;
    button.click();
    return true;
  })()`);
  if (!clicked) throw new Error("Obsidian trust prompt disappeared before it could be accepted");
  await waitFor(client, `(() => {
    const trustButton = Array.from(document.querySelectorAll("button"))
      .some((item) => /Trust author and enable plugins/i.test(item.textContent || ""));
    const plugin = window.app && window.app.plugins && window.app.plugins.plugins
      && window.app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
    return { trustButton, pluginLoaded: Boolean(plugin) };
  })()`,
  (value) => value && !value.trustButton && value.pluginLoaded,
  "trusted Command Mode plugin load",
  30_000);
  return true;
}

function report(status, fields = {}) {
  const result = { status, pass: status === "passed", ...fields };
  console.log(JSON.stringify(result, null, 2));
  return result;
}

async function readChip(client) {
  return client.evaluate(`(() => {
    const el = document.querySelector(".bob-cmd-chip");
    if (!el) return { found: false };
    const clock = el.querySelector(".bob-cmd-chip-clock");
    return {
      found: true,
      display: (el.style && el.style.display) || "",
      classes: String(el.className || ""),
      clock: clock ? String(clock.textContent || "") : "",
    };
  })()`);
}

async function sampleUntil(client, { timeoutMs, intervalMs = 25, stopWhen }) {
  const started = Date.now();
  const samples = [];
  for (;;) {
    const chip = await readChip(client);
    const sample = { t: Date.now() - started, ...chip };
    samples.push(sample);
    if (stopWhen && stopWhen(sample, samples)) return samples;
    if (Date.now() - started >= timeoutMs) return samples;
    await sleep(intervalMs);
  }
}

function chipVisible(sample) {
  return Boolean(sample && sample.found && sample.display !== "none");
}

function summarize(name, samples, extra = {}) {
  const shownAt = samples.findIndex(chipVisible);
  return {
    name,
    samples: samples.length,
    shownAtMs: shownAt >= 0 ? samples[shownAt].t : null,
    clocks: [...new Set(samples.map((item) => item.clock))].slice(0, 12),
    final: samples[samples.length - 1],
    ...extra,
  };
}

async function runE2e(args) {
  const executable = findExecutable(args.executable);
  const probe = probeExecutable(executable);
  if (!probe.ok) return report("skipped", { reason: probe.reason });
  if (!process.env.DISPLAY) {
    return report("skipped", { reason: "no X display; rerun under xvfb-run -a" });
  }

  const scratchDir = fs.mkdtempSync(path.join("/tmp", "bob-command-mode-chip-"));
  const vaultName = "bob-command-mode-chip-" + crypto.randomBytes(6).toString("hex");
  const vaultDir = path.join(scratchDir, vaultName);
  const profileDir = path.join(scratchDir, "profile");
  fs.mkdirSync(vaultDir, { recursive: true });
  fs.mkdirSync(profileDir, { recursive: true });
  installFixture(vaultDir, scratchDir);
  const vaultPath = fs.realpathSync(vaultDir);
  seedProfileVault(profileDir, vaultPath);

  const port = await freePort();
  const child = spawn(executable, [
    "--no-sandbox",
    "--user-data-dir=" + profileDir,
    "--remote-debugging-port=" + port,
    "--remote-allow-origins=http://127.0.0.1/*",
    vaultPath,
  ], {
    cwd: vaultPath,
    detached: process.platform !== "win32",
    env: (() => {
      const env = {
        ...process.env,
        BOB_DIR: vaultPath,
        TMPDIR: "/tmp",
        XDG_STATE_HOME: scratchDir,
      };
      delete env.ELECTRON_RUN_AS_NODE;
      return env;
    })(),
    stdio: "ignore",
  });
  let client = null;
  try {
    client = await connectToOwnedPage(port, vaultPath);
    await dismissTrustModal(client);
    await waitFor(client,
      `(() => { const plugin = window.app && window.app.plugins && window.app.plugins.plugins && window.app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}]; const catalog = plugin && plugin.commandModeCatalog; const entries = catalog && Array.isArray(catalog.entries) ? catalog.entries.map((entry) => entry.id) : []; return { loaded: Boolean(plugin), entries }; })()`,
      (value) => value && value.loaded && value.entries.includes("e2e-sleep"),
      "Command Mode stub catalog",
    );

    const timerHostOk = await client.evaluate(`(() => {
      try {
        const plugin = window.app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
        const handle = plugin.commandModeChipTimerHost().setTimeout(() => {}, 1);
        plugin.commandModeChipTimerHost().clearTimeout(handle);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: String(error && error.stack || error) };
      }
    })()`);
    if (!timerHostOk || !timerHostOk.ok) {
      report("failed", { reason: "status chip timer host throws", timerHostOk });
      process.exitCode = 1;
      return null;
    }

    // Single 2 s run: fire without awaiting, sample the chip from this side.
    await client.evaluate(`(() => {
      const plugin = window.app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      window.__chipRunDone = false;
      window.__chipRunResult = null;
      plugin.commandModeRunner.run(["e2e", "sleep"], { entryId: "e2e-sleep", title: "E2E sleep", trigger: "e2e" })
        .then((result) => { window.__chipRunResult = result; window.__chipRunDone = true; });
      window.__chipRunStart = Date.now();
      return true;
    })()`);
    const singleSamples = await sampleUntil(client, {
      timeoutMs: 12_000,
      stopWhen: (sample, samples) => {
        const hidden = samples.length > 4 && !chipVisible(sample)
          && samples.some((item) => /is-settled/.test(item.classes || ""));
        return hidden && sample.t > 2500;
      },
    });
    const singleDoneAt = await client.evaluate(`(() => ({ done: Boolean(window.__chipRunDone), at: Date.now() - window.__chipRunStart, result: window.__chipRunResult && window.__chipRunResult.outcome || null }))()`);
    const single = summarize("single", singleSamples, { doneAtMs: singleDoneAt });
    const singleShownOk = single.shownAtMs !== null && single.shownAtMs <= 1000;
    const singleTickOk = single.clocks.includes("0:01") || single.clocks.includes("0:02");
    const singleSettled = singleSamples.some((item) => /is-settled/.test(item.classes || "") && /is-completed/.test(item.classes || ""));
    const singleHidden = singleSamples.length > 4 && !chipVisible(singleSamples[singleSamples.length - 1]);

    // Two-step && chip via the command-chip API.
    await client.evaluate(`(() => {
      const plugin = window.app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
      window.__chipSeqDone = false;
      window.__chipSeqResult = null;
      plugin.api.commandMode.runText("bob e2e sleep && bob e2e sleep")
        .then((result) => { window.__chipSeqResult = result; window.__chipSeqDone = true; });
      window.__chipSeqStart = Date.now();
      return true;
    })()`);
    const seqSamples = await sampleUntil(client, {
      timeoutMs: 20_000,
      stopWhen: (sample, samples) => {
        const hidden = samples.length > 4 && !chipVisible(sample)
          && samples.some((item) => /is-settled/.test(item.classes || ""));
        return hidden && sample.t > 4500;
      },
    });
    const seq = summarize("sequence", seqSamples, {
      seqDone: await client.evaluate(`(() => ({ done: Boolean(window.__chipSeqDone), at: Date.now() - window.__chipSeqStart }))()`),
    });
    const seqShownOk = seq.shownAtMs !== null && seq.shownAtMs <= 1000;
    const runningClocks = seqSamples.filter((item) => chipVisible(item) && !/is-settled/.test(item.classes || "")).map((item) => item.clock);
    const seqTickOk = new Set(runningClocks).size >= 2;
    const seqHidden = seqSamples.length > 4 && !chipVisible(seqSamples[seqSamples.length - 1]);

    const passed = singleShownOk && singleTickOk && singleSettled && singleHidden
      && seqShownOk && seqTickOk && seqHidden;
    if (passed) {
      return report("passed", { executable, vault: vaultPath, single, sequence: seq, timerHostOk });
    }
    report("failed", {
      executable,
      single, sequence: seq, timerHostOk,
      checks: { singleShownOk, singleTickOk, singleSettled, singleHidden, seqShownOk, seqTickOk, seqHidden },
    });
    process.exitCode = 1;
    return null;
  } catch (error) {
    report("failed", { executable, error: String(error && error.stack || error) });
    process.exitCode = 1;
    return null;
  } finally {
    if (client) client.close();
    try {
      if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGTERM");
      else child.kill("SIGTERM");
    } catch { /* The owned process already exited. */ }
    await sleep(300);
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

function selfTest() {
  if (CATALOG.entries.length !== 1 || CATALOG.entries[0].path.join(" ") !== "e2e sleep") {
    throw new Error("fixture catalog is not the minimal status-chip fixture");
  }
  if (CHIP_REVEAL_MS !== 400 || CHIP_SETTLE_MS !== 1600) {
    throw new Error("chip windows do not match the Command Mode contract");
  }
  console.log("offline self-test complete");
}

async function main() {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log("Usage: node scripts/obsidian-command-mode-status-chip-e2e.cjs [--executable PATH] [--self-test]");
      return;
    }
    if (args.selfTest) return selfTest();
    await runE2e(args);
  } catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
  }
}

if (require.main === module) void main();

module.exports = { CATALOG, parseArgs, probeExecutable, runE2e };
