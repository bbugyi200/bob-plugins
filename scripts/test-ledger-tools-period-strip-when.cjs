const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { LedgerToolsPlugin, makeFreshnessApp } = require("./ledger-tools-harness.cjs");

const helpers = LedgerToolsPlugin.helpers;
const fixtureDir = path.join(__dirname, "../plugins/bob-ledger-tools/scripts/fixtures/stats");
const baseWeek = JSON.parse(fs.readFileSync(path.join(fixtureDir, "period-strip-closed-week.json"), "utf8"));
const producerWhenReports = Object.fromEntries(["week", "quarter", "year", "all"].map((kind) => [
  kind,
  JSON.parse(fs.readFileSync(path.join(fixtureDir, `period-strip-when-${kind}.json`), "utf8")),
]));

class FakeNode {
  constructor(tag, doc) { this.tagName = tag; this.ownerDocument = doc; this.parentNode = null; this.children = []; this.attrs = new Map(); this.listeners = new Map(); this.style = {}; this._text = ""; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return [this._text, ...this.children.map((child) => child.textContent)].filter(Boolean).join(""); }
  setAttribute(key, value) { this.attrs.set(key, String(value)); }
  getAttribute(key) { return this.attrs.has(key) ? this.attrs.get(key) : null; }
  removeAttribute(key) { this.attrs.delete(key); }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  dispatch(type, init = {}) {
    const event = { type, target: this, preventDefault() {}, stopPropagation() {}, ...init };
    for (let node = this; node; node = node.parentNode) for (const fn of node.listeners.get(type) || []) fn(event);
    return event;
  }
  focus() { this.ownerDocument.activeElement = this; this.dispatch("focus"); }
}

function fakeDocument() {
  const doc = { activeElement: null };
  doc.createElement = (tag) => new FakeNode(tag, doc);
  doc.createElementNS = (_ns, tag) => new FakeNode(tag, doc);
  return doc;
}

function findAll(node, predicate, rows = []) {
  if (!node) return rows;
  if (predicate(node)) rows.push(node);
  for (const child of node.children || []) findAll(child, predicate, rows);
  return rows;
}

function byClass(node, name) { return findAll(node, (child) => (child.getAttribute("class") || "").split(/\s+/).includes(name)); }
function byAttr(node, name, value) { return findAll(node, (child) => child.getAttribute(name) === value); }

function daySpan(date, options = {}) {
  const isLive = options.live === true;
  const quality = options.quality || "ok";
  const notes = options.notes === true
    ? [{ at: "09:30", text: "coffee", start: "09:30", end: "10:00", minutes: 30, line: 12 }]
    : undefined;
  return {
    version: 1,
    date,
    as_of: isLive ? date + "T17:10:00-05:00" : undefined,
    state: isLive ? "open_gap" : "closed",
    quality,
    span: { start: "08:00", end: isLive ? "17:10" : "11:00", minutes: isLive ? 550 : 180 },
    tracked: { minutes: isLive ? 240 : 120, worked: isLive ? 180 : 90, off_clock: isLive ? 60 : 30, overlap: 0 },
    gaps: { minutes: isLive ? 310 : 60, count: 2, numbered: 2 },
    coverage_bp: isLive ? 4364 : 6667,
    live: isLive ? { kind: "open_gap", since: "17:10", minutes: 35, fill: "x=~1710" } : undefined,
    ...(options.notes ? {
      gap_notes: {
        noted: 1,
        noteworthy: 2,
        noted_minutes: 30,
        display: { summary: "◦ 1 of 2 noted · 30m" },
      },
    } : {}),
    segments: [
      { kind: "session", start: "08:00", end: "09:30", minutes: 90, clock: "worked", name: "BUILD", root: "bob.md", type: "BUILD", hue: "blue", line: 4 },
      { kind: "gap", start: "09:30", end: "10:00", minutes: 30, rank: 1, labelled: true, fill: "x=~0930", ...(notes ? { notes } : {}) },
      { kind: "session", start: "10:00", end: isLive ? "11:00" : "11:00", minutes: 90, clock: "off-clock", name: "LUNCH", root: "life.md", type: "LIFE", hue: "green", line: 6 },
    ],
    display: { span: isLive ? "9h 10m" : "3h 00m", tracked: isLive ? "4h 00m" : "2h 00m", gaps: isLive ? "5h 10m" : "1h 00m", coverage: isLive ? "44%" : "67%", open: isLive ? "35m" : "", open_hint: "", summary: "Day span 08:00 to 17:10, sessions and gaps from the ledger." },
    warnings: quality === "partial" ? [{ code: "malformed_row", line: 8, message: "Malformed row" }] : [],
  };
}

