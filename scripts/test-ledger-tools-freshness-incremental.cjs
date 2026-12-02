"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");

const counters = { rowAdaptations: 0, freshnessEvaluations: 0 };
const ledgerPath = path.resolve(__dirname, "../plugins/bob-ledger-tools/main.js");
const originalJs = Module._extensions[".js"];
Module._extensions[".js"] = function instrumentLedgerMain(module, filename) {
  if (path.resolve(filename) !== ledgerPath) {
    return originalJs(module, filename);
  }
  let source = fs.readFileSync(filename, "utf8");
  const targets = [
    ["function freshnessRowFromTask(task, index, context) {", "rowAdaptations"],
    ["function freshnessEvaluate(row, todayText, config) {", "freshnessEvaluations"],
  ];
  for (const [signature, counter] of targets) {
    if (!source.includes(signature)) {
      throw new Error(`incremental freshness test could not find ${counter}`);
    }
    source = source.replace(
      signature,
      `${signature}\n  if (globalThis.__bobFreshnessIncrementalCounters) globalThis.__bobFreshnessIncrementalCounters.${counter} += 1;`,
    );
  }
  module._compile(source, filename);
};

const {
  LedgerToolsPlugin,
  helpers,
  freshnessCounts,
  freshnessQueue,
  makeFreshnessApp,
  makeFreshnessTask,
  withMissingConfig,
  D,
  CFG,
} = require("./ledger-tools-harness.cjs");
Module._extensions[".js"] = originalJs;

const { freshnessCollectLints, freshnessEvaluate, TODAY_RELOAD_EVENT } = helpers;
const NOW = new Date(2026, 9, 8);

function resetCounters() {
  counters.rowAdaptations = 0;
  counters.freshnessEvaluations = 0;
}

function countSnapshot() {
  return {
    rowAdaptations: counters.rowAdaptations,
    freshnessEvaluations: counters.freshnessEvaluations,
  };
}

function withCounters(run) {
  globalThis.__bobFreshnessIncrementalCounters = counters;
  resetCounters();
  try {
    return run();
  } finally {
    delete globalThis.__bobFreshnessIncrementalCounters;
  }
}

function publicSnapshot(plugin, now = NOW) {
  const memo = plugin.freshnessEnsureMemo(now);
  return {
    dateText: memo.dateText,
    queue: plugin.api.freshness.queue(),
    counts: plugin.api.freshness.counts(),
    lints: plugin.api.freshness.lints(),
    ranks: (memo.rows || []).map((row, index) => [
      plugin.freshnessMemoRankKey(memo.tasks[index]),
      memo.evaluatedByIndex[index] && memo.evaluatedByIndex[index].state,
      memo.evaluatedByIndex[index] && memo.evaluatedByIndex[index].tier,
      memo.evaluatedByIndex[index] && memo.evaluatedByIndex[index].bucket,
    ]),
  };
}

function forceFullRebuild(plugin, now = NOW) {
  plugin.freshnessMemo = null;
  if (typeof plugin.freshnessClearNoteCache === "function") {
    plugin.freshnessClearNoteCache();
  }
  plugin.freshnessNoteCacheGen = (plugin.freshnessNoteCacheGen || 0) + 1;
  return publicSnapshot(plugin, now);
}

function assertMatchesFullRebuild(plugin, now = NOW) {
  const incremental = publicSnapshot(plugin, now);
  const full = forceFullRebuild(plugin, now);
  assert.deepEqual(incremental, full);
  return incremental;
}

