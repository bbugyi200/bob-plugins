#!/usr/bin/env node
// Focused real-Obsidian probe for incremental Live Preview decorations.
// Uses only synthetic notes in an owned scratch vault and profile.
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const scratchLifecycle = require("./e2e-scratch.cjs");
const fixtureLib = require("./obsidian-editor-viewport-e2e-lib.cjs");
const taskReqs = require("./obsidian-task-reqs-e2e.cjs");

const repoRoot = path.resolve(__dirname, "..");
const PLUGINS = ["bob-ledger-tools", "bob-chips"];
const TASKS_ID = "obsidian-tasks-plugin";
const HELP = [
  "Usage: node scripts/obsidian-editor-viewport-e2e.cjs [OPTIONS]",
  "",
  "Compare incremental editor decorations with same-view full rebuilds in real Obsidian.",
  "Uses a synthetic scratch vault only. Run with xvfb-run on Linux.",
  "",
  "  -e, --executable PATH   Obsidian Electron executable",
  "  -r, --report PATH       Write the sanitized JSON report",
  "      --fixture-date DATE Freeze the synthetic bank/daily note date (YYYY-MM-DD)",
  "  -k, --keep              Keep a successful scratch run for debugging",
  "  -s, --self-test         Run offline fixture and probe checks",
  "  -h, --help              Print help",
].join("\n");

function parseArgs(argv) {
  const args = { executable: null, report: null, fixtureDate: null, keep: false, selfTest: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "-h" || token === "--help") args.help = true;
    else if (token === "-s" || token === "--self-test") args.selfTest = true;
    else if (token === "-k" || token === "--keep") args.keep = true;
    else if (["-e", "--executable"].includes(token)) {
      const value = argv[++index];
      if (!value || value.startsWith("-")) throw new Error(token + " requires a PATH value");
      args.executable = value;
    } else if (["-r", "--report"].includes(token)) {
      const value = argv[++index];
      if (!value || value.startsWith("-")) throw new Error(token + " requires a PATH value");
      args.report = value;
    } else if (token === "--fixture-date") {
      const value = argv[++index];
      if (!value || value.startsWith("-")) throw new Error("--fixture-date requires a YYYY-MM-DD value");
      args.fixtureDate = fixtureLib.normalizeIsoDate(value);
    } else throw new Error("Unknown argument: " + token);
  }
  return args;
}

function findExecutable(override) {
  const candidates = [override, process.env.OBSIDIAN_BIN,
    "/snap/obsidian/current/app/obsidian", "/snap/bin/obsidian"].filter(Boolean);
  for (const candidate of candidates) {
    try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch (_) {}
  }
  return null;
}

function hash(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hashFile(file) {
  return hash(fs.readFileSync(file));
}

function shaTree(root) {
  const rows = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) rows.push([path.relative(root, file).split(path.sep).join("/"), hashFile(file)]);
    }
  };
  walk(root);
  return hash(JSON.stringify(rows));
}

function pluginProvenance() {
  const git = (args) => {
    const result = spawnSync("git", ["-C", repoRoot, ...args], { encoding: "utf8" });
    if (result.status !== 0) throw new Error("could not inspect plugin source provenance");
    return String(result.stdout || "").trim();
  };
  const sourceStatus = git(["status", "--porcelain", "--", ...PLUGINS.map((id) => "plugins/" + id)]);
  if (sourceStatus) throw new Error("plugin source must be clean before running the real-app probe");
  const builds = {};
  for (const id of PLUGINS) {
    const directory = path.join(repoRoot, "plugins", id);
    for (const name of ["manifest.json", "main.js"]) {
      if (!fs.existsSync(path.join(directory, name))) throw new Error("missing built plugin file for " + id);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));
    builds[id] = {
      version: manifest.version,
      manifestSha256: hashFile(path.join(directory, "manifest.json")),
      mainSha256: hashFile(path.join(directory, "main.js")),
    };
  }
  return { sourceSha: git(["rev-parse", "HEAD"]), sourceTreeSha256: hash(JSON.stringify(builds)), cleanPluginSource: true, builds };
}

