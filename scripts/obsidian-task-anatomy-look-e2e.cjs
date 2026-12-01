"use strict";
// Computed-style + screenshot acceptance for task-anatomy marks. The parent
// runner owns a disposable vault; all note writes below stay in that fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const CASES = ["light", "dark"].flatMap((theme) => ["live", "reading"].map((mode) => ({
  name: "task anatomy " + theme + " " + mode, theme, mode,
})));

const SOURCE = [
  "# Task anatomy marks",
  "",
  "- [ ] #task Open owner ^anatomy",
  "  - Ordinary note stays dotted",
  "  - [ ] Requirement",
  "    - Requirement note stays dotted",
  "  - **Notes**",
  "    - Drawer note stays dotted",
  "    - [ ] Checklist stays native",
  "  - ⛓️ **DEPENDS ON:** [[#^dependency]]",
  "  - 🪢 **LINKS:** [[#^relation]]",
  "  - 🧱 **BLOCKS:** [[#^blocked]]",
  "  - 🪢 **LINKED FROM:** [[#^backlink]]",
  "  - 🧱 **MOVED:** [[#^moved]]",
  "  - 🧩 **Sub-projects:** [[#^subproject]]",
  "  - [[mail/thread|✉️ Mail thread]]",
  "  - 🗓️ **SCHEDULE LOG**",
  "    - 2026-11-29 10:11 — schedule one",
  "    - 2026-11-28 09:10 — schedule two",
  "  - 🛠️ **WORK LOG**",
  "    - 2026-11-29 10:11 — work entry",
  "  - 🥀 **ROTTEN LOG**",
  "    - 2026-11-29 10:11 — rotten entry",
  "  - 📬 **REOPEN LOG**",
  "    - 2026-11-29 10:11 — reopen entry",
  "- [x] #task Done owner ^done",
  "  - 🗓️ **SCHEDULE LOG**",
  "    - 2026-11-29 10:11 — done entry",
  "- [-] #task Cancelled owner ^cancelled",
  "  - ❌ **CANCEL LOG**",
  "    - 2026-11-29 10:11 — cancelled entry",
  "",
  "End of anatomy sheet.",
].join("\n");

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const evaluate = (client, fn, arg) => client.evaluate(
  "(" + fn.toString() + ")(" + JSON.stringify(arg === undefined ? null : arg) + ")",
);

