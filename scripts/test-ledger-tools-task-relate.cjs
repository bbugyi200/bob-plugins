// Task-relate ledger API (plan:202612/obsidian_moving_relations.md bridge):
// `api.taskRelate` capability/preview/apply over `bobSpawnJson`, desktop-only.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { helpers } = require("./ledger-tools-harness.cjs");

function okReport(overrides = {}) {
  return {
    schema_version: 1,
    ok: true,
    dry_run: true,
    relation_updates: [],
    relation_cancels: [],
    relation_completes: [],
    merges: [],
    pull_in: { choice: "none", offer_count: 0, picked_count: 0 },
    warnings: [],
    applied: [],
    deferred: [],
    planned_paths: [],
    write_images: [],
    error: null,
    ...overrides,
  };
}

function image(path, before, after) {
  return { path, before_sha256: before, after_sha256: after };
}

const HASH_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const HASH_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

test("taskRelateDecodeReport accepts the bob task relate schema", () => {
  const decoded = helpers.taskRelateDecodeReport(JSON.stringify(okReport()), "");
  assert.equal(decoded.ok, true);
  assert.deepEqual(decoded.report.planned_paths, []);
  assert.deepEqual(decoded.report.write_images, []);
});

test("taskRelateWriteImagesValid rejects traversal and duplicate coverage", () => {
  assert.equal(helpers.taskRelateVaultRelativePathValid("inbox.md"), true);
  assert.equal(helpers.taskRelateVaultRelativePathValid("../outside.md"), false);
  assert.equal(helpers.taskRelateVaultRelativePathValid("/tmp/x.md"), false);
  assert.equal(helpers.taskRelateVaultRelativePathValid("foo/../../bar.md"), false);
  assert.equal(
    helpers.taskRelateWriteImagesValid(
      [image("../outside.md", HASH_A, HASH_B)],
      ["../outside.md"],
    ),
    false,
  );
  assert.equal(
    helpers.taskRelateWriteImagesValid(
      [image("inbox.md", HASH_A, HASH_B), image("inbox.md", HASH_A, HASH_B)],
      ["inbox.md"],
    ),
    false,
  );
  assert.equal(
    helpers.taskRelateWriteImagesValid(
      [image("inbox.md", HASH_A, HASH_B)],
      ["inbox.md"],
    ),
    true,
  );
});

test("taskRelateDecodeReport refuses traversal write scope as unsupported", () => {
  const decoded = helpers.taskRelateDecodeReport(JSON.stringify(okReport({
    planned_paths: ["../outside.md"],
    write_images: [image("../outside.md", HASH_A, HASH_B)],
  })), "");
  assert.equal(decoded.ok, false);
  assert.equal(decoded.code, "unsupported");
});

test("taskRelateDecodeReport requires planned_paths and write_images", () => {
  const mergeOnly = {
    schema_version: 1,
    ok: true,
    merges: [],
    relation_updates: [],
    relation_cancels: [],
    relation_completes: [],
  };
  const missing = helpers.taskRelateDecodeReport(JSON.stringify(mergeOnly), "");
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "unsupported");
  assert.equal(missing.message, "Update bob to move dependents");
  const noImages = helpers.taskRelateDecodeReport(
    JSON.stringify(okReport({ planned_paths: ["inbox.md"], write_images: undefined })),
    "",
  );
  assert.equal(noImages.code, "unsupported");
  const uncovered = helpers.taskRelateDecodeReport(
    JSON.stringify(okReport({
      planned_paths: ["inbox.md", "db.md"],
      write_images: [image("inbox.md", HASH_A, HASH_B)],
    })),
    "",
  );
  assert.equal(uncovered.code, "unsupported");
});

test("taskRelateDecodeReport surfaces bob errors, versions, and shapes", () => {
  const refused = helpers.taskRelateDecodeReport(
    JSON.stringify({
      ...okReport(),
      ok: false,
      applied: ["inbox.md"],
      warnings: [{ code: "partial", message: "stopped" }],
      error: { code: "relate_missing_block_id", message: "needs an id" },
    }),
    "",
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.code, "relate_missing_block_id");
  assert.equal(refused.message, "needs an id");
  assert.deepEqual(refused.applied, ["inbox.md"]);
  assert.equal(helpers.taskRelateDecodeReport("not json", "boom").code, "unsupported");
  assert.equal(
    helpers.taskRelateDecodeReport(JSON.stringify({ ...okReport(), schema_version: 2 }), "").code,
    "bad-version",
  );
  assert.equal(
    helpers.taskRelateDecodeReport(JSON.stringify({ ...okReport(), relation_cancels: null }), "").code,
    "bad-shape",
  );
});