function writeNote(vault, relative, text) {
  const file = path.join(vault, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function copyPlugin(vault, id, source) {
  const destination = path.join(vault, ".obsidian", "plugins", id);
  fs.mkdirSync(destination, { recursive: true });
  for (const name of ["manifest.json", "main.js", "styles.css"]) {
    const sourcePath = path.join(source, name);
    if (fs.existsSync(sourcePath)) fs.copyFileSync(sourcePath, path.join(destination, name));
  }
}

function findTasksPluginSource() {
  const candidates = [process.env.OBSIDIAN_TASKS_PLUGIN_DIR,
    path.join(os.homedir(), "bob", ".obsidian", "plugins", TASKS_ID)].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(path.join(candidate, "main.js"))
    && fs.existsSync(path.join(candidate, "manifest.json"))) || null;
}

function writeBobShim(shimDir, logPath) {
  fs.mkdirSync(shimDir, { recursive: true });
  const shim = path.join(shimDir, "bob");
  fs.writeFileSync(shim, `#!/usr/bin/env node\nconst fs=require("node:fs");\ntry{fs.appendFileSync(${JSON.stringify(logPath)},JSON.stringify(process.argv.slice(2))+"\\n")}catch(_){}\nprocess.exit(0);\n`);
  fs.chmodSync(shim, 0o755);
}

function installVault(vault, profile, xdg, fixture) {
  fs.mkdirSync(vault, { recursive: true });
  writeNote(vault, fixture.mainPath, fixture.main);
  writeNote(vault, fixture.targetPath, fixture.target);
  const obsidian = path.join(vault, ".obsidian");
  fs.mkdirSync(obsidian, { recursive: true });
  for (const id of PLUGINS) copyPlugin(vault, id, path.join(repoRoot, "plugins", id));
  const enabled = [...PLUGINS];
  const tasksSource = findTasksPluginSource();
  if (tasksSource) {
    copyPlugin(vault, TASKS_ID, tasksSource);
    fs.writeFileSync(path.join(obsidian, "plugins", TASKS_ID, "data.json"), JSON.stringify({
      globalFilter: "#task", taskFormat: "dataview",
      statusSettings: { coreStatuses: [
        { symbol: " ", name: "Ready", type: "TODO" },
        { symbol: "x", name: "Done", type: "DONE" },
      ], customStatuses: [
        { symbol: "*", name: "Next", type: "ON_HOLD" },
        { symbol: "?", name: "Blocked", type: "TODO" },
        { symbol: "/", name: "In Progress", type: "IN_PROGRESS" },
        { symbol: "-", name: "Canceled", type: "CANCELLED" },
      ] },
    }, null, 2) + "\n");
    enabled.push(TASKS_ID);
  }
  fs.writeFileSync(path.join(obsidian, "community-plugins.json"), JSON.stringify(enabled, null, 2) + "\n");
  fs.writeFileSync(path.join(obsidian, "core-plugins.json"), JSON.stringify([
    "file-explorer", "global-search", "switcher", "page-preview", "command-palette", "properties", "daily-notes",
  ], null, 2) + "\n");
  fs.writeFileSync(path.join(obsidian, "app.json"), JSON.stringify({
    livePreview: true, vimMode: false, autoPairBrackets: true, showLineNumber: false,
    showInlineTitle: true, propertiesInDocument: "visible",
  }, null, 2) + "\n");
  fs.writeFileSync(path.join(obsidian, "appearance.json"), JSON.stringify({ cssTheme: "", theme: "moonstone" }, null, 2) + "\n");
  fs.writeFileSync(path.join(obsidian, "daily-notes.json"), JSON.stringify({
    folder: "bank", format: "YYYY-MM", template: "",
  }, null, 2) + "\n");
  fs.mkdirSync(path.join(xdg, "bob"), { recursive: true });
  fs.writeFileSync(path.join(xdg, "bob", "config.yml"), [
    "timezone: America/New_York",
    "properties:",
    "  - name: scheduled",
    "    values: date",
    "  - name: dependsOn",
    "    values: local_task_id",
    "",
  ].join("\n"));
  fs.mkdirSync(profile, { recursive: true });
  const id = crypto.randomBytes(8).toString("hex");
  fs.writeFileSync(path.join(profile, "obsidian.json"), JSON.stringify({
    vaults: { [id]: { path: fs.realpathSync(vault), ts: Date.now(), open: true } },
  }, null, 2) + "\n");
  return { enabled, tasksPlugin: Boolean(tasksSource) };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function selectTarget(port, vault, isExited) {
  const deadline = Date.now() + 120_000;
  let last = "no DevTools target";
  while (Date.now() < deadline) {
    if (isExited()) throw new Error("owned Obsidian exited before loading the scratch vault");
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) });
      const targets = response.ok ? await response.json() : [];
      for (const target of (Array.isArray(targets) ? targets : []).filter((row) => row.type === "page" && row.webSocketDebuggerUrl)) {
        let client = null;
        try {
          client = await taskReqs.Cdp.connect(target.webSocketDebuggerUrl, 5000);
          const base = await client.evaluate("window.app?.vault?.adapter?.basePath||null", 5000);
          if (base && path.resolve(base) === path.resolve(vault)) return client;
          last = "DevTools target belongs to another vault";
        } catch (error) { last = String(error && error.message || error).slice(0, 180); }
        if (client) client.close();
      }
    } catch (error) { last = String(error && error.message || error).slice(0, 180); }
    await sleep(400);
  }
  throw new Error("timed out waiting for the synthetic vault DevTools page: " + last);
}