function loadPlugin(tasks, extras = {}) {
  const frontmatter = extras.frontmatter || {};
  const triggers = extras.triggers || [];
  const app = makeFreshnessApp({
    tasks: undefined,
    frontmatter,
    triggers,
  });
  app.plugins.plugins["obsidian-tasks-plugin"].getTasks = () => tasks;
  if (extras.vaultOn) {
    app.vault.on = extras.vaultOn;
  }
  const plugin = new LedgerToolsPlugin(app, {});
  plugin.freshnessTodayText = () => extras.todayText || D;
  if (typeof extras.today === "function") {
    plugin.isTodayTask = extras.today;
  }
  if (typeof extras.snoozed === "function") {
    plugin.isSnoozedTodayTask = extras.snoozed;
  }
  plugin.onload();
  return plugin;
}

function manyTasks(noteCount, perNote) {
  const tasks = [];
  for (let note = 0; note < noteCount; note += 1) {
    const notePath = `freshness/note-${String(note).padStart(4, "0")}.md`;
    for (let row = 0; row < perNote; row += 1) {
      const index = note * perNote + row;
      tasks.push(
        makeFreshnessTask({
          path: notePath,
          lineNumber: row,
          description: `Synthetic task ${index}`,
          originalMarkdown: `- [ ] #task Synthetic task ${index}`,
          blockLink: ` ^t${index}`,
          isBlocked: () => false,
        }),
      );
    }
  }
  return tasks;
}

test("queue, counts, and lints reuse a precomputed evaluation aligned with each row", () => {
  const rows = [
    {
      path: "a.md",
      line: 1,
      lineNumber: 0,
      statusSymbol: " ",
      isTodo: true,
      recurring: false,
      laneVisible: true,
      isDailyNote: false,
      isToday: false,
      scheduled: null,
      due: null,
      start: null,
      created: null,
      rawLine: "- [ ] #task New",
      tags: [],
      noteRefreshRaw: undefined,
    },
    {
      path: "b.md",
      line: 1,
      lineNumber: 0,
      statusSymbol: " ",
      isTodo: true,
      recurring: false,
      laneVisible: true,
      isDailyNote: false,
      isToday: false,
      scheduled: null,
      due: null,
      start: null,
      created: "2026-09-01",
      rawLine: "- [ ] #task Old [fresh:: 2026-09-01] [created:: 2026-09-01]",
      tags: [],
      noteRefreshRaw: undefined,
    },
  ];
  const evaluated = rows.map((row) => freshnessEvaluate(row, D, CFG));
  assert.deepEqual(
    freshnessQueue(rows, D, CFG, evaluated),
    freshnessQueue(rows, D, CFG),
  );
  assert.deepEqual(
    freshnessCounts(rows, D, CFG, evaluated),
    freshnessCounts(rows, D, CFG),
  );
  assert.deepEqual(
    freshnessCollectLints(rows, D, CFG, evaluated),
    freshnessCollectLints(rows, D, CFG),
  );
});

test("incremental snapshots match a forced full rebuild after local edits", () => {
  withMissingConfig(() => {
    const tasks = [
      makeFreshnessTask({
        path: "notes/a.md",
        lineNumber: 0,
        description: "Alpha",
        originalMarkdown: "- [ ] #task Alpha [fresh:: 2026-10-01]",
        blockLink: " ^alpha",
      }),
      makeFreshnessTask({
        path: "notes/b.md",
        lineNumber: 0,
        description: "Beta",
        originalMarkdown: "- [ ] #task Beta",
        blockLink: " ^beta",
      }),
    ];
    const plugin = loadPlugin(tasks);
    try {
      assertMatchesFullRebuild(plugin);

      tasks[0].description = "Alpha edited";
      tasks[0].originalMarkdown = "- [ ] #task Alpha edited [fresh:: 2026-10-01]";
      plugin.freshnessTasksGen += 1;
      assertMatchesFullRebuild(plugin);

      tasks[0] = makeFreshnessTask({
        path: "notes/a.md",
        lineNumber: 0,
        description: "Alpha edited",
        originalMarkdown: "- [ ] #task Alpha edited [fresh:: 2026-10-01]",
        blockLink: " ^alpha",
      });
      plugin.freshnessTasksGen += 1;
      const afterReplace = plugin.freshnessEnsureMemo(NOW);
      assert.equal(
        afterReplace.indexByTask.get(tasks[0]) !== undefined,
        true,
        "replaced task objects remap into the snapshot",
      );
      assertMatchesFullRebuild(plugin);
    } finally {
      plugin.onunload();
    }
  });
});

