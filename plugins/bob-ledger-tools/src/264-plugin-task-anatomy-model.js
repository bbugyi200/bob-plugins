// --- Task anatomy forest (TA vectors) --------------------------------------
// Pure reader twin of bob-cli `src/native/task_anatomy.rs`: one role per
// list line inside every `#task` block. bob-cli owns the model and the
// shared `tests/fixtures/task_anatomy/vectors.json` vectors; the plugin
// copy under `scripts/fixtures/task_anatomy/` stays byte-identical and a
// unit test runs every TA case through this forest.
//
// Composition (all ledger-tools-local, no navigation copy: fragments share
// one script scope, so a copied navigation twin would collide on global
// names):
// - req rows come from the ledger req forest (`139-task-reqs.js`);
// - drawer headers come from the contextual drawer twin (`138a-...`);
// - managed-link, log-marker, and wire grammars are ported here from the
//   same Rust authorities the cycler lines-twin ports (`task_children`,
//   `capture::parse_managed_task_log_marker`, `gmail::sync::scan`), with
//   `taskAnatomy` names so nothing collides.
// Like the drawer model, this forest never throws: every entry point catches
// and answers with an empty forest.

const TASK_ANATOMY_DEFAULT_FILTER = "#task";
const TASK_ANATOMY_DEFAULT_GMAIL_FOLDER = "mail";
// Rust `char::is_whitespace` (Unicode White_Space). JS `\s` differs on
// U+0085 and U+FEFF, so the twin never uses `\s` for indentation scans.
// The global flag lives only on the replace pattern; match and split use
// the non-global form so no `lastIndex` state leaks between calls.
const TASK_ANATOMY_WHITESPACE_CLASS =
  "\\t\\n\\u000b\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const TASK_ANATOMY_LEADING_WHITESPACE_RE = new RegExp(
  `^[${TASK_ANATOMY_WHITESPACE_CLASS}]+`,
);
const TASK_ANATOMY_WHITESPACE_RUN_RE = new RegExp(
  `[${TASK_ANATOMY_WHITESPACE_CLASS}]+`,
  "g",
);
const TASK_ANATOMY_WHITESPACE_SPLIT_RE = new RegExp(
  `[${TASK_ANATOMY_WHITESPACE_CLASS}]+`,
);
const TASK_ANATOMY_DEPENDENCY_EMOJI = ["⛓️", "⛓", "🔗"];
const TASK_ANATOMY_DEPENDENCY_LABELS = ["DEPENDS ON", "DEPENDENCIES"];
const TASK_ANATOMY_BLOCKS_EMOJI = ["🧱", "🚧", "⛓️", "⛓"];
const TASK_ANATOMY_BLOCKS_LABELS = ["BLOCKS", "BLOCKING"];
const TASK_ANATOMY_MOVED_EMOJI = "🧱";
const TASK_ANATOMY_RELATION_EMOJI = ["🪢", "🔗"];
const TASK_ANATOMY_LINKS_LABELS = ["LINKS", "LINKS TO"];
const TASK_ANATOMY_LINKED_FROM_LABELS = ["LINKED FROM", "BACKLINKS"];
const TASK_ANATOMY_SCHEDULE_LOG_EMOJI = "🗓️";
const TASK_ANATOMY_WORK_LOG_EMOJI = "🛠️";
const TASK_ANATOMY_ROTTEN_LOG_EMOJI = "🥀";
const TASK_ANATOMY_REOPEN_LOG_EMOJI = "📬";
const TASK_ANATOMY_MANAGED_LOG_LABELS = [
  ["SCHEDULE LOG", "schedule"],
  ["Schedule log", "schedule"],
  ["WORK LOG", "work"],
  ["Work log", "work"],
  ["ROTTEN LOG", "rotten"],
  ["Rotten log", "rotten"],
  ["REOPEN LOG", "reopen"],
  ["Reopen log", "reopen"],
];

const TASK_ANATOMY_DOC_MODELS = new WeakMap();

function taskAnatomyOptions(options) {
  try {
    const source =
      options && typeof options === "object" ? options : {};
    const globalFilter =
      typeof source.globalFilter === "string"
        ? source.globalFilter
        : typeof source.global_filter === "string"
          ? source.global_filter
          : TASK_ANATOMY_DEFAULT_FILTER;
    const gmailFolder =
      typeof source.gmailFolder === "string"
        ? source.gmailFolder
        : typeof source.gmail_folder === "string"
          ? source.gmail_folder
          : TASK_ANATOMY_DEFAULT_GMAIL_FOLDER;
    return { globalFilter, gmailFolder };
  } catch (error) {
    return {
      globalFilter: TASK_ANATOMY_DEFAULT_FILTER,
      gmailFolder: TASK_ANATOMY_DEFAULT_GMAIL_FOLDER,
    };
  }
}

