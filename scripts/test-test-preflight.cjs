"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { INSTALL_MESSAGE, testPreflight } = require("./test-preflight.cjs");

function makeRoot({ packages = ["@codemirror/state", "@codemirror/view"], installLock = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bob-preflight-"));
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}\n");
  if (installLock) {
    fs.mkdirSync(path.join(root, "node_modules"), { recursive: true });
    fs.writeFileSync(path.join(root, "node_modules", ".package-lock.json"), "{}\n");
  }
  for (const packageName of packages) {
    const packagePath = path.join(root, "node_modules", packageName);
    fs.mkdirSync(packagePath, { recursive: true });
    fs.writeFileSync(path.join(packagePath, "index.js"), "module.exports = {};\n");
  }
  return root;
}

test("preflight names npm ci when a CodeMirror package is missing", (t) => {
  const root = makeRoot({ packages: ["@codemirror/state"] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = testPreflight(root);
  assert.deepEqual(result, { ok: false, message: INSTALL_MESSAGE });
  assert.match(result.message, /npm ci/);
});

test("preflight names npm ci when the installed lock is older than package-lock", (t) => {
  const root = makeRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const packageLock = path.join(root, "package-lock.json");
  const installLock = path.join(root, "node_modules", ".package-lock.json");
  const old = new Date(1_000);
  const recent = new Date(2_000);
  fs.utimesSync(installLock, old, old);
  fs.utimesSync(packageLock, recent, recent);
  assert.deepEqual(testPreflight(root), { ok: false, message: INSTALL_MESSAGE });
});

test("preflight accepts both packages and a current installed lock", (t) => {
  const root = makeRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const packageLock = path.join(root, "package-lock.json");
  const installLock = path.join(root, "node_modules", ".package-lock.json");
  const recent = new Date(2_000);
  fs.utimesSync(packageLock, recent, recent);
  fs.utimesSync(installLock, recent, recent);
  assert.deepEqual(testPreflight(root), { ok: true, message: "" });
});

test("preflight names npm ci when the installed lock is missing", (t) => {
  const root = makeRoot({ installLock: false });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = testPreflight(root);
  assert.deepEqual(result, { ok: false, message: INSTALL_MESSAGE });
  assert.match(result.message, /npm ci/);
});