test("same-array mutations, insertion, reordering, deletion, and rename match a full rebuild", () => {
  withMissingConfig(() => {
    const tasks = [
      makeFreshnessTask({
        path: "notes/a.md",
        lineNumber: 0,
        originalMarkdown: "- [ ] #task A [fresh:: 2026-10-01]",
        blockLink: " ^a",
      }),
      makeFreshnessTask({
        path: "notes/b.md",
        lineNumber: 0,
        originalMarkdown: "- [ ] #task B",
        blockLink: " ^b",
      }),
    ];
    const plugin = loadPlugin(tasks);
    try {
      plugin.freshnessEnsureMemo(NOW);
      tasks[0].originalMarkdown = "- [ ] #task A mutated [fresh:: 2026-10-01]";
      plugin.freshnessTasksGen += 1;
      assertMatchesFullRebuild(plugin);

      tasks.push(
        makeFreshnessTask({
          path: "notes/c.md",
          lineNumber: 0,
          originalMarkdown: "- [ ] #task C",
          blockLink: " ^c",
        }),
      );
      plugin.freshnessTasksGen += 1;
      assertMatchesFullRebuild(plugin);

      const [first, second, third] = tasks.slice();
      tasks[0] = second;
      tasks[1] = third;
      tasks[2] = first;
      plugin.freshnessTasksGen += 1;
      assertMatchesFullRebuild(plugin);

      tasks.splice(1, 1);
      plugin.freshnessTasksGen += 1;
      assertMatchesFullRebuild(plugin);

      tasks[0].path = "notes/renamed.md";
      plugin.freshnessTasksGen += 1;
      assertMatchesFullRebuild(plugin);
    } finally {
      plugin.onunload();
    }
  });
});