// `note_tasks::note_lines`: byte spans over the raw contents. `text` sheds a
// single trailing `\n` and then a single trailing `\r`; `end` keeps the
// terminator so block extents compare exactly like the Rust byte offsets.
function taskAnatomyLineSpans(contents) {
  const text = String(contents == null ? "" : contents);
  const spans = [];
  let start = 0;
  let utf8 = 0;
  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline < 0 ? text.length : newline + 1;
    let bodyEnd = newline < 0 ? end : newline;
    if (bodyEnd > start && text[bodyEnd - 1] === "\r") bodyEnd -= 1;
    const rawUtf8 = drawer_utf8_length(text.slice(start, end));
    spans.push({
      start: utf8,
      end: utf8 + rawUtf8,
      text: text.slice(start, bodyEnd),
    });
    utf8 += rawUtf8;
    if (newline < 0) break;
    start = newline + 1;
  }
  return spans;
}

// `capture::leading_spaces_or_tabs_len`: spaces and tabs are one byte each.
function taskAnatomyIndentBytes(line) {
  const text = String(line == null ? "" : line);
  let indent = 0;
  while (text[indent] === " " || text[indent] === "\t") indent += 1;
  return indent;
}

// `capture::list_item_body`, reduced to what the forest needs: byte indent
// plus the item body. A marker without trailing whitespace is not a list
// item.
function taskAnatomyListItem(line) {
  const text = String(line == null ? "" : line);
  const indent = taskAnatomyIndentBytes(text);
  const afterIndent = text.slice(indent);
  let markerLength = 0;
  const first = afterIndent[0];
  if (first === "-" || first === "*" || first === "+") {
    markerLength = 1;
  } else {
    let digits = 0;
    while (
      digits < afterIndent.length &&
      afterIndent[digits] >= "0" &&
      afterIndent[digits] <= "9"
    ) {
      digits += 1;
    }
    if (
      digits > 0 &&
      (afterIndent[digits] === "." || afterIndent[digits] === ")")
    ) {
      markerLength = digits + 1;
    }
  }
  if (!markerLength) return null;
  const gap = afterIndent.slice(markerLength);
  let spaces = 0;
  while (gap[spaces] === " " || gap[spaces] === "\t") spaces += 1;
  if (!spaces) return null;
  return { indent, body: gap.slice(spaces) };
}

function taskAnatomySplitWhitespace(text) {
  return String(text == null ? "" : text)
    .split(TASK_ANATOMY_WHITESPACE_SPLIT_RE)
    .filter((token) => token !== "");
}

function taskAnatomyIsBlank(text) {
  return (
    String(text == null ? "" : text).replace(
      TASK_ANATOMY_WHITESPACE_RUN_RE,
      "",
    ) === ""
  );
}

// `markdown::fence_marker`: at most three leading spaces, then three or more
// backticks or tildes. A tab indent is not a fence indent.
function taskAnatomyFenceMarker(line) {
  const text = String(line == null ? "" : line);
  let spaces = 0;
  while (text[spaces] === " ") spaces += 1;
  if (spaces > 3) return null;
  const rest = text.slice(spaces);
  const character = rest[0];
  if (character !== "`" && character !== "~") return null;
  let length = 0;
  while (rest[length] === character) length += 1;
  return length >= 3 ? { character, length } : null;
}

// `markdown::closes_fence`.
function taskAnatomyClosesFence(line, open) {
  if (!open) return false;
  const marker = taskAnatomyFenceMarker(line);
  if (!marker) return false;
  const trimmed = String(line == null ? "" : line).trimStart();
  return (
    marker.character === open.character &&
    marker.length >= open.length &&
    trimmed.slice(marker.length).trim() === ""
  );
}

// `markdown::fenced_lines` over `start..logical.length`.
function taskAnatomyFencedLines(logical, start) {
  const from = Number.isInteger(start) && start > 0 ? start : 0;
  const fenced = new Set();
  let open = null;
  for (let index = from; index < logical.length; index += 1) {
    if (open) {
      fenced.add(index);
      if (taskAnatomyClosesFence(logical[index], open)) open = null;
    } else {
      const marker = taskAnatomyFenceMarker(logical[index]);
      if (marker) {
        fenced.add(index);
        open = marker;
      }
    }
  }
  return fenced;
}