test("taskRelateDecodeHelp treats successful help stdout as present", () => {
  const present = helpers.taskRelateDecodeHelp("Usage: bob task relate [OPTIONS]\n", "", null);
  assert.equal(present.ok, true);
  assert.equal(present.report.present, true);
  const missing = helpers.taskRelateDecodeHelp("Usage: bob task merge\n", "", null);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "unsupported");
  assert.equal(missing.message, "Update bob to move dependents");
  const failed = helpers.taskRelateDecodeHelp("Usage: bob task relate\n", "", 2);
  assert.equal(failed.ok, false);
});

test("taskRelateLocatorList preserves order, dedupes, and refuses invalid sources", () => {
  assert.deepEqual(
    helpers.taskRelateLocatorList([
      { path: "inbox.md", blockId: "bench" },
      { path: "work.md", blockId: "pgdump" },
      { path: "inbox.md", blockId: "bench" },
    ]),
    { ok: true, locators: ["inbox:bench", "work:pgdump"] },
  );
  assert.equal(
    helpers.taskRelateLocatorList([
      { path: "inbox.md", blockId: "bench" },
      { path: "work.md", blockId: "" },
    ]).ok,
    false,
  );
  assert.equal(helpers.taskRelateLocatorList(null).ok, false);
});

test("taskRelateArgs builds argv without interpolating labels or picks", () => {
  const preview = helpers.taskRelateArgs({
    dryRun: true,
    sources: [
      { path: "inbox.md", blockId: "bench" },
      { path: "work.md", blockId: "pgdump" },
    ],
    target: { path: "db.md", blockId: "upgrade" },
    label: 'moved to "prod" and \'staging\'',
  });
  assert.deepEqual(preview.args, [
    "task", "relate", "--dry-run", "-f", "json",
    "-l", 'moved to "prod" and \'staging\'',
    "-t", "db:upgrade", "inbox:bench", "work:pgdump",
  ]);
  const applyNone = helpers.taskRelateArgs({
    dryRun: false,
    sources: [{ path: "inbox.md", blockId: "bench" }],
    target: { path: "db.md", blockId: "upgrade" },
    label: "implemented by",
    picks: "none",
  });
  assert.deepEqual(applyNone.args, [
    "task", "relate", "-o", "-f", "json",
    "-l", "implemented by",
    "-p", "none",
    "-t", "db:upgrade", "inbox:bench",
  ]);
  const applyKeys = helpers.taskRelateArgs({
    dryRun: false,
    sources: [{ path: "inbox.md", blockId: "bench" }],
    target: { path: "db.md", blockId: "upgrade" },
    label: "implemented by",
    picks: [{ key: "a" }, { key: "b" }, { key: "a" }],
  });
  assert.ok(applyKeys.args.includes("-p"));
  assert.ok(applyKeys.args.includes("a,b"));
  const omitted = helpers.taskRelateArgs({
    dryRun: true,
    sources: [{ path: "inbox.md", blockId: "bench" }],
    target: { path: "db.md", blockId: "upgrade" },
    label: "duplicate of",
  });
  assert.ok(!omitted.args.includes("-p"));
});

function makePlugin(overrides = {}) {
  const plugin = Object.create(helpers.BobLedgerToolsTaskRelateMixin.prototype);
  return Object.assign(plugin, {
    apiStatsBobPath: () => ({ path: "bob", source: "path" }),
    statsVaultBasePath: () => "/vault",
    ...overrides,
  });
}

