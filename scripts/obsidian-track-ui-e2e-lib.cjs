#!/usr/bin/env node
// Pure fixture, probe, and assertion helpers for the track UI real-Obsidian e2e.
// Offline self-test imports these so missing fixtures and probe mistakes fail
// without launching Obsidian.
"use strict";

const FIXTURE_TODAY = "2026-11-12";

// Only the baseline suite is implemented in harness-and-split. Later phases
// add `mounts` and `ownership`; the runner default will then execute every
// suite. Reports always name the suite actually run.
const BASELINE_SUITE = "baseline";
const KNOWN_SUITES = [BASELINE_SUITE, "mounts", "ownership"];
const IMPLEMENTED_SUITES = [BASELINE_SUITE, "mounts"];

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
  "  --suite NAME            E2E suite to run (baseline or mounts; default: baseline)",
].join("\n");

function parseArgs(argv) {
  const args = { executable: null, help: false, out: null, report: null, selfTest: false, suite: BASELINE_SUITE };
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
    } else if (token === "--suite") {
      const value = list[++index];
      if (!value || value.startsWith("-")) throw new Error("--suite requires a suite NAME value");
      args.suite = value;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  return args;
}

function isImplementedSuite(suite) {
  return IMPLEMENTED_SUITES.includes(suite);
}

// Resolve the real bob binary: an explicit BOB_BIN override wins when set,
// otherwise fall back to the installed executable. An unset override is not
// a missing dependency. Callers treat "" as genuinely absent (UNRUN); a set
// but non-executable BOB_BIN is a hard failure, not UNRUN.
function resolveBobBin(env) {
  const scope = env || {};
  const override = typeof scope.BOB_BIN === "string" ? scope.BOB_BIN.trim() : "";
  if (override) return override;
  const cliOverride = typeof scope.BOB_CLI_BIN === "string" ? scope.BOB_CLI_BIN.trim() : "";
  if (cliOverride) return cliOverride;
  return "bob";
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

function recordNote({ album, title, status, category, extra, body }) {
  const lines = ["---", `parent: "[[${album}]]"`, 'type: "[[restaurant]]"'];
  if (title !== null && title !== undefined) lines.push(`title: ${JSON.stringify(title)}`);
  if (status !== null && status !== undefined) lines.push(`status: ${status}`);
  if (category !== null && category !== undefined) lines.push(`category: ${category}`);
  if (extra) for (const line of extra) lines.push(line);
  lines.push(`created: ${FIXTURE_TODAY}`);
  lines.push("---", "", title ? `# ${title}` : "", "");
  if (body) lines.push(body, "");
  return lines.join("\n");
}

function playRecordNote({ title, turn, mode, body }) {
  const lines = ["---", 'parent: "[[play]]"', 'type: "[[game]]"'];
  if (title !== null && title !== undefined) lines.push(`title: ${JSON.stringify(title)}`);
  lines.push(`turn: ${turn}`);
  lines.push(`mode: ${mode}`);
  lines.push(`created: ${FIXTURE_TODAY}`);
  lines.push("---", "", title ? `# ${title}` : "", "");
  if (body) lines.push(body, "");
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
        // `archived` has no records: it exercises the empty-track instruction.
        status: "{required: true, values: {to_try: 🔖 To try, liked: 💚 Liked, archived: Archived}}",
        category: "{required: true, values: {ramen: Ramen, pizza: Pizza}}",
      },
    }),
    // Escaped-title record with authored quote content.
    "eat/a-one.md": recordNote({
      album: "eat",
      title: "A One",
      status: "liked",
      category: "ramen",
      body: "> [!quote] Recipe note\n> Remember the broth.",
    }),
    "eat/a-two.md": recordNote({ album: "eat", title: "A [bracket] title", status: "liked", category: "ramen" }),
    // Untitled record: stem fallback must survive.
    "eat/a-three.md": recordNote({ album: "eat", title: undefined, status: "liked", category: "pizza" }),
    "eat/b-one.md": recordNote({ album: "eat", title: "B One", status: "to_try", category: "pizza" }),
    // Multi-field zettel album carrying the `turn` choice plus the
    // single-value `mode` field (hub-only walk line).
    "play.md": albumNote({
      parent: "body",
      title: "Play",
      summary: "Quick games.",
      noun: "game",
      tracks: "[turn, mode]",
      fields: {
        turn: "{required: true, values: {first: First, second: Second}}",
        mode: "{required: true, values: {solo: Solo}}",
      },
    }),
    "play/g-one.md": playRecordNote({ title: "G One", turn: "first", mode: "solo" }),
    "play/g-two.md": playRecordNote({ title: "G Two", turn: "second", mode: "solo" }),
  };
  return notes;
}

function requiredNoteNames() {
  return ["area.md", "type.md", "body.md", "eat.md", "eat/a-one.md", "eat/a-two.md", "eat/a-three.md", "eat/b-one.md", "play.md", "play/g-one.md", "play/g-two.md"];
}

function assertHasCallout(content, callout) {
  const text = String(content || "");
  if (!new RegExp(`> \\[!${callout}\\]`).test(text)) return { ok: false, reason: `missing [${callout}] callout` };
  return { ok: true };
}

