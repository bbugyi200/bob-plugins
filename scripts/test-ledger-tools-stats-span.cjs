// Stats Gap Time: span-bar geometry, coverage/gaps tiles, Gap time family,
// drill-down fetch, and today-only copy fills. Fake-DOM tests share the
// production plugin helpers.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  LedgerToolsPlugin,
  makeFreshnessApp,
  withMissingConfig,
} = require("./ledger-tools-harness.cjs");

const helpers = LedgerToolsPlugin.helpers;
const canonical = JSON.parse(fs.readFileSync(
  path.join(__dirname, "../plugins/bob-ledger-tools/scripts/fixtures/stats/canonical.json"),
  "utf8",
));
const spanFixture = JSON.parse(fs.readFileSync(
  path.join(__dirname, "../plugins/bob-ledger-tools/scripts/fixtures/stats/synthetic-span.json"),
  "utf8",
));

function hideNodeFields(node, fields) {
  for (const field of fields) {
    Object.defineProperty(node, field, {
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
}

class FakeNode {
  constructor(tag, doc, namespaceURI) {
    this.tagName = String(tag).toUpperCase();
    this.namespaceURI = namespaceURI || null;
    this.ownerDocument = doc;
    this.parentNode = null;
    this.children = [];
    this.attrs = new Map();
    this.listeners = new Map();
    this._text = "";
    this.value = "";
    this.hidden = false;
    this.isContentEditable = false;
    this.classList = {
      add: (name) => this.addClass(name),
      remove: (name) => this.removeClass(name),
      contains: (name) => this.hasClass(name),
    };
    hideNodeFields(this, ["ownerDocument", "parentNode"]);
  }

  // Hidden back-references bound assert diffs; this descriptor keeps inspect and reporter output short.
  [require("node:util").inspect.custom]() {
    const cls = this.getAttribute("class");
    const kids = Array.isArray(this.children) ? this.children.length : 0;
    const raw = typeof this._text === "string" ? this._text : "";
    const flat = raw.replace(/\s+/g, " ");
    const text = flat.length > 40 ? flat.slice(0, 40) + "…" : flat;
    const dot = cls ? "." + String(cls).split(/\s+/).filter(Boolean).join(".") : "";
    return `FakeNode(${this.tagName}${dot} children=${kids} text=${JSON.stringify(text)})`;
  }

  set textContent(value) {
    this._text = String(value);
    for (const child of this.children) child.parentNode = null;
    this.children = [];
  }

  get textContent() {
    return this._text;
  }

  setAttribute(name, value) {
    this.attrs.set(name, String(value));
    if (name === "value") this.value = String(value);
    if (name === "hidden") this.hidden = true;
  }

  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  removeAttribute(name) {
    this.attrs.delete(name);
    if (name === "hidden") this.hidden = false;
  }

  addClass(name) {
    const names = (this.getAttribute("class") || "").split(/\s+/).filter(Boolean);
    if (!names.includes(name)) names.push(name);
    this.setAttribute("class", names.join(" "));
  }

  hasClass(name) {
    return (this.getAttribute("class") || "").split(/\s+/).includes(name);
  }

  appendChild(child) {
    child.parentNode = this;
    if (!child.ownerDocument) child.ownerDocument = this.ownerDocument;
    this.children.push(child);
    return child;
  }

  replaceChildren(...children) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = "";
    for (const child of children) this.appendChild(child);
  }

  addEventListener(name, handler) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(handler);
  }

  removeEventListener(name, handler) {
    this.listeners.set(name, (this.listeners.get(name) || []).filter((item) => item !== handler));
  }

  dispatch(name, init = {}) {
    const event = { type: name, target: this, currentTarget: null, ...init, preventDefault() {}, stopPropagation() {} };
    let node = this;
    while (node) {
      event.currentTarget = node;
      for (const handler of node.listeners.get(name) || []) handler(event);
      node = node.parentNode;
    }
    return event;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector, result = []) {
    const text = String(selector || "");
    const className = text.startsWith(".") ? text.slice(1) : "";
    const attr = /^\[([^=\]]+)(?:=\"([^\"]*)\")?\]$/.exec(text);
    const matches = className
      ? this.hasClass(className)
      : attr
        ? (attr[2] === undefined ? this.getAttribute(attr[1]) !== null : this.getAttribute(attr[1]) === attr[2])
        : false;
    if (matches) result.push(this);
    for (const child of this.children) child.querySelectorAll(selector, result);
    return result;
  }

  get text() {
    return [this._text, ...this.children.map((child) => child.text)].filter(Boolean).join(" ");
  }
}

function fakeDoc() {
  const doc = {
    activeElement: null,
    createElement(tag) { return new FakeNode(tag, doc); },
    createElementNS(namespaceURI, tag) { return new FakeNode(tag, doc, namespaceURI); },
  };
  return doc;
}

function fakeContainer(doc = fakeDoc()) {
  const node = new FakeNode("div", doc);
  node.empty = () => node.replaceChildren();
  return node;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function flushMicrotasks(times = 8) {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
}

function coverageMetric(report) {
  return (report.metrics || []).find((metric) => metric && metric.id === "coverage");
}

function gapsMetric(report) {
  return (report.metrics || []).find((metric) => metric && metric.id === "gaps");
}

test("coverage and gaps tiles keep Bob's pooled headline, color, and direction", () => {
  const coverage = helpers.statsTileModel(coverageMetric(canonical), canonical);
  assert.equal(coverage.color, "green");
  assert.equal(coverage.direction, "up");
  assert.equal(coverage.headline, "50%");
  assert.equal(coverage.unit, "ratio");
  const gaps = helpers.statsTileModel(gapsMetric(canonical), canonical);
  assert.equal(gaps.color, "gray");
  assert.equal(gaps.direction, "down");
  assert.equal(gaps.headline, "35m");
  assert.equal(helpers.statsPanelFamily(coverageMetric(canonical)), "span");
  assert.equal(helpers.statsPanelFamily(gapsMetric(canonical)), "span");
});

test("span bars use coverage num/den minutes; short 100% days stay short", () => {
  const metric = coverageMetric(spanFixture);
  const domain = helpers.statsSpanChartDomain(metric, spanFixture, metric.points);
  const short = helpers.statsSpanMinutes(metric.points[0]);
  const long = helpers.statsSpanMinutes(metric.points[1]);
  assert.equal(short.span, 30);
  assert.equal(short.tracked, 30);
  assert.equal(long.span, 180);
  assert.equal(long.tracked, 120);
  const shortY = helpers.statsChartY(short.span, domain, 0, 100);
  const longY = helpers.statsChartY(long.span, domain, 0, 100);
  const shortHeight = 100 - shortY;
  const longHeight = 100 - longY;
  assert.ok(Math.abs(longHeight / shortHeight - 6) < 0.15, `expected ~6:1, got ${longHeight / shortHeight}`);
  const pooled = coverageMetric(spanFixture).summary.headline;
  assert.equal(pooled.stat, "pooled");
  assert.equal(pooled.display, "71%");
  assert.notEqual(pooled.display, "84%");
});

test("missing coverage dens hatch and never use a gaps value as height", () => {
  const gaps = gapsMetric(spanFixture);
  const missing = helpers.statsSpanCoveragePointFor(gaps, spanFixture, gaps.points[2]);
  const minutes = helpers.statsSpanMinutes(missing);
  assert.equal(minutes.missing, true);
  assert.equal(minutes.span, null);
  const specs = helpers.statsSpanValueMarkSpecs(
    { x: 0, width: 10, center: 5 },
    gaps.points[2],
    gaps,
    spanFixture,
    100,
    [0, 180],
    { top: 0 },
    100,
    "gray",
  );
  assert.equal(specs.length, 0);
});

test("Gap time family paints selected-day detail, four size buckets, and 24 hour cells", async () => {
  await withMissingConfig(async () => {
    const app = makeFreshnessApp({ tasks: [] });
    const plugin = new LedgerToolsPlugin(app, {});
    plugin.onload();
    try {
      const doc = fakeDoc();
      const el = fakeContainer(doc);
      const view = { el, sourcePath: "dash_stats.md", fence: { focus: "coverage" } };
      plugin.statsViewStateFor("dash_stats.md").focus = "coverage";
      plugin.statsViewStateFor("dash_stats.md").pinnedDay = "2026-11-29";
      plugin.renderStatsResult(view, { report: spanFixture, stale: false });
      assert.match(el.text, /Gap time/);
      assert.match(el.text, /Selected day/);
      assert.match(el.text, /09:00–10:00/);
      assert.match(el.text, /Gaps by size/);
      assert.match(el.text, /Under 15m/);
      assert.match(el.text, /3h\+/);
      assert.equal(el.querySelectorAll(".bob-stats-span-hour").length, 24);
      const unobserved = el.querySelectorAll(".bob-stats-span-hour-unobserved");
      const observed = el.querySelectorAll(".bob-stats-span-hour-observed");
      assert.ok(unobserved.length > 0);
      assert.ok(observed.length > 0);
      const zeroHour = el.querySelectorAll(".bob-stats-span-hour").find((node) => node.getAttribute("data-hour") === "7");
      assert.equal(zeroHour.getAttribute("data-observed"), "true");
      assert.ok(el.querySelector(".bob-stats-chart-bar-tracked"));
      assert.ok(el.querySelector(".bob-stats-chart-bar-gap"));
      assert.ok(el.querySelector("[data-span-missing]"));
      assert.match(el.querySelector(".bob-stats-chart-legend").text, /tracked solid, gap bare/);
      assert.equal(el.querySelector(".bob-stats-chart-median"), null);
      assert.equal(el.querySelector(".bob-stats-chart-band"), null);
    } finally {
      plugin.onunload();
    }
  });
});

test("older reports without gap_time or day_spans never probe, and a present unsupported block never fetches", async () => {
  await withMissingConfig(async () => {
    const app = makeFreshnessApp({ tasks: [] });
    const plugin = new LedgerToolsPlugin(app, {});
    plugin.onload();
    const fetches = [];
    plugin.apiStatsFetch = async (options) => {
      fetches.push(options);
      return { report: null, stale: false, error: null };
    };
    try {
      const older = { ok: true, today: "2026-12-01", metrics: [coverageMetric(spanFixture)] };
      assert.equal(helpers.statsSpanHasExtension(older), false);
      assert.equal(helpers.statsSpanNeedsDayFetch(older, "2026-12-01"), false);
      const doc = fakeDoc();
      const el = fakeContainer(doc);
      const view = { el, sourcePath: "dash_stats.md", fence: { focus: "coverage" } };
      plugin.statsViewStateFor("dash_stats.md").focus = "coverage";
      plugin.renderStatsResult(view, { report: older, stale: false });
      assert.match(el.text, /Update bob for Gap Time/);
      assert.equal(fetches.length, 0);

      const unsupported = clone(spanFixture);
      unsupported.day_spans = [{ version: 2, date: "2026-11-27", span: { start: "08:00", end: "09:00", minutes: 60 } }];
      unsupported.day_spans_truncated = true;
      plugin.statsViewStateFor("dash_stats.md").pinnedDay = "2026-11-27";
      const el2 = fakeContainer(doc);
      const view2 = { el: el2, sourcePath: "dash_stats-unsupported.md", fence: { focus: "coverage" } };
      plugin.statsViewStateFor("dash_stats-unsupported.md").focus = "coverage";
      plugin.statsViewStateFor("dash_stats-unsupported.md").pinnedDay = "2026-11-27";
      plugin.renderStatsResult(view2, { report: unsupported, stale: false });
      assert.match(el2.text, /does not include a usable day span/);
      assert.equal(fetches.length, 0);
    } finally {
      plugin.onunload();
    }
  });
});

test("truncated day windows fetch D..D on the worked clock and keep parent gap_time", async () => {
  await withMissingConfig(async () => {
    const app = makeFreshnessApp({ tasks: [] });
    const plugin = new LedgerToolsPlugin(app, {});
    plugin.onload();
    const fetches = [];
    const dayReport = clone(spanFixture);
    dayReport.gap_time = {
      by_size: [
        { key: "under_15m", label: "Under 15m", minutes: 99, count: 9, display: "1h 39m" },
        { key: "15m_to_1h", label: "15m–1h", minutes: 0, count: 0, display: "0m" },
        { key: "1h_to_3h", label: "1–3h", minutes: 0, count: 0, display: "0m" },
        { key: "3h_plus", label: "3h+", minutes: 0, count: 0, display: "0m" },
      ],
      by_hour: spanFixture.gap_time.by_hour,
      top_gaps: [],
    };
    plugin.apiStatsFetch = async (options) => {
      fetches.push(options);
      return { report: dayReport, stale: false, error: null };
    };
    try {
      const truncated = clone(spanFixture);
      truncated.day_spans = [];
      truncated.day_spans_truncated = true;
      const doc = fakeDoc();
      const el = fakeContainer(doc);
      const view = { el, sourcePath: "dash_stats.md", fence: { focus: "gaps" } };
      plugin.statsViewStateFor("dash_stats.md").focus = "gaps";
      plugin.statsViewStateFor("dash_stats.md").pinnedDay = "2026-11-29";
      plugin.renderStatsResult(view, { report: truncated, stale: false });
      assert.equal(fetches.length, 1);
      assert.deepEqual(fetches[0], {
        range: "2026-11-29..2026-11-29",
        group: "day",
        offset: 0,
        compare: false,
        clock: "worked",
      });
      await flushMicrotasks();
      assert.equal(fetches.length, 1);
      assert.match(el.text, /09:00–10:00/);
      assert.match(el.text, /Under 15m — 0m/);
      assert.doesNotMatch(el.text, /1h 39m/);
    } finally {
      plugin.onunload();
    }
  });
});

test("today-only nonempty fills copy through copyChips.copy", async () => {
  await withMissingConfig(async () => {
    const app = makeFreshnessApp({ tasks: [] });
    const plugin = new LedgerToolsPlugin(app, {});
    const copied = [];
    plugin.onload();
    plugin.api = {
      ...(plugin.api || {}),
      copyChips: { copy: (text) => { copied.push(text); return { ok: true }; } },
    };
    try {
      const doc = fakeDoc();
      const el = fakeContainer(doc);
      const view = { el, sourcePath: "dash_stats.md", fence: { focus: "coverage" } };
      plugin.statsViewStateFor("dash_stats.md").focus = "coverage";
      plugin.statsViewStateFor("dash_stats.md").pinnedDay = "2026-12-01";
      plugin.renderStatsResult(view, { report: spanFixture, stale: false });
      const copy = el.querySelector("[data-stats-span-fill]");
      assert.equal(copy.getAttribute("data-stats-span-fill"), "x=~0815");
      copy.dispatch("click");
      assert.deepEqual(copied, ["x=~0815"]);
      plugin.statsViewStateFor("dash_stats.md").pinnedDay = "2026-11-29";
      plugin.renderStatsResult(view, { report: spanFixture, stale: false });
      assert.equal(el.querySelector("[data-stats-span-fill]"), null);
    } finally {
      plugin.onunload();
    }
  });
});

test("clock lens does not change span geometry, and live open-gap copy follows as_of", () => {
  const metric = coverageMetric(spanFixture);
  const worked = helpers.statsSpanValueMarkSpecs(
    { x: 2, width: 10, center: 7 },
    metric.points[1],
    metric,
    spanFixture,
    100,
    [0, 200],
    { top: 0 },
    100,
    "green",
  );
  const offReport = clone(spanFixture);
  offReport.clock = { ...offReport.clock, value: "off-clock" };
  const off = helpers.statsSpanValueMarkSpecs(
    { x: 2, width: 10, center: 7 },
    metric.points[1],
    metric,
    offReport,
    100,
    [0, 200],
    { top: 0 },
    100,
    "green",
  );
  assert.equal(worked.find((spec) => spec.attrs && spec.attrs["data-span"]).attrs["data-span"], "180");
  assert.equal(off.find((spec) => spec.attrs && spec.attrs["data-span"]).attrs["data-span"], "180");
  const day = helpers.statsSpanDayBlock(spanFixture, "2026-12-01");
  const live = helpers.statsSpanLiveOpenGap(day, "12:15");
  assert.equal(live.minutes, 240);
  assert.match(live.display, /4h/);
  const options = helpers.statsSpanDayFetchOptions("2026-11-29");
  assert.equal(options.clock, "worked");
  assert.equal(options.range, "2026-11-29..2026-11-29");
});

test("Stats gap family shows note text, Add/Edit chips, and Where the gaps went", async () => {
  await withMissingConfig(async () => {
    const app = makeFreshnessApp({ tasks: [] });
    const plugin = new LedgerToolsPlugin(app, {});
    plugin.onload();
    const opened = [];
    plugin.gapNotesOpen = (args) => opened.push(args);
    plugin.gapNotesSupport = { checked: true, supported: true };
    try {
      const report = clone(spanFixture);
      const gap = report.day_spans.find((block) => block.date === "2026-11-29")
        .segments.find((segment) => segment.kind === "gap");
      gap.notes = [{ at: "09:00", text: "lunch + school pickup", start: "09:00", end: "10:00", minutes: 60, line: 18 }];
      report.gap_time.top_gaps[0].notes = gap.notes;
      report.gap_time.by_note = [
        { phrase: "lunch + school pickup", count: 1, minutes: 60 },
        { phrase: "unnoted", count: 0, minutes: 0 },
      ];
      const doc = fakeDoc();
      const el = fakeContainer(doc);
      const view = { el, sourcePath: "dash_stats.md", fence: { focus: "gaps" } };
      plugin.statsViewStateFor("dash_stats.md").focus = "gaps";
      plugin.statsViewStateFor("dash_stats.md").pinnedDay = "2026-11-29";
      plugin.renderStatsResult(view, { report, stale: false });
      assert.match(el.text, /◦ lunch \+ school pickup/);
      assert.match(el.text, /Where the gaps went/);
      assert.match(el.text, /unnoted/);
      const edit = el.querySelector("[data-stats-span-note=\"edit\"]");
      assert.ok(edit, "a noted gap offers Edit note");
      assert.equal(edit.getAttribute("data-stats-span-pin"), "0900");
      edit.dispatch("click");
      assert.deepEqual(opened, [{ date: "2026-11-29", pin: "0900" }]);

      plugin.statsViewStateFor("dash_stats.md").pinnedDay = "2026-12-01";
      plugin.renderStatsResult(view, { report, stale: false });
      const add = el.querySelector("[data-stats-span-note=\"add\"]");
      assert.ok(add, "an unnoted open gap offers Add note for any day");
      add.dispatch("click");
      assert.deepEqual(opened[1], { date: "2026-12-01", pin: "0815" });

      plugin.gapNotesSupport = { checked: true, supported: false };
      plugin.renderStatsResult(view, { report, stale: false });
      assert.equal(el.querySelector("[data-stats-span-note]"), null, "known-unsupported bob hides the chips");

      delete report.gap_time.by_note;
      plugin.gapNotesSupport = { checked: true, supported: true };
      plugin.statsViewStateFor("dash_stats.md").pinnedDay = "2026-11-29";
      plugin.renderStatsResult(view, { report, stale: false });
      assert.doesNotMatch(el.text, /Where the gaps went/, "older bob without by_note omits the insight list");
    } finally {
      plugin.onunload();
    }
  });
});
