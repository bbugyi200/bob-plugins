"use strict";

const fs = require("node:fs");
const path = require("node:path");

const CODEMIRROR_PACKAGES = ["@codemirror/state", "@codemirror/view"];
const INSTALL_MESSAGE = "Editor test dependencies are missing or stale; run `npm ci` from the repository root.";

function testPreflight(root = path.resolve(__dirname, ".."), { fsImpl = fs, resolve = require.resolve } = {}) {
  try {
    for (const packageName of CODEMIRROR_PACKAGES) {
      resolve(packageName, { paths: [root] });
    }
    const packageLock = fsImpl.statSync(path.join(root, "package-lock.json"));
    const installLock = fsImpl.statSync(path.join(root, "node_modules", ".package-lock.json"));
    if (installLock.mtimeMs < packageLock.mtimeMs) return { ok: false, message: INSTALL_MESSAGE };
    return { ok: true, message: "" };
  } catch (error) {
    return { ok: false, message: INSTALL_MESSAGE };
  }
}

function runTestPreflight(root) {
  const result = testPreflight(root);
  if (result.ok) return 0;
  console.error(result.message);
  return 1;
}

if (require.main === module) process.exitCode = runTestPreflight();

module.exports = { CODEMIRROR_PACKAGES, INSTALL_MESSAGE, testPreflight, runTestPreflight };
