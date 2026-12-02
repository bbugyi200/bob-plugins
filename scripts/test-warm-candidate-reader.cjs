// Behavior contract for the warm candidate reader twins. The same suite
// runs against bob-navigation-hotkeys and task-status-cycler so the twins
// prove identical behavior on shared fixtures. Discovery stays separate
// from writes: the reader exposes no write path.
"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  fixtureRecognize,
  fixtureHintFor,
  fixtureNotes,
} = require("./warm-candidate-reader-vectors.cjs");
const {
  helpers: navHelpers,
} = require("./navigation-dependencies-stage-harness.cjs");
const { helpers: cyclerHelpers } = require("./task-status-cycler-harness.cjs");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeStub(overrides = {}) {
  const notes = fixtureNotes();
  const hintOptions = new Map();
  const buffers = new Map();
  const unreadable = new Set();
  const tracker = { inFlight: 0, peak: 0, reads: [] };
  let delayMs = 0;
  let aborted = false;
  let eligibleOverride = null;
  let vaultListAvailable = true;

  const stub = {
    notes,
    hintOptions,
    buffers,
    unreadable,
    tracker,
    setDelay: (ms) => {
      delayMs = ms;
    },
    setAborted: (value) => {
      aborted = Boolean(value);
    },
    setEligible: (paths) => {
      eligibleOverride = paths;
    },
    setVaultListAvailable: (value) => {
      vaultListAvailable = Boolean(value);
    },
    callbacks: {
      listEligiblePaths: () => {
        if (!vaultListAvailable) {
          return null;
        }
        if (eligibleOverride !== null) {
          return eligibleOverride;
        }
        return [...notes.keys()].filter((path) => /\.md$/i.test(path));
      },
      readMetadataHint: (path) =>
        fixtureHintFor(path, notes, hintOptions.get(path) || {}),
      recognizeContent: (text, path) => fixtureRecognize(text),
      collectOpenBuffers: () => new Map(buffers),
      readContent: async (path) => {
        tracker.inFlight += 1;
        tracker.peak = Math.max(tracker.peak, tracker.inFlight);
        try {
          tracker.reads.push(path);
          if (delayMs > 0) {
            await sleep(delayMs);
          }
          if (unreadable.has(path)) {
            throw new Error(`note could not be read: ${path}`);
          }
          const text = notes.get(path);
          if (typeof text !== "string") {
            throw new Error(`note disappeared before read: ${path}`);
          }
          return text;
        } finally {
          tracker.inFlight -= 1;
        }
      },
      shouldAbort: () => aborted,
      prioritize: (hint) =>
        hint && hint.hasListItems ? 1 : hint && hint.hasLinks ? 0.5 : 0,
    },
  };
  Object.assign(stub.callbacks, overrides.callbacks || {});
  return stub;
}

function findPathsWithBlockId(facts, blockId) {
  const out = [];
  for (const [path, fact] of facts) {
    if (fact && Array.isArray(fact.blockIds) && fact.blockIds.includes(blockId)) {
      out.push(path);
    }
  }
  return out.sort();
}

