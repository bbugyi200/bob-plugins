"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const perf = require("./obsidian-perf.cjs");
const support = require("./obsidian-perf-support.cjs");
const { earlyInjectionScript } = require("./obsidian-perf-instrumentation.cjs");

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "obsidian-perf-test-"));
}

test("copy filters Markdown, rejects symlinks, and preserves private path containment", (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const target = path.join(root, "private", "vault");
  const outside = path.join(root, "outside.md");
  fs.mkdirSync(path.join(source, "notes"), { recursive: true });
  fs.mkdirSync(path.join(source, "old_lib"), { recursive: true });
  fs.mkdirSync(path.join(source, ".git"), { recursive: true });
  fs.mkdirSync(path.join(source, ".obsidian"), { recursive: true });
  fs.writeFileSync(path.join(source, "notes", "daily.md"), "private sentinel note body\n");
  fs.writeFileSync(path.join(source, "old_lib", "old.md"), "old");
  fs.writeFileSync(path.join(source, ".git", "ignored.md"), "git");
  fs.writeFileSync(path.join(source, "notes", "attachment.pdf"), "%PDF-1.4");
  fs.writeFileSync(path.join(source, ".obsidian", "config.md"), "not a vault note");
  fs.writeFileSync(outside, "outside");
  try { fs.symlinkSync(outside, path.join(source, "notes", "linked.md")); } catch { t.skip("symlinks are unavailable in this test environment"); }

  const copied = support.copyMarkdownTree(source, target);
  assert.deepEqual(copied.map((file) => file.relative), [path.join("notes", "daily.md")]);
  assert.equal(fs.existsSync(path.join(target, "notes", "linked.md")), false);
  assert.equal(fs.existsSync(path.join(target, "notes", "attachment.pdf")), false);
  assert.equal(fs.existsSync(path.join(target, "old_lib", "old.md")), false);
  assert.equal(fs.existsSync(path.join(target, ".git", "ignored.md")), false);
  assert.equal(fs.existsSync(path.join(target, ".obsidian", "config.md")), false);
  assert.equal(fs.statSync(target).mode & 0o777, 0o700);
  assert.notEqual(fs.statSync(path.join(source, "notes", "daily.md")).ino, fs.statSync(path.join(target, "notes", "daily.md")).ino);
  assert.equal(support.assertContained(target, path.join(target, "notes", "daily.md")), path.join(target, "notes", "daily.md"));
  assert.throws(() => support.assertContained(target, path.join(root, "outside.md")), /escapes private root/u);
});

test("Obsidian config copies only enabled plugins and rewrites source vault paths", (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const target = path.join(root, "target");
  const plugin = path.join(source, ".obsidian", "plugins", "third-party");
  fs.mkdirSync(plugin, { recursive: true });
  fs.mkdirSync(path.join(source, ".obsidian"), { recursive: true });
  fs.writeFileSync(path.join(source, ".obsidian", "community-plugins.json"), JSON.stringify(["third-party", "obsidian-git"]));
  fs.writeFileSync(path.join(source, ".obsidian", "core-plugins.json"), JSON.stringify(["daily-notes", "sync"]));
  fs.writeFileSync(path.join(source, ".obsidian", "app.json"), JSON.stringify({ path: `${source}/notes/daily.md` }));
  fs.writeFileSync(path.join(plugin, "manifest.json"), JSON.stringify({ id: "third-party", version: "1.2.3" }));
  fs.writeFileSync(path.join(plugin, "main.js"), "module.exports = true;\n");
  fs.writeFileSync(path.join(plugin, "data.json"), JSON.stringify({ vault: `${source}/notes/daily.md` }));
  fs.writeFileSync(path.join(plugin, "unused.lock"), "lock");

  const result = support.copyObsidianConfig(source, target);
  assert.deepEqual(result.sourceEnabled, ["obsidian-git", "third-party"]);
  assert.deepEqual(result.enabledAfterSuppressions, ["third-party"]);
  assert.deepEqual(result.suppressions.corePlugins, ["sync"]);
  assert.deepEqual(result.suppressions.communityPlugins, ["obsidian-git"]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(target, ".obsidian", "core-plugins.json"), "utf8")).includes("sync"), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target, ".obsidian", "community-plugins.json"), "utf8")), ["third-party"]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(target, ".obsidian", "app.json"), "utf8")).path, `${target}/notes/daily.md`);
  assert.equal(JSON.parse(fs.readFileSync(path.join(target, ".obsidian", "plugins", "third-party", "data.json"), "utf8")).vault, `${target}/notes/daily.md`);
  assert.equal(fs.existsSync(path.join(target, ".obsidian", "plugins", "third-party", "unused.lock")), false);
});