async function waitFor(client, expression, predicate, label, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await client.evaluate(expression);
      if (predicate(last)) return last;
    } catch (error) { last = String(error && error.message || error).slice(0, 200); }
    await sleep(120);
  }
  throw new Error("timed out waiting for " + label + ": " + JSON.stringify(last).slice(0, 300));
}

async function trustPlugins(client) {
  await waitFor(client, `(() => {
    if (window.app?.plugins?.plugins?.[${JSON.stringify(PLUGINS[0])}]) return "loaded";
    const button = Array.from(document.querySelectorAll("button")).find((node) => /Trust author and enable plugins/i.test(node.textContent || ""));
    if (button) { button.click(); return "trusted"; }
    return null;
  })()`, Boolean, "community plugin trust or startup", 35_000);
  for (const id of PLUGINS) await waitFor(client,
    `Boolean(window.app?.plugins?.plugins?.[${JSON.stringify(id)}])`, Boolean, id + " loaded", 35_000);
}

async function openNote(client, notePath, mode = "live") {
  const viewState = mode === "preview" ? { mode: "preview", source: false }
    : { mode: "source", source: mode === "source" };
  const opened = await client.evaluate(`(async()=>{
    const file=app.vault.getAbstractFileByPath(${JSON.stringify(notePath)});
    if(!file)return {ok:false};
    const leaf=app.workspace.getLeaf(false);
    await leaf.openFile(file,{state:${JSON.stringify(viewState)}});
    const view=leaf.view;
    if(view?.setState) await view.setState({...view.getState(),...${JSON.stringify(viewState)}},{history:false});
    app.workspace.setActiveLeaf(leaf,{focus:true});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return {ok:Boolean(view?.editor),path:view?.file?.path||null,mode:view?.getMode?.()||null};
  })()`, 30_000);
  if (!opened || !opened.ok) throw new Error("could not open synthetic note " + notePath);
  await sleep(300);
  return opened;
}

async function editorState(client) {
  return client.evaluate(`(()=>{
    const leaf=app.workspace.activeLeaf,view=leaf?.view,editor=view?.editor,cm=editor?.cm;
    return {path:view?.file?.path||null,mode:view?.getMode?.()||null,source:Boolean(view?.getState?.()?.source),
      lineCount:editor?.lineCount?.()||0,scrollTop:cm?.scrollDOM?.scrollTop??null,
      scrollHeight:cm?.scrollDOM?.scrollHeight??null,folds:editor?.getFoldOffsets?.()||[]};
  })()`);
}

const SNAPSHOT_EXPRESSION = `(()=>{
  const leaf=app.workspace.activeLeaf,root=leaf?.view?.containerEl;
  if(!root)return [];
  const visible=(el)=>{
    if(!el.isConnected||!el.getClientRects().length)return false;
    const style=getComputedStyle(el),r=el.getBoundingClientRect();
    return style.display!=="none"&&style.visibility!=="hidden"&&Number(style.opacity||1)>0
      &&r.width>=0&&r.height>0&&r.right>=0&&r.bottom>=0&&r.left<=innerWidth&&r.top<=innerHeight;
  };
  return Array.from(root.querySelectorAll("*")).filter(visible).map((el)=>{
    const classes=Array.from(el.classList||[]);
    const attrs=Array.from(el.attributes||[]).filter((attr)=>attr.name.startsWith("data-"));
    if(!classes.some((name)=>name.startsWith("bob-"))&&!attrs.some((attr)=>/^data-(bob|task)/.test(attr.name)))return null;
    return {tag:el.tagName,classes,data:Object.fromEntries(attrs.map((attr)=>[attr.name,attr.value])),
      label:String(el.textContent||"").replace(/\\s+/g," ").trim().slice(0,240)};
  }).filter(Boolean);
})()`;

async function snapshot(client) {
  const rows = await client.evaluate(SNAPSHOT_EXPRESSION);
  return fixtureLib.canonicalSnapshot(rows);
}

async function reloadPlugins(client, afterReload) {
  await client.evaluate(`(async()=>{
    await app.plugins.disablePlugin(${JSON.stringify(PLUGINS[1])});
    await app.plugins.disablePlugin(${JSON.stringify(PLUGINS[0])});
    await app.plugins.enablePlugin(${JSON.stringify(PLUGINS[0])});
    await app.plugins.enablePlugin(${JSON.stringify(PLUGINS[1])});
    return true;
  })()`, 45_000);
  for (const id of PLUGINS) await waitFor(client,
    `Boolean(window.app?.plugins?.plugins?.[${JSON.stringify(id)}])`, Boolean, id + " reloaded", 35_000);
  if (afterReload) await afterReload();
  await sleep(500);
}