// `markdown::strictly_closed_frontmatter_end`.
function taskAnatomyFrontmatterEnd(logical) {
  if (
    !logical.length ||
    String(logical[0]).trimEnd() !== "---"
  ) {
    return null;
  }
  for (let index = 1; index < logical.length; index += 1) {
    if (String(logical[index]).trimEnd() === "---") return index;
  }
  return null;
}

// `markdown::is_blockquote_line`: up to three spaces, then `>`.
function taskAnatomyIsBlockquoteLine(line) {
  const text = String(line == null ? "" : line);
  let spaces = 0;
  while (text[spaces] === " ") spaces += 1;
  if (spaces > 3) return false;
  return text.slice(spaces)[0] === ">";
}

// `note_tasks::parse_task_line`: a `- [` checkbox whose body carries the
// global filter as a whole token. Only `-` bullets open tasks.
function taskAnatomyParseTaskLine(line, globalFilter) {
  const text = String(line == null ? "" : line);
  const indent =
    (text.match(TASK_ANATOMY_LEADING_WHITESPACE_RE) || [""])[0];
  const afterIndent = text.slice(indent.length);
  if (!afterIndent.startsWith("- [")) return null;
  const point = Array.from(afterIndent.slice(3))[0];
  if (point === undefined) return null;
  const afterStatus = afterIndent.slice(3 + point.length);
  if (!afterStatus.startsWith("] ")) return null;
  const body = afterStatus.slice(2);
  if (
    globalFilter !== "" &&
    !taskAnatomySplitWhitespace(body).includes(globalFilter)
  ) {
    return null;
  }
  return { indentation: indent, statusSymbol: point, body };
}

// `note_tasks::task_block_extent`: indentation compares in UTF-8 bytes.
// Blank lines bridge only past deeper content.
function taskAnatomyTaskExtent(texts, taskIndex, taskIndentation) {
  const indentBytes = (index) =>
    drawer_utf8_length(
      (String(texts[index]).match(TASK_ANATOMY_LEADING_WHITESPACE_RE) ||
        [""])[0],
    );
  let index = taskIndex + 1;
  let lastConsumed = taskIndex;
  while (index < texts.length) {
    if (taskAnatomyIsBlank(texts[index])) {
      let next = index + 1;
      while (next < texts.length && taskAnatomyIsBlank(texts[next])) {
        next += 1;
      }
      if (
        next < texts.length &&
        indentBytes(next) > taskIndentation
      ) {
        lastConsumed = index;
        index += 1;
        continue;
      }
      break;
    }
    if (indentBytes(index) <= taskIndentation) break;
    lastConsumed = index;
    index += 1;
  }
  return lastConsumed;
}

// `note_tasks::scan`, reduced to what the anatomy forest reads: line index,
// owner state, and byte block end. Fences follow the raw lines over the
// post-frontmatter range, exactly like the Rust scan.
function taskAnatomyScan(spans, texts, globalFilter) {
  const frontmatterEnd = taskAnatomyFrontmatterEnd(texts);
  const scanStart = frontmatterEnd === null ? 0 : frontmatterEnd + 1;
  const fenced = taskAnatomyFencedLines(texts, scanStart);
  const tasks = [];
  for (let lineIndex = 0; lineIndex < texts.length; lineIndex += 1) {
    if (
      (frontmatterEnd !== null && lineIndex <= frontmatterEnd) ||
      fenced.has(lineIndex)
    ) {
      continue;
    }
    const parsed = taskAnatomyParseTaskLine(texts[lineIndex], globalFilter);
    if (!parsed) continue;
    const lastConsumed = taskAnatomyTaskExtent(
      texts,
      lineIndex,
      drawer_utf8_length(parsed.indentation),
    );
    tasks.push({
      lineIndex,
      ownerState:
        parsed.statusSymbol === "x" || parsed.statusSymbol === "X"
          ? "done"
          : parsed.statusSymbol === "-"
            ? "cancelled"
            : "open",
      blockEnd: spans[lastConsumed].end,
      blockLastLine: lastConsumed,
    });
  }
  return tasks;
}

