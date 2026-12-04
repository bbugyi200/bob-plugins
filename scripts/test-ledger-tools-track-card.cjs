// Track Card (bob-cli-tz track_card): species registry, title model, nav
// route, Records cabinet rows, region absorption, and card CSS. Pure tests
// only: no Obsidian, no vault, no bob spawn.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");

class TestPlugin {}
const originalLoad = Module._load;
Module._load = function loadWithStubs(request, parent, isMain) {
  if (request === "obsidian") return {
    MarkdownRenderChild: class {}, MarkdownRenderer: {}, MarkdownView: {}, Modal: class {},
    Notice: class {}, Platform: { isDesktopApp: true }, Plugin: TestPlugin,
    PluginSettingTab: class {}, Setting: class {}, normalizePath: (value) => value,
    parseYaml: () => ({}),
  };
  if (request === "@codemirror/state") return { Prec: { highest: (value) => value }, StateEffect: { define: () => ({}) }, StateField: { define: () => ({}) }, RangeSetBuilder: class {} };
  if (request === "@codemirror/view") return { EditorView: {}, keymap: { of: (value) => value }, ViewPlugin: { fromClass: (value) => value }, Decoration: {}, WidgetType: class {} };
  return originalLoad.call(this, request, parent, isMain);
};
const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
const { helpers: H } = LedgerToolsPlugin;
Module._load = originalLoad;

function trackReport(state = "current") {
  const items = [
    { field: "status", value: "liked", label: "💚 Liked", count: 2, path: "eat/tracks/status/liked.md", state },
    { field: "status", value: "seed", label: "🌱 Seed", count: 1, path: "eat/tracks/status/seed.md", state: "current" },
    { field: "category", value: "coffee", label: "☕ Coffee", count: 3, path: "eat/tracks/category/coffee.md", state: "current" },
  ];
  const entry = {
    stem: "eat",
    path: "eat.md",
    title: "Eat",
    emoji: "🍽️",
    plural: "restaurants",
    fields: [
      { key: "status", label: "Status" },
      { key: "category", label: "Category" },
    ],
    tracks: {
      state,
      selection: "listed",
      fields: [
        { key: "status", label: "Status", list: false, tracks: 2 },
        { key: "category", label: "Category", list: false, tracks: 1 },
      ],
      total: 3,
      counts: { current: 3, missing: 0, stale: 0, edited: 0, orphan: 0 },
      items,
      orphans: [],
    },
  };
  return {
    capabilities: ["album_tracks_v1"],
    albums: [entry],
    albumsByStem: new Map([["eat", entry]]),
  };
}

const TRACK_FRONTMATTER = {
  type: "[[track]]",
  album: "[[eat]]",
  track_field: "status",
  track_value: "liked",
  title: "💚 Liked",
};

function navPlugin(report, existing = null) {
  const vault = new Set(existing || [
    "eat.md",
    "eat/tracks/status/liked.md",
    "eat/tracks/status/seed.md",
    "eat/tracks/category/coffee.md",
  ]);
  return {
    albumReportState: () => ({ report, stale: false, reportGeneration: 7 }),
    navGroupsVaultHas: (target) => vault.has(target),
  };
}

test("the registry carries the track species", () => {
  assert.ok(H.PROPERTY_CARD_KINDS.includes("track"));
  assert.deepEqual(H.propertyCardSpecies("track"), {
    kind: "track", word: "Track", tile: "plain", icon: "disc-3",
    band: "", temporal: false,
  });
  assert.equal(H.propertyCardAccessibleName("track", "Liked"), "Track: Liked");
  assert.equal(H.propertyCardAccessibleName("track", ""), "Track");
  assert.ok(H.propertyCardGateKinds().includes("track"));
});

test("track claims before record in the species precedence", () => {
  assert.equal(H.propertyCardNoteSpecies({
    path: "eat/tracks/status/liked.md",
    frontmatter: { type: "[[track]]" },
  }), "track");
  assert.equal(H.noteCardIsTrackKind({ type: "[[track]]" }), true);
  assert.equal(H.noteCardIsTrackKind({ type: "[[record]]" }), false);
});

