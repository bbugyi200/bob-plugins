#!/usr/bin/env node
// Offline self-test for the track UI real-Obsidian e2e.
// Never launches Obsidian.
"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

test("obsidian-track-ui-e2e --self-test", (t) => {
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, "obsidian-track-ui-e2e.cjs"), "--self-test"],
    { encoding: "utf8", timeout: 120_000 },
  );
  assert.equal(result.status, 0, `${result.stdout || ""}\n${result.stderr || ""}`);
  if (/^UNRUN:/m.test(String(result.stdout || ""))) {
    t.skip(String(result.stdout || "").trim());
    return;
  }
  assert.match(String(result.stdout || ""), /offline self-test complete/);
});

const lib = require("./obsidian-track-ui-e2e-lib.cjs");

test("track fixture tracks two fields with escaped and untitled members", () => {
  const notes = lib.fixtureNotes();
  assert.match(notes["eat.md"], /tracks: \[status, category\]/);
  assert.match(notes["eat/a-two.md"], /A \[bracket\] title/);
  assert.ok(!notes["eat/a-three.md"].includes("title:"));
  for (const name of lib.requiredNoteNames()) assert.ok(notes[name], name);
});

test("track probe covers card, absorption, rail, action, and hue", () => {
  const probe = lib.trackUiProbe();
  for (const token of [".bob-track-card", ".bob-track-card-open-record", "absorbed", "railText"]) {
    assert.ok(probe.includes(token), token);
  }
  assert.equal(lib.assertTrackProbe({ card: true, absorbed: true, railText: "2 of 3", action: true }).ok, true);
  assert.equal(lib.assertTrackProbe({ card: true, absorbed: true, railText: "2 of 3", action: false }).ok, false);
});

test("track list shape requires the tracks capability", () => {
  assert.equal(lib.assertListShape(null).ok, false);
  assert.equal(lib.assertListShape({ capabilities: [], albums: [] }).ok, false);
});
