// Navigation's moving-close reverse estimate, cue copy, and confirmation
// identity model (`plan:202612/obsidian_moving_relations.md`, phase preview).
const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const { ModalStub } = require("./modal-harness.cjs");
const { parseRelationConfigYaml: parseYaml } = require("./relation-config-yaml-test-helper.cjs");
const vectors = require("../plugins/bob-navigation-hotkeys/scripts/fixtures/dependent_moves/vectors.json");

global.window = global.window || { setTimeout: (callback) => callback() };
const originalLoad = Module._load;
Module._load = function loadWithObsidianStubs(request, parent, isMain) {
  if (request === "obsidian") {
    class EmptyClass {}
    return {
      MarkdownView: EmptyClass,
      Modal: class extends ModalStub {},
      Notice: class {},
      Platform: { isDesktopApp: true },
      Plugin: EmptyClass,
      normalizePath: (value) => String(value || ""),
      parseYaml,
    };
  }
  if (request === "@codemirror/view") return { EditorView: class {} };
  if (request === "@codemirror/state") return { Prec: { highest: (value) => value } };
  return originalLoad.call(this, request, parent, isMain);
};
const NavigationHotkeysPlugin = require("../plugins/bob-navigation-hotkeys/main.js");
const { helpers } = NavigationHotkeysPlugin;
Module._load = originalLoad;

const configYaml = `relations:
  cancel_labels:
    - {label: superseded by, dependents: move}
  complete_labels:
    - {label: implemented by, dependents: move}
`;

function movingConfig() {
  helpers.resetRelationsCloseLabelsConfigCache();
  try {
    return helpers.loadRelationsCloseLabels({
      configPath: "/test/config.yml",
      fsModule: {
        statSync: () => ({ mtimeMs: 1, size: configYaml.length }),
        readFileSync: () => configYaml,
      },
      parseYaml,
      warn: () => {},
    });
  } finally {
    helpers.resetRelationsCloseLabelsConfigCache();
  }
}

function dependencyStage(records, edges, cacheReady = true) {
  const byKey = new Map(records.map((record) => [record.key, record]));
  return {
    cacheReady,
    edges: new Map(edges),
    index: { byKey, byIdField: new Map() },
    candidates: records,
  };
}

function makePicker({ stage, sources, targets, linkedFrom = false, capability = null } = {}) {
  const mixin = helpers.BulletPropertyPickerRelationMovePreviewMixin.prototype;
  const picker = Object.create(mixin);
  Object.assign(picker, {
    stage: "relation-label",
    app: { plugins: { plugins: capability ? { "bob-ledger-tools": { api: { taskRelate: capability } } } : {} } },
    plugin: { buildVaultDependencyStage: () => stage },
    relationLabelTargets: targets || [],
    relationCloseLabelsConfig: movingConfig,
    relationStageSourceRefs: () => sources || [],
    isLinkedFromSession: () => linkedFrom,
    relationCancelPreviewForLabel: () => ({
      sources: sources || [],
      cancels: (sources || []).map((source) => ({ ...source, text: source.text || "Source" })),
      completes: [],
      refusals: [],
      completeRefusal: null,
    }),
    getEditorContent: () => "",
    filePath: "source.md",
    vaultStage: { previousDailyPath: "2026-11-30.md" },
  });
  picker.relationMoveEstimateStage = stage;
  picker.relationMoveCapabilityState = capability
    ? { status: "ready", code: "ok" }
    : { status: "missing_api", code: "ledger_missing", message: helpers.RELATION_MOVE_UPDATE_LEDGER_MESSAGE };
  return picker;
}

const sourceA = { path: "source.md", line: 0, blockId: "s1", text: "Source one" };
const sourceB = { path: "source.md", line: 1, blockId: "s2", text: "Source two" };
const target = { path: "target.md", line: 2, blockId: "t", text: "Target", displayText: "Target" };

test("gesture resolution keeps Links-to and Linked-from identities in their authored order", () => {
  assert.deepEqual(
    helpers.relationMoveResolveGesture({ linkedFrom: false, sources: [sourceA, sourceB], targets: [target] }),
    { ok: true, sources: [sourceA, sourceB], target, linkedFrom: false },
  );
  assert.deepEqual(
    helpers.relationMoveResolveGesture({ linkedFrom: true, sources: [target], targets: [sourceB, sourceA] }),
    { ok: true, sources: [sourceB, sourceA], target, linkedFrom: true },
  );
  assert.equal(
    helpers.relationMoveResolveGesture({ linkedFrom: false, sources: [sourceA], targets: [target, { ...target, blockId: "t2" }] }).error,
    helpers.RELATION_MOVE_MULTI_TARGET_MESSAGE,
  );
  assert.deepEqual(
    helpers.relationMoveResolveGesture({ linkedFrom: false, sources: [], targets: [target] }),
    { ok: true, sources: [], target, linkedFrom: false },
  );
});

