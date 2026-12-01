const assert = require("node:assert/strict");
const test = require("node:test");
const {
  NavigationHotkeysPlugin,
  helpers,
  notices,
} = require("./navigation-hotkeys-harness.cjs");

const DAILY = "daily/2026-11-27.md";

function memoryIo(files, openPaths = [], failOn = new Set()) {
  const calls = { writeOpen: [], writeClosed: [] };
  return {
    calls,
    files,
    read: async (path) => (files.has(path) ? files.get(path) : null),
    isOpen: (path) => openPaths.includes(path),
    writeOpen: async (path, before, after) => {
      calls.writeOpen.push(path);
      if (failOn.has(path)) throw new Error("open write failed: " + path);
      files.set(path, after);
      return after;
    },
    writeClosed: async (path, before, after) => {
      calls.writeClosed.push(path);
      if (failOn.has(path)) throw new Error("closed write failed: " + path);
      if (files.get(path) !== before) throw new Error("preimage changed: " + path);
      files.set(path, after);
      return after;
    },
  };
}

function stubPlanTargetTaskUpdate(content, line) {
  const lines = String(content).split("\n");
  lines[line] = String(lines[line] || "").replace("- [ ]", "- [*]");
  return { content: lines.join("\n") };
}

function taskFacts(block, overrides = {}) {
  return {
    path: "jobs.md",
    route: "jobs.md",
    block,
    blockId: block,
    target: "jobs",
    displayText: overrides.displayText || block,
    status: "*",
    is_task: true,
    is_event: false,
    blocked: false,
    ...overrides,
  };
}

function batchPlugin(options = {}) {
  const sourcePath = options.sourcePath || "jobs.md";
  let content = String(options.content || "");
  const editor = {
    getValue: () => content,
    getLine: (line) => content.split(/\r\n|\r|\n/)[line] ?? null,
    getCursor: () => ({ line: options.cursorLine || 0, ch: 0 }),
  };
  const plugin = new NavigationHotkeysPlugin();
  plugin.getActiveMarkdownView = () => ({ editor, file: { path: sourcePath } });
  plugin.currentSnoozeDailyPath = () => options.dailyPath || DAILY;
  plugin.resolveLinkTargetFile = (target) => ({
    path: String(target || "").endsWith(".md") ? target : String(target || "jobs") + ".md",
  });
  plugin.readSnoozeTaskForIdentity = async (identity) => {
    const facts = options.tasks && options.tasks[identity.block];
    if (facts === false) return null;
    return taskFacts(identity.block, {
      path: identity.route,
      route: identity.route,
      ...(facts || {}),
    });
  };
  return { plugin, editor, setContent(next) { content = next; } };
}

test("a task-line batch resolves the cursor plus the next N #task rows", async () => {
  const content = "- [ ] #task One ^one\n- [*] #task Two ^two\n- [*] #task Three ^three\n";
  const { plugin, editor } = batchPlugin({ content });
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: "jobs.md",
    sourceContents: content,
    cursorLine: 0,
    additionalCount: 1,
    dailyPath: DAILY,
    tasks: [
      taskFacts("one", { line: 0, status: " " }),
      taskFacts("two", { line: 1 }),
      taskFacts("three", { line: 2 }),
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "batch");
  assert.equal(result.targets.length, 2);
  assert.deepEqual(result.targets.map((item) => item.identity.block), ["one", "two"]);
  assert.equal(result.skipped.length, 0);
});

test("a Task Link batch clamps at the end of its Pomodoro entry", async () => {
  const content = [
    "## Pomodoros",
    "",
    "- [ ] () — WRITE",
    "  - [[jobs#^one]]",
    "  - [[jobs#^two]]",
    "- [ ] () — BUILD",
    "  - [[jobs#^other]]",
    "",
  ].join("\n");
  const { plugin, editor } = batchPlugin({ sourcePath: DAILY, content, tasks: {
    one: { displayText: "One" },
    two: { displayText: "Two" },
    other: { displayText: "Other" },
  } });
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: DAILY,
    sourceContents: content,
    cursorLine: 3,
    additionalCount: 5,
    dailyPath: DAILY,
    identities: ({ blockId }) => ({ route: "jobs.md", block: blockId }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "batch");
  assert.deepEqual(result.targets.map((item) => item.identity.block), ["one", "two"]);
  assert.equal(result.departure, "WRITE");
});

