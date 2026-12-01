// Task-relate ledger API (plan:202612/obsidian_moving_relations.md bridge):
// `api.taskRelate` capability/preview/apply over `bobSpawnJson`, desktop-only.
const assert = require("node:assert/strict");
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