// Accept both stored header shapes: the tally sharing the title line with
// `Every`, and the tally on its own callout line with `Every` continuing on
// the next quote line. Never require `Every` on the title line itself.
function assertTrackHead(content) {
  const text = String(content || "");
  if (!/> \[!track\]/.test(text)) return { ok: false, reason: "missing [!track] callout" };
  const lines = text.split("\n");
  const headIndex = lines.findIndex((line) => /> \[!track\]/.test(line));
  if (headIndex < 0) return { ok: false, reason: "missing [!track] callout" };
  const window = lines.slice(headIndex, headIndex + 3).join("\n");
  if (!/Every/i.test(window)) return { ok: false, reason: "[!track] head never says Every" };
  if (!/Generated by `bob albums sync`/.test(window)) return { ok: false, reason: "[!track] head misses the generated trailer sentence" };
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

// The writer's machine trailer. Variants must preserve it so later edit
// classification can tell header/body edits apart from regeneration.
function hasTrackTrailer(content) {
  return /<!-- bob:track v1 [^>]+ -->/.test(String(content || ""));
}

// Derive variants only after generation: callers pass the synced bytes.
function editedHeaderVariant(trackBody) {
  const text = String(trackBody || "");
  const edited = text.replace(/> \[!track\] ([^\n]*)/, (line) => (/99 bogus/.test(line) ? line : `${line.replace(/\s*$/, "")} 99 bogus`));
  if (edited === text) return `${text.trimEnd()}\n\n99 bogus header edit.\n`;
  return edited;
}

function editedBodyVariant(trackBody) {
  const text = String(trackBody || "");
  const trailer = "<!-- bob:track v1";
  const at = text.indexOf(trailer);
  if (at < 0) return `${text.trimEnd()}\n\nEdited body note.\n`;
  return `${text.slice(0, at).trimEnd()}\n\nEdited body note.\n\n${text.slice(at)}`;
}

function trackUiProbe() {
  return [
    "(() => {",
    '  const view = window.app?.workspace?.activeLeaf?.view;',
    // A MarkdownView keeps both mode containers in its DOM; the inactive one
    // is hidden but still carries rendered callouts, Properties, and owner
    // classes. Probe only the active mode so Reading never reads the editor.
    '  const container = view?.containerEl || document;',
    '  const mode = typeof view?.getMode === "function" ? view.getMode() : "";',
    '  const root = (mode === "preview" ? container.querySelector(".markdown-reading-view") : container.querySelector(".markdown-source-view")) || container;',
    '  const visible = (node) => { if (!node) return false; const style = getComputedStyle(node); const rect = node.getBoundingClientRect(); return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0; };',
    '  const cards = Array.from(root.querySelectorAll(".bob-track-card")).filter(visible);',
    '  const card = cards[0] || null;',
    '  const trackCallout = root.querySelector(\'.callout[data-callout="track"]\');',
    '  const absorbed = !visible(trackCallout);',
    '  const rail = root.querySelector(".bob-property-card-rail");',
    '  const railText = rail ? rail.textContent || "" : "";',
    '  const h2s = card ? card.querySelectorAll(".el-h2, h2").length : 0;',
    '  const action = card?.querySelector(".bob-track-card-open-record") || null;',
    '  const hue = card?.getAttribute("data-root-hue") || "";',
    '  const quote = root.querySelector(".bob-track-card-surface .callout[data-callout=\\"quote\\"]");',
    '  const quoteBar = quote ? getComputedStyle(quote).borderInlineStartWidth || "" : "";',
    '  const quoteTitle = quote?.querySelector(".callout-title") || null;',
    '  const title = root.querySelector(".inline-title");',
    '  const nativeProperties = root.querySelector(".metadata-container");',
    '  const scope = mode === "preview" ? root.querySelector(".markdown-preview-view") : root.querySelector(".cm-editor");',
    '  const sourceText = (mode === "preview" ? root.querySelector(".markdown-preview-view") : root.querySelector(".cm-content"))?.innerText || "";',
    '  const cabinetStacks = card?.querySelectorAll(".bob-property-card-cabinets").length || 0;',
    "  return { mode, card: !!card, cardCount: cards.length, cabinetStacks, absorbed, trackCalloutVisible: visible(trackCallout), railText, h2s, action: !!action, hue, quoteBar, quoteTitle: quoteTitle?.textContent?.trim() || \"\", quoteTitleVisible: visible(quoteTitle), inlineTitleVisible: visible(title), nativePropertiesVisible: visible(nativeProperties), frontmatterOwned: !!scope?.classList?.contains(\"bob-property-card-owns-frontmatter\"), noCreatedDate: /no created date/i.test(card?.textContent || \"\"), sourceText };",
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

// `quoteTitle` names the authored quote title the page's records carry (the
// liked track's "Recipe note"); pages without authored quotes pass null.
function assertTrackMountProbe(result, options = {}) {
  const quoteTitle = Object.prototype.hasOwnProperty.call(options, "quoteTitle") ? options.quoteTitle : "Recipe note";
  if (!result || result.card !== true) return { ok: false, reason: "Track Card did not mount" };
  if (result.cardCount !== 1) return { ok: false, reason: `expected one Track Card, found ${result.cardCount}` };
  if (result.cabinetStacks !== 1) return { ok: false, reason: `expected one cabinet stack, found ${result.cabinetStacks}` };
  if (result.noCreatedDate) return { ok: false, reason: "Track Card shows a false no created date stamp" };
  if (quoteTitle != null && (result.quoteTitle !== quoteTitle || result.quoteTitleVisible !== true)) {
    return { ok: false, reason: "authored quote title is missing or hidden" };
  }
  return { ok: true };
}

module.exports = {
  HELP_TEXT,
  BASELINE_SUITE,
  KNOWN_SUITES,
  IMPLEMENTED_SUITES,
  parseArgs,
  isImplementedSuite,
  resolveBobBin,
  albumNote,
  recordNote,
  playRecordNote,
  fixtureNotes,
  requiredNoteNames,
  assertHasCallout,
  assertTrackHead,
  assertListShape,
  hasTrackTrailer,
  editedHeaderVariant,
  editedBodyVariant,
  trackUiProbe,
  assertTrackProbe,
  assertTrackMountProbe,
  FIXTURE_TODAY,
};