function markdownFiles(vault) {
  const map = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".obsidian" || entry.name === ".git") continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && file.endsWith(".md")) map.set(path.relative(vault, file).split(path.sep).join("/"), fs.readFileSync(file, "utf8"));
    }
  };
  walk(vault);
  return map;
}

async function checkNoteBytes(client, vault, expected) {
  const adapter = await client.evaluate(`(async()=>{
    const paths=${JSON.stringify(Object.keys(expected))};
    const values={};
    for(const p of paths) values[p]=await app.vault.adapter.read(p);
    return values;
  })()`, 20_000);
  for (const [notePath, content] of Object.entries(expected)) {
    if (adapter[notePath] !== content) throw new Error("vault adapter bytes differ from the intended synthetic note state: " + notePath);
  }
  const actual = markdownFiles(vault);
  const expectedPaths = Object.keys(expected).sort();
  if (JSON.stringify([...actual.keys()].sort()) !== JSON.stringify(expectedPaths)) {
    throw new Error("unexpected Markdown path appeared in the scratch vault");
  }
  for (const [notePath, content] of Object.entries(expected)) {
    if (actual.get(notePath) !== content) throw new Error("scratch Markdown bytes differ from the intended edit: " + notePath);
  }
  return Object.fromEntries(Object.entries(expected).map(([notePath, content]) => [notePath, hash(content)]));
}

function changedPaths(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => before[key] !== after[key]).sort();
}

async function captureStep({ client, vault, expected, steps, label, rebuild = true, afterReload = null }) {
  await sleep(250);
  const incremental = await snapshot(client);
  const beforeBytes = await checkNoteBytes(client, vault, expected);
  let reference = incremental;
  if (rebuild) {
    await reloadPlugins(client, afterReload);
    reference = await snapshot(client);
  }
  const afterBytes = await checkNoteBytes(client, vault, expected);
  const equal = fixtureLib.snapshotEqual(incremental, reference);
  const item = {
    step: label,
    comparedWith: rebuild ? "same-view full plugin reload" : "same-view plugin reload",
    equal,
    incremental: fixtureLib.snapshotSummary(incremental),
    rebuilt: fixtureLib.snapshotSummary(reference),
    noteBytes: { changedPaths: changedPaths(beforeBytes, afterBytes), hashes: afterBytes },
  };
  steps.push(item);
  if (!equal) throw new Error("incremental decorations differ from the full rebuild at " + label + ": "
    + JSON.stringify(fixtureLib.safeSnapshotMismatch(incremental, reference)));
  return incremental;
}

async function setScroll(client, edge) {
  const result = await client.evaluate(`(()=>{
    const cm=app.workspace.activeLeaf?.view?.editor?.cm,scroller=cm?.scrollDOM;
    if(!scroller)return {ok:false,top:null,height:null};
    scroller.scrollTop=${JSON.stringify(edge)}==="end"?scroller.scrollHeight:0;
    scroller.dispatchEvent(new Event("scroll"));
    return {ok:true,top:scroller.scrollTop,height:scroller.scrollHeight};
  })()`);
  if (!result?.ok) throw new Error("Live Preview editor scroller is unavailable");
  await sleep(250);
  return result;
}

async function setCursorLine(client, needle) {
  const result = await client.evaluate(`(()=>{
    const editor=app.workspace.activeLeaf?.view?.editor;
    if(!editor)return {ok:false};
    let line=-1;
    for(let i=0;i<editor.lineCount();i+=1)if(editor.getLine(i).includes(${JSON.stringify(needle)})){line=i;break;}
    if(line<0)return {ok:false};
    editor.setCursor({line,ch:0});editor.focus();
    return {ok:true,line,folds:editor.getFoldOffsets?.()||[]};
  })()`);
  if (!result?.ok) throw new Error("fixture line is missing for editor gesture");
  return result;
}

async function toggleFoldAt(client, needle, expectedFolded) {
  await setCursorLine(client, needle);
  await client.evaluate(`app.commands.executeCommandById("editor:toggle-fold")`);
  const result = await waitFor(client,
    `(()=>{const e=app.workspace.activeLeaf?.view?.editor;return e?.getFoldOffsets?.()||[]})()`,
    (folds) => expectedFolded ? folds.length > 0 : folds.length === 0,
    expectedFolded ? "editor fold" : "editor unfold", 8_000);
  return { folds: result.length };
}

async function editLine(client, line, text) {
  await client.evaluate(`(async()=>{
    const leaf=app.workspace.activeLeaf,view=leaf?.view,editor=view?.editor;
    if(!editor)throw new Error("editor unavailable");
    editor.replaceRange(${JSON.stringify(text)},{line:${line},ch:0});
    if(view.save)await view.save();
    return true;
  })()`, 20_000);
  await sleep(400);
}