// The shared head of the Depends-On, Blocks, and relation parsers: list
// marker, optional tolerated emoji, `**LABEL**` with an optional colon. Every
// recognized label is a managed line, malformed or not.
function taskAnatomyManagedHeader(line, emojis, labels) {
  const item = taskAnatomyListItem(line);
  if (!item) return null;
  let rest = item.body.replace(/^[ \t]+/, "");
  for (const emoji of emojis) {
    if (rest.startsWith(emoji)) {
      rest = rest.slice(emoji.length).replace(/^[ \t]+/, "");
      break;
    }
  }
  if (!rest.startsWith("**")) return null;
  const body = rest.slice(2);
  const close = body.indexOf("**");
  if (close === -1) return null;
  const raw = body.slice(0, close);
  const label = raw.endsWith(":") ? raw.slice(0, -1) : raw;
  if (!labels.includes(label)) return null;
  const after = body.slice(close + 2);
  const tail = after.startsWith(":") ? after.slice(1) : after;
  return {
    label,
    malformed: tail !== "" && tail[0] !== " " && tail[0] !== "\t",
  };
}

function taskAnatomyIsDependencyLine(line) {
  return (
    taskAnatomyManagedHeader(
      line,
      TASK_ANATOMY_DEPENDENCY_EMOJI,
      TASK_ANATOMY_DEPENDENCY_LABELS,
    ) !== null
  );
}

function taskAnatomyIsBlocksLine(line) {
  return (
    taskAnatomyManagedHeader(
      line,
      TASK_ANATOMY_BLOCKS_EMOJI,
      TASK_ANATOMY_BLOCKS_LABELS,
    ) !== null
  );
}

// MOVED is a managed frozen record only in its writer glyph-and-label form:
// a bare 🧱 (no VS16), spaces, then `**MOVED:**`.
function taskAnatomyIsMovedLine(line) {
  const item = taskAnatomyListItem(line);
  if (!item) return false;
  const rest = item.body.replace(/^[ \t]+/, "");
  if (!rest.startsWith(TASK_ANATOMY_MOVED_EMOJI)) return false;
  const after = rest
    .slice(TASK_ANATOMY_MOVED_EMOJI.length)
    .replace(/^[ \t]+/, "");
  return after.startsWith("**MOVED:**");
}

// A malformed relation header reads as both a LINKS and a LINKED FROM line,
// as `task_relations::parse_header` returns `Err` before the kind check.
function taskAnatomyRelationHeader(line) {
  return taskAnatomyManagedHeader(
    line,
    TASK_ANATOMY_RELATION_EMOJI,
    TASK_ANATOMY_LINKS_LABELS.concat(TASK_ANATOMY_LINKED_FROM_LABELS),
  );
}

function taskAnatomyIsLinksLine(line) {
  const header = taskAnatomyRelationHeader(line);
  return (
    header !== null &&
    (header.malformed || TASK_ANATOMY_LINKS_LABELS.includes(header.label))
  );
}

function taskAnatomyIsSubprojectsLine(line) {
  const item = taskAnatomyListItem(line);
  if (!item) return false;
  let rest = item.body.replace(/^[ \t]+/, "");
  if (rest.startsWith("🧩")) {
    rest = rest.slice("🧩".length).replace(/^[ \t]+/, "");
  }
  return (
    rest.includes("**Sub-projects:**") || rest.includes("**Sub-projects**")
  );
}

// `task_dependencies::is_managed_link_line`.
function taskAnatomyIsManagedLinkLine(line) {
  return (
    taskAnatomyIsDependencyLine(line) ||
    taskAnatomyIsBlocksLine(line) ||
    taskAnatomyIsMovedLine(line) ||
    taskAnatomyRelationHeader(line) !== null
  );
}

// `task_dependencies::blocks::is_cancel_log`.
function taskAnatomyIsCancelLog(line) {
  const item = taskAnatomyListItem(line);
  if (!item) return false;
  const body = item.body.replace(/^[ \t]+/, "");
  return body.startsWith("❌") && body.includes("CANCEL LOG");
}

function taskAnatomyManagedLogLabel(rest) {
  if (!rest.startsWith("**")) return null;
  const afterOpen = rest.slice(2);
  for (const [label, kind] of TASK_ANATOMY_MANAGED_LOG_LABELS) {
    if (!afterOpen.startsWith(label)) continue;
    let afterLabel = afterOpen.slice(label.length);
    if (afterLabel.startsWith(":")) afterLabel = afterLabel.slice(1);
    if (!afterLabel.startsWith("**")) continue;
    if (/^[ \t]*$/.test(afterLabel.slice(2))) return kind;
  }
  return null;
}