function defineSuite(label, helpers) {
  const { createWarmCandidateReader, WARM_CANDIDATE_PARALLEL_LIMIT } = helpers;
  assert.equal(typeof createWarmCandidateReader, "function");

  test(`${label}: first pass scans everything, repeat pass reads nothing`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    const first = await reader.ensureContentInventory();
    assert.equal(first.aborted, false);
    assert.equal(first.superseded, false);
    assert.equal(first.complete, true);
    assert.equal(first.readPaths.length, stub.notes.size);
    const second = await reader.ensureContentInventory();
    assert.equal(second.complete, true);
    assert.deepEqual(second.readPaths, []);
    assert.equal(second.reused, stub.notes.size);
  });

  test(`${label}: cold consumers can borrow bodies without caching prose`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    const cold = await reader.ensureContentInventory({ includeContents: true });
    assert.equal(cold.complete, true);
    assert.equal(cold.contents.size, stub.notes.size);
    for (const [path, text] of stub.notes) {
      assert.equal(cold.contents.get(path), text);
    }
    const warm = await reader.ensureContentInventory();
    assert.deepEqual(warm.readPaths, []);
    assert.equal(Object.hasOwn(warm, "contents"), false);
    assert.equal(reader.stats().verified, stub.notes.size);
  });

  test(`${label}: metadata hints prioritize but never filter`, async () => {
    const stub = makeStub();
    // Stale metadata claims Prerequisite has no tasks; the file does.
    stub.hintOptions.set("Prerequisite.md", { stale: true });
    // Missing metadata for LinkOnly.md must still read content.
    stub.hintOptions.set("LinkOnly.md", { missing: true });
    const reader = createWarmCandidateReader(stub.callbacks);
    const result = await reader.ensureContentInventory();
    assert.equal(result.complete, true);
    const prerequisite = result.facts.get("Prerequisite.md");
    assert.ok(
      prerequisite.tasks.length > 0,
      "stale metadata cannot hide a content task",
    );
    const linkOnly = result.facts.get("LinkOnly.md");
    assert.ok(linkOnly, "missing metadata still reads the note");
    assert.ok(
      linkOnly.links.length > 0,
      "link-only note keeps its inbound reference facts",
    );
    assert.ok(
      linkOnly.tasks.length === 0,
      "link-only note stays a verified negative for tasks",
    );
    assert.ok(
      result.readPaths.indexOf("Owner.md") <
        result.readPaths.indexOf("LinkOnly.md"),
      "task hints read before link hints",
    );
    assert.ok(
      result.readPaths.indexOf("LinkOnly.md") <
        result.readPaths.indexOf("notes/unrelated-0000.md"),
      "link hints read before hintless prose",
    );
  });

  test(`${label}: hidden duplicates share one identity across notes`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    const result = await reader.ensureContentInventory();
    const holders = [];
    for (const [path, fact] of result.facts) {
      if (fact.ids.includes("Prerequisite__prerequisite")) {
        holders.push(path);
      }
    }
    assert.deepEqual(holders.sort(), ["Prerequisite.md", "Shadow.md"]);
  });

  test(`${label}: unsaved buffers win without a disk read`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    stub.buffers.set(
      "notes/unrelated-0000.md",
      "- [ ] #task Unsaved ^unsaved\n",
    );
    const result = await reader.ensureContentInventory();
    assert.equal(result.complete, true);
    assert.ok(
      !result.readPaths.includes("notes/unrelated-0000.md"),
      "buffered note skips the disk read",
    );
    assert.deepEqual(
      result.facts.get("notes/unrelated-0000.md").blockIds,
      ["unsaved"],
    );
  });

  test(`${label}: unsaved deletions and explicit sources overlay in order`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    stub.buffers.set("Prerequisite.md", "Edited prose, task deleted.\n");
    const deleted = await reader.ensureContentInventory();
    assert.deepEqual(deleted.facts.get("Prerequisite.md").tasks, []);
    // Explicit source content wins over the open buffer.
    stub.buffers.set("Prerequisite.md", "Buffer text ^buffer\n");
    const explicit = await reader.ensureContentInventory({
      explicitSources: new Map([
        ["Prerequisite.md", "- [ ] #task Explicit ^explicit\n"],
      ]),
    });
    assert.deepEqual(
      explicit.facts.get("Prerequisite.md").blockIds,
      ["explicit"],
    );
    // Buffers are re-collected on every request without invalidation.
    stub.buffers.set("Prerequisite.md", "- [ ] #task Newer ^newer\n");
    const recollected = await reader.ensureContentInventory();
    assert.deepEqual(
      recollected.facts.get("Prerequisite.md").blockIds,
      ["newer"],
    );
  });

  test(`${label}: identity changes re-read only the invalidated note`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    await reader.ensureContentInventory();
    stub.tracker.reads.length = 0;
    stub.notes.set("Shadow.md", "- [ ] #task Shadow [id:: Other__other] ^shadow\n");
    reader.handleVaultModify({ path: "Shadow.md" });
    const result = await reader.ensureContentInventory();
    assert.deepEqual(result.readPaths, ["Shadow.md"]);
    const holders = [];
    for (const [path, fact] of result.facts) {
      if (fact.ids.includes("Prerequisite__prerequisite")) {
        holders.push(path);
      }
    }
    assert.deepEqual(holders, ["Prerequisite.md"]);
  });

  test(`${label}: closed and archived prerequisites stay resolvable`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    const result = await reader.ensureContentInventory();
    assert.ok(result.facts.has("done/Closed.md"), "done/ notes are eligible");
    assert.ok(result.facts.has("archive/Old.md"), "archived notes resolve");
    assert.deepEqual(findPathsWithBlockId(result.facts, "closed"), [
      "done/Closed.md",
    ]);
  });

  test(`${label}: deletion and rename invalidate both paths`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    await reader.ensureContentInventory();
    stub.notes.delete("Shadow.md");
    reader.handleVaultDelete({ path: "Shadow.md" });
    assert.equal(reader.getFact("Shadow.md"), undefined);
    stub.notes.set("Renamed.md", stub.notes.get("Prerequisite.md"));
    reader.handleVaultRename({ path: "Renamed.md" }, "Prerequisite.md");
    assert.equal(reader.getFact("Prerequisite.md"), undefined);
    assert.equal(reader.hasVerified("Renamed.md"), false);
    const result = await reader.ensureContentInventory();
    assert.ok(result.facts.has("Renamed.md"), "rename target re-reads");
    assert.ok(!result.facts.has("Shadow.md"), "deleted note evicts");
  });

  test(`${label}: invalidation mid-pass discards the stale publish`, async () => {
    const stub = makeStub();
    stub.setDelay(25);
    stub.setEligible(["A.md", "B.md", "C.md", "D.md"]);
    stub.notes.set("A.md", "- [ ] #task A ^a\n");
    stub.notes.set("B.md", "- [ ] #task B ^b\n");
    stub.notes.set("C.md", "- [ ] #task C ^c\n");
    stub.notes.set("D.md", "- [ ] #task D ^d\n");
    const reader = createWarmCandidateReader({
      ...stub.callbacks,
      concurrency: undefined,
    });
    const pending = reader.ensureContentInventory({ concurrency: 2 });
    await sleep(10);
    stub.notes.set("C.md", "- [ ] #task C changed ^c\n");
    reader.handleVaultModify({ path: "C.md" });
    const result = await pending;
    assert.equal(result.aborted, false);
    assert.equal(result.superseded, true);
    assert.equal(
      reader.hasVerified("A.md"),
      false,
      "a superseded pass publishes nothing",
    );
    const retry = await reader.ensureContentInventory({ concurrency: 2 });
    assert.equal(retry.superseded, false);
    assert.equal(retry.complete, true);
    assert.deepEqual(retry.facts.get("C.md").tasks.map((task) => task.line), [
      "- [ ] #task C changed ^c",
    ]);
  });

  test(`${label}: unload clears state and the next pass rescans`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    await reader.ensureContentInventory();
    assert.ok(reader.verifiedPaths().length > 0);
    reader.unload();
    assert.deepEqual(reader.verifiedPaths(), []);
    assert.equal(reader.getFact("Owner.md"), undefined);
    const result = await reader.ensureContentInventory();
    assert.equal(result.readPaths.length, stub.notes.size);
    assert.equal(result.complete, true);
  });

  test(`${label}: ordering is deterministic across readers`, async () => {
    const stubOne = makeStub();
    const stubTwo = makeStub();
    const first = await createWarmCandidateReader(
      stubOne.callbacks,
    ).ensureContentInventory();
    const second = await createWarmCandidateReader(
      stubTwo.callbacks,
    ).ensureContentInventory();
    assert.deepEqual(second.readPaths, first.readPaths);
    assert.deepEqual([...second.facts.keys()], [...first.facts.keys()]);
    assert.deepEqual([...first.facts.keys()], [...first.facts.keys()].sort());
  });

  test(`${label}: closed reads stay bounded and parallel`, async () => {
    const stub = makeStub();
    for (let index = 0; index < 20; index += 1) {
      const name = `notes/scale-${String(index).padStart(2, "0")}.md`;
      stub.notes.set(name, `- [ ] #task Scale ${index} ^scale-${index}\n`);
    }
    stub.setDelay(12);
    const reader = createWarmCandidateReader(stub.callbacks);
    const result = await reader.ensureContentInventory();
    assert.equal(result.complete, true);
    assert.ok(
      stub.tracker.peak <= WARM_CANDIDATE_PARALLEL_LIMIT,
      `peak ${stub.tracker.peak} stays within the bound`,
    );
    assert.ok(stub.tracker.peak > 1, "closed reads actually parallelize");
  });

  test(`${label}: cancellation publishes nothing`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    stub.setAborted(true);
    const refused = await reader.ensureContentInventory();
    assert.equal(refused.aborted, true);
    assert.equal(reader.verifiedPaths().length, 0);
    stub.setAborted(false);
    stub.setDelay(10);
    let calls = 0;
    const aborting = createWarmCandidateReader({
      ...stub.callbacks,
      readContent: async (path) => {
        calls += 1;
        if (calls === 2) {
          stub.setAborted(true);
        }
        return stub.callbacks.readContent(path);
      },
    });
    const result = await aborting.ensureContentInventory({ concurrency: 1 });
    assert.equal(result.aborted, true);
    assert.equal(aborting.verifiedPaths().length, 0);
  });

  test(`${label}: failed reads report without masquerading as complete`, async () => {
    const stub = makeStub();
    stub.unreadable.add("Shadow.md");
    const reader = createWarmCandidateReader(stub.callbacks);
    const result = await reader.ensureContentInventory();
    assert.equal(result.complete, false);
    assert.deepEqual(
      result.failures.map((failure) => failure.path),
      ["Shadow.md"],
    );
    assert.equal(result.facts.has("Shadow.md"), false);
    assert.ok(result.facts.has("Prerequisite.md"), "readable notes still verify");
  });

  test(`${label}: verified inventory matches the standalone full scan`, async () => {
    const stub = makeStub();
    stub.buffers.set("notes/unrelated-0001.md", "- [ ] #task Buffer ^buf\n");
    const reader = createWarmCandidateReader(stub.callbacks);
    const result = await reader.ensureContentInventory({
      explicitSources: new Map([
        ["Owner.md", "- [ ] #task Owner edited ^owner\n"],
      ]),
    });
    const expected = new Map();
    const explicitText = "- [ ] #task Owner edited ^owner\n";
    for (const path of stub.callbacks.listEligiblePaths()) {
      const overlay = new Map(stub.buffers).get(path);
      const text =
        path === "Owner.md"
          ? explicitText
          : overlay !== undefined
            ? overlay
            : stub.notes.get(path);
      expected.set(path, fixtureRecognize(text));
    }
    assert.deepEqual(
      [...result.facts].sort(([left], [right]) => (left < right ? -1 : 1)),
      [...expected].sort(([left], [right]) => (left < right ? -1 : 1)),
    );
  });

  test(`${label}: requested-id miss forces the full eligible fallback`, async () => {
    const stub = makeStub();
    const narrow = createWarmCandidateReader({
      ...stub.callbacks,
      listEligiblePaths: () => ["notes/unrelated-0000.md"],
    });
    const partial = await narrow.ensureContentInventory();
    assert.deepEqual(findPathsWithBlockId(partial.facts, "prerequisite"), []);
    const full = createWarmCandidateReader(stub.callbacks);
    const result = await full.ensureContentInventory();
    assert.deepEqual(findPathsWithBlockId(result.facts, "prerequisite"), [
      "Prerequisite.md",
    ]);
  });

  test(`${label}: eviction makes an entry unknown again`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    await reader.ensureContentInventory();
    assert.ok(reader.hasVerified("Shadow.md"));
    stub.setEligible(
      stub.callbacks.listEligiblePaths().filter((path) => path !== "Shadow.md"),
    );
    const narrowed = await reader.ensureContentInventory();
    assert.ok(!narrowed.facts.has("Shadow.md"), "evicted notes leave");
    assert.equal(reader.getFact("Shadow.md"), undefined);
    stub.setEligible(null);
    const restored = await reader.ensureContentInventory();
    assert.ok(
      restored.readPaths.includes("Shadow.md"),
      "restored notes re-read",
    );
  });

  test(`${label}: attach tolerates missing event APIs and observes real ones`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    assert.equal(reader.attach({}), 0);
    assert.equal(reader.attach({ vault: {}, metadataCache: {} }), 0);
    const handlers = new Map();
    const app = {
      vault: {
        on: (event, handler) => {
          handlers.set(`vault:${event}`, handler);
          return true;
        },
      },
      metadataCache: {
        on: (event, handler) => {
          handlers.set(`meta:${event}`, handler);
          return true;
        },
      },
    };
    assert.ok(reader.attach(app) >= 2);
    await reader.ensureContentInventory();
    stub.tracker.reads.length = 0;
    handlers.get("vault:modify")({ path: "Owner.md" });
    const afterModify = await reader.ensureContentInventory();
    assert.ok(afterModify.readPaths.includes("Owner.md"));
    stub.tracker.reads.length = 0;
    handlers.get("meta:changed")({ path: "Owner.md" });
    const afterMeta = await reader.ensureContentInventory();
    assert.ok(afterMeta.readPaths.includes("Owner.md"));
    reader.detach();
  });

  test(`${label}: unavailable vault list and settings changes stay conservative`, async () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    stub.setVaultListAvailable(false);
    const unavailable = await reader.ensureContentInventory();
    assert.equal(unavailable.unavailable, true);
    assert.equal(unavailable.complete, false);
    stub.setVaultListAvailable(true);
    await reader.ensureContentInventory();
    stub.tracker.reads.length = 0;
    reader.handleSettingsChanged();
    const afterSettings = await reader.ensureContentInventory();
    assert.ok(
      afterSettings.readPaths.length > 0,
      "settings changes invalidate cached facts",
    );
    assert.equal(afterSettings.complete, true);
  });

  test(`${label}: the reader exposes no write path`, () => {
    const stub = makeStub();
    const reader = createWarmCandidateReader(stub.callbacks);
    // Allowlist: invalidation handlers and attach/detach observe vault
    // events but never write; nothing here may prepare or apply an edit.
    assert.deepEqual(
      Object.keys(reader).sort(),
      [
        "attach",
        "detach",
        "ensureContentInventory",
        "generation",
        "getFact",
        "handleMetadataChanged",
        "handleSettingsChanged",
        "handleVaultCreate",
        "handleVaultDelete",
        "handleVaultModify",
        "handleVaultRename",
        "hasVerified",
        "hintFor",
        "invalidateAll",
        "invalidatePath",
        "stats",
        "unload",
        "verifiedPaths",
      ].sort(),
    );
  });
}

defineSuite("nav", navHelpers);
defineSuite("cycler", cyclerHelpers);