async function setMode(client, source) {
  const result = await client.evaluate(`(async()=>{
    const leaf=app.workspace.activeLeaf,view=leaf?.view;
    if(!view?.setState)return {ok:false};
    await view.setState({...view.getState(),mode:"source",source:${source ? "true" : "false"}},{history:false});
    app.workspace.setActiveLeaf(leaf,{focus:true});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return {ok:true,source:Boolean(view.getState?.().source)};
  })()`);
  if (!result?.ok || result.source !== Boolean(source)) throw new Error("could not switch Markdown editor mode");
  await sleep(350);
}

async function setMultipleSelections(client) {
  const result = await client.evaluate(`(()=>{
    const editor=app.workspace.activeLeaf?.view?.editor;
    if(!editor||typeof editor.setSelections!=="function")return {ok:false,reason:"multiple-selection editor API unavailable"};
    const find=(needle,part)=>{for(let line=0;line<editor.lineCount();line+=1){const text=editor.getLine(line),at=text.indexOf(needle);if(at>=0)return {line,from:at,to:at+needle.length};}return null;};
    const first=find("#task Priority and date probe","#task"),second=find("[scheduled:: ","scheduled"),third=find("#off","off");
    if(!first||!second||!third)return {ok:false,reason:"selection probe tokens missing"};
    const ranges=[first,second,third].map((row)=>({anchor:{line:row.line,ch:row.from},head:{line:row.line,ch:row.to}}));
    editor.setSelections(ranges,0);editor.focus();
    return {ok:true,count:ranges.length};
  })()`);
  if (!result?.ok) throw new Error("could not set multiple nonempty selections through Obsidian's editor API");
  return result;
}

async function clearSelections(client) {
  await client.evaluate(`(()=>{const e=app.workspace.activeLeaf?.view?.editor;if(!e)return false;e.setCursor(e.getCursor());e.focus();return true})()`);
}

async function changeTargetMetadata(client, fixture, expected) {
  const updated = expected[fixture.targetPath].replace("probe_state: before", "probe_state: after");
  if (updated === expected[fixture.targetPath]) throw new Error("cross-note metadata fixture is not editable");
  const result = await client.evaluate(`(async()=>{
    const file=app.vault.getAbstractFileByPath(${JSON.stringify(fixture.targetPath)});
    if(!file)return {ok:false};
    await app.vault.modify(file,${JSON.stringify(updated)});
    await new Promise(resolve=>setTimeout(resolve,250));
    const cache=app.metadataCache.getFileCache(file);
    return {ok:true,cache:Boolean(cache),state:cache?.frontmatter?.probe_state||null};
  })()`);
  if (!result?.ok || result.state !== "after") throw new Error("cross-note metadata refresh did not settle");
  expected[fixture.targetPath] = updated;
}

async function applyClockSeam(client, timeMs) {
  const result = await client.evaluate(`(()=>{
    const plugin=app.plugins?.plugins?.[${JSON.stringify(PLUGINS[0])}],clock=new Date(${Number(timeMs)});
    if(!plugin||typeof plugin.minuteTickerTick!=="function")return {ok:false};
    plugin.minuteTickerNowOverride=()=>new Date(clock.getTime());
    plugin.minuteTickerLastTickMs=0;
    return {ok:plugin.minuteTickerTick(clock,"manual")===true,iso:clock.toISOString()};
  })()`);
  if (!result?.ok) throw new Error("shared minute ticker clock seam is unavailable");
  return result;
}

async function clickTarget(client, selector) {
  const point = await client.evaluate(`(()=>{
    const node=Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find((el)=>el.getClientRects().length>0);
    if(!node)return null;
    node.scrollIntoView({block:"center",inline:"nearest"});
    const r=node.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};
  })()`);
  if (!point) throw new Error("visible action target is missing: " + selector);
  await client.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  await client.call("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 });
  await client.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(500);
}

async function copyChipAction(client) {
  await openNote(client, await client.evaluate("app.workspace.getActiveFile()?.path||null"), "preview");
  await waitFor(client, "Boolean(document.querySelector('.bob-copy-chip'))", Boolean, "copy chip in Reading view");
  await clickTarget(client, ".bob-copy-chip");
  const copied = await waitFor(client, "navigator.clipboard.readText().catch(()=>null)", (value) => value === "viewport synthetic payload", "copy chip clipboard action", 8_000);
  return { copied: copied === "viewport synthetic payload", characters: copied.length };
}

function insertAtLine(source, line, text) {
  const lines = source.split("\n");
  const offset = lines.slice(0, line).join("\n").length + (line > 0 ? 1 : 0);
  return source.slice(0, offset) + text + source.slice(offset);
}

async function dependencyAction(client, fixture) {
  const targetSelector = "a.bob-dep-chip[data-href*='viewport-target'], a.bob-dep-chip[href*='viewport-target']";
  const present = await client.evaluate(`Boolean(document.querySelector(${JSON.stringify(targetSelector)}))`);
  if (!present) throw new Error("rendered cross-note dependency chip is missing");
  await clickTarget(client, targetSelector);
  const opened = await waitFor(client, "app.workspace.getActiveFile()?.path||null",
    (value) => value === fixture.targetPath, "dependency chip opens its target note", 10_000);
  return { openedTarget: opened === fixture.targetPath };
}

async function waitForChild(child, timeoutMs = 4000) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch (_) {} resolve(); }, timeoutMs);
    child.once("exit", () => { clearTimeout(timer); resolve(); });
  });
}