function taskAnatomyStripLogEmoji(rest, emoji, optionalVariation) {
  if (!rest.startsWith(emoji)) return null;
  let after = rest.slice(emoji.length);
  if (optionalVariation && after.startsWith("️")) after = after.slice(1);
  const gap = (after.match(/^[ \t]+/) || [""])[0].length;
  return gap > 0 ? after.slice(gap) : null;
}

// `capture::parse_managed_task_log_marker`: `schedule`, `work`, `rotten`,
// `reopen`, or null. A present emoji must agree with the label (so a 🗓️
// emoji on a Rotten label is no marker at all). Cancel Log is separate.
function taskAnatomyManagedLogKind(line) {
  const item = taskAnatomyListItem(line);
  if (!item) return null;
  const rest = item.body;
  const pairs = [
    [TASK_ANATOMY_SCHEDULE_LOG_EMOJI, "schedule", false],
    [TASK_ANATOMY_WORK_LOG_EMOJI, "work", false],
    [TASK_ANATOMY_ROTTEN_LOG_EMOJI, "rotten", true],
    [TASK_ANATOMY_REOPEN_LOG_EMOJI, "reopen", false],
  ];
  for (const [emoji, expected, optionalVariation] of pairs) {
    const after = taskAnatomyStripLogEmoji(rest, emoji, optionalVariation);
    if (after !== null) {
      const kind = taskAnatomyManagedLogLabel(after);
      return kind === expected ? kind : null;
    }
  }
  return taskAnatomyManagedLogLabel(rest);
}

// `gmail::sync::scan::link_only_bullet`: the inner text of a bullet that
// holds exactly one wikilink. Only `-`, `*`, `+` bullets count, and the
// marker must be followed by a space or tab.
function taskAnatomyLinkOnlyBullet(line) {
  const text = String(line == null ? "" : line);
  const trimmed = text.replace(/^[ \t]+/, "");
  const marker = trimmed[0];
  if (marker !== "-" && marker !== "*" && marker !== "+") return null;
  const after = trimmed.slice(1);
  if (after === "" || (after[0] !== " " && after[0] !== "\t")) return null;
  const content = after.trim();
  if (!content.startsWith("[[") || !content.endsWith("]]")) return null;
  const inner = content.slice(2, -2);
  return !inner.includes("[[") && !inner.includes("]]") ? inner : null;
}

// `gmail::sync::scan::link_target`: the note a wikilink's inner text points
// at. The alias, any `#heading` or `#^block` subpath, a table-escaped pipe,
// and a vault-root `/` are dropped. Same-note links name no other note.
function taskAnatomyWikilinkTarget(inner) {
  const beforePipe = String(inner).split("|")[0];
  const unescaped = beforePipe.endsWith("\\")
    ? beforePipe.slice(0, -1)
    : beforePipe;
  const beforeHash = unescaped.split("#")[0];
  const trimmed = beforeHash.trim();
  const rooted = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;
  const target = rooted.trim();
  return target === "" ? null : target;
}

// `task_children::is_gmail_wire_bullet_in_folder`: a direct link-only child
// whose single wikilink target sits under the Gmail folder. The pure rule
// knows the canonical writer form; a hand-written basename link the folder
// cannot see stays an honest note.
function taskAnatomyIsGmailWireBullet(line, gmailFolder) {
  const folder =
    typeof gmailFolder === "string"
      ? gmailFolder
      : TASK_ANATOMY_DEFAULT_GMAIL_FOLDER;
  if (folder === "") return false;
  const inner = taskAnatomyLinkOnlyBullet(line);
  if (inner === null) return false;
  const target = taskAnatomyWikilinkTarget(inner);
  if (target === null) return false;
  return target.startsWith(`${folder}/`);
}

// `task_reqs::checkbox_mark_without_filter` over this fragment's list items:
// a checkbox list item that does not carry the global filter token.
function taskAnatomyCheckboxMarkWithoutFilter(line, globalFilter) {
  const item = taskAnatomyListItem(line);
  if (!item) return null;
  const parsed = taskReqParseCheckbox(item.body);
  if (!parsed) return null;
  if (
    globalFilter !== "" &&
    taskAnatomySplitWhitespace(parsed.rest).includes(globalFilter)
  ) {
    return null;
  }
  return parsed.mark;
}