function weekWhen() {
  const dates = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
  return {
    kind: "weave",
    axis: { start: 480, end: 840 },
    rows: dates.map((date, index) => {
      const state = index < 2 ? "closed" : index === 2 ? "open_gap" : index === 3 ? "future" : "none";
      const span = index < 2
        ? daySpan(date, { quality: index === 0 ? "partial" : "ok", notes: index === 0 })
        : index === 2 ? daySpan(date, { live: true }) : null;
      return {
        date,
        label: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][index],
        path: "2026/" + date.replace(/-/g, "") + ".md",
        state,
        quality: span ? span.quality : "ok",
        ...(index === 3 ? {} : { day_span: span }),
        segments: span ? span.segments : [],
        display: span ? span.display : { coverage: "–", gaps: "–" },
      };
    }),
  };
}

function makeReport(when = weekWhen(), kind = "week") {
  const report = structuredClone(baseWeek);
  report.period = { ...report.period, id: kind === "week" ? "2026-W49" : kind === "quarter" ? "2026-Q4" : kind === "year" ? "2026" : "all", kind, state: "current" };
  report.today = "2026-12-02";
  report.homes = { ...(report.homes || {}), "bob.md": { label: "bob", hue: "blue" }, "life.md": { label: "life", hue: "green" } };
  report.charts = { version: 1, roots: { series: [{ key: "bob.md", kind: "root", label: "bob", minutes: 180 }] }, types: { series: [{ key: "build", kind: "type", label: "BUILD", minutes: 180 }] }, when };
  report.facts = report.facts.filter((fact) => fact.metric !== "gaps");
  report.facts.push({ metric: "gaps", label: "Gaps", unit: "minutes", value: 120, display: "2h 00m", quality: "ok", so_far: false, typical: null, coverage: { value_bp: 7143, display: "71% tracked" } });
  return report;
}

function spanWhen() {
  return {
    kind: "spans",
    columns: [
      { id: "2026-W40", kind: "week", label: "W40", path: "2026/2026-W40.md", start: "2026-09-28", end: "2026-10-04", state: "closed", quality: "ok", so_far: false, tracked: 500, gaps: 500, span: 1000, coverage_bp: 5000, display: { tracked: "8h 20m", gaps: "8h 20m", span: "16h 40m", coverage: "50%" } },
      { id: "2026-W41", kind: "week", label: "W41", path: "2026/2026-W41.md", start: "2026-10-05", end: "2026-10-11", state: "current", quality: "partial", so_far: true, tracked: 1000, gaps: 1000, span: 2000, coverage_bp: 5000, group: "Q4", display: { tracked: "16h 40m", gaps: "16h 40m", span: "33h 20m", coverage: "50%" } },
      { id: "2026-W42", kind: "week", label: "W42", path: "2026/2026-W42.md", start: "2026-10-12", end: "2026-10-18", state: "closed", quality: "missing", so_far: false, tracked: null, gaps: null, span: null, coverage_bp: null, display: { tracked: "–", gaps: "–", span: "–", coverage: "–" } },
      { id: "2026-W43", kind: "week", label: "W43", path: "2026/2026-W43.md", start: "2026-10-19", end: "2026-10-25", state: "future", quality: "ok", so_far: false, tracked: null, gaps: null, span: null, coverage_bp: null, display: { tracked: "–", gaps: "–", span: "–", coverage: "–" } },
    ],
  };
}