test("duplicate ids, frontmatter, today, snoozed, config, midnight, and missing Tasks stay aligned", () => {
  withMissingConfig(() => {
    const tasks = [
      makeFreshnessTask({
        path: "notes/a.md",
        lineNumber: 0,
        originalMarkdown: "- [ ] #task Twin [fresh:: 2026-10-01]",
        blockLink: " ^dup",
      }),
      makeFreshnessTask({
        path: "notes/a.md",
        lineNumber: 1,
        originalMarkdown: "- [ ] #task Twin two [fresh:: 2026-10-01]",
        blockLink: " ^dup",
      }),
      makeFreshnessTask({
        path: "notes/c.md",
        lineNumber: 0,
        originalMarkdown: "- [ ] #task Recur [repeat:: every week] [due:: 2026-10-08]",
        recurrence: "every week",
        dueDate: "2026-10-08",
      }),
      makeFreshnessTask({
        path: "notes/d.md",
        lineNumber: 0,
        tags: ["#gtd", "#pre"],
        originalMarkdown: "- [ ] #task Stage #gtd #pre",
      }),
      makeFreshnessTask({
        path: "notes/e.md",
        lineNumber: 0,
        originalMarkdown:
          "- [ ] #task Recovered [fresh:: 2026-10-01] [unblocked:: 2026-10-05]",
      }),
      makeFreshnessTask({
        path: "notes/f.md",
        lineNumber: 0,
        originalMarkdown: "- [ ] #task Keep [fresh:: 2026-09-01] [keeps:: 3]",
      }),
    ];
    const frontmatter = {};
    const todayIds = new Set();
    const snoozedIds = new Set();
    const plugin = loadPlugin(tasks, {
      frontmatter,
      today: (task) => todayIds.has(task),
      snoozed: (task) => snoozedIds.has(task),
    });
    try {
      assertMatchesFullRebuild(plugin);
      assert.equal(
        plugin.freshnessEnsureMemo(NOW).evaluatedByKey.has("notes/a.md#dup"),
        false,
        "ambiguous keys stay out of the lookup map",
      );

      frontmatter["notes/a.md"] = 30;
      plugin.refreshFreshnessForChangedFile({ path: "notes/a.md" });
      assertMatchesFullRebuild(plugin);

      todayIds.add(tasks[1]);
      plugin.freshnessTasksGen += 1;
      assertMatchesFullRebuild(plugin);

      snoozedIds.add(tasks[5]);
      plugin.freshnessTasksGen += 1;
      assertMatchesFullRebuild(plugin);

      const originalSnapshot = plugin.freshnessConfigSnapshot.bind(plugin);
      plugin.freshnessConfigSnapshot = () => ({
        config: { ...CFG, interval: 21, intervalFromConfig: true },
        invalid: false,
      });
      plugin.freshnessMemo = null;
      assertMatchesFullRebuild(plugin);
      plugin.freshnessConfigSnapshot = originalSnapshot;
      plugin.freshnessMemo = null;
      assertMatchesFullRebuild(plugin);

      plugin.freshnessTodayText = () => "2026-10-09";
      plugin.freshnessMemo = null;
      assertMatchesFullRebuild(plugin, new Date(2026, 9, 9));

      const savedGet = plugin.app.plugins.plugins["obsidian-tasks-plugin"].getTasks;
      plugin.app.plugins.plugins["obsidian-tasks-plugin"].getTasks = () => undefined;
      plugin.freshnessMemo = null;
      const missing = plugin.freshnessEnsureMemo(NOW);
      assert.equal(missing.tasksAvailable, false);
      plugin.app.plugins.plugins["obsidian-tasks-plugin"].getTasks = savedGet;
    } finally {
      plugin.onunload();
    }
  });
});

test("a prerequisite edit invalidates the dependent note whose own text is unchanged", () => {
  withMissingConfig(() => {
    const prereq = makeFreshnessTask({
      path: "Prerequisite.md",
      lineNumber: 0,
      description: "Prerequisite",
      originalMarkdown: "- [ ] #task Prerequisite ^prerequisite",
      blockLink: " ^prerequisite",
      status: { type: "TODO", name: "Ready", symbol: " " },
    });
    const owner = makeFreshnessTask({
      path: "Owner.md",
      lineNumber: 0,
      description: "Owner",
      originalMarkdown:
        "- [?] #task Owner [dependsOn:: Prerequisite__prerequisite] ^owner\n  - ⛓️ **DEPENDS ON:** [[Prerequisite#^prerequisite]]",
      blockLink: " ^owner",
      status: { type: "TODO", name: "Ready", symbol: " " },
      dependsOn: ["Prerequisite__prerequisite"],
      isBlocked: (all) =>
        (Array.isArray(all) ? all : []).some(
          (task) =>
            task &&
            task.blockLink === " ^prerequisite" &&
            task.status &&
            task.status.type === "TODO",
        ),
    });
    const tasks = [owner, prereq];
    const plugin = loadPlugin(tasks);
    try {
      const first = plugin.freshnessEnsureMemo(NOW);
      assert.equal(first.rows[0].laneVisible, false);
      prereq.status = { type: "DONE", name: "Done", symbol: "x" };
      prereq.done = true;
      plugin.freshnessTasksGen += 1;
      const next = plugin.freshnessEnsureMemo(NOW);
      assert.equal(next.rows[0].laneVisible, true);
      assertMatchesFullRebuild(plugin);
    } finally {
      plugin.onunload();
    }
  });
});