function pageRows() {
  const view = window.app.workspace.activeLeaf.view;
  const root = view.contentEl;
  const activeMode = typeof view.getMode === "function" ? view.getMode() : "";
  const live = [...root.querySelectorAll(".cm-line[data-bob-anatomy-role]")]
    .filter((el) => el.getBoundingClientRect().height);
  const reading = [...root.querySelectorAll('li[data-bob-anatomy-role]')]
    .filter((el) => el.getBoundingClientRect().height);
  const isLive = activeMode ? activeMode === "source" && live.length > 0 : live.length > 0;
  const rows = (isLive ? live : reading).map((row) => {
    const marker = isLive ? row.querySelector(".cm-formatting-list") : null;
    const pseudo = marker ? getComputedStyle(marker, "::before") : getComputedStyle(row, "::before");
    const bullet = marker
      ? marker.querySelector(".list-bullet")
      : row.querySelector(":scope > .list-bullet");
    const bulletStyle = bullet ? getComputedStyle(bullet) : null;
    const listMarker = getComputedStyle(row, "::marker");
    const emoji = row.querySelector('span[data-bob-anatomy-source-emoji="true"]');
    const kind = row.getAttribute("data-bob-anatomy-kind") || "";
    const role = row.getAttribute("data-bob-anatomy-role") || "";
    const activeText = row.textContent || "";
    const header = row.querySelector(".cm-strong, strong");
    const headerStyle = header ? getComputedStyle(header) : null;
    const boxW = parseFloat(pseudo.width) || 0;
    const boxH = parseFloat(pseudo.height) || 0;
    const fontSize = parseFloat(getComputedStyle(row).fontSize) || 16;
    const mask = pseudo.webkitMaskImage || pseudo.maskImage || pseudo.mask;
    const parseGeometry = (image, width, height, em) => {
      if (!image || image === "none" || !width || !height || !em) return null;
      const match = String(image).match(/url\(["']?(.*?)["']?\)/);
      if (!match) return null;
      let svgText = match[1];
      try {
        if (svgText.includes("%3C")) svgText = decodeURIComponent(svgText);
      } catch (_) { return null; }
      const start = svgText.indexOf("<svg");
      if (start < 0) return null;
      const doc = new DOMParser().parseFromString(svgText.slice(start), "image/svg+xml");
      if (doc.querySelector("parsererror")) return null;
      const svg = doc.querySelector("svg");
      if (!svg) return null;
      const viewBox = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
      const stroke = parseFloat(svg.getAttribute("stroke-width"));
      if (viewBox.length !== 4 || !(viewBox[2] > 0) || !(viewBox[3] > 0) || !(stroke > 0)) return null;
      const scale = Math.min(width / viewBox[2], height / viewBox[3]);
      return {
        viewBox: viewBox.join(" "),
        stroke,
        renderedStrokeEm: stroke * scale / em,
      };
    };
    const box = parseGeometry(mask, boxW, boxH, fontSize);
    const hidden = bullet
      ? (bulletStyle.opacity === "0" || bulletStyle.color === "rgba(0, 0, 0, 0)")
      : (listMarker.color === "rgba(0, 0, 0, 0)");
    return {
      role,
      kind,
      origin: row.getAttribute("data-bob-anatomy-origin") || "",
      state: row.getAttribute("data-bob-anatomy-owner-state") || "",
      count: row.getAttribute("data-bob-anatomy-count") || "",
      depth: row.getAttribute("data-bob-anatomy-depth") || "",
      text: activeText,
      containsSourceEmoji: /[❌🗓🛠🥀📬]/u.test(activeText),
      emojiDisplay: emoji ? getComputedStyle(emoji).display : "",
      bulletHidden: hidden,
      mask,
      boxW,
      boxH,
      fontSize,
      expectedSlot: fontSize * 0.95,
      geometry: box,
      ink: pseudo.backgroundColor,
      opacity: parseFloat(pseudo.opacity),
      headerWeight: headerStyle ? headerStyle.fontWeight : "",
      headerColor: headerStyle ? headerStyle.color : "",
      folded: row.classList.contains("is-collapsed")
        || Boolean(row.querySelector(".cm-fold-indicator.is-collapsed")),
      after: getComputedStyle(row, "::after").content,
    };
  });
  const findTextRow = (needle) => {
    const candidates = [...root.querySelectorAll(isLive ? ".cm-line" : ".markdown-preview-view li")];
    return candidates.find((row) => (row.textContent || "").includes(needle)) || null;
  };
  const note = findTextRow("Ordinary note stays dotted");
  const noteMarker = note && (isLive
    ? note.querySelector(".cm-formatting-list .list-bullet")
    : note.querySelector(":scope > .list-bullet"));
  const noteMarkerStyle = noteMarker ? getComputedStyle(noteMarker) : null;
  const nativeMarker = note ? getComputedStyle(note, "::marker") : null;
  const req = root.querySelector('[data-bob-req="true"]');
  const drawer = root.querySelector('[data-bob-drawer="true"]');
  let diamond = null;
  if (req) {
    const target = req.querySelector("input.task-list-item-checkbox")
      || req.querySelector(".bob-req-mark")
      || req;
    const style = getComputedStyle(target, "::before");
    const width = parseFloat(style.width) || 0;
    const height = parseFloat(style.height) || 0;
    const size = parseFloat(getComputedStyle(target).fontSize) || 16;
    const image = style.webkitMaskImage || style.maskImage || style.mask;
    const match = String(image || "").match(/url\(["']?(.*?)["']?\)/);
    if (match && width && height) {
      let svgText = match[1];
      try { if (svgText.includes("%3C")) svgText = decodeURIComponent(svgText); } catch (_) {}
      const start = svgText.indexOf("<svg");
      if (start >= 0) {
        const doc = new DOMParser().parseFromString(svgText.slice(start), "image/svg+xml");
        const svg = doc.querySelector("svg");
        if (svg) {
          const vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
          const stroke = parseFloat(svg.getAttribute("stroke-width"));
          if (vb.length === 4 && stroke > 0) {
            diamond = {
              renderedStrokeEm: stroke * Math.min(width / vb[2], height / vb[3]) / size,
            };
          }
        }
      }
    }
  }
  return {
    rows,
    live: isLive,
    activeMode,
    noteVisible: noteMarkerStyle
      ? noteMarkerStyle.opacity !== "0" && noteMarkerStyle.color !== "rgba(0, 0, 0, 0)"
      : Boolean(nativeMarker && nativeMarker.color !== "rgba(0, 0, 0, 0)"),
    req: Boolean(req),
    drawer: Boolean(drawer),
    diamond,
    bodyGate: document.body.classList.contains("bob-task-anatomy-marks"),
  };
}

async function toggleReadingFold(client, kind) {
  const target = await evaluate(client, (wantedKind) => {
    const row = [...window.app.workspace.activeLeaf.view.contentEl.querySelectorAll(
      'li[data-bob-anatomy-role="log-header"]',
    )].find((candidate) =>
      candidate.getAttribute("data-bob-anatomy-kind") === wantedKind
      && candidate.getAttribute("data-bob-anatomy-owner-state") === "open",
    );
    const control = row && row.querySelector(".collapse-indicator, .collapse-icon");
    if (!control) return null;
    const rect = control.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: rect.width, height: rect.height };
  }, kind);
  assert.ok(target && target.width > 0 && target.height > 0, "Reading view exposes a native log fold control");
  await client.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: target.x, y: target.y });
  await client.call("Input.dispatchMouseEvent", { type: "mousePressed", x: target.x, y: target.y, button: "left", clickCount: 1 });
  await client.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: target.x, y: target.y, button: "left", clickCount: 1 });
  await pause(450);
}

async function captureShot(client, args, entry) {
  if (!args || !args.report) return null;
  const filename = path.join(path.dirname(path.resolve(args.report)), "anatomy-" + entry.theme + "-" + entry.mode + ".png");
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const shot = await client.call("Page.captureScreenshot", { format: "png" });
  const bytes = Buffer.from(shot.data, "base64");
  fs.writeFileSync(filename, bytes);
  assert.ok(bytes.length > 800, "screenshot is empty");
  assert.equal(bytes[0], 0x89, "screenshot is not a PNG");
  return filename;
}

async function run(client, entry, { setDoc, setMode, waitFor, args }) {
  await client.call("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 1050, deviceScaleFactor: 1, mobile: false,
  });
  await client.evaluate("(async () => { const file = window.app.vault.getAbstractFileByPath('task-reqs-fixture.md'); if (!file) return { ok: false }; const leaf = window.app.workspace.getLeaf(false); await leaf.openFile(file, { state: { mode: 'source', source: false } }); window.app.workspace.setActiveLeaf(leaf, { focus: true }); const view = leaf.view; if (view && view.editor && view.editor.focus) view.editor.focus(); return { ok: !!(view && view.editor) }; })()");
  await pause(400);
  await evaluate(client, async ({ theme }) => {
    document.body.classList.toggle("theme-dark", theme === "dark");
    document.body.classList.toggle("theme-light", theme === "light");
    const view = window.app.workspace.activeLeaf.view;
    await view.setState({ ...view.getState(), mode: "source", source: false }, { history: false });
    const plugin = window.app.plugins.plugins["bob-ledger-tools"];
    if (!plugin || typeof plugin.toggleTaskAnatomyMarks !== "function") {
      throw new Error("bob-ledger-tools anatomy marks did not load");
    }
    if (plugin.taskAnatomyMarksEnabled === false) await plugin.toggleTaskAnatomyMarks();
    if (plugin.taskReqMarksEnabled === false) plugin.toggleTaskReqMarks();
    if (plugin.taskDrawerMarksEnabled === false) plugin.toggleTaskDrawerMarks();
  }, entry);
  await setMode(client, false, true);
  await pause(300);
  const scheduleLine = SOURCE.split("\n").findIndex((line) => line.includes("SCHEDULE LOG"));
  await setDoc(client, SOURCE, [2, 0]);
  if (entry.mode === "reading") {
    await evaluate(client, async () => {
      const view = window.app.workspace.activeLeaf.view;
      await view.save();
      await view.setState({ ...view.getState(), mode: "preview" }, { history: false });
    });
  }
  await waitFor(client, "(" + pageRows.toString() + ")()", (state) =>
    state && state.rows && state.rows.filter((row) => row.role === "log-header").length === 6
      && state.rows.filter((row) => row.role === "log-entry").length === 7,
  "all log rows annotated", 12000);
  await client.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
  await pause(200);
  const state = await evaluate(client, pageRows);
  const evidence = {
    theme: entry.theme,
    mode: entry.mode,
    live: state.live,
    activeMode: state.activeMode,
    bodyGate: state.bodyGate,
    rows: state.rows.map((row) => ({
      role: row.role, kind: row.kind, state: row.state, count: row.count,
      bulletHidden: row.bulletHidden, containsSourceEmoji: row.containsSourceEmoji,
      emojiDisplay: row.emojiDisplay, mask: row.mask, boxW: row.boxW, boxH: row.boxH,
      expectedSlot: row.expectedSlot, geometry: row.geometry, ink: row.ink,
      opacity: row.opacity, headerWeight: row.headerWeight, folded: row.folded, after: row.after,
    })),
    noteVisible: state.noteVisible,
    req: state.req,
    drawer: state.drawer,
    diamond: state.diamond,
  };
  try {
    await captureShot(client, args, entry);
    assert.equal(state.bodyGate, true);
    assert.equal(state.live, entry.mode === "live");
    assert.equal(state.noteVisible, true, "authored note bullets keep their native dot");
    assert.equal(state.req, true, "the existing requirement mark remains present");
    assert.equal(state.drawer, true, "the existing drawer tray remains present");
    assert.ok(state.diamond && state.diamond.renderedStrokeEm > 0, "diamond stroke is available");
    const byKey = new Map(state.rows.map((row) => [row.role + "/" + row.kind + "/" + row.state, row]));
    const expectedHeaders = [
      ["schedule", "open", "2"],
      ["work", "open", "1"],
      ["rotten", "open", "1"],
      ["reopen", "open", "1"],
      ["schedule", "done", "1"],
      ["cancel", "cancelled", "1"],
    ];
    for (const [kind, ownerState, count] of expectedHeaders) {
      const row = byKey.get("log-header/" + kind + "/" + ownerState);
      assert.ok(row, "missing " + kind + " log header for " + ownerState);
      assert.equal(row.count, count, kind + " direct folded-entry count");
      assert.ok(row.bulletHidden, kind + " header native dot is hidden");
      assert.ok(row.geometry && row.geometry.viewBox === "0 0 16 16", kind + " SVG uses the 16×16 family");
      assert.equal(row.geometry.stroke, 1.75, kind + " SVG stroke width");
      const strokeDelta = Math.abs(row.geometry.renderedStrokeEm - state.diamond.renderedStrokeEm)
        / state.diamond.renderedStrokeEm;
      assert.ok(strokeDelta <= 0.05, kind + " glyph stroke is within 5% of the diamond");
      if (ownerState === "open") {
        assert.ok(row.headerWeight === "600" || row.headerWeight === "bold", kind + " label is semibold");
        assert.equal(row.containsSourceEmoji, false, kind + " leading emoji is hidden at rest");
        if (entry.mode === "reading") assert.equal(row.emojiDisplay, "none", kind + " Reading-view emoji wrapper is hidden");
      } else {
        assert.ok(row.opacity <= 0.6, kind + " closed-owner glyph is faded");
      }
    }
    const entries = state.rows.filter((row) => row.role === "log-entry");
    assert.equal(entries.length, 7);
    assert.ok(entries.every((row) => row.bulletHidden), "every log entry hides the native dot");
    assert.ok(entries.every((row) => row.geometry && row.geometry.stroke === 1.75), "every log entry uses the shared tick family");
    assert.ok(
      state.rows.filter((row) => row.role === "link" || row.role === "wire").length >= 7,
      "link and Gmail wire rows receive role attributes",
    );
    assert.ok(
      state.rows.filter((row) => row.role === "link" || row.role === "wire").every((row) => !row.bulletHidden),
      "link and wire appearance is unchanged in this phase",
    );
    const openHeader = state.rows.find((row) => row.role === "log-header" && row.kind === "schedule" && row.state === "open");
    const openEntry = entries.find((row) => row.state === "open");
    assert.ok(openHeader.opacity > openEntry.opacity, "log header ink outranks the faint timeline tick");

    if (entry.mode === "live") {
      const sourceLine = SOURCE.split("\n")[scheduleLine];
      assert.match(sourceLine, /🗓️ \*\*SCHEDULE LOG\*\*/, "source keeps the log emoji and bold delimiters");
      await evaluate(client, (line) => {
        const view = window.app.workspace.activeLeaf.view;
        view.editor.setCursor({ line, ch: 8 });
        view.editor.focus();
      }, scheduleLine);
      await pause(400);
      const caret = await evaluate(client, pageRows);
      const caretHeader = caret.rows.find((row) => row.role === "log-header" && row.kind === "schedule" && row.state === "open");
      assert.ok(caretHeader && caretHeader.containsSourceEmoji, "caret line restores its leading emoji");
      assert.equal(caretHeader.bulletHidden, false, "caret line restores the native marker");
    }

    if (entry.mode === "live") {
      await evaluate(client, (line) => {
        const view = window.app.workspace.activeLeaf.view;
        view.editor.setCursor({ line, ch: 8 });
      }, scheduleLine);
      await client.evaluate('window.app.commands.executeCommandById("editor:toggle-fold")');
    } else {
      await toggleReadingFold(client, "schedule");
    }
    await waitFor(client, "(" + pageRows.toString() + ")()", (next) => {
      const folded = next && next.rows && next.rows.find((row) =>
        row.role === "log-header" && row.kind === "schedule" && row.state === "open",
      );
      return folded && folded.folded && folded.after.includes("2");
    }, "folded log header shows its direct-entry count", 8000);
    if (entry.mode === "live") {
      await client.evaluate('window.app.commands.executeCommandById("editor:toggle-fold")');
    } else {
      await toggleReadingFold(client, "schedule");
    }
    await pause(250);

    const beforeOff = await evaluate(client, async () => {
      const view = window.app.workspace.activeLeaf.view;
      if (view.getMode && view.getMode() === "source") await view.save();
      return window.app.vault.read(view.file);
    });
    assert.equal(beforeOff, SOURCE, "task anatomy rendering does not change saved Markdown");
    await evaluate(client, async () => {
      await window.app.plugins.plugins["bob-ledger-tools"].toggleTaskAnatomyMarks();
    });
    await pause(600);
    const off = await evaluate(client, pageRows);
    assert.equal(off.bodyGate, false, "toggle-off removes the body gate");
    assert.equal(off.rows.length, 0, "toggle-off removes every anatomy row attribute");
    const restoredEmoji = await evaluate(client, () => {
      const root = window.app.workspace.activeLeaf.view.contentEl;
      const target = [...root.querySelectorAll(".cm-line, .markdown-preview-view li")]
        .find((row) => (row.textContent || "").includes("SCHEDULE LOG"));
      return Boolean(target && target.textContent.includes("🗓️"));
    });
    assert.equal(restoredEmoji, true, "toggle-off restores raw header emoji");
    const afterOff = await evaluate(client, async () => {
      const view = window.app.workspace.activeLeaf.view;
      return window.app.vault.read(view.file);
    });
    assert.equal(afterOff, beforeOff, "toggle-off leaves Markdown unchanged");
    await evaluate(client, async () => {
      await window.app.plugins.plugins["bob-ledger-tools"].toggleTaskAnatomyMarks();
    });
    await waitFor(client, "(" + pageRows.toString() + ")().rows.length", (length) => length >= 13, "toggle-on reannotates rows", 8000);
    return JSON.stringify(evidence);
  } catch (error) {
    error.message = (error.message || String(error)) + "\nTask anatomy diagnostics: " + JSON.stringify(evidence);
    throw error;
  }
}

module.exports = { CASES, SOURCE, pageRows, run };
