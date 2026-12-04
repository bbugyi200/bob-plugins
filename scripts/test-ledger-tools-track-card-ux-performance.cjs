// Hot-path guard for track edit notices: non-track editor updates are one
// cached species lookup and never inspect the workspace, modal stack, or DOM.
"use strict";

const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const { performance } = require("node:perf_hooks");

class FakePlugin {}
class FakeMarkdownView {}
const originalLoad = Module._load;
Module._load = function loadWithStubs(request, parent, isMain) {
  if (request === "obsidian") return {
    MarkdownRenderChild: class {}, MarkdownRenderer: {}, MarkdownView: FakeMarkdownView,
    Modal: class {}, Notice: class {}, Platform: { isDesktopApp: true },
    Plugin: FakePlugin, PluginSettingTab: class {}, Setting: class {},
    normalizePath: (value) => value, parseYaml: () => ({}),
  };
  if (request === "@codemirror/state") return {};
  if (request === "@codemirror/view") return {};
  return originalLoad.call(this, request, parent, isMain);
};
const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
Module._load = originalLoad;

test("200,000 non-track updates stay under the cached-path CPU bound", () => {
  const plugin = Object.create(LedgerToolsPlugin.prototype);
  plugin.trackCardUxActive = true;
  plugin.trackCardEditorSpecies = new WeakMap();
  const views = Array.from({ length: 2000 }, () => ({}));
  for (const view of views) plugin.trackCardEditorSpecies.set(view, null);
  const view = views[views.length - 1];
  plugin.trackCardModalOpen = () => { throw new Error("modal lookup escaped the species gate"); };
  plugin.app = new Proxy({}, { get() { throw new Error("workspace lookup escaped the species gate"); } });
  const update = { docChanged: true, view };
  for (let index = 0; index < 10000; index += 1) plugin.trackCardHandleEditorUpdate(update);

  const start = performance.now();
  for (let index = 0; index < 200000; index += 1) plugin.trackCardHandleEditorUpdate(update);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 500, "cached non-track gate took " + elapsed.toFixed(1) + " ms");
});