test("a blocked Task Link skip keeps the linked task title", async () => {
  const content = [
    "## Pomodoros",
    "",
    "- [ ] () — WRITE",
    "  - [[jobs#^one]]",
    "  - [[jobs#^blocked]]",
    "  - [[jobs#^two]]",
    "",
  ].join("\n");
  const { plugin, editor } = batchPlugin({ sourcePath: DAILY, content, tasks: {
    one: { displayText: "Counted one" },
    blocked: { displayText: "Counted blocked", status: "?", blocked: true },
    two: { displayText: "Counted two" },
  } });
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: DAILY,
    sourceContents: content,
    cursorLine: 3,
    additionalCount: 2,
    dailyPath: DAILY,
    identities: ({ blockId }) => ({ route: "jobs.md", block: blockId }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "batch");
  assert.deepEqual(result.targets.map((item) => item.identity.block), ["one", "two"]);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].title, "Counted blocked");
  assert.equal(result.skipped[0].refusal, "blocked");
});

test("duplicate identities are handled once in document order", async () => {
  const content = [
    "## Pomodoros",
    "",
    "- [ ] () — WRITE",
    "  - [[jobs#^one]]",
    "  - [[jobs#^one]]",
    "  - [[jobs#^two]]",
    "",
  ].join("\n");
  const { plugin, editor } = batchPlugin({ sourcePath: DAILY, content, tasks: {
    one: { displayText: "One" },
    two: { displayText: "Two" },
  } });
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: DAILY,
    sourceContents: content,
    cursorLine: 3,
    additionalCount: 2,
    dailyPath: DAILY,
    identities: ({ blockId }) => ({ route: "jobs.md", block: blockId }),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.targets.map((item) => item.identity.block), ["one", "two"]);
});

test("a counted press on a Snoozed row refuses", async () => {
  const content = "## Pomodoros\n\n## Snoozed\n\n- **1530** [[jobs#^one]]\n";
  const { plugin, editor } = batchPlugin({ sourcePath: DAILY, content, tasks: { one: {} } });
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: DAILY,
    sourceContents: content,
    cursorLine: 4,
    additionalCount: 2,
    dailyPath: DAILY,
    identities: ({ blockId }) => ({ route: "jobs.md", block: blockId }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.refusal, "counted_snoozed");
  assert.match(result.message, /Counted snooze starts on a task or Task Link/);
});

test("ineligible targets are skipped and the rest still form a batch", async () => {
  const content = "- [ ] #task One ^one\n- [?] #task Blocked ^blocked\n- [*] #task Two ^two\n";
  const { plugin, editor } = batchPlugin({ content });
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: "jobs.md",
    sourceContents: content,
    cursorLine: 0,
    additionalCount: 2,
    dailyPath: DAILY,
    tasks: [
      taskFacts("one", { line: 0, status: " " }),
      taskFacts("blocked", { line: 1, status: "?", blocked: true, displayText: "Blocked" }),
      taskFacts("two", { line: 2 }),
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "batch");
  assert.deepEqual(result.targets.map((item) => item.identity.block), ["one", "two"]);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].refusal, "blocked");
  assert.match(result.skipped[0].reason, /Blocked/);
  assert.equal(result.skipped[0].title, "Blocked");
});

test("needs_naming in a batch is skipped and never opens the block-ID prompt", async () => {
  const content = "- [ ] #task One ^one\n- [ ] #task Unnamed\n- [*] #task Two ^two\n";
  const { plugin, editor } = batchPlugin({ content });
  let named = 0;
  plugin.app = { plugins: { plugins: { "block-id-prompt": { openSelectedBlockIdPrompt() { named += 1; } } } } };
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: "jobs.md",
    sourceContents: content,
    cursorLine: 0,
    additionalCount: 2,
    dailyPath: DAILY,
    tasks: [
      taskFacts("one", { line: 0, status: " " }),
      taskFacts("", { line: 1, status: " ", block: "", blockId: "", displayText: "Unnamed" }),
      taskFacts("two", { line: 2 }),
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "batch");
  assert.deepEqual(result.targets.map((item) => item.identity.block), ["one", "two"]);
  assert.ok(result.skipped.some((item) => item.refusal === "needs_naming"));
  assert.equal(named, 0);
});

test("a count that leaves one eligible target and no skips collapses to the single card", async () => {
  const content = "- [ ] #task Only ^only\nplain prose\n";
  const { plugin, editor } = batchPlugin({ content });
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: "jobs.md",
    sourceContents: content,
    cursorLine: 0,
    additionalCount: 3,
    dailyPath: DAILY,
    tasks: [taskFacts("only", { line: 0, status: " " })],
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "definition");
  assert.equal(result.identity.block, "only");
});

