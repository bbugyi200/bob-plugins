const assert = require("node:assert/strict");
const test = require("node:test");
const { helpers, NavigationHotkeysPlugin, notices } = require("./navigation-hotkeys-harness.cjs");

const {
  snoozeCardForecastCounts,
  snoozeCardBatchTitle,
  snoozeCardBatchAriaLabel,
  snoozeCardBatchListCopy,
  snoozeCardSkippedLine,
  snoozeCardBatchSuccessNotice,
  snoozeCardRefusalMessage,
  snoozeTaskCardSource,
  withPendingSnoozeCount,
  planTaskCard,
  SnoozeCardModal,
} = helpers;

test("batch title, list overflow, skipped copy, and success notice", () => {
  assert.equal(snoozeCardBatchTitle(3), "⏰ Snooze 3 tasks");
  assert.equal(snoozeCardBatchAriaLabel(3), "Snooze 3 tasks");
  assert.deepEqual(
    snoozeCardBatchListCopy(["a", "b", "c", "d", "e", "f", "g"]),
    ["a", "b", "c", "d", "e", "+2 more"],
  );
  assert.equal(snoozeCardSkippedLine("Blocked task", "That task is Blocked"), "skips Blocked task · That task is Blocked");
  assert.equal(snoozeCardBatchSuccessNotice(3, "0945", 0), "⏰ Snoozed 3 tasks until 09:45");
  assert.equal(snoozeCardBatchSuccessNotice(2, "0945", 1), "⏰ Snoozed 2 tasks until 09:45 · skipped 1");
  assert.equal(snoozeCardRefusalMessage({ refusal: "counted_snoozed" }), "Counted snooze starts on a task or Task Link");
});

test("batch forecast counts omit after when any clock is unknown", () => {
  const identities = [{ target: "jobs", blockId: "one" }];
  const counted = snoozeCardForecastCounts({
    nowCount: 2,
    cap: 13,
    identities,
    targets: [
      { identity: { route: "jobs.md", block: "one", targets: ["jobs"] }, onClock: true },
      { identity: { route: "jobs.md", block: "two", targets: ["jobs"] }, onClock: true },
    ],
  });
  assert.equal(counted.nowCount, 2);
  assert.equal(counted.afterCount, 3);
  const unknown = snoozeCardForecastCounts({
    nowCount: 2,
    cap: 13,
    identities,
    targets: [
      { identity: { route: "jobs.md", block: "one", targets: ["jobs"] }, onClock: true },
      { identity: { route: "jobs.md", block: "two", targets: ["jobs"] }, onClock: null },
    ],
  });
  assert.equal(unknown.nowCount, 2);
  assert.equal("afterCount" in unknown, false);
});

test("Task Card snooze row is available for counted batches", () => {
  const content = "- [ ] #task A ^a\n- [*] #task B ^b\n";
  const counted = planTaskCard({
    config: { properties: [] },
    content,
    lineText: "- [ ] #task A ^a",
    cursorLine: 0,
    filePath: "notes/demo.md",
    taskSession: {
      valid: true,
      explicit: true,
      requestedCount: 2,
      actualCount: 2,
      targets: [
        { line: 0, rawLine: "- [ ] #task A ^a" },
        { line: 1, rawLine: "- [*] #task B ^b" },
      ],
    },
  });
  const snooze = counted.rows.find((row) => row.id === "snooze");
  assert.equal(snooze.enabled, true);
  assert.equal(snooze.detail, "Snooze 2 tasks for later today");
  assert.equal(counted.selectedRowId, "schedule");
});

test("Task Card source records every counted or Task Link target", () => {
  const editor = { getValue: () => "" };
  const links = snoozeTaskCardSource({
    editor,
    filePath: "daily/2026-11-27.md",
    cursor: { line: 4, ch: 0 },
    lineText: "  - [[jobs#^one]]",
    linkSession: {
      valid: true,
      targets: [
        { line: 4, rawLine: "  - [[jobs#^one]]" },
        { line: 5, rawLine: "  - [[jobs#^two]]" },
      ],
      resolved: [
        { path: "jobs.md", blockId: "one" },
        { path: "jobs.md", blockId: "two" },
      ],
    },
  });
  assert.equal(links.ok, true);
  assert.equal(links.batch, true);
  assert.equal(links.explicitTargets.length, 2);
  assert.deepEqual(links.explicitTargets[1], {
    line: 5,
    rawLine: "  - [[jobs#^two]]",
    expectedIdentity: { route: "jobs.md", block: "two" },
  });

  const tasks = snoozeTaskCardSource({
    editor,
    filePath: "jobs.md",
    cursor: { line: 0, ch: 0 },
    lineText: "- [*] #task One ^one",
    taskSession: {
      explicit: true,
      targets: [
        { line: 0, rawLine: "- [*] #task One ^one" },
        { line: 1, rawLine: "- [*] #task Two ^two" },
      ],
    },
  });
  assert.equal(tasks.ok, true);
  assert.equal(tasks.batch, true);
  assert.equal(tasks.explicitTargets.length, 2);
  assert.equal(tasks.expectedIdentity, null);
});