test("a large many-note fixture reuses evaluations on a no-change generation bump", () => {
  withMissingConfig(() => {
    const tasks = manyTasks(20, 20);
    const plugin = loadPlugin(tasks);
    try {
      withCounters(() => {
        plugin.freshnessEnsureMemo(NOW);
        const first = countSnapshot();
        assert.equal(first.rowAdaptations, 400);
        assert.equal(first.freshnessEvaluations, 400);

        resetCounters();
        plugin.freshnessEnsureMemo(NOW);
        assert.deepEqual(countSnapshot(), {
          rowAdaptations: 0,
          freshnessEvaluations: 0,
        });

        resetCounters();
        plugin.freshnessTasksGen += 1;
        plugin.freshnessEnsureMemo(NOW);
        assert.deepEqual(
          countSnapshot(),
          { rowAdaptations: 0, freshnessEvaluations: 0 },
          "unchanged inputs skip adaptation and evaluation after a Tasks generation bump",
        );

        resetCounters();
        tasks[0].description = "Synthetic task 0 edited";
        tasks[0].originalMarkdown = "- [ ] #task Synthetic task 0 edited";
        plugin.freshnessTasksGen += 1;
        plugin.freshnessEnsureMemo(NOW);
        const local = countSnapshot();
        assert.equal(local.rowAdaptations, 20);
        assert.equal(local.freshnessEvaluations, 20);

        resetCounters();
        const queue = plugin.api.freshness.queue();
        const counts = plugin.api.freshness.counts();
        const lints = plugin.api.freshness.lints();
        assert.ok(Array.isArray(queue));
        assert.equal(typeof counts.due, "number");
        assert.ok(Array.isArray(lints));
        assert.deepEqual(countSnapshot(), {
          rowAdaptations: 0,
          freshnessEvaluations: 0,
        });
      });
      assertMatchesFullRebuild(plugin);
    } finally {
      plugin.onunload();
    }
  });
});

test("unload clears the note cache and vault rename invalidates both paths", () => {
  withMissingConfig(() => {
    const handlers = {};
    const tasks = [
      makeFreshnessTask({ path: "notes/old.md", blockLink: " ^old" }),
    ];
    const plugin = loadPlugin(tasks, {
      vaultOn: (event, handler) => {
        if (!handlers[event]) {
          handlers[event] = [];
        }
        handlers[event].push(handler);
        return {};
      },
    });
    try {
      plugin.freshnessEnsureMemo(NOW);
      assert.equal(plugin.freshnessNoteCache instanceof Map, true);
      assert.equal(plugin.freshnessNoteCache.has("notes/old.md"), true);
      assert.ok(Array.isArray(handlers.rename) && handlers.rename.length > 0);
      for (const handler of handlers.rename) {
        handler({ path: "notes/new.md" }, "notes/old.md");
      }
      assert.equal(plugin.freshnessNoteCache.has("notes/old.md"), false);
      plugin.onunload();
      assert.equal(plugin.freshnessNoteCache, null);
      assert.equal(plugin.freshnessIdentityFacts, null);
      assert.equal(plugin.freshnessMemo, null);
    } finally {
      try {
        plugin.onunload();
      } catch (error) {
        // already unloaded
      }
    }
  });
});

test("task-only edits still suppress the review reload event", () => {
  withMissingConfig(() => {
    const triggers = [];
    const tasks = [
      makeFreshnessTask({
        originalMarkdown: "- [ ] #task Stay [fresh:: 2026-10-01]",
      }),
    ];
    const plugin = loadPlugin(tasks, { triggers });
    try {
      plugin.freshnessEnsureMemo(NOW);
      tasks[0].description = "Stay edited";
      tasks[0].originalMarkdown = "- [ ] #task Stay edited [fresh:: 2026-10-01]";
      plugin.freshnessTasksGen += 1;
      plugin.freshnessEnsureMemo(NOW);
      assert.deepEqual(triggers, []);
      assert.equal(typeof TODAY_RELOAD_EVENT, "string");
    } finally {
      plugin.onunload();
    }
  });
});