function paint(model, handlers = {}) {
  const doc = fakeDocument();
  const host = new FakeNode("div", doc);
  helpers.paintPeriodStrip(host, model, handlers);
  return { host, doc };
}

test("producer period fixtures carry the shipped weave and clipped span contracts", () => {
  const week = producerWhenReports.week;
  assert.equal(week.charts.when.kind, "weave");
  assert.equal(week.charts.when.rows.length, 7);
  assert.equal(week.charts.when.axis.start % 60, 0);
  assert.equal(week.charts.when.axis.end % 60, 0);
  assert.ok(week.charts.when.rows.some((row) => row.day_span && row.day_span.segments.length));
  const weekModel = helpers.periodStripModel(week, week.period.id, {
    periodView: "when", localToday: week.today, liveMinute: "17:45",
  });
  assert.equal(weekModel.charts.view, "when");
  assert.equal(weekModel.facts.find((fact) => fact.id === "gaps").coverage.display, "60% tracked");

  for (const [kind, expectedColumns] of [["quarter", 14], ["year", 53], ["all", 1]]) {
    const report = producerWhenReports[kind];
    assert.equal(report.charts.when.kind, "spans");
    assert.equal(report.charts.when.columns.length, expectedColumns);
    for (const column of report.charts.when.columns) {
      if (column.span === null) continue;
      assert.equal(column.tracked + column.gaps, column.span, `${kind} ${column.id}`);
    }
    const model = helpers.periodStripModel(report, report.period.id, { periodView: "when", localToday: report.today });
    assert.equal(model.charts.view, "when", kind);
    assert.equal(model.charts.when.columns.length, expectedColumns);
  }
});

test("Gaps keeps the supplied pooled coverage hint, null stays a dash, hidden facts omit both", () => {
  const report = makeReport();
  const model = helpers.periodStripModel(report, "2026-W49", { localToday: "2026-12-02", liveMinute: "17:45" });
  const fact = model.facts.find((entry) => entry.id === "gaps");
  assert.equal(fact.coverage.display, "71% tracked");
  const doc = fakeDocument();
  const opened = [];
  const rendered = helpers.periodStripRenderFact(doc, fact, model, { openStats: (value) => opened.push(value) });
  const hint = byClass(rendered, "bob-period-strip-coverage-hint")[0];
  assert.equal(hint.textContent, "71% tracked");
  hint.dispatch("click");
  assert.equal(opened[0].metric, "coverage");
  assert.equal(opened[0].period, undefined);

  report.facts = report.facts.map((entry) => entry.metric === "gaps" ? { ...entry, coverage: { value_bp: null, display: "–" } } : entry);
  const nullFact = helpers.periodStripModel(report, "2026-W49").facts.find((entry) => entry.id === "gaps");
  assert.equal(nullFact.coverage.display, "–");
  assert.notEqual(nullFact.coverage.display, "0%");
  report.facts = report.facts.filter((entry) => entry.metric !== "gaps");
  assert.equal(helpers.periodStripModel(report, "2026-W49").facts.some((entry) => entry.id === "gaps"), false);
  report.facts.push({ metric: "gaps", label: "Gaps", display: "2h 00m", value: 120 });
  const oldBobFact = helpers.periodStripModel(report, "2026-W49").facts.find((entry) => entry.id === "gaps");
  assert.equal(oldBobFact.coverage, null);
});