test("three scenario memberships preserve the enabled baseline and explain absent plugins", (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = path.join(root, "vault");
  const pluginRoot = path.join(vault, ".obsidian", "plugins");
  fs.mkdirSync(pluginRoot, { recursive: true });
  const enabled = ["block-id-prompt", "metadata-menu", "bob-copy-chips", "task-status-cycler", "third-party"];
  fs.writeFileSync(path.join(vault, ".obsidian", "community-plugins.json"), JSON.stringify(enabled));
  for (const id of enabled) fs.mkdirSync(path.join(pluginRoot, id));
  const managed = ["block-id-prompt", "task-status-cycler"];

  const all = support.configureScenario(vault, "all-enabled", enabled, managed);
  assert.deepEqual(all.enabledPluginIds, enabled.slice().sort());
  assert.deepEqual(all.retiredInstalledIds, ["bob-copy-chips"]);
  const ablated = support.configureScenario(vault, "without-metadata-menu-and-copy-chips", enabled, managed);
  assert.deepEqual(ablated.excludedPluginIds, ["bob-copy-chips", "metadata-menu"]);
  assert.deepEqual(ablated.absentByDesignIds, []);
  assert.equal(fs.existsSync(path.join(pluginRoot, "metadata-menu")), false);
  for (const id of enabled) fs.mkdirSync(path.join(pluginRoot, id), { recursive: true });
  const thirdParty = support.configureScenario(vault, "third-party-only", enabled, managed);
  assert.deepEqual(thirdParty.enabledPluginIds, ["metadata-menu", "third-party"]);
  assert.deepEqual(thirdParty.unsupportedOperations.map((item) => item.id), ["walk", "close_task"]);
  assert.match(thirdParty.unsupportedOperations[0].reason, /managed Bob plugins/u);

  const absent = support.configureScenario(vault, "without-metadata-menu-and-copy-chips", ["third-party"], managed);
  assert.deepEqual(absent.absentByDesignIds, ["bob-copy-chips", "metadata-menu"]);
});

