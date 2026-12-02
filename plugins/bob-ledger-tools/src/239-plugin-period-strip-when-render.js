// When view painters. Weekly rows hand their compact track to the shared
// day-ribbon renderer; larger periods paint the producer's pooled span as
// height and tracked time as the solid lower section.
function periodStripWhenClockLabel(minute) {
  const hour = Math.floor(minute / 60);
  return String(hour).padStart(2, "0") + ":00";
}

function periodStripWhenFocusedId(root) {
  try {
    const doc = root && root.ownerDocument;
    let node = doc && doc.activeElement;
    let focused = "";
    while (node) {
      const id = node.getAttribute && node.getAttribute("data-when-id");
      if (id && !focused) focused = id;
      if (node === root) return focused;
      node = node.parentNode;
    }
  } catch (error) {}
  return "";
}

function periodStripWhenRestoreFocus(root, id) {
  try {
    const visit = (node) => {
      if (!node) return null;
      if (node.getAttribute && node.getAttribute("data-when-id") === id) return node;
      for (const child of Array.from(node.children || [])) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    const target = visit(root);
    if (target && typeof target.focus === "function") target.focus();
  } catch (error) {}
}

function periodStripWhenAxis(doc, model) {
  const axis = statsEl(doc, "div", { class: "bob-period-strip-when-hour-axis", "aria-hidden": "true" });
  if (!axis) return null;
  const range = model.axis.end - model.axis.start;
  for (const minute of model.hours || []) {
    const label = statsEl(doc, "span", { class: "bob-period-strip-when-hour" }, periodStripWhenClockLabel(minute));
    if (label && label.style) label.style.left = String(((minute - model.axis.start) / range) * 100) + "%";
    if (label && minute === model.axis.start) label.setAttribute("data-edge", "start");
    if (label && minute === model.axis.end) label.setAttribute("data-edge", "end");
    if (label) axis.appendChild(label);
  }
  return axis;
}

function periodStripWhenRowLabel(row) {
  const quality = row.quality === "partial" ? " · doubtful data" : "";
  const coverage = row.coverageDisplay && row.coverageDisplay !== "–" ? " · " + row.coverageDisplay + " tracked" : " · coverage " + (row.coverageDisplay || "–");
  const noted = typeof dayRibbonNotedOfLabel === "function"
    ? dayRibbonNotedOfLabel(row && row.ribbon && row.ribbon.gapNotes)
    : "";
  const notedPart = noted ? " · " + noted : "";
  return (row.label || row.date) + coverage + notedPart + quality + (row.summary ? " · " + row.summary : "");
}

function periodStripRenderWhenWeave(doc, model, handlers) {
  const when = model.charts && model.charts.when;
  const frame = statsEl(doc, "div", { class: "bob-period-strip-when bob-period-strip-when-weave", "data-when-kind": "weave" });
  const rows = Array.isArray(when && when.rows) ? when.rows : [];
  const rendered = [];
  const record = handlers && handlers.__record;
  rows.forEach((row, index) => {
    const label = periodStripWhenRowLabel(row);
    const selected = record && record.whenSelectedId === row.id;
    const node = statsEl(doc, "span", {
      class: "bob-period-strip-when-row" + (row.quality === "partial" ? " bob-period-strip-when-row-partial" : ""),
      role: "link",
      tabindex: selected || (!record?.whenSelectedId && index === 0) ? "0" : "-1",
      title: label,
      "aria-label": label,
      "data-when-id": row.id,
      "data-row-state": row.state,
    });
    if (!node) return;
    const dayLabel = statsEl(doc, "span", { class: "bob-period-strip-when-day" }, row.label || row.date);
    const ribbon = row.ribbon || { present: false, isToday: false, segments: [], live: null, quality: row.quality };
    const track = dayRibbonRenderNode(doc, ribbon, "roots", {}, record, when.liveMinute,
      { compact: true, interactive: false, axis: when.axis });
    const coverageText = row.quality === "partial" ? "◆" : (row.coverageDisplay || "–");
    const coverage = statsEl(doc, "span", {
      class: "bob-period-strip-when-coverage" + (row.quality === "partial" ? " bob-period-strip-when-warning" : ""),
      title: label,
    }, coverageText);
    const noted = typeof dayRibbonNotedOfLabel === "function"
      ? dayRibbonNotedOfLabel(row.ribbon && row.ribbon.gapNotes)
      : "";
    node.appendChild(dayLabel);
    if (track) node.appendChild(track);
    if (noted && coverage && typeof coverage.appendChild === "function") {
      coverage.appendChild(statsEl(doc, "span", {
        class: "bob-period-strip-when-noted",
        title: noted,
      }, noted));
    }
    node.appendChild(coverage);
    periodStripPartsActivate(node, (newLeaf, alt) => {
      if (record) record.whenSelectedId = row.id;
      if (alt) {
        if (handlers && typeof handlers.openStatsForColumn === "function") handlers.openStatsForColumn(row, newLeaf);
      } else if (handlers && typeof handlers.openColumn === "function") handlers.openColumn(row, newLeaf);
    });
    if (node.addEventListener) {
      node.addEventListener("focus", () => { if (record) record.whenSelectedId = row.id; });
    }
    frame.appendChild(node);
    rendered.push(node);
  });
  if (frame && frame.addEventListener) frame.addEventListener("keydown", (event) => {
    if (!event || !event.target) return;
    const index = rendered.indexOf(event.target);
    if (index < 0) return;
    let next = -1;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = Math.min(rendered.length - 1, index + 1);
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rendered.length - 1;
    else return;
    if (event.preventDefault) event.preventDefault();
    if (record) record.whenSelectedId = when.rows[next].id;
    rendered.forEach((node, offset) => node.setAttribute("tabindex", offset === next ? "0" : "-1"));
    if (rendered[next] && typeof rendered[next].focus === "function") rendered[next].focus();
  });
  const axis = periodStripWhenAxis(doc, when);
  const axisRow = statsEl(doc, "div", { class: "bob-period-strip-when-axis-row", "aria-hidden": "true" });
  axisRow.appendChild(statsEl(doc, "span", { class: "bob-period-strip-when-axis-spacer" }));
  axisRow.appendChild(axis);
  axisRow.appendChild(statsEl(doc, "span", { class: "bob-period-strip-when-axis-spacer" }));
  frame.appendChild(axisRow);
  return frame;
}

function periodStripWhenSpanBar(doc, column, tallest) {
  const plot = statsEl(doc, "span", { class: "bob-period-strip-when-plot", "aria-hidden": "true" });
  if (!plot || !column || column.spanValue === null || tallest <= 0) return plot;
  const span = column.spanValue;
  if (!(span > 0)) return plot;
  const bar = statsEl(doc, "span", { class: "bob-period-strip-when-spanbar" });
  const gap = statsEl(doc, "span", { class: "bob-period-strip-when-gap" });
  const tracked = statsEl(doc, "span", { class: "bob-period-strip-when-tracked" });
  if (bar && bar.style) bar.style.height = String((span / tallest) * 100) + "%";
  if (gap && gap.style) gap.style.height = String((column.gapsValue / span) * 100) + "%";
  if (tracked && tracked.style) tracked.style.height = String((column.trackedValue / span) * 100) + "%";
  if (bar) {
    bar.appendChild(gap);
    bar.appendChild(tracked);
    plot.appendChild(bar);
  }
  return plot;
}

function periodStripWhenSpanCaption(column, index, columns) {
  const group = column.group === undefined || column.group === null ? "" : String(column.group);
  const prior = index > 0 ? String(columns[index - 1].group || "") : "";
  const last = index === columns.length - 1;
  const stride = columns.length > 30 ? 8 : columns.length > 16 ? 4 : 1;
  const sparse = index === 0 || last || index % stride === 0 || (group && group !== prior);
  return { label: sparse ? (column.label || column.id) : "", group: group && group !== prior ? group : "" };
}

function periodStripRenderWhenSpans(doc, model, handlers) {
  const when = model.charts && model.charts.when;
  const frame = statsEl(doc, "div", { class: "bob-period-strip-when bob-period-strip-when-spans", "data-when-kind": "spans" });
  const columns = Array.isArray(when && when.columns) ? when.columns : [];
  const record = handlers && handlers.__record;
  const rendered = [];
  const axis = statsEl(doc, "div", { class: "bob-period-strip-when-columns", role: "group", "aria-label": "Tracked time and span by child period" });
  columns.forEach((column, index) => {
    const caption = periodStripWhenSpanCaption(column, index, columns);
    const state = column.state || "closed";
    const selectedId = record && record.whenSelectedId;
    const node = statsEl(doc, "span", {
      class: "bob-period-strip-when-column" + (column.missing ? " bob-period-strip-when-missing" : "") +
        (state === "future" ? " bob-period-strip-when-future" : "") + (column.current ? " bob-period-strip-when-current" : ""),
      role: "link",
      tabindex: selectedId ? (selectedId === column.id ? "0" : "-1") : (index === 0 ? "0" : "-1"),
      title: column.tooltip,
      "aria-label": column.ariaLabel,
      "data-when-id": column.id,
      "data-column-state": state,
    });
    const groupCaption = statsEl(doc, "span", { class: "bob-period-strip-when-group-caption" }, caption.group);
    const bar = periodStripWhenSpanBar(doc, column, when.tallestSpan);
    const label = statsEl(doc, "span", { class: "bob-period-strip-when-caption" }, caption.label);
    node.appendChild(groupCaption);
    node.appendChild(bar);
    node.appendChild(label);
    periodStripPartsActivate(node, (newLeaf, alt) => {
      if (record) record.whenSelectedId = column.id;
      if (alt) {
        if (handlers && typeof handlers.openStatsForColumn === "function") handlers.openStatsForColumn(column, newLeaf);
      } else if (handlers && typeof handlers.openColumn === "function") handlers.openColumn(column, newLeaf);
    });
    node.addEventListener("focus", () => { if (record) record.whenSelectedId = column.id; });
    axis.appendChild(node);
    rendered.push(node);
  });
  axis.addEventListener("keydown", (event) => {
    if (!event || !event.target) return;
    const index = rendered.indexOf(event.target);
    if (index < 0) return;
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = Math.min(rendered.length - 1, index + 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rendered.length - 1;
    else return;
    if (event.preventDefault) event.preventDefault();
    if (record) record.whenSelectedId = columns[next].id;
    rendered.forEach((node, offset) => node.setAttribute("tabindex", offset === next ? "0" : "-1"));
    if (rendered[next] && typeof rendered[next].focus === "function") rendered[next].focus();
  });
  frame.appendChild(axis);
  return frame;
}

function periodStripRenderWhenFrame(doc, model, handlers) {
  const when = model.charts && model.charts.when;
  if (!when || when.available !== true) return null;
  const frame = statsEl(doc, "div", { class: "bob-period-strip-charts bob-period-strip-when-frame", "data-view": "when", "data-when-kind": when.kind });
  const content = when.kind === "weave"
    ? periodStripRenderWhenWeave(doc, model, handlers)
    : periodStripRenderWhenSpans(doc, model, handlers);
  if (content) frame.appendChild(content);
  return frame;
}
