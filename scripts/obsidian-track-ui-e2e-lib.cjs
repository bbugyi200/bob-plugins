#!/usr/bin/env node
// Pure fixture, probe, and assertion helpers for the track UI real-Obsidian e2e.
// Offline self-test imports these so missing fixtures and probe mistakes fail
// without launching Obsidian.
"use strict";

const FIXTURE_TODAY = "2026-11-12";

const HELP_TEXT = [
  "Usage: node scripts/obsidian-track-ui-e2e.cjs [OPTIONS]",
  "",
  "Drive Track Card acceptance in an isolated scratch vault through CDP.",
  "Never opens the live vault. Run under xvfb-run -a on Linux.",
  "",
  "Options:",
  "  -e, --executable PATH   Obsidian executable (default: /snap/obsidian/current/app/obsidian)",
  "  -h, --help              Print this help and exit",
  "  -o, --out DIRECTORY     Screenshot output directory",
  "  -r, --report PATH       Write the structured JSON report to PATH",
  "  -s, --self-test         Run offline self-tests (no Obsidian needed)",
].join("\n");

function parseArgs(argv) {
  const args = { executable: null, help: false, out: null, report: null, selfTest: false };
  const list = Array.isArray(argv) ? argv.slice() : [];
  for (let index = 0; index < list.length; index += 1) {
    const token = list[index];
    if (token === "-e" || token === "--executable" || token === "--obsidian-bin") {
      const value = list[++index];
      if (!value || value.startsWith("-")) throw new Error("--executable requires a PATH value");
      args.executable = value;
    } else if (token === "-h" || token === "--help") {
      args.help = true;
    } else if (token === "-o" || token === "--out") {
      const value = list[++index];
      if (!value || value.startsWith("-")) throw new Error("--out requires a DIRECTORY value");
      args.out = value;
    } else if (token === "-r" || token === "--report") {
      const value = list[++index];
      if (!value || value.startsWith("-")) throw new Error("--report requires a PATH value");
      args.report = value;
    } else if (token === "-s" || token === "--self-test") {
      args.selfTest = true;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  return args;
}

function albumNote({ parent, title, summary, noun, emoji, tracks, fields }) {
  const lines = ["---", 'type: "[[album]]"', `parent: "[[${parent}]]"`, `summary: ${summary}`];
  if (emoji) lines.push(`emoji: ${emoji}`);
  if (tracks) lines.push(`tracks: ${tracks}`);
  lines.push("record:");
  lines.push(`  noun: ${noun}`);
  lines.push(`  plural: ${noun}s`);
  if (fields) {
    lines.push("  fields:");
    for (const [key, body] of Object.entries(fields)) lines.push(`    ${key}: ${body}`);
  }
  lines.push("---", "", `# ${title}`, "");
  return lines.join("\n");
}

function recordNote({ album, title, status, category }) {
  const lines = ["---", `parent: "[[${album}]]"`, 'type: "[[restaurant]]"'];
  if (title !== null && title !== undefined) lines.push(`title: ${JSON.stringify(title)}`);
  lines.push(`status: ${status}`);
  lines.push(`category: ${category}`);
  lines.push(`created: ${FIXTURE_TODAY}`);
  lines.push("---", "", title ? `# ${title}` : "", "");
  return lines.join("\n");
}

function fixtureNotes() {
  const notes = {
    "area.md": '---\nparent: "[[type]]"\n---\n\n# Area\n',
    "type.md": "# Type\n",
    "body.md": '---\ntype: "[[area]]"\nparent: "[[area]]"\n---\n\n# Body\n\n## Albums\n',
    "eat.md": albumNote({
      parent: "body",
      title: "Eat",
      summary: "Places to eat.",
      noun: "restaurant",
      emoji: "🍽️",
      tracks: "[status, category]",
      fields: {
        status: "{required: true, values: {to_try: 🔖 To try, liked: 💚 Liked}}",
        category: "{required: true, values: {ramen: Ramen, pizza: Pizza}}",
      },
    }),
    "eat/a-one.md": recordNote({ album: "eat", title: "A One", status: "liked", category: "ramen" }),
    "eat/a-two.md": recordNote({ album: "eat", title: "A [bracket] title", status: "liked", category: "ramen" }),
    "eat/a-three.md": recordNote({ album: "eat", title: undefined, status: "liked", category: "pizza" }),
    "eat/b-one.md": recordNote({ album: "eat", title: "B One", status: "to_try", category: "pizza" }),
  };
  return notes;
}

function requiredNoteNames() {
  return ["area.md", "type.md", "body.md", "eat.md", "eat/a-one.md", "eat/a-two.md", "eat/a-three.md", "eat/b-one.md"];
}

function assertHasCallout(content, callout) {
  const text = String(content || "");
  if (!new RegExp(`> \\[!${callout}\\]`).test(text)) return { ok: false, reason: `missing [${callout}] callout` };
  return { ok: true };
}

function assertListShape(report) {
  if (!report || !Array.isArray(report.albums)) return { ok: false, reason: "report has no albums array" };
  const caps = Array.isArray(report.capabilities) ? report.capabilities : [];
  if (!caps.includes("album_tracks_v1")) return { ok: false, reason: "report misses album_tracks_v1 capability" };
  const eat = report.albums.find((entry) => entry && entry.stem === "eat");
  if (!eat) return { ok: false, reason: "eat missing from report" };
  if (!eat.tracks || !Array.isArray(eat.tracks.items) || eat.tracks.items.length < 3) {
    return { ok: false, reason: "eat tracks missing or too few" };
  }
  return { ok: true };
}

function trackUiProbe() {
  return [
    "(() => {",
    '  const card = document.querySelector(".bob-track-card");',
    '  const absorbed = !document.querySelector(\'.callout[data-callout="track"]\');',
    '  const rail = document.querySelector(".bob-property-card-rail");',
    '  const railText = rail ? rail.textContent || "" : "";',
    '  const h2s = Array.from(document.querySelectorAll(".bob-track-card-surface .el-h2, .bob-track-card-surface h2")).length;',
    '  const action = document.querySelector(".bob-track-card-open-record");',
    '  const hue = document.querySelector(".bob-track-card")?.getAttribute("data-root-hue") || "";',
    '  const quoteBar = getComputedStyle(document.querySelector(".bob-track-card-surface .callout[data-callout=\\"quote\\"]") || document.body).borderInlineStartWidth || "";',
    "  return { card: !!card, absorbed, railText, h2s, action: !!action, hue, quoteBar };",
    "})()",
  ].join("\n");
}

function assertTrackProbe(result) {
  if (!result || result.card !== true) return { ok: false, reason: "Track Card did not mount" };
  if (result.absorbed !== true) return { ok: false, reason: "[!track] was not absorbed" };
  if (!/\d+ of \d+/.test(String(result.railText || ""))) return { ok: false, reason: "rail does not read k of n" };
  if (!result.action) return { ok: false, reason: "Track Card action is missing" };
  return { ok: true };
}

module.exports = {
  HELP_TEXT,
  parseArgs,
  fixtureNotes,
  requiredNoteNames,
  assertHasCallout,
  assertListShape,
  trackUiProbe,
  assertTrackProbe,
  FIXTURE_TODAY,
};