test("missing expected plugins fail and unsupported operations are never zero samples", () => {
  const missing = support.missingExpectedPlugins(["loaded", "missing"], [{ id: "loaded", loaded: true }]);
  assert.deepEqual(missing, ["missing"]);
  const root = temporaryDirectory();
  try {
    const vault = path.join(root, "vault");
    fs.mkdirSync(path.join(vault, ".obsidian", "plugins"), { recursive: true });
    const third = support.configureScenario(vault, "third-party-only", ["third-party"], ["bob-navigation-hotkeys"]);
    assert.deepEqual(third.unsupportedOperations.map((entry) => entry.id), ["walk", "close_task"]);
    assert.equal(third.supportedOperations.includes("walk"), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("CPU attribution uses leaf samples and converts timeDeltas from microseconds to milliseconds", () => {
  const profile = {
    nodes: [
      { id: 1, callFrame: { functionName: "root", url: "app://obsidian.md/app.js" } },
      { id: 2, callFrame: { functionName: "render", url: "app://obsidian.md/plugins/bob-navigation-hotkeys/main.js" } },
      { id: 3, callFrame: { functionName: "garbage collector", url: "" } },
      { id: 4, callFrame: { functionName: "(idle)", url: "" } },
    ],
    samples: [2, 2, 3, 4],
    timeDeltas: [1000, 2500, 500, 4000],
  };
  const rows = support.attributeCpuProfile(profile, ["bob-navigation-hotkeys"]);
  assert.deepEqual(rows, [
    { bucket: "idle", selfTimeMs: 4, samples: 1 },
    { bucket: "plugin:bob-navigation-hotkeys", selfTimeMs: 3.5, samples: 2 },
    { bucket: "gc", selfTimeMs: 0.5, samples: 1 },
    { bucket: "core", selfTimeMs: 0, samples: 0 },
    { bucket: "unknown", selfTimeMs: 0, samples: 0 },
  ]);
});

test("nearest-rank min, median, and p95 remain distinct for repeated samples", () => {
  assert.deepEqual(support.percentileSummary([10, 1, 9, 2, 8, 3, 7, 4, 6, 5]), {
    count: 10,
    minMs: 1,
    medianMs: 5.5,
    p95Ms: 10,
    definition: "nearest-rank: sorted[ceil(p*n)-1]",
  });
  assert.deepEqual(support.percentileSummary([]).count, 0);
});

test("runtime hook lifecycle separates registration totals from active registrations", () => {
  const result = support.hookLifecycleAccounting([
    { id: "listener-1", owner: "bob-navigation-hotkeys", kind: "dom", action: "register" },
    { id: "listener-1", owner: "bob-navigation-hotkeys", kind: "dom", action: "unregister" },
    { id: "observer-1", owner: "bob-ledger-tools", kind: "observer", action: "register" },
    { id: "view-plugin-1", owner: "unknown", kind: "viewPlugin", action: "register" },
    { id: "view-plugin-1", owner: "unknown", kind: "viewPlugin", action: "destroy" },
  ]);
  assert.deepEqual(result["bob-navigation-hotkeys"].dom, { registrations: 1, active: 0 });
  assert.deepEqual(result["bob-ledger-tools"].observer, { registrations: 1, active: 1 });
  assert.deepEqual(result.unknown.viewPlugin, { registrations: 1, active: 0 });
});

test("sanitizer removes sentinel note text, names, raw profiles, errors, and private paths", () => {
  const report = support.sanitizeReport({
    noteText: "SENTINEL_PRIVATE_NOTE_TEXT",
    noteName: "SENTINEL_PRIVATE_NOTE_NAME",
    rawProfile: { source: "SENTINEL_RAW_PROFILE" },
    errorStack: "SENTINEL_PRIVATE_ERROR /private/vault/secret.md",
    noteNamesIncluded: false,
    safe: "/private/vault/report.json",
  }, ["/private/vault"]);
  const json = JSON.stringify(report);
  for (const sentinel of ["SENTINEL_PRIVATE_NOTE_TEXT", "SENTINEL_PRIVATE_NOTE_NAME", "SENTINEL_RAW_PROFILE", "SENTINEL_PRIVATE_ERROR", "/private/vault"]) assert.equal(json.includes(sentinel), false);
  assert.equal(report.noteNamesIncluded, false);
  assert.equal(report.safe, "<private-path>");
});

test("missing hook support is reported as incomplete instrumentation", () => {
  const source = earlyInjectionScript(["bob-ledger-tools"]);
  assert.match(source, /hookEarly: document\.readyState === "loading"/u);
  assert.match(source, /longTasksSupported/u);
  assert.match(source, /editorExtensions/u);
  assert.doesNotThrow(() => new Function(source));
  assert.deepEqual(support.incompleteInstrumentation({ domListeners: true, obsidianEvents: true, observers: true, editorExtensions: true, viewPluginFactory: false, longTasks: false }), ["viewPluginFactory", "longTasks"]);
});

test("cleanup only removes marked private roots and stops an owned process tree", async (t) => {
  const root = path.join(os.tmpdir(), `bob-obsidian-perf-${process.pid}-${Date.now()}`);
  fs.mkdirSync(root, { mode: 0o700 });
  fs.writeFileSync(path.join(root, ".bob-obsidian-perf-owned"), "1\n");
  fs.writeFileSync(path.join(root, "private-profile.json"), "private");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  await new Promise((resolve) => child.once("spawn", resolve));
  assert.equal(await perf.stopOwnedProcess(child), null);
  assert.ok(child.exitCode !== null || child.signalCode !== null);
  assert.equal(perf.cleanupOwnedRoot(root), null);
  assert.equal(fs.existsSync(root), false);

  const unmarked = path.join(os.tmpdir(), `bob-obsidian-perf-${process.pid}-unmarked-${Date.now()}`);
  fs.mkdirSync(unmarked);
  assert.equal(perf.cleanupOwnedRoot(unmarked), "private-root ownership marker is missing");
  assert.equal(fs.existsSync(unmarked), true);
  fs.rmSync(unmarked, { recursive: true, force: true });
});

test("Obsidian spawn errors are reported without an unhandled child-process error", async () => {
  const missingExecutable = path.join(os.tmpdir(), `bob-missing-obsidian-${process.pid}-${Date.now()}`);
  await assert.rejects(perf.startObsidian({
    executable: missingExecutable,
    vault: os.tmpdir(),
    profile: os.tmpdir(),
    env: process.env,
  }), /Obsidian process could not be launched \(ENOENT\)/u);
});

test("editor click points land below property-card overlays and prefer the caret", () => {
  const overlay = { overlayBottom: 220, contentRect: { x: 40, y: 40, width: 800, height: 700 } };
  const below = perf.pickEditorClickPoint({
    ...overlay,
    lines: [
      { x: 48, y: 80, width: 400, height: 18, bottom: 98, preferred: false },
      { x: 48, y: 260, width: 400, height: 18, bottom: 278, preferred: true },
      { x: 48, y: 280, width: 400, height: 18, bottom: 298, preferred: false },
    ],
  });
  assert.equal(below.y >= 260 && below.y <= 278, true);
  const caret = perf.pickEditorClickPoint({
    ...overlay,
    cursor: { x: 90, y: 300, height: 16 },
    lines: [{ x: 48, y: 260, width: 400, height: 18, bottom: 278, preferred: true }],
  });
  assert.deepEqual(caret, { x: 90, y: 300 });
  const fallback = perf.pickEditorClickPoint({
    overlayBottom: 900,
    lines: [{ x: 48, y: 80, width: 400, height: 18, bottom: 98, preferred: true }],
    contentRect: { x: 40, y: 40, width: 800, height: 700 },
  });
  assert.equal(fallback.y > 700, true);
  assert.equal(perf.pickEditorClickPoint(null), null);
});

test("walk landing treats a path change as movement even when the line number is unchanged", () => {
  const origin = { path: "2026/20261130.md", line: 12, head: 80, focused: true };
  const otherFile = { path: "prj/other.md", line: 12, head: 40, focused: true };
  assert.equal(perf.selectionChanged(origin, otherFile), true);
  assert.equal(perf.selectionMoved(origin, otherFile), true);
  assert.equal(perf.selectionChanged(origin, { path: "prj/other.md", line: 12, head: 40, focused: false }), true);
  assert.equal(perf.selectionMoved(origin, { path: "prj/other.md", line: 12, head: 40, focused: false }), false);
  assert.equal(perf.selectionMoved(origin, { path: "2026/20261130.md", line: 40, head: 200, focused: true }), true);
  assert.equal(perf.selectionMoved(origin, { path: "2026/20261130.md", line: 12, head: 81, focused: true }), true);
  assert.equal(perf.selectionMoved(origin, { path: "2026/20261130.md", line: 12, head: 80, focused: true }), false);
  assert.equal(perf.selectionChanged(origin, { path: "prj/other.md", line: null, head: null, focused: true }), false);
  assert.deepEqual(perf.selectionIdentity({ path: "note.md", line: 3, head: 9, focused: true, vim: true, text: "secret" }), {
    path: "note.md",
    line: 3,
    head: 9,
    focused: true,
    vim: true,
  });
  assert.deepEqual(perf.publicSelectionIdentity(otherFile, origin), {
    hasPath: true,
    pathChanged: true,
    line: 12,
    head: 40,
    focused: true,
    vim: false,
  });
});

test("note-open treats a markdown leaf with the target file as open and omits paths from snapshots", () => {
  const target = "profiler-other.md";
  const matching = { view: { file: { path: target }, getViewType: () => "markdown" } };
  const daily = { view: { file: { path: "2026/20261130.md" }, getViewType: () => "markdown" } };
  const empty = { view: { file: null, getViewType: () => "empty" } };
  assert.equal(perf.pickMarkdownLeaf([daily, matching], target), matching);
  assert.equal(perf.pickMarkdownLeaf([empty, daily], target), daily);
  assert.equal(perf.pickMarkdownLeaf([empty], target), empty);
  assert.equal(perf.pickMarkdownLeaf([], target), null);
  assert.equal(perf.noteIsOpenFromState({ activePath: target }, target), true);
  assert.equal(perf.noteIsOpenFromState({ viewPath: target }, target), true);
  assert.equal(perf.noteIsOpenFromState({ markdownHasTarget: true, activePath: "2026/20261130.md" }, target), true);
  assert.equal(perf.noteIsOpenFromState({ activePath: "2026/20261130.md", viewPath: "2026/20261130.md" }, target), false);
  const snapshot = perf.publicNoteOpenSnapshot({
    exists: true,
    isFolder: false,
    layoutReady: true,
    hasActiveFile: true,
    activeMatches: false,
    viewMatches: false,
    markdownHasTarget: true,
    viewType: "markdown",
    markdownLeafCount: 2,
    modals: 0,
    via: "api",
    activePath: "/home/bryan/secret.md",
    viewPath: "inbox/private.md",
    text: "Bob profiler close target",
  });
  assert.deepEqual(snapshot, {
    exists: true,
    isFolder: false,
    layoutReady: true,
    hasActiveFile: true,
    activeMatches: false,
    viewMatches: false,
    markdownHasTarget: true,
    viewType: "markdown",
    markdownLeafCount: 2,
    modals: 0,
    via: "api",
  });
  const encoded = JSON.stringify(snapshot);
  assert.equal(encoded.includes("/home/bryan"), false);
  assert.equal(encoded.includes("secret.md"), false);
  assert.equal(encoded.includes("Bob profiler"), false);
  const source = fs.readFileSync(path.join(__dirname, "obsidian-perf.cjs"), "utf8");
  assert.match(source, /getLeavesOfType\("markdown"\)/);
  assert.match(source, /openFile\(file,\{active:true\}\)/);
  assert.match(source, /openLinkText\(target,""/);
  assert.match(source, /getLeaf\("tab"\)/);
  assert.match(source, /note-open diagnostics/);
  assert.match(source, /sendKeyBestEffort/);
  assert.match(source, /removeOverlayDom/);
  assert.match(source, /tryCreateLeafOpen/);
  assert.equal(source.includes("switcher:open"), false);
  assert.equal(source.includes('chord(client, "o", "KeyO")'), false);
  const openNote = source.slice(source.indexOf("async function openNote("), source.indexOf("async function clickMarker("));
  assert.match(openNote, /await removeOverlayDom\(client\)/);
  assert.equal(/await sendKey\(client/.test(openNote), false);
  assert.equal(/await typeText\(client/.test(openNote), false);
});

test("setup overlay dismiss does not fail the profile on CDP input timeout", () => {
  const source = fs.readFileSync(path.join(__dirname, "obsidian-perf.cjs"), "utf8");
  assert.match(source, /const SETUP_INPUT_TIMEOUT_MS = 2_000/);
  assert.match(source, /async function sendKeyBestEffort/);
  assert.match(source, /if \(!isCdpTimeout\(error\)\) throw error/);
  const dismiss = source.slice(source.indexOf("async function dismissOverlays("), source.indexOf("async function focusEditor("));
  assert.match(dismiss, /await removeOverlayDom\(client\)/);
  assert.match(dismiss, /await sendKeyBestEffort\(client, "Escape", "Escape"\)/);
  assert.equal(/await sendKey\(client/.test(dismiss), false);
});

test("task-closed postcondition accepts Tasks dataview rewrites without #task", () => {
  const open = support.closeTaskLine();
  const closed = "- [x] Bob profiler close target [completion:: 2026-11-30] ^bobperf-close";
  const reopened = "- [ ] Bob profiler close target [completion:: 2026-11-30] ^bobperf-close";
  const note = `# day\n\n${open}\n`;
  assert.equal(perf.closeTargetIsOpen(open), true);
  assert.equal(perf.closeTargetIsClosed(open), false);
  assert.equal(perf.closeTargetIsClosed(closed), true);
  assert.equal(perf.closeTargetIsOpen(closed), false);
  assert.equal(perf.closeTargetIsOpen(reopened), true);
  assert.equal(perf.closeTargetIsClosed(reopened), false);
  assert.equal(perf.closeTargetIsClosed(`# heading\n${closed}\n`), true);
  const rewritten = perf.rewriteCloseTargetDone(note);
  assert.equal(rewritten.changed, true);
  assert.equal(perf.closeTargetIsClosed(rewritten.text), true);
  assert.equal(rewritten.text.includes("#task"), true);
  assert.equal(perf.rewriteCloseTargetDone(`# heading\n${closed}\n`).changed, false);
  const fromReopened = perf.rewriteCloseTargetDone(reopened);
  assert.equal(fromReopened.changed, true);
  assert.equal(perf.closeTargetIsClosed(fromReopened.text), true);
  assert.equal(fromReopened.text.includes("#task"), false);
  const restored = perf.rewriteCloseTargetOpen(closed);
  assert.equal(restored.changed, true);
  assert.equal(perf.closeTargetIsOpen(restored.text), true);
  assert.deepEqual(perf.closeLineSnapshot(reopened), {
    hasMarker: true,
    hasTaskTag: false,
    checkbox: " ",
    hasCompletion: true,
    open: true,
    closed: false,
  });
  assert.deepEqual(perf.closeLineSnapshot(closed).hasTaskTag, false);
  assert.equal("line" in perf.closeLineSnapshot(closed), false);
});

test("CLI options have aliases, sorted help, and the full scenario matrix is default", () => {
  const parsed = perf.parseArgs(["-v", "/vault", "-r", "10", "-w", "3"]);
  assert.equal(parsed.scenario, null);
  assert.equal(parsed.runs, 10);
  assert.equal(parsed.warmups, 3);
  assert.equal(perf.parseArgs(["--help"]).help, true);
  assert.throws(() => perf.parseArgs(["-v", "/vault", "-s", "bad"]), /scenario/u);
  const optionNames = [...perf.HELP_TEXT.matchAll(/^  -[a-z], --([a-z-]+)/gmu)].map((match) => match[1]);
  assert.deepEqual(optionNames, optionNames.slice().sort());
});

test("overall timeout covers the default three-scenario 10-run live-vault matrix", () => {
  assert.ok(perf.OVERALL_TIMEOUT_MS >= 180 * 60_000);
  assert.ok(perf.STARTUP_TIMEOUT_MS >= 300_000);
  assert.ok(perf.PLUGIN_TIMEOUT_MS >= 180_000);
  assert.match(perf.HELP_TEXT, /bounded to 180 minutes/u);
});

test("private scratch lives under a short temp parent so Chromium's singleton socket fits", () => {
  const parent = perf.privateTempParent();
  const root = path.join(parent, "bob-obsidian-perf-XXXXXX");
  for (const scenario of ["all-enabled", "without-metadata-menu-and-copy-chips", "third-party-only"]) {
    const socket = perf.chromeProfileSocketPath(root, scenario);
    assert.ok(socket.length <= 107, `Chrome singleton path is ${socket.length} bytes: ${socket}`);
    assert.match(socket, /\/s[123]\//u);
  }
  assert.match(parent, /(?:^|\/)tmp$/u);
});

test("sandbox arguments provide a writable /dev and keep the private network namespace", () => {
  const args = perf.sandboxArguments("/tmp/bob-obsidian-perf-root", "/tmp/source-vault", [
    { temp: "/tmp/report.json.tmp" },
    { temp: "/tmp/report.md.tmp" },
  ], "/tmp/bob-obsidian-perf-root/home/.cargo/bin/bob", "/tmp/bob-obsidian-perf-root/xdg/runtime/Xauthority");
  assert.equal(args.includes("--unshare-net"), true);
  assert.equal(args.includes("--dev"), true);
  assert.equal(args[args.indexOf("--dev") + 1], "/dev");
  assert.equal(args.includes("/dev/shm"), true);
  assert.equal(args.includes("/tmp/bob-obsidian-perf-root/xdg/runtime/Xauthority"), true);
});

test("cleanup allows /tmp roots and the configured sandbox root even when TMPDIR is nested", (t) => {
  const root = fs.mkdtempSync(path.join("/tmp", "bob-obsidian-perf-"));
  fs.writeFileSync(path.join(root, ".bob-obsidian-perf-owned"), "1\n");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const previous = process.env.BOB_OBSIDIAN_PERF_ROOT;
  process.env.BOB_OBSIDIAN_PERF_ROOT = root;
  t.after(() => {
    if (previous == null) delete process.env.BOB_OBSIDIAN_PERF_ROOT;
    else process.env.BOB_OBSIDIAN_PERF_ROOT = previous;
  });
  assert.equal(perf.cleanupOwnedRoot(root), null);
  assert.equal(fs.existsSync(root), false);
});

test("stopOwnedProcess reaps a non-detached child", async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  await new Promise((resolve) => child.once("spawn", resolve));
  assert.equal(await perf.stopOwnedProcess(child), null);
  assert.ok(child.exitCode !== null || child.signalCode !== null);
});

test("synthetic vault seeds Tasks and PRE probe rows for the review walk", (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tasksSource = path.join(root, "obsidian-tasks-plugin");
  fs.mkdirSync(tasksSource, { recursive: true });
  fs.writeFileSync(path.join(tasksSource, "manifest.json"), JSON.stringify({ id: "obsidian-tasks-plugin", version: "7.0.0" }));
  fs.writeFileSync(path.join(tasksSource, "main.js"), "module.exports = {};\n");
  const vault = path.join(root, "vault");
  const fixture = support.writeSyntheticVault(vault, [{ id: "bob-ledger-tools" }], { tasksPluginDir: tasksSource });
  assert.equal(fixture.tasksPlugin, true);
  assert.equal(fixture.taskCount, 7);
  const daily = fs.readFileSync(path.join(vault, fixture.dailyPath), "utf8");
  assert.equal(daily.includes(support.probeTaskLine(1)), true);
  assert.equal(daily.includes(support.closeTaskLine()), true);
  assert.equal(daily.includes("Bob profiler typing anchor."), true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(vault, ".obsidian", "community-plugins.json"), "utf8")).includes(support.TASKS_PLUGIN_ID), true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(vault, ".obsidian", "plugins", support.TASKS_PLUGIN_ID, "data.json"), "utf8")).globalFilter, "#task");
  assert.equal(perf.ensureProbeContent(vault).rowsAdded, 0);
  const missing = support.writeSyntheticVault(path.join(root, "empty"), [], { tasksPluginDir: path.join(root, "missing-tasks") });
  assert.equal(missing.tasksPlugin, false);
});