async function run(args) {
  const provenance = pluginProvenance();
  const fixture = fixtureLib.buildFixture(args.fixtureDate || new Date().toISOString().slice(0, 10));
  const executable = findExecutable(args.executable);
  if (!executable) throw new Error("Obsidian Electron was not found; pass -e or set OBSIDIAN_BIN");
  const scratchRun = scratchLifecycle.createScratch({ root: process.platform === "linux" ? "/tmp" : os.tmpdir(), prefix: "bob-editor-viewport-" });
  const scratchRoot = scratchRun.dir;
  const vault = path.join(scratchRoot, "vault");
  const profile = path.join(scratchRoot, "profile");
  const xdg = path.join(scratchRoot, "xdg");
  const shim = path.join(scratchRoot, "shim");
  const obsidianLog = path.join(scratchRoot, "obsidian.log");
  const bobLog = path.join(scratchRoot, "bob-commands.jsonl");
  const setup = installVault(vault, profile, xdg, fixture);
  writeBobShim(shim, bobLog);
  const vaultReal = fs.realpathSync(vault);
  const profileReal = fs.realpathSync(profile);
  const env = taskReqs.launchEnv({
    HOME: profileReal, BOB_DIR: vaultReal, BOB_CONFIG_FILE: path.join(xdg, "bob", "config.yml"),
    XDG_CONFIG_HOME: xdg, XDG_STATE_HOME: path.join(xdg, "state"), TMPDIR: "/tmp",
    PATH: shim + path.delimiter + process.env.PATH, BOB_E2E_COMMAND_LOG: bobLog, NO_COLOR: "1",
  });
  const port = await freePort();
  const logFd = fs.openSync(obsidianLog, "w");
  const child = spawn(executable, ["--no-sandbox", "--user-data-dir=" + profileReal,
    "--remote-debugging-port=" + port, "--remote-allow-origins=http://127.0.0.1/*", vaultReal], {
    cwd: vaultReal, env, detached: true, stdio: ["ignore", logFd, logFd],
  });
  fs.closeSync(logFd);
  let exited = false;
  child.once("exit", () => { exited = true; });
  let client = null;
  const steps = [];
  const expected = { [fixture.mainPath]: fixture.main, [fixture.targetPath]: fixture.target };
  const report = {
    schemaVersion: 1,
    pass: false,
    startedAt: new Date().toISOString(),
    fixture: { date: fixture.isoDate, lineCount: fixture.main.split("\n").length, syntheticNotes: 2, tasksPluginInstalled: setup.tasksPlugin },
    provenance,
    loadedPlugins: [],
    steps,
    actions: {},
    failures: [],
  };
  let success = false;
  try {
    client = await selectTarget(port, vaultReal, () => exited);
    await client.call("Runtime.enable");
    await waitFor(client, "Boolean(app.workspace?.layoutReady)", Boolean, "workspace layout", 60_000);
    await trustPlugins(client);
    if (setup.tasksPlugin) await waitFor(client, `Boolean(app.plugins?.plugins?.[${JSON.stringify(TASKS_ID)}])`, Boolean, "Tasks plugin", 35_000);
    report.appVersion = await client.evaluate("app.version||null");
    report.loadedPlugins = await client.evaluate(`(${JSON.stringify([...PLUGINS, ...(setup.tasksPlugin ? [TASKS_ID] : [])])}).map((id)=>{
      const plugin=app.plugins?.plugins?.[id];
      return {id,loaded:Boolean(plugin),version:plugin?.manifest?.version||app.plugins?.manifests?.[id]?.version||null};
    })`);
    await openNote(client, fixture.mainPath, "live");
    const initial = await waitFor(client,
      `(()=>{const leaf=app.workspace.activeLeaf;return {path:leaf?.view?.file?.path||null,lines:leaf?.view?.editor?.lineCount?.()||0,mode:leaf?.view?.getMode?.()||null}})()`,
      (value) => value.path === fixture.mainPath && value.lines >= fixtureLib.FILLER_LINES && value.mode === "source",
      "long Live Preview editor", 30_000);
    report.editor = { path: initial.path, lineCount: initial.lines, mode: "live-preview" };
    await waitFor(client, "Boolean(document.querySelector('.bob-copy-chip'))", Boolean, "copy-chip decoration");
    await waitFor(client, "Boolean(document.querySelector('.bob-run-chip'))", Boolean, "command-chip decoration");
    await waitFor(client, "Boolean(document.querySelector('.bob-bank-mark-amount'))", Boolean, "bank-row decoration");
    const baseline = await snapshot(client);
    const baselineClasses = fixtureLib.snapshotSummary(baseline).classes;
    for (const required of ["bob-copy-chip", "bob-run-chip", "bob-bank-mark-amount"]) {
      if (!baselineClasses[required]) throw new Error("initial viewport is missing expected decoration family " + required);
    }
    report.initialDecorationClasses = baselineClasses;
    await captureStep({ client, vault, expected, steps, label: "initial-live-preview" });

    const far = await setScroll(client, "end");
    if (far.top < 1000) throw new Error("long note did not scroll far enough to exercise the virtual viewport");
    await captureStep({ client, vault, expected, steps, label: "scroll-to-end" });
    await setScroll(client, "start");
    await captureStep({ client, vault, expected, steps, label: "scroll-back-to-start" });

    const headingFold = await toggleFoldAt(client, "## Work", true);
    await captureStep({ client, vault, expected, steps, label: "fold-heading" });
    await toggleFoldAt(client, "## Work", false);
    await captureStep({ client, vault, expected, steps, label: "unfold-heading" });
    await setCursorLine(client, "- [ ] #task Requirement owner");
    const listBefore = await editorState(client);
    await client.evaluate("app.commands.executeCommandById('editor:toggle-fold')");
    const listFolded = await waitFor(client,
      "app.workspace.activeLeaf.view.editor.getFoldOffsets?.()||[]",
      (folds) => folds.length > 0, "list fold", 8_000);
    await captureStep({ client, vault, expected, steps, label: "fold-list-block" });
    await client.evaluate("app.commands.executeCommandById('editor:toggle-fold')");
    await waitFor(client, "app.workspace.activeLeaf.view.editor.getFoldOffsets?.()||[]", (folds) => folds.length === 0, "list unfold", 8_000);
    await captureStep({ client, vault, expected, steps, label: "unfold-list-block" });
    report.foldProbe = { headingFoldCount: headingFold.folds, listFoldCount: listFolded.length, initialFoldCount: listBefore.folds.length };

    await setScroll(client, "end");
    const baselineMain = expected[fixture.mainPath];
    const editLineIndex = baselineMain.split("\n").findIndex((line) => line.includes("## Work"));
    if (editLineIndex < 0) throw new Error("synthetic editor insertion point is missing");
    await editLine(client, editLineIndex, "\n");
    expected[fixture.mainPath] = insertAtLine(baselineMain, editLineIndex, "\n");
    await captureStep({ client, vault, expected, steps, label: "insert-newline-above-viewport" });
    await client.evaluate(`(async()=>{
      const view=app.workspace.activeLeaf?.view,editor=view?.editor;
      const line=${editLineIndex};
      editor.replaceRange("",{line,ch:0},{line:line+1,ch:0});
      if(view?.save)await view.save();
      return true;
    })()`);
    expected[fixture.mainPath] = baselineMain;
    await sleep(400);
    await captureStep({ client, vault, expected, steps, label: "delete-newline-above-viewport" });

    const undoText = "<!-- viewport undo redo probe -->\n";
    await editLine(client, editLineIndex, undoText);
    const withUndoText = insertAtLine(baselineMain, editLineIndex, undoText);
    expected[fixture.mainPath] = withUndoText;
    await captureStep({ client, vault, expected, steps, label: "undo-redo-edit" });
    await taskReqs.key(client, { key: "z", modifiers: taskReqs.CTRL });
    await sleep(350);
    expected[fixture.mainPath] = baselineMain;
    await captureStep({ client, vault, expected, steps, label: "undo" });
    await taskReqs.key(client, { key: "y", modifiers: taskReqs.CTRL });
    await sleep(350);
    expected[fixture.mainPath] = withUndoText;
    await captureStep({ client, vault, expected, steps, label: "redo" });
    await taskReqs.key(client, { key: "z", modifiers: taskReqs.CTRL });
    await sleep(350);
    expected[fixture.mainPath] = baselineMain;
    await captureStep({ client, vault, expected, steps, label: "undo-restore" });

    await setMode(client, true);
    await captureStep({ client, vault, expected, steps, label: "switch-to-source-mode" });
    await setMode(client, false);
    await captureStep({ client, vault, expected, steps, label: "switch-back-to-live-preview" });
    const selection = await setMultipleSelections(client);
    await captureStep({ client, vault, expected, steps, label: "multiple-nonempty-selections-enter-tokens" });
    await clearSelections(client);
    await captureStep({ client, vault, expected, steps, label: "multiple-selections-leave-tokens" });

    await openNote(client, fixture.targetPath, "live");
    await captureStep({ client, vault, expected, steps, label: "switch-to-cross-note-target" });
    await openNote(client, fixture.mainPath, "live");
    await captureStep({ client, vault, expected, steps, label: "switch-back-to-long-note" });
    report.selectionProbe = { count: selection.count, nonempty: true };

    await changeTargetMetadata(client, fixture, expected);
    await captureStep({ client, vault, expected, steps, label: "cross-note-metadata-only-refresh" });
    const timeMs = Math.floor(Date.now() / 60_000) * 60_000 + 60_000;
    const clock = await applyClockSeam(client, timeMs);
    await captureStep({ client, vault, expected, steps, label: "shared-clock-time-only-refresh",
      afterReload: () => applyClockSeam(client, timeMs) });
    report.clockProbe = { seam: "minuteTickerTick", instant: clock.iso };

    const beforeReload = await snapshot(client);
    await reloadPlugins(client);
    const afterReload = await snapshot(client);
    const reloadEqual = fixtureLib.snapshotEqual(beforeReload, afterReload);
    steps.push({ step: "disable-and-reenable-ledger-tools-and-chips", comparedWith: "pre-reload same-view snapshot",
      equal: reloadEqual, incremental: fixtureLib.snapshotSummary(beforeReload), rebuilt: fixtureLib.snapshotSummary(afterReload),
      noteBytes: { changedPaths: [], hashes: await checkNoteBytes(client, vault, expected) } });
    if (!reloadEqual) throw new Error("plugin disable/re-enable changed the decoration snapshot");

    report.actions.copyChip = await copyChipAction(client);
    await captureStep({ client, vault, expected, steps, label: "copy-chip-action" });
    report.actions.dependency = await dependencyAction(client, fixture);
    await captureStep({ client, vault, expected, steps, label: "dependency-chip-opens-target" });
    await openNote(client, fixture.mainPath, "live");
    await captureStep({ client, vault, expected, steps, label: "return-to-live-preview-after-actions" });

    report.pass = steps.every((item) => item.equal) && report.actions.copyChip.copied && report.actions.dependency.openedTarget;
    if (!report.pass) throw new Error("one or more viewport acceptance assertions failed");
    success = true;
  } catch (error) {
    report.failures.push(String(error && error.message || error).slice(0, 1000));
    throw error;
  } finally {
    if (client) client.close();
    try { process.kill(-child.pid, "SIGTERM"); } catch (_) { try { child.kill("SIGTERM"); } catch (_) {} }
    await waitForChild(child);
    if (success) {
      report.pass = true;
      const reportPath = path.resolve(args.report || path.join(os.tmpdir(), "obsidian-editor-viewport-e2e.json"));
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
      process.stdout.write(`PASS real-Obsidian editor viewport probe (${steps.length} rebuild comparisons)\nReport: ${reportPath}\n`);
    } else {
      const reportPath = path.resolve(args.report || path.join(os.tmpdir(), "obsidian-editor-viewport-e2e.json"));
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
      process.stderr.write(`FAIL real-Obsidian editor viewport probe; sanitized report: ${reportPath}\n`);
    }
    scratchLifecycle.finishScratch(scratchRun, { success, keep: args.keep, log: (line) => process.stdout.write(line) });
  }
}