test("When joins all seven producer days on one shared axis and keeps all rows actionable", () => {
  const report = makeReport();
  const model = helpers.periodStripModel(report, "2026-W49", { periodView: "when", localToday: "2026-12-02", liveMinute: "17:45" });
  assert.equal(model.charts.view, "when");
  assert.deepEqual(model.charts.views, ["both", "roots", "types", "when"]);
  assert.equal(model.charts.when.rows.length, 7);
  assert.deepEqual(model.charts.when.axis, { start: 480, end: 1080 });
  assert.equal(model.charts.when.rows[3].ribbon.present, false);
  assert.equal(model.charts.when.rows[3].coverageDisplay, "–");

  const opened = [];
  const stats = [];
  const { host } = paint(model, { openColumn: (row) => opened.push(row), openStatsForColumn: (row) => stats.push(row) });
  const rows = byClass(host, "bob-period-strip-when-row");
  assert.equal(rows.length, 7);
  assert.equal(rows[0].getAttribute("tabindex"), "0");
  assert.equal(rows[3].getAttribute("data-row-state"), "future");
  assert.equal(byClass(host, "bob-day-strip-ribbon-track-compact").length, 7);
  const session = byClass(rows[0], "bob-day-strip-ribbon-session")[0];
  assert.equal(session.getAttribute("tabindex"), null, "beads are not extra focus stops");
  assert.equal(session.listeners.get("click"), undefined, "beads do not intercept row activation or copy fills");
  rows[0].dispatch("click");
  rows[0].dispatch("keydown", { key: "Enter", altKey: true });
  assert.equal(opened[0].path, report.charts.when.rows[0].path);
  assert.equal(stats[0].metric, "gaps");
  assert.equal(stats[0].id, "2026-11-30");
  rows[0].dispatch("keydown", { key: "ArrowDown" });
  assert.equal(rows[1].getAttribute("tabindex"), "0");
  assert.equal(rows[0].getAttribute("tabindex"), "-1");
  const lefts = byClass(rows[0], "bob-day-strip-ribbon-session").map((node) => Number.parseFloat(node.style.left));
  assert.ok(lefts.every(Number.isFinite));
});

test("When fallback hides unsupported choices but keeps the saved preference", () => {
  const report = makeReport();
  delete report.charts.when;
  const savedWhen = helpers.periodStripChartsModel(report, "week", "when", {});
  assert.equal(savedWhen.requestedView, "when");
  assert.equal(savedWhen.view, "both");
  assert.deepEqual(savedWhen.views, ["both", "roots", "types"]);
  report.charts.when = { kind: "weave", axis: { start: 480, end: 600 }, rows: [] };
  const malformed = helpers.periodStripChartsModel(report, "week", "when", {});
  assert.equal(malformed.view, "both");
  assert.equal(malformed.views.includes("when"), false);
  assert.equal(helpers.periodStripChartViewOf("future-view"), "both");
});

test("span columns scale to absolute span and route Alt+Enter to supplied ranges", () => {
  const report = makeReport(spanWhen(), "quarter");
  report.period.id = "2026-Q4";
  const model = helpers.periodStripModel(report, "2026-Q4", { periodView: "when" });
  assert.equal(model.charts.view, "when");
  assert.equal(model.charts.when.tallestSpan, 2000);
  const opened = [];
  const stats = [];
  const { host } = paint(model, { openColumn: (column) => opened.push(column), openStatsForColumn: (column) => stats.push(column) });
  const columns = byClass(host, "bob-period-strip-when-column");
  assert.equal(columns.length, 4);
  assert.equal(columns[0].getAttribute("data-when-id"), "2026-W40");
  assert.equal(byClass(columns[0], "bob-period-strip-when-spanbar")[0].style.height, "50%");
  assert.equal(byClass(columns[1], "bob-period-strip-when-spanbar")[0].style.height, "100%");
  assert.equal(byClass(columns[0], "bob-period-strip-when-tracked")[0].style.height, "50%");
  assert.equal(byClass(columns[1], "bob-period-strip-when-tracked")[0].style.height, "50%");
  assert.equal(columns[2].getAttribute("data-column-state"), "closed");
  assert.ok((columns[2].getAttribute("class") || "").includes("bob-period-strip-when-missing"));
  assert.ok((columns[3].getAttribute("class") || "").includes("bob-period-strip-when-future"));
  columns[1].dispatch("click");
  columns[1].dispatch("keydown", { key: "Enter", altKey: true });
  assert.equal(opened[0].path, "2026/2026-W41.md");
  assert.equal(stats[0].start, "2026-10-05");
  assert.equal(stats[0].end, "2026-10-11");
  assert.equal(stats[0].metric, "gaps");
});