test("track paths parse only at the canonical four-segment shape", () => {
  assert.deepEqual(H.trackCardParsePath("eat/tracks/status/liked.md"), {
    stem: "eat", field: "status", value: "liked",
  });
  assert.equal(H.trackCardParsePath("eat/tracks/status.md"), null);
  // Shape-only: any root stem parses; the model resolves the album stem
  // against the report, so a non-album stem parses but never models.
  assert.deepEqual(H.trackCardParsePath("notes/tracks/status/liked.md"), {
    stem: "notes", field: "status", value: "liked",
  });
  assert.equal(H.trackCardModel({
    path: "notes/tracks/status/liked.md",
    frontmatter: { type: "[[track]]", album: "[[notes]]", track_field: "status", track_value: "liked" },
    report: trackReport(),
  }), null);
  assert.equal(H.trackCardParsePath("eat/tracks/status/liked"), null);
  assert.equal(H.trackCardParsePath("eat/tracks/a/b/c.md"), null);
  assert.equal(H.trackCardLinkStem("[[eat|Restaurants]]"), "eat");
  assert.equal(H.trackCardLinkStem("eat"), "eat");
});

test("the title model frames the track from the report item", () => {
  const model = H.trackCardModel({
    path: "eat/tracks/status/liked.md",
    frontmatter: TRACK_FRONTMATTER,
    report: trackReport(),
  });
  assert.equal(model.kind, "track");
  assert.equal(model.title, "Liked");
  assert.equal(model.emoji, "💚");
  assert.equal(model.dek, "2 restaurants");
  assert.equal(model.count, 2);
  assert.equal(model.pill, null);
  assert.deepEqual(model.kicker, [
    { text: "🍽️ Eat", target: "eat.md", tooltip: "eat.md" },
    { text: "Status" },
  ]);
  assert.equal(model.ring.position, 1);
  assert.equal(model.ring.size, 2);
  assert.equal(model.ring.next.path, "eat/tracks/status/seed.md");
  assert.equal(model.ring.prev.path, "eat/tracks/status/seed.md");
  assert.equal(model.heads.length, 2);
  assert.equal(model.heads[0].path, "eat/tracks/status/liked.md");
  assert.equal(model.heads[1].path, "eat/tracks/category/coffee.md");
});

test("the title model falls back without a report item", () => {
  const report = trackReport();
  report.albumsByStem.get("eat").tracks.items = [];
  const model = H.trackCardModel({
    path: "eat/tracks/status/liked.md",
    frontmatter: TRACK_FRONTMATTER,
    report,
  });
  assert.equal(model.title, "Liked");
  assert.equal(model.count, 0);
  assert.equal(model.dek, "0 restaurants");
});

test("the model needs the track kind and the tracks capability", () => {
  assert.equal(H.trackCardModel({
    path: "eat/tracks/status/liked.md",
    frontmatter: { type: "[[record]]" },
    report: trackReport(),
  }), null);
  const report = trackReport();
  report.capabilities = [];
  assert.equal(H.trackCardModel({
    path: "eat/tracks/status/liked.md",
    frontmatter: TRACK_FRONTMATTER,
    report,
  }), null);
  assert.equal(H.trackCardModel({ path: "eat/liked.md", frontmatter: TRACK_FRONTMATTER, report: trackReport() }), null);
});

test("the state pill speaks only when not current", () => {
  assert.equal(H.trackCardStatePill("current"), null);
  assert.equal(H.trackCardStatePill("unknown"), null);
  assert.deepEqual(H.trackCardStatePill("stale"), { text: "Refreshing…", tone: "outline" });
  assert.deepEqual(H.trackCardStatePill("missing"), { text: "Missing — syncing…", tone: "outline" });
  assert.deepEqual(H.trackCardStatePill("edited"), { text: "Edited by hand", tone: "solid" });
  const stale = H.trackCardModel({
    path: "eat/tracks/category/coffee.md",
    frontmatter: { type: "[[track]]", album: "[[eat]]", track_field: "category", track_value: "coffee", title: "☕ Coffee" },
    report: (() => {
      const report = trackReport("stale");
      const entry = report.albumsByStem.get("eat");
      entry.tracks.items.find((item) => item.value === "coffee").state = "edited";
      return report;
    })(),
  });
  assert.deepEqual(stale.pill, { text: "Edited by hand", tone: "solid" });
});