// `task_children::classify_task_child_with_filter_and_gmail_folder`.
// `nestedTaskOpen` is the scanner's answer for a nested `#task` (null when
// the caller has no note context). Kinds mirror the Rust `TaskChildKind`.
function taskAnatomyClassifyChild(
  line,
  nestedTaskOpen,
  globalFilter,
  gmailFolder,
) {
  try {
    const text = String(line == null ? "" : line);
    if (taskAnatomyIsSubprojectsLine(text)) {
      return { type: "managed-link", link: "subprojects" };
    }
    if (taskAnatomyIsManagedLinkLine(text)) {
      const link = taskAnatomyIsDependencyLine(text)
        ? "depends-on"
        : taskAnatomyIsBlocksLine(text)
          ? "blocks"
          : taskAnatomyIsMovedLine(text)
            ? "moved"
            : taskAnatomyIsLinksLine(text)
              ? "links"
              : "linked-from";
      return { type: "managed-link", link };
    }
    if (taskAnatomyIsCancelLog(text)) {
      return { type: "managed-log", log: "cancel" };
    }
    const log = taskAnatomyManagedLogKind(text);
    if (log !== null) return { type: "managed-log", log };
    if (taskAnatomyIsGmailWireBullet(text, gmailFolder)) {
      return { type: "wire" };
    }
    const item = taskAnatomyListItem(text);
    if (
      item !== null &&
      globalFilter !== "" &&
      taskAnatomySplitWhitespace(item.body).includes(globalFilter)
    ) {
      // Without a note context the line is still a task boundary, never a
      // requirement.
      if (nestedTaskOpen === null || nestedTaskOpen === undefined) {
        return { type: "authored" };
      }
      return { type: "nested-task" };
    }
    if (taskAnatomyCheckboxMarkWithoutFilter(text, globalFilter) !== null) {
      return { type: "requirement" };
    }
    if (item !== null) {
      const titled = drawer_body_title(item.body);
      if (titled) {
        const key = drawer_key(titled.title);
        if (
          !drawer_is_reserved_key(key) &&
          !drawer_is_structural_h2_key(key)
        ) {
          return { type: "drawer", title: titled.title };
        }
      }
    }
    return { type: "authored" };
  } catch (error) {
    return { type: "authored" };
  }
}

// `capture::nearest_shallower_list_item_parent`, memoized per document.
function taskAnatomyDocParent(doc, childIndex) {
  if (doc.parents[childIndex] !== undefined) return doc.parents[childIndex];
  let result = null;
  const childIndent = doc.indents[childIndex];
  if (childIndex > 0 && childIndent > 0) {
    for (let index = childIndex - 1; index >= 0; index -= 1) {
      if (taskAnatomyIsBlank(doc.texts[index])) continue;
      if (doc.indents[index] >= childIndent) continue;
      if (taskAnatomyListItem(doc.texts[index]) !== null) {
        result = index;
        break;
      }
    }
  }
  doc.parents[childIndex] = result;
  return result;
}

function taskAnatomyBlockLastLine(doc, task) {
  if (Number.isInteger(task.blockLastLine)) return task.blockLastLine;
  let last = doc.spans.length - 1;
  for (let index = 0; index < doc.spans.length; index += 1) {
    if (doc.spans[index].end > task.blockEnd) {
      last = index - 1;
      break;
    }
  }
  task.blockLastLine = last;
  return last;
}

// Nearest enclosing `#task` whose block contains `lineIndex`, excluding the
// line itself when it is a nested task.
function taskAnatomyParentOwner(doc, lineIndex) {
  let owner = null;
  for (const task of doc.tasks) {
    if (task.lineIndex >= lineIndex) continue;
    if (lineIndex > taskAnatomyBlockLastLine(doc, task)) continue;
    if (owner === null || task.lineIndex > owner.lineIndex) owner = task;
  }
  return owner;
}

// `task_anatomy::depth_from_owner`: plus one per list-item ancestor.
function taskAnatomyDepthFromOwner(doc, lineIndex, ownerLine) {
  let depth = 0;
  let cursor = lineIndex;
  while (cursor !== ownerLine) {
    depth += 1;
    const parent = taskAnatomyDocParent(doc, cursor);
    if (parent === null) break;
    cursor = parent;
    if (depth > 64) break;
  }
  return Math.max(depth, 1);
}