test("apiTaskRelatePreview plans with --dry-run and refuses invalid sources", async () => {
  const seen = [];
  const plugin = makePlugin({
    taskRelateSpawn: async (args) => {
      seen.push(args);
      return { ok: true, report: okReport({ planned_paths: ["inbox.md"], write_images: [image("inbox.md", HASH_A, HASH_B)] }) };
    },
  });
  const result = await plugin.apiTaskRelatePreview(
    [{ path: "inbox.md", blockId: "bench" }, { path: "work.md", blockId: "pgdump" }],
    { path: "db.md", blockId: "upgrade" },
    "duplicate of",
  );
  assert.equal(result.ok, true);
  assert.deepEqual(seen[0], [
    "task", "relate", "--dry-run", "-f", "json", "-l", "duplicate of",
    "-t", "db:upgrade", "inbox:bench", "work:pgdump",
  ]);
  const refused = await plugin.apiTaskRelatePreview(
    [{ path: "inbox.md", blockId: "bench" }, { path: "work.md", blockId: "" }],
    { path: "db.md", blockId: "upgrade" },
    "duplicate of",
  );
  assert.equal(refused.code, "missing");
  assert.equal(seen.length, 1);
});

test("apiTaskRelateApply passes explicit none and selected picks", async () => {
  const seen = [];
  const plugin = makePlugin({
    taskRelateSpawn: async (args) => {
      seen.push(args);
      return { ok: true, report: okReport({ dry_run: false }) };
    },
  });
  const target = { path: "db.md", blockId: "upgrade" };
  const sources = [{ path: "inbox.md", blockId: "bench" }];
  await plugin.apiTaskRelateApply(sources, target, "implemented by", [{ key: "a" }, { key: "b" }]);
  assert.ok(seen[0].includes("-p"));
  assert.ok(seen[0].includes("a,b"));
  assert.ok(!seen[0].includes("--dry-run"));
  assert.ok(seen[0].includes("-o"));
  await plugin.apiTaskRelateApply(sources, target, "implemented by", "none");
  assert.ok(seen[1].includes("-p"));
  assert.ok(seen[1].includes("none"));
  await plugin.apiTaskRelateApply(sources, target, "implemented by", null);
  assert.ok(!seen[2].includes("-p"));
});

test("the taskRelate api shape carries version 1 with capability, preview, and apply", () => {
  const plugin = makePlugin({
    taskRelateSpawn: async () => ({ ok: true, report: okReport() }),
  });
  const api = plugin.taskRelateApi();
  assert.equal(api.version, 1);
  assert.equal(typeof api.capability, "function");
  assert.equal(typeof api.preview, "function");
  assert.equal(typeof api.apply, "function");
  assert.equal(helpers.TASK_RELATE_API_VERSION, 1);
  assert.equal(helpers.TASK_RELATE_MOBILE_MESSAGE, "⛓ moving dependents needs the desktop app");
  assert.equal(helpers.TASK_RELATE_UPDATE_BOB_MESSAGE, "Update bob to move dependents");
  assert.equal(helpers.TASK_RELATE_UPDATE_LEDGER_MESSAGE, "Update Bob Ledger Tools to move dependents");
});

test("mobile capability, preview, and apply spawn nothing", async () => {
  let resolved = 0;
  const plugin = makePlugin({
    taskRelateIsDesktop: () => false,
    apiStatsBobPath: () => {
      resolved += 1;
      return { path: "bob", source: "path" };
    },
  });
  const cap = await plugin.apiTaskRelateCapability();
  assert.equal(cap.code, "desktop_only");
  assert.equal(cap.message, "⛓ moving dependents needs the desktop app");
  const preview = await plugin.apiTaskRelatePreview(
    [{ path: "inbox.md", blockId: "bench" }],
    { path: "db.md", blockId: "upgrade" },
    "duplicate of",
  );
  assert.equal(preview.code, "desktop_only");
  const apply = await plugin.apiTaskRelateApply(
    [{ path: "inbox.md", blockId: "bench" }],
    { path: "db.md", blockId: "upgrade" },
    "duplicate of",
    null,
  );
  assert.equal(apply.code, "desktop_only");
  assert.equal(resolved, 0);
});

test("capability caches by bob path and coalesces in-flight probes", async () => {
  let spawns = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const plugin = makePlugin({
    taskRelateSpawn: async (args) => {
      spawns += 1;
      assert.deepEqual(args, ["task", "relate", "--help"]);
      await gate;
      return { ok: true, report: { present: true } };
    },
  });
  const first = plugin.apiTaskRelateCapability();
  const second = plugin.apiTaskRelateCapability();
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(spawns, 1);
  assert.equal(a.present, true);
  assert.equal(b.present, true);
  const cached = await plugin.apiTaskRelateCapability();
  assert.equal(spawns, 1);
  assert.equal(cached.present, true);
  plugin.apiStatsBobPath = () => ({ path: "/other/bob", source: "path" });
  const other = await plugin.apiTaskRelateCapability();
  assert.equal(spawns, 2);
  assert.equal(other.present, true);
});