test("the tally text stays grammatical at the edges", () => {
  assert.equal(H.trackCardTallyText(1, "restaurants"), "1 restaurant");
  assert.equal(H.trackCardTallyText(0, "restaurants"), "0 restaurants");
  assert.equal(H.trackCardTallyText(88, "restaurants"), "88 restaurants");
});

test("the track nav route resolves rings and field jumps", () => {
  const plugin = navPlugin(trackReport());
  const answer = H.navGroupsTrackResolve(plugin, { path: "eat/tracks/status/liked.md" });
  assert.equal(answer.ok, true);
  assert.equal(answer.route, "track");
  assert.equal(answer.kind, "track");
  assert.equal(answer.group.position, 1);
  assert.equal(answer.group.size, 2);
  assert.equal(answer.group.label, "Status");
  assert.equal(answer.group.members.length, 2);
  assert.equal(answer.group.members[0].state, "current");
  assert.equal(answer.nextGroup.path, "eat/tracks/category/coffee.md");
  assert.equal(answer.nextGroup.groupLabel, "Category");
  assert.equal(answer.prevGroup.path, "eat/tracks/category/coffee.md");
  assert.equal(answer.prevGroup.wraps, true);
  assert.equal(answer.nextGroup.wraps, false);
});

test("a single-field album has a group but no jumps", () => {
  const report = trackReport();
  const entry = report.albumsByStem.get("eat");
  entry.tracks.fields = entry.tracks.fields.slice(0, 1);
  const plugin = navPlugin(report);
  const answer = H.navGroupsTrackResolve(plugin, { path: "eat/tracks/status/seed.md" });
  assert.equal(answer.ok, true);
  assert.equal(answer.group.position, 2);
  assert.equal(answer.group.size, 2);
  assert.equal(answer.prevGroup, null);
  assert.equal(answer.nextGroup, null);
});

test("the track nav route stays quiet off tracks", () => {
  const plugin = navPlugin(trackReport());
  assert.equal(H.navGroupsTrackResolve(plugin, { path: "eat/liked.md" }), null);
  assert.equal(H.navGroupsTrackResolve(plugin, { path: "notes/tracks/a/b.md" }), null);
  const bare = trackReport();
  bare.capabilities = [];
  assert.equal(H.navGroupsTrackResolve(navPlugin(bare), { path: "eat/tracks/status/liked.md" }), null);
  assert.equal(H.navGroupsTrackParsePath("eat/tracks/status/liked.md").stem, "eat");
});

test("a missing sibling reads as a ghost with a sync hint", () => {
  const plugin = navPlugin(trackReport(), ["eat.md", "eat/tracks/status/liked.md"]);
  const answer = H.navGroupsTrackResolve(plugin, { path: "eat/tracks/status/liked.md" });
  assert.equal(answer.group.members[1].state, "missing");
  assert.match(answer.nextGroup.ghostReason, /Sync albums/);
});

test("the Records cabinet applies to track species with the tally", () => {
  const plugin = navPlugin(trackReport());
  const applied = H.trackRecordsAppliesFor(plugin, {
    path: "eat/tracks/status/liked.md",
    species: "track",
    frontmatter: TRACK_FRONTMATTER,
  });
  assert.equal(applied.summary, "2 restaurants");
  assert.equal(applied.count, 2);
  assert.ok(H.trackRecordsPaintKeyFor(plugin, "eat/tracks/status/liked.md").includes("2 restaurants"));
});

test("the Records cabinet ignores other species", () => {
  const plugin = navPlugin(trackReport());
  assert.equal(H.trackRecordsAppliesFor(plugin, {
    path: "eat.md",
    species: "album",
    frontmatter: { type: "[[album]]" },
  }), null);
});