test("shared minute scheduler ticks active When even with Day Strip off and releases on switch", () => {
  const Mixin = helpers.BobLedgerToolsDayRibbonMixin;
  const plugin = new Mixin();
  const timers = [];
  const cleared = [];
  const oldSet = globalThis.setInterval;
  const oldClear = globalThis.clearInterval;
  globalThis.setInterval = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  globalThis.clearInterval = (id) => cleared.push(id);
  try {
    const model = helpers.periodStripWhenModel(makeReport(), "week", { localToday: "2026-12-02", liveMinute: "17:10" });
    const record = { el: {}, visible: true, whenViewActive: true, lastWhenModel: model };
    const records = new Set([record]);
    plugin.periodStripViewsStore = () => records;
    plugin.dayStripViewsStore = () => new Set();
    plugin.dayStripRecordIsShown = () => true;
    plugin.dayStripLocalNow = () => "2026-12-02";
    plugin.dayRibbonConfigEnabled = () => false;
    plugin.dayRibbonNowOverride = "17:46";
    let paints = 0;
    plugin.periodStripPaint = () => { paints += 1; };
    plugin.periodStripCheck = () => assert.fail("a minute tick must not fetch");
    plugin.dayRibbonEnsureTick();
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 60000);
    plugin.dayRibbonTickOnce();
    assert.equal(paints, 1);
    assert.equal(record.whenLiveMinute, "17:46");
    record.whenViewActive = false;
    plugin.dayRibbonEnsureTick();
    assert.deepEqual(cleared, [1]);
  } finally {
    globalThis.setInterval = oldSet;
    globalThis.clearInterval = oldClear;
  }
});

test("week weave rows append ◦ N of M and inherit compact note rings", () => {
  const report = makeReport();
  const model = helpers.periodStripModel(report, "2026-W49", {
    periodView: "when",
    localToday: "2026-12-02",
    liveMinute: "17:45",
  });
  assert.match(model.charts.when.rows[0].ribbon.gapNotes.summary || "◦ 1 of 2", /1 of 2|◦ 1/);
  const { host } = paint(model);
  const rows = byClass(host, "bob-period-strip-when-row");
  assert.match(rows[0].getAttribute("aria-label") || "", /◦ 1 of 2/);
  assert.equal(byClass(rows[0], "bob-period-strip-when-noted")[0].textContent, "◦ 1 of 2");
  assert.ok(byClass(rows[0], "bob-day-strip-ribbon-note-compact").length >= 1, "compact rings inherit from the day ribbon");
  assert.equal(byClass(rows[1], "bob-period-strip-when-noted").length, 0, "unnoted days stay unlabeled");
});

test("When renderer classes are covered by plugin CSS", () => {
  const report = makeReport();
  const { host } = paint(helpers.periodStripModel(report, "2026-W49", { periodView: "when", localToday: "2026-12-02", liveMinute: "17:45" }));
  const chart = byClass(host, "bob-period-strip-charts")[0];
  const css = fs.readFileSync(path.join(__dirname, "../plugins/bob-ledger-tools/styles.css"), "utf8");
  const classes = new Set(findAll(chart, () => true).flatMap((node) => (node.getAttribute("class") || "").split(/\s+/).filter(Boolean)));
  for (const name of classes) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(css, new RegExp("\\." + escaped + "(?=[\\s.:#,[>~+{])"), name + " has a CSS rule");
  }
});
