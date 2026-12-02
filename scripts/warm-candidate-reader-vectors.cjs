// Shared fixtures for the warm candidate reader twins. Both plugin test
// suites consume these vectors so nav and cycler prove identical behavior
// on identical inputs.
"use strict";

const TASK_LINE_RE = /^[-*+]\s+\[([^\]\n])\]/;
const BLOCK_ID_RE = /\^([A-Za-z0-9-]+)(?=\s|$)/;
const ID_FIELD_RE = /\[id::\s*([^\]\n]+?)\s*\]/;
const WIKILINK_RE = /\[\[([^\]#|\n]+?)(?:#\^([A-Za-z0-9-]+))?(?:\|[^\]\n]*)?\]\]/g;

function fixtureRecognize(text) {
  const source = String(text == null ? "" : text);
  const tasks = [];
  const blockIds = [];
  const ids = [];
  const links = [];
  for (const line of source.split(/\r?\n/)) {
    const task = TASK_LINE_RE.exec(line);
    if (task) {
      tasks.push({ status: task[1], line });
    }
    const block = BLOCK_ID_RE.exec(line);
    if (block) {
      blockIds.push(block[1]);
    }
    const id = ID_FIELD_RE.exec(line);
    if (id) {
      ids.push(id[1].trim());
    }
  }
  WIKILINK_RE.lastIndex = 0;
  let match = null;
  while ((match = WIKILINK_RE.exec(source)) !== null) {
    links.push({ target: match[1].trim(), blockId: match[2] || null });
  }
  return { tasks, blockIds, ids, links };
}

function fixtureHintFor(path, notes, { stale = false, missing = false } = {}) {
  if (missing) {
    return null;
  }
  const text = notes.get(path);
  if (typeof text !== "string") {
    return null;
  }
  const recognized = fixtureRecognize(stale ? "" : text);
  return {
    hasListItems: recognized.tasks.length > 0,
    hasBlocks: recognized.blockIds.length > 0,
    hasLinks: recognized.links.length > 0,
  };
}

const FIXTURE_NOTES = Object.freeze({
  "Owner.md": [
    "- [?] #task Owner [dependsOn:: Prerequisite__prerequisite] ^owner",
    "  - \u26d3\ufe0f **DEPENDS ON:** [[Prerequisite#^prerequisite]]",
  ].join("\n"),
  "Prerequisite.md": "- [ ] #task Prerequisite [id:: Prerequisite__prerequisite] ^prerequisite\n",
  "Dependent.md": [
    "- [ ] #task Dependent [dependsOn:: Owner__owner] ^dependent",
    "  - \u26d3\ufe0f **DEPENDS ON:** [[Owner#^owner]]",
  ].join("\n"),
  // A pure link-only note matters for inbound references even though it
  // carries no task checkbox.
  "LinkOnly.md": "See [[Prerequisite#^prerequisite]] for context.\n",
  // Closed and archived prerequisites stay resolvable: the reader imposes
  // no done/ exclusion of its own.
  "done/Closed.md": "- [x] #task Closed ^closed\n",
  "archive/Old.md": "- [ ] #task Archived ^archived\n",
  // A hidden duplicate shares Prerequisite's identity on purpose.
  "Shadow.md": "- [ ] #task Shadow [id:: Prerequisite__prerequisite] ^shadow\n",
  "notes/unrelated-0000.md": "Unrelated prose record 0.\n",
  "notes/unrelated-0001.md": "Unrelated prose record 1.\n",
});

function fixtureNotes() {
  return new Map(Object.entries(FIXTURE_NOTES));
}

module.exports = {
  fixtureRecognize,
  fixtureHintFor,
  fixtureNotes,
  FIXTURE_NOTES,
};