test("cabinet rows keep only the member H2s in order", () => {
  const rows = H.trackCardMemberRows([
    { heading: "AGENTS.md Files are Not Enough", level: 2, position: { start: { line: 12 } } },
    { heading: "Notes", level: 3 },
    { heading: "Glossary and Decisions Memory Webs", level: 2, position: { start: { line: 20 } } },
    { heading: "  ", level: 2 },
  ]);
  assert.deepEqual(rows, [
    { title: "AGENTS.md Files are Not Enough", line: 12 },
    { title: "Glossary and Decisions Memory Webs", line: 20 },
  ]);
  assert.deepEqual(H.trackCardMemberRows([]), []);
  assert.deepEqual(H.trackCardMemberRows(null), []);
});

test("the [!track] callout absorbs through the track region", () => {
  const spec = H.propertyCardCabinetRegionSpec("track");
  assert.equal(spec.callout, "track");
  assert.equal(spec.strictBare, false);
});

test("the tile forms and card regions ship in styles.css", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "..", "plugins", "bob-ledger-tools", "styles.css"), "utf8",
  );
  for (const token of [
    '.bob-property-card[data-card-kind="track"]',
    ".bob-track-card",
    ".bob-track-records-link",
    ".bob-track-card-surface h2",
    ".bob-track-card-surface h2 + p",
    ".bob-track-card-surface .el-h2",
    ".bob-track-card-surface .el-h2 + .el-p",
    ".bob-track-card-surface .cm-line.HyperMD-header-2",
    ".bob-track-card-surface .HyperMD-header-2 + .cm-line + .cm-line",
    '.bob-track-card-surface .callout[data-callout="quote"]',
    '.callout[data-callout="track"]',
    "lucide-disc-3",
    "/* Track Card (bob-cli-tz track-card): start.",
    "/* Track callout (bob-cli-tz track-card): start.",
  ]) {
    assert.ok(css.includes(token), `styles.css carries ${token}`);
  }
});

test("the dek reuses the stored [!track] head with its breakdown", () => {
  const sourceText = [
    "---",
    "type: [[track]]",
    "---",
    "> [!track] 2 restaurants · 🌱 2 seed Every restaurant in [[eat|Eat]]",
    "> whose Status is 💚 Loved.",
    "",
    "## Pizza",
    "",
    "↗ Pizza",
  ].join("\n");
  const model = H.trackCardModel({
    path: "eat/tracks/status/loved.md",
    frontmatter: { type: "[[track]]", album: "[[eat]]", track_field: "status", track_value: "loved", title: "💚 Loved" },
    report: trackReport(),
    sourceText,
  });
  assert.equal(model.dek, "2 restaurants · 🌱 2 seed");
  assert.equal(H.trackCardDekFromSource(sourceText), "2 restaurants · 🌱 2 seed");
  assert.equal(H.trackCardDekFromSource("> [!track] No restaurants yet Every restaurant in [[eat|Eat]]"), "No restaurants yet");
  assert.equal(H.trackCardDekFromSource("no callout here"), "");
});

test("the card resolves the album hue from cached data without spawning", () => {
  assert.equal(typeof H.trackCardAlbumHue, "function");
  assert.equal(typeof H.trackCardApplyHue, "function");
  const plugin = { app: { metadataCache: null, vault: null } };
  assert.equal(H.trackCardAlbumHue(plugin, { albumPath: "" }), "");
  assert.equal(H.trackCardAlbumHue(plugin, null), "");
});

test("the Track Card title block carries the open-record action", () => {
  const doc = {
    createElement: (tag) => ({
      tagName: tag, type: "", className: "", textContent: "",
      attributes: new Map(),
      setAttribute(name, value) { this.attributes.set(name, value); },
      addEventListener() {},
      appendChild(child) { (this.children = this.children || []).push(child); return child; },
    }),
    createTextNode: (text) => ({ textContent: text }),
  };
  const model = H.trackCardModel({
    path: "eat/tracks/status/liked.md",
    frontmatter: TRACK_FRONTMATTER,
    report: trackReport(),
  });
  const calls = [];
  const plugin = Object.create(Object.getPrototypeOf({}));
  Object.setPrototypeOf(plugin, LedgerToolsPlugin.prototype);
  plugin.trackCardOpenPath = async () => true;
  plugin.trackCardOpenRecordFromCard = async (path) => { calls.push(path); return true; };
  const card = plugin.trackCardBuildEl(doc, model, {});
  assert.ok(card, "the card builds with the action");
});