// Walk up through list-item ancestors to the enclosing managed log header,
// stopping at the owner line or a nested task boundary.
function taskAnatomyEnclosingLogHeader(
  doc,
  lineIndex,
  ownerLine,
  globalFilter,
  gmailFolder,
) {
  let cursor = lineIndex;
  while (cursor !== null && cursor !== undefined) {
    if (cursor === ownerLine) return null;
    if (cursor !== lineIndex && doc.taskLines.has(cursor)) return null;
    const kind = taskAnatomyClassifyChild(
      doc.texts[cursor],
      null,
      globalFilter,
      gmailFolder,
    );
    if (kind.type === "managed-log") {
      return { headerLine: cursor, kind: kind.log };
    }
    cursor = taskAnatomyDocParent(doc, cursor);
  }
  return null;
}

function taskAnatomyLinkOrigin(link) {
  if (link === "depends-on" || link === "links") return "authored";
  if (link === "blocks" || link === "linked-from") return "generated";
  if (link === "moved") return "frozen";
  return "legacy";
}

function taskAnatomyClassifyLine(
  doc,
  lineIndex,
  owner,
  directKinds,
  reqLines,
  globalFilter,
  gmailFolder,
) {
  const text = doc.texts[lineIndex];
  const make = (role, kind, origin) => ({
    line: lineIndex + 1,
    lineIndex,
    owner: owner.lineIndex + 1,
    ownerLine: owner.lineIndex,
    ownerState: owner.ownerState,
    role,
    kind: kind === undefined ? null : kind,
    origin: origin === undefined ? null : origin,
    depth: taskAnatomyDepthFromOwner(doc, lineIndex, owner.lineIndex),
  });
  if (doc.taskLines.has(lineIndex)) {
    return make("subtask", null, null);
  }
  if (directKinds.has(lineIndex)) {
    const kind = directKinds.get(lineIndex);
    if (kind.type === "nested-task") return make("subtask", null, null);
    if (kind.type === "requirement") return make("req", null, null);
    if (kind.type === "drawer") return make("drawer", null, null);
    if (kind.type === "wire") return make("wire", null, null);
    if (kind.type === "managed-link") {
      return make("link", kind.link, taskAnatomyLinkOrigin(kind.link));
    }
    if (kind.type === "managed-log") {
      return make("log-header", kind.log, null);
    }
    return make("note", null, null);
  }
  if (reqLines.has(lineIndex)) return make("req", null, null);
  const enclosing = taskAnatomyEnclosingLogHeader(
    doc,
    lineIndex,
    owner.lineIndex,
    globalFilter,
    gmailFolder,
  );
  if (enclosing !== null) {
    if (enclosing.headerLine === lineIndex) {
      return make("log-header", enclosing.kind, null);
    }
    return make("log-entry", enclosing.kind, null);
  }
  if (taskAnatomyCheckboxMarkWithoutFilter(text, globalFilter) !== null) {
    return make("checklist", null, null);
  }
  return make("note", null, null);
}