test("transient capability failures are not cached as absence", async () => {
  let spawns = 0;
  const plugin = makePlugin({
    taskRelateSpawn: async () => {
      spawns += 1;
      if (spawns === 1) {
        return { ok: false, code: "timeout", message: "timed out" };
      }
      return { ok: true, report: { present: true } };
    },
  });
  const pending = await plugin.apiTaskRelateCapability();
  assert.equal(pending.pending, true);
  assert.equal(pending.ok, false);
  const again = await plugin.apiTaskRelateCapability();
  assert.equal(spawns, 2);
  assert.equal(again.present, true);
});

test("a well-formed preview establishes capability without a second help probe", async () => {
  let helps = 0;
  const plugin = makePlugin({
    taskRelateSpawn: async (args) => {
      if (args.includes("--help")) {
        helps += 1;
        return { ok: true, report: { present: true } };
      }
      return { ok: true, report: okReport() };
    },
  });
  await plugin.apiTaskRelatePreview(
    [{ path: "inbox.md", blockId: "bench" }],
    { path: "db.md", blockId: "upgrade" },
    "duplicate of",
  );
  const cap = await plugin.apiTaskRelateCapability();
  assert.equal(cap.present, true);
  assert.equal(helps, 0);
});

function resolveCheckoutBob() {
  if (process.env.BOB_BIN && fs.existsSync(process.env.BOB_BIN)) {
    return path.resolve(process.env.BOB_BIN);
  }
  if (process.env.BOB_CLI_DIR) {
    const candidate = path.join(process.env.BOB_CLI_DIR, "target", "debug", "bob");
    if (fs.existsSync(candidate)) return path.resolve(candidate);
  }
  return "";
}

function writeMovingVault(root, config) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "config.yml"), config);
  fs.writeFileSync(path.join(root, "source.md"), [
    "---", "type: [[area]]", "---", "", "## Tasks", "",
    "- [ ] #task Source one ^src1",
    "  - 🧱 **BLOCKS:** [[dependent#^dep]]",
    "",
  ].join("\n"));
  fs.writeFileSync(path.join(root, "target.md"), [
    "---", "type: [[area]]", "---", "", "## Tasks", "",
    "- [ ] #task Target ^tgt",
    "",
  ].join("\n"));
  fs.writeFileSync(path.join(root, "dependent.md"), [
    "---", "type: [[area]]", "---", "", "## Tasks", "",
    "- [?] #task Waiting [dependsOn:: source__src1] ^dep",
    "  - ⛓️ **DEPENDS ON:** [[source#^src1]]",
    "",
  ].join("\n"));
  fs.writeFileSync(path.join(root, "day.md"), "## Pomodoros\n- [ ] Unrelated placeholder\n");
  const settingsDir = path.join(root, ".obsidian", "plugins", "obsidian-tasks-plugin");
  fs.mkdirSync(settingsDir, { recursive: true });
  fs.writeFileSync(path.join(settingsDir, "data.json"), JSON.stringify({
    globalFilter: "#task",
    taskFormat: "dataview",
    statusSettings: {
      coreStatuses: [
        { symbol: " ", name: "Todo", nextStatusSymbol: "x", availableAsCommand: true, type: "TODO" },
        { symbol: "x", name: "Done", nextStatusSymbol: " ", availableAsCommand: true, type: "DONE" },
      ],
      customStatuses: [
        { symbol: "/", name: "In Progress", nextStatusSymbol: "x", availableAsCommand: true, type: "IN_PROGRESS" },
        { symbol: "*", name: "Next", nextStatusSymbol: "x", availableAsCommand: true, type: "ON_HOLD" },
        { symbol: "?", name: "Blocked", nextStatusSymbol: " ", availableAsCommand: true, type: "ON_HOLD" },
        { symbol: "-", name: "Canceled", nextStatusSymbol: " ", availableAsCommand: true, type: "CANCELLED" },
        { symbol: "~", name: "Reference", nextStatusSymbol: " ", availableAsCommand: false, type: "NON_TASK" },
      ],
    },
  }, null, 2));
}