function selfTest() {
  const fixture = fixtureLib.buildFixture("2026-12-02");
  if (fixture.main.split("\n").length < 2000) throw new Error("fixture must be at least 2,000 lines");
  for (const token of ["scrollTop", "getFoldOffsets", "setSelections", "minuteTickerTick", "bob-copy-chip", "bob-dep-chip", "app.vault.adapter.read"]) {
    if (!fs.readFileSync(__filename, "utf8").includes(token)) throw new Error("viewport probe is missing " + token);
  }
  console.log("offline self-test complete (synthetic fixture and probe wiring; no Obsidian launched)");
}

async function main(argv = process.argv.slice(2)) {
  let args;
  try { args = parseArgs(argv); }
  catch (error) { process.stderr.write(String(error.message || error) + "\n" + HELP + "\n"); process.exitCode = 2; return; }
  if (args.help) { process.stdout.write(HELP + "\n"); return; }
  if (args.selfTest) {
    try { selfTest(); } catch (error) { process.stderr.write(String(error.stack || error) + "\n"); process.exitCode = 1; }
    return;
  }
  try { await run(args); }
  catch (error) { process.stderr.write(String(error && error.stack || error) + "\n"); process.exitCode = error && error.exitCode || 1; }
}

if (require.main === module) void main();
module.exports = { HELP, SNAPSHOT_EXPRESSION, parseArgs, selfTest };