test("reverse estimate deduplicates identities, includes id-less rows, excludes target and closed rows", () => {
  const sourceAKey = helpers.dependencyStageRowKey(sourceA.path, sourceA.blockId);
  const sourceBKey = helpers.dependencyStageRowKey(sourceB.path, sourceB.blockId);
  const targetKey = helpers.dependencyStageRowKey(target.path, target.blockId);
  const records = [
    { key: "dep-1", path: "dep.md", line: 0, blockId: "d1", displayText: "One dependent", open: true },
    { key: "dep-2", path: "dep.md", line: 2, blockId: "d2", displayText: "Two sources", open: true },
    { key: "target", path: target.path, line: target.line, blockId: target.blockId, displayText: "Target", open: true },
    { key: "closed", path: "dep.md", line: 5, blockId: "dc", displayText: "Closed", open: false },
    { key: "dep-idless", path: "other.md", line: 7, blockId: null, displayText: "No id", open: true },
  ];
  const stage = dependencyStage(records, [
    ["dep-1", [sourceAKey]],
    ["dep-2", [sourceAKey, sourceBKey]],
    ["target", [sourceAKey]],
    ["closed", [sourceAKey]],
    ["dep-idless", [sourceBKey]],
  ]);
  const estimate = helpers.relationMoveEstimateFromStage(stage, [sourceA, sourceB], target);
  assert.equal(estimate.available, true);
  assert.equal(estimate.count, 3);
  assert.deepEqual(estimate.dependents.map((row) => row.text), ["One dependent", "Two sources", "No id"]);
  assert.equal(estimate.dependents[2].identity, "other.md\x00line:7");
  assert.notEqual(estimate.revision, helpers.relationMoveEstimateFromStage(stage, [sourceA], target).revision);
  const unavailable = helpers.relationMoveEstimateFromStage(dependencyStage(records, [], false), [sourceA], target);
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.count, null);
});

test("capability refusal is required only when a row may delegate", () => {
  const activePreview = { cancels: [sourceA], completes: [] };
  const positive = dependencyStage([
    { key: "d", path: "dep.md", line: 1, blockId: "d", text: "Dependent", open: true },
  ], [["d", [helpers.dependencyStageRowKey(sourceA.path, sourceA.blockId)]]]);
  const picker = makePicker({ stage: positive, sources: [sourceA], targets: [target] });
  const needsDesktop = picker.relationMoveStateForLabel("superseded by", activePreview);
  assert.equal(needsDesktop.estimate.count, 1);
  assert.equal(needsDesktop.disabled, true);
  assert.equal(needsDesktop.refusal, helpers.RELATION_MOVE_UPDATE_LEDGER_MESSAGE);

  const zeroPicker = makePicker({ stage: dependencyStage([], []), sources: [sourceA], targets: [target] });
  const zero = zeroPicker.relationMoveStateForLabel("superseded by", { cancels: [sourceA], completes: [] });
  assert.equal(zero.estimate.available, true);
  assert.equal(zero.estimate.count, 0);
  assert.equal(zero.disabled, false);

  const noopPicker = makePicker({ stage: dependencyStage([], []), sources: [], targets: [target] });
  const noop = noopPicker.relationMoveStateForLabel("superseded by", { cancels: [], completes: [] });
  assert.equal(noop.estimate.available, true);
  assert.equal(noop.estimate.count, 0);
  assert.equal(noop.disabled, false);

  const unknownPicker = makePicker({ stage: dependencyStage([], [], false), sources: [sourceA], targets: [target] });
  const unknown = unknownPicker.relationMoveStateForLabel("superseded by", activePreview);
  assert.equal(unknown.estimate.count, null);
  assert.equal(unknown.disabled, true);

  picker.relationMoveCapabilityState = { status: "mobile", code: "desktop_only", message: helpers.RELATION_MOVE_MOBILE_MESSAGE };
  assert.equal(picker.relationMoveStateForLabel("superseded by", activePreview).refusal, helpers.RELATION_MOVE_MOBILE_MESSAGE);
});