function runCheckoutRelate(bob, vault, home, args) {
  return spawnSync(bob, args, {
    encoding: "utf8",
    env: {
      ...process.env,
      BOB_DIR: vault,
      BOB_CONFIG_FILE: path.join(vault, "config.yml"),
      BOB_DAY_FILE: path.join(vault, "day.md"),
      BOB_NOW: "2026-11-02 10:20:00",
      HOME: home,
      NO_COLOR: "1",
      BOB_VAULT_SYNC_LOCK_FILE: path.join(home, "bob_sync.lock"),
      BOB_VAULT_SYNC_STATE_FILE: path.join(home, "vault-sync.json"),
      XDG_STATE_HOME: path.join(home, "state"),
    },
  });
}

function collectOfferKeys(report) {
  const offered = [];
  for (const row of Array.isArray(report.relation_completes) ? report.relation_completes : []) {
    const summary = row && row.task_complete && typeof row.task_complete === "object"
      ? row.task_complete
      : {};
    for (const bucket of [summary.unblocked, summary.relation_successors, summary.keep_moving]) {
      for (const item of (Array.isArray(bucket) ? bucket : [])) {
        if (item && item.offer && item.offer.key) offered.push(item.offer.key);
      }
    }
  }
  return offered;
}

function writeRecoveredOfferVault(root) {
  writeMovingVault(root, "relations:\n  complete_labels:\n    - implemented by\n");
  fs.writeFileSync(path.join(root, "source.md"), [
    "---", "type: [[area]]", "---", "", "## Tasks", "",
    "- [ ] #task Source one [id:: src1] ^src1",
    "- [?] #task Waiting [dependsOn:: src1] [id:: dep] ^dep",
    "  - ⛓️ **DEPENDS ON:** [[source#^src1]]",
    "",
  ].join("\n"));
  fs.writeFileSync(
    path.join(root, "day.md"),
    "## Pomodoros\n- [ ] (**1000-1100**) — CAPTURE\n",
  );
  fs.rmSync(path.join(root, "dependent.md"), { force: true });
}