// `task_anatomy::task_anatomy`: one row per list line inside any task block.
// `options` carries the whole-token task filter (`globalFilter`, default
// `#task`) and the Gmail mail-note folder (`gmailFolder`, default `mail`).
function taskAnatomyForest(contents, options) {
  try {
    const { globalFilter, gmailFolder } = taskAnatomyOptions(options);
    const source = String(contents == null ? "" : contents);
    const spans = taskAnatomyLineSpans(source);
    if (!spans.length) return [];
    const texts = spans.map((span) => span.text);
    const logical = texts.map((line) => {
      const item = taskAnatomyListItem(line);
      return item ? item.body : line;
    });
    const fenced = taskAnatomyFencedLines(logical, 0);
    const frontmatterEnd = taskAnatomyFrontmatterEnd(logical);
    const tasks = taskAnatomyScan(spans, texts, globalFilter);
    const taskLines = new Set(tasks.map((task) => task.lineIndex));
    const doc = {
      spans,
      texts,
      indents: texts.map((line) => taskAnatomyIndentBytes(line)),
      parents: new Array(texts.length),
      tasks,
      taskLines,
    };
    let reqLines = new Set();
    try {
      reqLines = new Set(
        taskReqForest(source).map((node) => node.lineIndex),
      );
    } catch (error) {
      reqLines = new Set();
    }
    // `task_children::classify_direct_children_by_filter`, per owner: every
    // list-item direct child in document order; a nested `#task` reports
    // open (only its boundary matters to the forest).
    const directByOwner = new Map();
    for (const task of tasks) {
      const kinds = new Map();
      for (
        let lineIndex = task.lineIndex + 1;
        lineIndex < texts.length;
        lineIndex += 1
      ) {
        if (spans[lineIndex].end > task.blockEnd) break;
        if (fenced.has(lineIndex)) continue;
        if (taskAnatomyIsBlank(texts[lineIndex])) continue;
        if (taskAnatomyListItem(texts[lineIndex]) === null) continue;
        if (taskAnatomyDocParent(doc, lineIndex) !== task.lineIndex) continue;
        const classified = taskAnatomyClassifyChild(
          texts[lineIndex],
          true,
          globalFilter,
          gmailFolder,
        );
        if (classified.type === "drawer") {
          // A bold title is a drawer only through the contextual recognizer
          // (direct child, unfenced, not a managed line); otherwise it stays
          // an authored note.
          let header = null;
          try {
            header = recognize_drawer_header(
              source,
              { lineIndex: task.lineIndex, blockEnd: task.blockEnd },
              lineIndex,
            );
          } catch (error) {
            header = null;
          }
          kinds.set(
            lineIndex,
            header ? { type: "drawer", title: header.title } : { type: "authored" },
          );
        } else {
          kinds.set(lineIndex, classified);
        }
      }
      directByOwner.set(task.lineIndex, kinds);
    }
    const rows = [];
    for (let lineIndex = 0; lineIndex < texts.length; lineIndex += 1) {
      if (frontmatterEnd !== null && lineIndex <= frontmatterEnd) continue;
      if (fenced.has(lineIndex)) continue;
      if (taskAnatomyIsBlank(texts[lineIndex])) continue;
      if (taskAnatomyListItem(texts[lineIndex]) === null) continue;
      if (
        taskAnatomyIsBlockquoteLine(texts[lineIndex]) ||
        taskAnatomyIsBlockquoteLine(logical[lineIndex])
      ) {
        continue;
      }
      const owner = taskAnatomyParentOwner(doc, lineIndex);
      if (!owner) continue;
      const row = taskAnatomyClassifyLine(
        doc,
        lineIndex,
        owner,
        directByOwner.get(owner.lineIndex) || new Map(),
        reqLines,
        globalFilter,
        gmailFolder,
      );
      if (row) rows.push(row);
    }
    return rows;
  } catch (error) {
    return [];
  }
}

// Cached per CodeMirror document, behind a cheap task-filter prefilter like
// the req and drawer forests. `doc` is a CodeMirror document (or a plain
// string in tests); `options` matches `taskAnatomyForest`.
function taskAnatomyForestForDoc(doc, options) {
  try {
    if (doc === null || doc === undefined) return [];
    const { globalFilter, gmailFolder } = taskAnatomyOptions(options);
    const key = `${globalFilter}\n${gmailFolder}`;
    if (typeof doc === "string") {
      if (globalFilter !== "" && !doc.includes(globalFilter)) return [];
      return taskAnatomyForest(doc, { globalFilter, gmailFolder });
    }
    const canCache =
      (typeof doc === "object" && doc !== null) ||
      typeof doc === "function";
    if (canCache) {
      const cached = TASK_ANATOMY_DOC_MODELS.get(doc);
      if (cached && cached.key === key) return cached.rows;
      if (typeof editorDocumentIndex === "function") {
        const indexed = editorDocumentIndex(doc, `taskAnatomyForest:${key}`, (facts) => {
          const source = facts && typeof facts.text === "function" ? facts.text() : "";
          if (globalFilter !== "" && !source.includes(globalFilter)) return [];
          return taskAnatomyForest(source, { globalFilter, gmailFolder });
        });
        if (Array.isArray(indexed)) {
          TASK_ANATOMY_DOC_MODELS.set(doc, { key, rows: indexed });
          return indexed;
        }
      }
    }
    const source = typeof doc.toString === "function" ? String(doc.toString()) : "";
    if (globalFilter !== "" && !source.includes(globalFilter)) {
      if (canCache) TASK_ANATOMY_DOC_MODELS.set(doc, { key, rows: [] });
      return [];
    }
    const rows = taskAnatomyForest(source, { globalFilter, gmailFolder });
    if (canCache) TASK_ANATOMY_DOC_MODELS.set(doc, { key, rows });
    return rows;
  } catch (error) {
    return [];
  }
}