test("stage opening probes capability once and a transient result stays pending", async () => {
  let probes = 0;
  const api = {
    version: 1,
    preview: async () => ({ ok: true }),
    apply: async () => ({ ok: true }),
    capability: async () => { probes += 1; return { ok: false, code: "failed" }; },
  };
  const picker = makePicker({
    stage: dependencyStage([], []),
    sources: [sourceA],
    targets: [target],
    capability: api,
  });
  picker.relationCloseLabelsConfig = movingConfig;
  picker.beginRelationMovePreviewStage();
  picker.relationMoveStateForLabel("superseded by", { cancels: [sourceA], completes: [] });
  picker.relationMoveStateForLabel("implemented by", { cancels: [], completes: [sourceA] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(probes, 1);
  assert.equal(picker.relationMoveCapabilityState.status, "pending");
});

test("authoritative summary retains named outcomes, verdicts, warnings, offers, and write paths", () => {
  const report = {
    relation_cancels: [{
      source: { path: "source.md", line: 1, block_id: "s1", text: "Source one" },
      target: { path: "target.md", block_id: "t", text: "Target" },
      dependents: {
        target_verdict: "accepts",
        moved: [{ path: "dep.md", line: 3, block_id: "d1", text: "Moved task", message: "⛓ “Moved task” would wait on “Target”" }],
        stayed: [{ path: "cycle.md", line: 4, block_id: "d2", text: "Cycle", reason: "cycle", message: "🔓 “Cycle” freed · “Target” waits on it" }],
        moved_lines: ["  - 🧱 **MOVED:** [[dep#^d1]] → [[target#^t]]"],
        message: "· would move 1 dependent to “Target”",
      },
    }],
    warnings: [{ code: "relation_dependent_not_moved", message: "⚠ “Cycle” stayed" }],
    relation_completes: [{
      source: { path: "source.md", line: 1, block_id: "s1", text: "Source one" },
      target: { path: "target.md", block_id: "t", text: "Target" },
      task_complete: {
        unblocked: [{
          note_path: "stay.md",
          block_id: "stay",
          line: 0,
          text: "Stay",
          status_symbol: " ",
          status_name: "Todo",
          offer: {
            key: "offer:1",
            n: 1,
            group: "hand_off",
            selected: false,
            block_id_needed: false,
            destination: { day_file: "day.md", entry_name: "BUILD", entry_role: "next", fallback: false },
          },
        }],
        keep_moving: [],
        relation_successors: [],
      },
    }],
    pull_in: {
      offer_count: 1,
      groups: [{
        group: "hand_off",
        copy: { title: "Hand off", glyph: "↪" },
        rows: [{ key: "req:1", text: "a requirement row, not a successor" }],
      }],
    },
    planned_paths: ["target.md", "dep.md", "source.md"],
  };
  const context = {
    sources: [sourceA], target, label: "superseded by", effect: "cancel",
    direction: "to", inputKey: "selection:one", capabilityKey: "ready:bob",
  };
  const summary = helpers.relationMovePreviewSummary(report, context);
  assert.equal(summary.authoritative, true);
  assert.equal(summary.targetVerdicts[0].verdict, "accepts");
  assert.equal(summary.moved[0].text, "Moved task");
  assert.equal(summary.stayed[0].reason, "cycle");
  assert.equal(summary.warnings[0].code, "relation_dependent_not_moved");
  assert.equal(summary.offers[0].key, "offer:1");
  assert.equal(summary.offers[0].note_path, "stay.md");
  assert.equal(summary.offers[0].text, "Stay");
  assert.equal(summary.offers[0].entry_name, "BUILD");
  assert.equal(summary.offers.length, 1);
  assert.deepEqual(summary.plannedPaths, report.planned_paths);
  assert.match(helpers.relationMoveAuthoritativeText(summary), /Moved task/);
  const changedIdentity = helpers.relationMovePreviewSummary({
    ...report,
    relation_cancels: [{
      ...report.relation_cancels[0],
      dependents: { ...report.relation_cancels[0].dependents, moved: [{ ...report.relation_cancels[0].dependents.moved[0], block_id: "d9" }] },
    }],
  }, context);
  assert.notEqual(summary.nonce, changedIdentity.nonce);
  assert.notEqual(
    summary.nonce,
    helpers.relationMovePreviewSummary(report, { ...context, inputKey: "selection:two" }).nonce,
  );
});

test("successor offers come from task_complete rows, never pull_in group requirement rows", () => {
  const report = {
    relation_completes: [{
      task_complete: {
        unblocked: [{
          note_path: "stay.md", block_id: "stay", line: 2, text: "Stay",
          status_symbol: " ", offer: { key: "stay.md#^stay", n: 2, group: "hand_off", block_id_needed: false, destination: { entry_name: "BUILD" } },
        }],
        relation_successors: [{
          note_path: "rel.md", block_id: "r1", line: 0, text: "Related",
          offer: { key: "rel.md#^r1", n: 1, group: "your_links", block_id_needed: true, destination: { entry_name: "LINKS" } },
        }],
        keep_moving: [{
          note_path: "leaf.md", block_id: "k1", line: 4, text: "Keep",
          offer: { key: "leaf.md#^k1", n: 3, group: "keep_moving", destination: { entry_name: "NEXT" } },
        }],
      },
    }],
    pull_in: {
      offer_count: 1,
      offers: [{ key: "invented", n: 9, group: "hand_off" }],
      groups: [{
        group: "hand_off",
        copy: { title: "Hand off", why: "take the slot", tag: "not dependents" },
        rows: [{ offer: { key: "req-as-offer", n: 1 }, text: "requirement" }],
      }],
    },
  };
  const offers = helpers.relationMoveCollectOffers(report);
  assert.deepEqual(offers.map((row) => row.key), ["rel.md#^r1", "stay.md#^stay", "leaf.md#^k1"]);
  assert.equal(offers[0].block_id_needed, true);
  assert.equal(offers[1].groupMeta.header, "Hand off");
  assert.equal(offers[1].groupMeta.caption, "take the slot");
  assert.equal(offers.some((row) => row.key === "invented" || row.key === "req-as-offer"), false);
  const model = helpers.relationMoveOfferPickerModel({ offers });
  assert.equal(model.groups.length, 3);
  assert.equal(model.jump.supported, true);
});

test("moving-close copy follows the canonical vectors for row metadata, strips, target caveats, and Return", () => {
  const byId = new Map(vectors.copy.map((row) => [row.id, row]));
  assert.equal(helpers.relationMoveLabelRowMeta("cancel"), byId.get("MD-P1").expected.text);
  assert.equal(helpers.relationMoveLabelRowMeta("complete"), byId.get("MD-P2").expected.text);
  assert.equal(helpers.relationMoveSummaryClause(1, "GraphQL API", false), byId.get("MD-P26").expected.text);
  assert.equal(helpers.relationMoveSummaryClause(2, "GraphQL API", false), byId.get("MD-P27").expected.text);
  assert.equal(helpers.relationMoveSummaryClause(1, "GraphQL API", true), byId.get("MD-P28").expected.text);
  assert.equal(`↵ ${helpers.relationMoveFooterEnterLabel({ movesDependents: true, cancelCount: 1 })}`, byId.get("MD-P29").expected.text);
  assert.equal(`↵ ${helpers.relationMoveFooterEnterLabel({ movesDependents: true, completeCount: 1 })}`, byId.get("MD-P30").expected.text);
  assert.equal(helpers.relationMoveConfirmBanner(3, 0, 4), byId.get("MD-P31").expected.text);
  assert.equal(
    helpers.relationMoveTargetUnavailableCaveat({ text: "GraphQL API" }, "closed", 1, true),
    byId.get("MD-P16").expected.text,
  );
  assert.equal(
    helpers.relationMoveTargetUnavailableCaveat({ text: "Standup" }, "event_task", 1, true),
    byId.get("MD-P18").expected.text,
  );
  const unavailableTarget = makePicker({
    stage: dependencyStage([
      { key: "d", path: "dep.md", line: 1, blockId: "d", text: "Dependent", open: true },
    ], [["d", [helpers.dependencyStageRowKey(sourceA.path, sourceA.blockId)]]]),
    sources: [sourceA],
    targets: [{ ...target, path: "done/project.md", text: "Archived target" }],
  });
  const targetWarning = unavailableTarget.relationMoveStateForLabel(
    "superseded by",
    { cancels: [sourceA], completes: [] },
  );
  assert.match(helpers.relationMoveTargetCaveatForState(targetWarning), /dependents may stay on the source/);
});