test("real checkout bob through the ledger decoder: cancel, complete, none, images, reconcile", (t) => {
  const bob = resolveCheckoutBob();
  if (!bob) {
    t.skip("Set BOB_BIN or BOB_CLI_DIR to a freshly built checkout bob");
    return;
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bob-relate-bridge-"));
  try {
    const home = path.join(root, "home");
    fs.mkdirSync(home, { recursive: true });
    const cancelVault = path.join(root, "cancel");
    writeMovingVault(cancelVault, "relations:\n  cancel_labels:\n    - {label: superseded by, dependents: move}\n");
    const planned = helpers.taskRelateArgs({
      dryRun: false,
      sources: [{ path: "source.md", blockId: "src1" }],
      target: { path: "target.md", blockId: "tgt" },
      label: "superseded by",
    });
    assert.equal(planned.ok, true);
    const cancelOut = runCheckoutRelate(bob, cancelVault, home, planned.args);
    assert.equal(cancelOut.status, 0, cancelOut.stderr || cancelOut.stdout);
    const cancelDecoded = helpers.taskRelateDecodeReport(cancelOut.stdout, cancelOut.stderr);
    assert.equal(cancelDecoded.ok, true, cancelOut.stdout);
    const cancelReport = cancelDecoded.report;
    assert.equal(Array.isArray(cancelReport.relation_cancels) && cancelReport.relation_cancels.length > 0, true);
    assert.equal(Array.isArray(cancelReport.planned_paths) && cancelReport.planned_paths.length > 0, true);
    assert.equal(Array.isArray(cancelReport.write_images) && cancelReport.write_images.length > 0, true);
    assert.equal(helpers.taskRelateWriteImagesValid(cancelReport.write_images, cancelReport.planned_paths), true);
    for (const applied of cancelReport.applied) {
      assert.equal(cancelReport.planned_paths.includes(applied), true, applied);
    }
    const again = runCheckoutRelate(bob, cancelVault, home, planned.args);
    assert.equal(again.status, 0, again.stderr || again.stdout);
    const againDecoded = helpers.taskRelateDecodeReport(again.stdout, again.stderr);
    assert.equal(againDecoded.ok, true);
    assert.deepEqual(againDecoded.report.applied, []);

    const completeVault = path.join(root, "complete");
    writeMovingVault(completeVault, "relations:\n  complete_labels:\n    - {label: implemented by, dependents: move}\n");
    const completePlanned = helpers.taskRelateArgs({
      dryRun: false,
      sources: [{ path: "source.md", blockId: "src1" }],
      target: { path: "target.md", blockId: "tgt" },
      label: "implemented by",
      picks: "none",
    });
    const completeOut = runCheckoutRelate(bob, completeVault, home, completePlanned.args);
    assert.equal(completeOut.status, 0, completeOut.stderr || completeOut.stdout);
    const completeDecoded = helpers.taskRelateDecodeReport(completeOut.stdout, completeOut.stderr);
    assert.equal(completeDecoded.ok, true, completeOut.stdout);
    const completeReport = completeDecoded.report;
    assert.equal(Array.isArray(completeReport.relation_completes) && completeReport.relation_completes.length > 0, true);
    const offered = collectOfferKeys(completeReport);
    const offerCount = Number(completeReport.pull_in && completeReport.pull_in.offer_count) || 0;
    assert.equal(offered.length, offerCount);
    assert.ok(completePlanned.args.includes("-p"));
    assert.ok(completePlanned.args.includes("none"));

    const noneVault = path.join(root, "offer-none");
    const pickVault = path.join(root, "offer-pick");
    writeRecoveredOfferVault(noneVault);
    writeRecoveredOfferVault(pickVault);
    const recoveredNone = helpers.taskRelateArgs({
      dryRun: false,
      sources: [{ path: "source.md", blockId: "src1" }],
      target: { path: "target.md", blockId: "tgt" },
      label: "implemented by",
      picks: "none",
    });
    const recoveredNoneOut = runCheckoutRelate(bob, noneVault, home, recoveredNone.args);
    assert.equal(recoveredNoneOut.status, 0, recoveredNoneOut.stderr || recoveredNoneOut.stdout);
    const recoveredNoneDecoded = helpers.taskRelateDecodeReport(
      recoveredNoneOut.stdout,
      recoveredNoneOut.stderr,
    );
    assert.equal(recoveredNoneDecoded.ok, true, recoveredNoneOut.stdout);
    const recoveredNoneReport = recoveredNoneDecoded.report;
    const recoveredOffers = collectOfferKeys(recoveredNoneReport);
    const recoveredCount = Number(
      recoveredNoneReport.pull_in && recoveredNoneReport.pull_in.offer_count,
    ) || 0;
    assert.ok(recoveredOffers.length > 0, recoveredNoneOut.stdout);
    assert.equal(recoveredOffers.length, recoveredCount);
    assert.equal(recoveredNoneReport.pull_in.choice, "none");
    assert.equal(Number(recoveredNoneReport.pull_in.picked_count) || 0, 0);

    const pickKey = recoveredOffers[0];
    const recoveredPick = helpers.taskRelateArgs({
      dryRun: false,
      sources: [{ path: "source.md", blockId: "src1" }],
      target: { path: "target.md", blockId: "tgt" },
      label: "implemented by",
      picks: [{ key: pickKey }],
    });
    const recoveredPickOut = runCheckoutRelate(bob, pickVault, home, recoveredPick.args);
    assert.equal(recoveredPickOut.status, 0, recoveredPickOut.stderr || recoveredPickOut.stdout);
    const recoveredPickDecoded = helpers.taskRelateDecodeReport(
      recoveredPickOut.stdout,
      recoveredPickOut.stderr,
    );
    assert.equal(recoveredPickDecoded.ok, true, recoveredPickOut.stdout);
    const recoveredPickReport = recoveredPickDecoded.report;
    const pickedOffers = collectOfferKeys(recoveredPickReport);
    assert.ok(pickedOffers.includes(pickKey), recoveredPickOut.stdout);
    assert.equal(recoveredPickReport.pull_in.choice, "subset");
    assert.equal(Number(recoveredPickReport.pull_in.picked_count) || 0, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
