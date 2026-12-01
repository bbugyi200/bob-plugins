const assert = require("node:assert/strict");
const test = require("node:test");
const { helpers: navigation } = require("./navigation-hotkeys-harness.cjs");
const { helpers: blockIdPrompt } = require("./block-id-prompt-harness.cjs");

const planner = navigation.snoozeMutationPlanner;
const planBatch = navigation.snoozeMutationPlanBatch;
const findBlock = navigation.snoozeMutationFindUniqueBlockLine;
const date = "2026-11-25";
const nowInstant = new Date(`${date}T13:00:00Z`);
const stampLine = (line, day) => line.includes("#task") && !line.includes("[fresh::")
  ? line.replace(/([ \t]+\^[A-Za-z0-9-]+[ \t]*)$/, ` [fresh:: ${day}]$1`).replace(/#task(?=\s|$)/, "#task")
  : line;
const api = blockIdPrompt.createSnoozePlanningApi({});
const planTargetTaskUpdate = (content, line, options) => api.planTargetTaskUpdate(content, line, {
  ...options,
  now: nowInstant,
  freshDateText: date,
  stampLine,
});

const DAILY = "2026/20261125.md";

function taskRecord(overrides = {}) {
  return {
    path: "Projects/job.md",
    contents: "- [*] #task Email Dan ^email-dan\n",
    line: 1,
    route: "Projects/job.md",
    block: "email-dan",
    target: "Projects/job",
    status: "*",
    is_task: true,
    is_event: false,
    blocked: false,
    type_key: "write",
    type_name: "WRITE",
    link: "[[Projects/job#^email-dan]]",
    ...overrides,
  };
}

function sharedFields(overrides = {}) {
  return {
    when: "1530",
    dailyPath: DAILY,
    clock: { date, now: "13:00", zone: "UTC", nowInstant, freshDateText: date },
    nowInstant,
    freshDateText: date,
    stampLine,
    planTargetTaskUpdate,
    identities: [],
    ...overrides,
  };
}

function byPath(plans) {
  return [...plans].sort((left, right) => String(left.path).localeCompare(String(right.path)));
}

function sequentialPlans(day, targets, extra = {}) {
  const shared = sharedFields(extra);
  const originals = new Map([[shared.dailyPath, String(day)]]);
  const current = new Map(originals);
  for (const task of targets) {
    const path = task.path || task.route;
    if (path && !originals.has(path)) {
      originals.set(path, String(task.contents));
      current.set(path, String(task.contents));
    }
  }
  const operations = [];
  for (const task of targets) {
    const path = task.path || task.route || shared.dailyPath;
    const taskContents = current.get(path);
    const relocated = findBlock(taskContents, task.block || task.blockId);
    const planned = planner.plan({
      action: "add",
      ...shared,
      day: current.get(shared.dailyPath),
      task: {
        ...task,
        contents: taskContents,
        line: relocated == null ? task.line : relocated + 1,
      },
    });
    if (!planned || planned.ok !== true) {
      return { ok: false, plans: [], operations, refusal: planned && planned.refusal, failedTarget: task };
    }
    operations.push(planned.operation || null);
    for (const plan of planned.plans || []) {
      if (!plan || typeof plan.path !== "string") continue;
      if (!originals.has(plan.path)) originals.set(plan.path, plan.preimage);
      current.set(plan.path, plan.postimage);
    }
  }
  return {
    ok: true,
    plans: [...current].map(([path, postimage]) => ({ path, preimage: originals.get(path), postimage })),
    operations,
  };
}

function assertEqualPlans(batch, sequential) {
  assert.equal(batch.ok, true);
  assert.equal(sequential.ok, true);
  const left = byPath(batch.plans);
  const right = byPath(sequential.plans);
  assert.equal(left.length, right.length);
  for (let index = 0; index < left.length; index += 1) {
    assert.equal(left[index].path, right[index].path, left[index].path);
    assert.equal(left[index].preimage, right[index].preimage, left[index].path + " preimage");
    assert.equal(left[index].postimage, right[index].postimage, left[index].path + " postimage");
  }
}

test("unique block lookup ignores duplicate or missing ids", () => {
  assert.equal(findBlock("- [*] #task One ^one\n- [*] #task Two ^two\n", "two"), 1);
  assert.equal(findBlock("- [*] #task One ^dup\n- [*] #task Two ^dup\n", "dup"), null);
  assert.equal(findBlock("- [*] #task One ^one\n", "missing"), null);
  assert.equal(findBlock("not a checkbox ^one\n", "one"), null);
});

test("batch planner equals sequential single plans for two tasks in the same note", () => {
  const contents = "- [ ] #task One ^one\n- [ ] #task Two ^two\n";
  const targets = [
    taskRecord({
      contents, line: 1, block: "one", blockId: "one", target: "Projects/job",
      status: " ", link: "[[Projects/job#^one]]", displayText: "One",
    }),
    taskRecord({
      contents, line: 2, block: "two", blockId: "two", target: "Projects/job",
      status: " ", link: "[[Projects/job#^two]]", displayText: "Two",
    }),
  ];
  const day = "## Pomodoros\n\n- [ ] () — WRITE\n";
  const batch = planBatch({ ...sharedFields(), day, targets: targets.map((task) => ({ task })) });
  const sequential = sequentialPlans(day, targets);
  assertEqualPlans(batch, sequential);
  const job = batch.plans.find((plan) => plan.path === "Projects/job.md").postimage;
  assert.match(job, /\[\*\].*\^one/);
  assert.match(job, /\[\*\].*\^two/);
  assert.match(job, /\[fresh:: 2026-11-25\].*\^one/);
  assert.match(job, /\[fresh:: 2026-11-25\].*\^two/);
});

test("batch planner equals sequential single plans for tasks in different notes", () => {
  const first = taskRecord({
    path: "Projects/a.md", route: "Projects/a.md", contents: "- [*] #task Alpha ^alpha\n",
    block: "alpha", target: "Projects/a", link: "[[Projects/a#^alpha]]",
  });
  const second = taskRecord({
    path: "Projects/b.md", route: "Projects/b.md", contents: "- [*] #task Beta ^beta\n",
    block: "beta", target: "Projects/b", link: "[[Projects/b#^beta]]",
  });
  const day = "## Pomodoros\n\n- [ ] () — WRITE\n";
  const batch = planBatch({ ...sharedFields(), day, targets: [{ task: first }, { task: second }] });
  const sequential = sequentialPlans(day, [first, second]);
  assertEqualPlans(batch, sequential);
  assert.equal(batch.plans.length, 3);
});

test("batch planner relocates Ready daily-note tasks after Snoozed rows are inserted", () => {
  const day = [
    "## Pomodoros",
    "",
    "- [ ] () — WRITE",
    "\t- [[#^one]]",
    "\t- [[#^two]]",
    "",
    "## Tasks",
    "",
    "- [ ] #task One [type:: WRITE] ^one",
    "- [ ] #task Two [type:: WRITE] ^two",
    "",
  ].join("\n");
  const first = taskRecord({
    path: DAILY, route: DAILY, contents: day, line: 9, block: "one", target: "",
    status: " ", link: "[[#^one]]",
  });
  const second = taskRecord({
    path: DAILY, route: DAILY, contents: day, line: 10, block: "two", target: "",
    status: " ", link: "[[#^two]]",
  });
  const batch = planBatch({ ...sharedFields(), day, targets: [{ task: first }, { task: second }] });
  const sequential = sequentialPlans(day, [first, second]);
  assertEqualPlans(batch, sequential);
  assert.equal(batch.plans.length, 1);
  assert.match(batch.plans[0].postimage, /\[\*\].*\^one/);
  assert.match(batch.plans[0].postimage, /\[\*\].*\^two/);
  assert.equal(findBlock(day, "two"), 9);
  assert.notEqual(findBlock(batch.plans[0].postimage, "two"), 9);
});

test("a history-link target leaves the closed Pomodoro untouched", () => {
  const day = [
    "## Pomodoros",
    "",
    "- [x] () — WRITE",
    "\t- [[Projects/job#^email-dan]]",
    "- [ ] () — BUILD",
    "",
  ].join("\n");
  const task = taskRecord({ status: "*" });
  const batch = planBatch({ ...sharedFields(), day, targets: [{ task }] });
  assert.equal(batch.ok, true);
  const post = batch.plans.find((plan) => plan.path === DAILY).postimage;
  assert.match(post, /- \[x\] \(\) — WRITE\n\t- \[\[Projects\/job#\^email-dan\]\]/);
  assert.match(post, /- \*\*1530\*\* \[\[Projects\/job#\^email-dan\]\]/);
});

test("one failing target refuses the whole batch and names it", () => {
  const first = taskRecord({
    path: "Projects/a.md", route: "Projects/a.md", contents: "- [*] #task Alpha ^alpha\n",
    block: "alpha", target: "Projects/a", link: "[[Projects/a#^alpha]]",
  });
  const second = taskRecord({
    path: "Projects/b.md", route: "Projects/b.md", contents: "- [*] #task Beta ^beta\n",
    block: "missing", target: "Projects/b", link: "[[Projects/b#^missing]]",
  });
  const day = "## Pomodoros\n\n- [ ] () — WRITE\n";
  const batch = planBatch({ ...sharedFields(), day, targets: [{ task: first }, { task: second }] });
  assert.equal(batch.ok, false);
  assert.equal(batch.plans.length, 0);
  assert.equal(batch.refusal, "stale");
  assert.equal(batch.failedTarget.block, "missing");
});

test("CRLF notes retain their endings through a chained batch", () => {
  const contents = "- [ ] #task One ^one\r\n- [ ] #task Two ^two\r\n";
  const day = "## Pomodoros\r\n\r\n- [ ] () — WRITE\r\n";
  const targets = [
    taskRecord({ contents, line: 1, block: "one", status: " ", link: "[[Projects/job#^one]]" }),
    taskRecord({ contents, line: 2, block: "two", status: " ", link: "[[Projects/job#^two]]" }),
  ];
  const batch = planBatch({ ...sharedFields(), day, targets: targets.map((task) => ({ task })) });
  const sequential = sequentialPlans(day, targets);
  assertEqualPlans(batch, sequential);
  for (const plan of batch.plans) {
    assert.ok(plan.postimage.includes("\r\n"));
    assert.equal(plan.postimage.includes("\n") && !plan.postimage.includes("\r\n"), false);
  }
});
