#!/usr/bin/env node
// Real-Obsidian CDP verification of task anatomy log marks in an owned
// scratch vault/profile. Never opens the live vault.
"use strict";

const base = require("./obsidian-task-reqs-e2e.cjs");
const look = require("./obsidian-task-anatomy-look-e2e.cjs");
const fs = require("node:fs");
const path = require("node:path");

const GROUPS = ["look"];
const HELP = [
  "Usage: node scripts/obsidian-task-anatomy-e2e.cjs [OPTIONS]",
  "",
  "Verify task-anatomy marks in an isolated real Obsidian vault through CDP.",
  "Never opens the live vault.",
  "",
  "  -e, --executable PATH   Obsidian executable (default: /snap/bin/obsidian)",
  "  -h, --help              Print help",
  "      --only NAME         Run only a named group (" + GROUPS.join(", ") + ")",
  "  -r, --report PATH       Write the structured JSON report",
  "  -s, --self-test         Run offline self-tests",
].join("\n");

function selfTest() {
  const parsed = base.parseArgs(["--self-test", "--only", "look"]);
  if (!parsed.selfTest || parsed.only !== "look") throw new Error("argument parsing failed");
  if (look.CASES.length !== 4) throw new Error("look matrix must cover light/dark and live/reading");
  if (!look.SOURCE.includes("**REOPEN LOG**") || !look.SOURCE.includes("✉️ Mail thread")) {
    throw new Error("all-roles fixture lacks a managed log or Gmail wire row");
  }
  const source = fs.readFileSync(__filename, "utf8");
  const lookSource = fs.readFileSync(path.join(__dirname, "obsidian-task-anatomy-look-e2e.cjs"), "utf8");
  for (const token of ["Page.captureScreenshot", "toggleTaskAnatomyMarks", "runE2e", "task anatomy"]) {
    if (!source.includes(token) && !lookSource.includes(token)) throw new Error("e2e is missing " + token);
  }
  console.log("offline self-test complete (not an Obsidian pass)");
}

async function main() {
  const args = base.parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return; }
  if (args.selfTest) { selfTest(); return; }
  if (args.only && !GROUPS.includes(args.only)) throw new Error("--only must be one of " + GROUPS.join(", "));
  await base.runE2e(args, {
    defaultGroups: GROUPS,
    groups: {
      look: {
        cases: look.CASES,
        run: (client, entry) => look.run(client, entry, {
          setDoc: base.setDoc,
          setMode: base.setMode,
          waitFor: base.waitFor,
          args,
        }),
      },
    },
  });
}

module.exports = { GROUPS, selfTest };

if (require.main === module) {
  main().catch((error) => {
    console.error((error && error.stack) || error);
    process.exitCode = error && error.exitCode ? error.exitCode : 1;
  });
}