test("when every target is ineligible the first refusal is returned", async () => {
  const content = "- [?] #task Blocked ^blocked\n- [x] #task Done ^done\n";
  const { plugin, editor } = batchPlugin({ content });
  const result = await plugin.resolveSnoozeBatchAtCursor(editor, {
    sourcePath: "jobs.md",
    sourceContents: content,
    cursorLine: 0,
    additionalCount: 1,
    dailyPath: DAILY,
    tasks: [
      taskFacts("blocked", { line: 0, status: "?", blocked: true }),
      taskFacts("done", { line: 1, status: "x" }),
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.refusal, "blocked");
});

function resolutionFor(task) {
  return {
    ok: true,
    kind: "definition",
    task,
    identity: { route: task.route || task.path, block: task.block },
    sourcePath: task.path,
  };
}

function runOptions(io, overrides = {}) {
  const today = new NavigationHotkeysPlugin().getFreshnessDateText();
  return {
    when: "1530",
    dailyPath: DAILY,
    dayText: today,
    clock: { date: today, now: "13:00", zone: "UTC", freshDateText: today },
    planTargetTaskUpdate: stubPlanTargetTaskUpdate,
    io,
    ...overrides,
  };
}

test("batch commit writes three paths through one commitSnoozePlans call", async () => {
  const plugin = new NavigationHotkeysPlugin();
  const a = "projects/a.md";
  const b = "projects/b.md";
  const files = new Map([
    [DAILY, "## Pomodoros\n\n- [ ] () — WRITE\n"],
    [a, "- [ ] #task Alpha ^alpha\n"],
    [b, "- [ ] #task Beta ^beta\n"],
  ]);
  const io = memoryIo(files);
  let commits = 0;
  const original = plugin.commitSnoozePlans.bind(plugin);
  plugin.commitSnoozePlans = async function commitOnce(plans, open) {
    commits += 1;
    return original(plans, open);
  };
  const batch = {
    ok: true,
    kind: "batch",
    targets: [
      resolutionFor({
        path: a, route: a, block: "alpha", target: "projects/a", status: " ", is_task: true,
        is_event: false, blocked: false, contents: files.get(a), line: 1, link: "[[projects/a#^alpha]]",
      }),
      resolutionFor({
        path: b, route: b, block: "beta", target: "projects/b", status: " ", is_task: true,
        is_event: false, blocked: false, contents: files.get(b), line: 1, link: "[[projects/b#^beta]]",
      }),
    ],
    skipped: [],
  };
  const outcome = await plugin.runSnoozeBatchCommit(batch, runOptions(io, {
    taskContentsByPath: { [a]: files.get(a), [b]: files.get(b) },
  }));
  assert.equal(outcome.ok, true);
  assert.equal(commits, 1);
  assert.deepEqual([...outcome.wrote].sort(), [DAILY, a, b].sort());
  assert.match(files.get(DAILY), /\*\*1530\*\* \[\[projects\/a#\^alpha\]\]/);
  assert.match(files.get(DAILY), /\*\*1530\*\* \[\[projects\/b#\^beta\]\]/);
});

test("a stale preimage refuses the batch before any write", async () => {
  const plugin = new NavigationHotkeysPlugin();
  const files = new Map([[DAILY, "changed under us\n"], ["projects/a.md", "- [*] #task Alpha ^alpha\n"]]);
  const io = memoryIo(files);
  const batch = {
    ok: true,
    kind: "batch",
    targets: [resolutionFor({
      path: "projects/a.md", route: "projects/a.md", block: "alpha", target: "projects/a",
      status: "*", is_task: true, is_event: false, blocked: false,
      contents: "- [*] #task Alpha ^alpha\n", line: 1, link: "[[projects/a#^alpha]]",
    })],
    skipped: [],
  };
  const outcome = await plugin.runSnoozeBatchCommit(batch, runOptions(io, {
    dailyContents: "## Pomodoros\n\n- [ ] () — WRITE\n",
    taskContentsByPath: { "projects/a.md": "- [*] #task Alpha ^alpha\n" },
  }));
  assert.equal(outcome.ok, false);
  assert.equal(outcome.refusal, "stale");
  assert.equal(io.calls.writeClosed.length, 0);
  assert.equal(files.get(DAILY), "changed under us\n");
});

test("a failed later write rolls back earlier batch writes", async () => {
  const plugin = new NavigationHotkeysPlugin();
  const a = "projects/a.md";
  const files = new Map([
    [DAILY, "## Pomodoros\n\n- [ ] () — WRITE\n"],
    [a, "- [*] #task Alpha ^alpha\n"],
  ]);
  const io = memoryIo(files, [], new Set([DAILY]));
  const batch = {
    ok: true,
    kind: "batch",
    targets: [resolutionFor({
      path: a, route: a, block: "alpha", target: "projects/a", status: "*", is_task: true,
      is_event: false, blocked: false, contents: files.get(a), line: 1, link: "[[projects/a#^alpha]]",
    })],
    skipped: [],
  };
  const outcome = await plugin.runSnoozeBatchCommit(batch, runOptions(io, {
    taskContentsByPath: { [a]: files.get(a) },
  }));
  assert.equal(outcome.ok, false);
  assert.equal(files.get(a), "- [*] #task Alpha ^alpha\n");
  assert.equal(files.get(DAILY), "## Pomodoros\n\n- [ ] () — WRITE\n");
});

test("the in-flight lock refuses batch reentry", async () => {
  const plugin = new NavigationHotkeysPlugin();
  plugin.snoozeRuntimeInFlight = true;
  try {
    const outcome = await plugin.runSnoozeBatchCommit({
      ok: true, kind: "batch", targets: [resolutionFor({ path: "jobs.md", block: "one" })], skipped: [],
    }, runOptions(memoryIo(new Map())));
    assert.equal(outcome.ok, false);
    assert.equal(outcome.refusal, "busy");
  } finally {
    plugin.snoozeRuntimeInFlight = false;
  }
});

test("a successful batch advances the review walk at most once", async () => {
  const plugin = new NavigationHotkeysPlugin();
  const a = "projects/a.md";
  const files = new Map([
    [DAILY, "## Pomodoros\n\n- [ ] () — WRITE\n"],
    [a, "- [*] #task Alpha ^alpha\n"],
  ]);
  const io = memoryIo(files);
  let advances = 0;
  plugin.advanceReviewWalkAfterAnswer = async () => { advances += 1; };
  const batch = {
    ok: true,
    kind: "batch",
    targets: [resolutionFor({
      path: a, route: a, block: "alpha", target: "projects/a", status: "*", is_task: true,
      is_event: false, blocked: false, contents: files.get(a), line: 1, link: "[[projects/a#^alpha]]",
    }), resolutionFor({
      path: a, route: a, block: "alpha", target: "projects/a", status: "*", is_task: true,
      is_event: false, blocked: false, contents: files.get(a), line: 1, link: "[[projects/a#^alpha]]",
    })],
    skipped: [],
  };
  // Two identical identities would be unusual at commit; use two distinct tasks.
  batch.targets[1] = resolutionFor({
    path: a, route: a, block: "beta", target: "projects/a", status: "*", is_task: true,
    is_event: false, blocked: false, contents: "- [*] #task Alpha ^alpha\n- [*] #task Beta ^beta\n",
    line: 2, link: "[[projects/a#^beta]]",
  });
  files.set(a, "- [*] #task Alpha ^alpha\n- [*] #task Beta ^beta\n");
  batch.targets[0].task.contents = files.get(a);
  const outcome = await plugin.runSnoozeBatchCommit(batch, runOptions(io, {
    taskContentsByPath: { [a]: files.get(a) },
    advanceReview: { anchor: { id: "review" } },
  }));
  assert.equal(outcome.ok, true);
  assert.equal(advances, 1);
});

test("a planner failure names the target and writes nothing", async () => {
  const plugin = new NavigationHotkeysPlugin();
  const files = new Map([
    [DAILY, "## Pomodoros\n\n- [ ] () — WRITE\n"],
    ["projects/a.md", "- [*] #task Alpha ^alpha\n"],
  ]);
  const io = memoryIo(files);
  const batch = {
    ok: true,
    kind: "batch",
    targets: [resolutionFor({
      path: "projects/a.md", route: "projects/a.md", block: "missing", target: "projects/a",
      status: "*", is_task: true, is_event: false, blocked: false,
      contents: files.get("projects/a.md"), line: 1, link: "[[projects/a#^missing]]",
      displayText: "Alpha",
    })],
    skipped: [],
  };
  const outcome = await plugin.runSnoozeBatchCommit(batch, runOptions(io, {
    taskContentsByPath: { "projects/a.md": files.get("projects/a.md") },
  }));
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /no tasks were snoozed/);
  assert.equal(io.calls.writeClosed.length, 0);
  void notices;
});