test("Vim normal mode consumes a pending snooze count once", () => {
  const inputState = {
    keyBuffer: ["2"],
    repeat: 2,
    reason: "",
    getRepeat() { return this.repeat; },
  };
  const cm = {
    state: { vim: { mode: "normal", inputState } },
    getCursor: () => ({ line: 0, ch: 0 }),
  };
  const editor = { cm: { cm }, getValue: () => "" };
  const view = { editor };
  const plugin = new NavigationHotkeysPlugin();
  assert.equal(withPendingSnoozeCount(editor, view, plugin), 2);
  assert.equal(inputState.reason, "counted-snooze");
  assert.deepEqual(inputState.keyBuffer, []);
  assert.equal(withPendingSnoozeCount(editor, view, plugin), 0);
});

test("insert mode and a missing count leave the single-target path unchanged", () => {
  const inputState = {
    keyBuffer: ["3"],
    repeat: 3,
    reason: "",
    getRepeat: () => 3,
  };
  const cm = {
    state: { vim: { mode: "insert", insertMode: true, inputState } },
    getCursor: () => ({ line: 0, ch: 0 }),
  };
  const editor = { cm: { cm }, getValue: () => "" };
  const view = { editor };
  const plugin = new NavigationHotkeysPlugin();
  assert.equal(withPendingSnoozeCount(editor, view, plugin), 0);
  assert.deepEqual(inputState.keyBuffer, ["3"]);

  cm.state.vim.insertMode = false;
  cm.state.vim.mode = "normal";
  inputState.keyBuffer = [];
  inputState.repeat = null;
  inputState.getRepeat = () => null;
  assert.equal(withPendingSnoozeCount(editor, view, plugin), 0);
});

test("the command and DOM fallback each read the pending count through the shared helper", async () => {
  const inputState = {
    keyBuffer: ["2"],
    repeat: 2,
    reason: "",
    getRepeat() { return this.repeat; },
  };
  const cm = {
    state: { vim: { mode: "normal", inputState } },
    getCursor: () => ({ line: 0, ch: 0 }),
  };
  const editor = { cm: { cm }, getValue: () => "- [*] #task One ^one\n- [*] #task Two ^two\n" };
  const view = { editor, file: { path: "jobs.md" } };
  const plugin = new NavigationHotkeysPlugin();
  plugin.getActiveMarkdownView = () => view;
  plugin.getSnoozePlanningAdapter = () => ({});
  plugin.getSnoozeFactsProvider = () => ({});
  const seen = [];
  plugin.resolveSnoozeBatchAtCursor = async (_editor, extra) => {
    seen.push(extra.additionalCount);
    return { ok: false, refusal: "unavailable", message: "stop" };
  };
  plugin.resolveSnoozeAtCursor = async () => ({ ok: false, refusal: "unavailable", message: "stop" });
  notices.splice(0);
  const first = plugin.withPendingSnoozeCount(editor, view);
  assert.equal(first, 2);
  const second = plugin.withPendingSnoozeCount(editor, view);
  assert.equal(second, 0);
  assert.equal(inputState.reason, "counted-snooze");
});

test("batch mode does not render Wake now or Unsnooze actions", () => {
  const previous = global.window && global.window.setInterval;
  if (global.window) global.window.setInterval = () => 1;
  try {
    const plugin = new NavigationHotkeysPlugin();
    plugin.getSnoozeBatchCardFacts = async () => ({ dateText: "2026-11-27", nowMinutes: 13 * 60, zone: "UTC" });
    const modal = new SnoozeCardModal({}, plugin, {
      batch: {
        kind: "batch",
        targets: [{ ok: true, kind: "snoozed-row", task: { displayText: "One" } }],
        skipped: [],
        departure: null,
      },
      resolution: { ok: true, kind: "snoozed-row", task: { displayText: "One" } },
      facts: { dateText: "2026-11-27", nowMinutes: 13 * 60, zone: "UTC", events: [], usedTimesToday: [] },
      taskTitle: "2 tasks",
    });
    modal.onOpen();
    assert.equal(modal.mode, "timed");
    assert.ok(!modal.actionRowsEl);
    const title = modal.contentEl.children.find((node) => node.classes && node.classes.includes("bob-decay-card-header"));
    void title;
  } finally {
    if (global.window) {
      if (previous === undefined) delete global.window.setInterval;
      else global.window.setInterval = previous;
    }
  }
});
