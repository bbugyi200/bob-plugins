---
title: "Property Card Cabinets"
description: "Reference for the cabinet stack on property cards: kinds, order, defaults, the - pick, absorption, and passive guarantees."
---

Every [property card](area-and-project-cards.md) ends in one ordered stack of
**cabinets**: named, independently collapsible compartments under the card's
own body. A cabinet has one header row — a chevron, the noun, a one-line
summary that still says what a closed cabinet holds, any attention chip or
stamp, and a keycap — over a body that opens in place. The stack replaces the
old per-card details fold and the loose catalog callouts: child catalogs
render as cabinets above the **Properties cabinet**, and `-` toggles or picks
them instead of folding the card. `_` toggles Properties.

## Kinds and order

Cabinets stack in one fixed top-to-bottom order. Numbers count upward from
the bottom extra, so they stay useful when one card owns only some of the
family:

| Cabinet | Noun | Role | On |
| --- | --- | --- | --- |
| Areas | Areas | content | Area and Project cards |
| Projects | Projects | content | Area and Project cards |
| Notebooks | Notebooks | content | Area and Project cards |
| Albums | Albums | content | Area and Project cards |
| Prose | Prose | content | Area, Project, and Prose cards |
| Records | Records | content | Album cards |
| Outline | Outline | content | Prose cards |
| Schema | Schema | config | Album cards |
| Setup | Setup | config | The Bank card |
| Properties | Properties | properties | Every card, always last |

The Properties cabinet is the card's foot: `created` plus every top-level
key, with managed and sync-owned rows grouped under **Managed**. Only one
extra above it keeps a bare digit; with two or more, `-` arms the numbered
pick below. In an armed pick, `--` toggles the highest-numbered open cabinet,
or opens cabinet `1` when none are open, skipping Properties. `_` toggles
Properties, including from an armed pick, and Esc, `q`, or Ctrl+`[` cancels.
A card with no cabinet above Properties keeps `-` for its own details fold.

## Look

Each cabinet is a **drawer front**: a full-width rounded band filled a step
above the card. An open cabinet's body sits in a fainter **tray** joined
directly under that front, so front plus tray read as one compartment.
Spacing, not rules, separates drawers, with a wider gap at each role
boundary (content → config → properties). Clicking anywhere on a front that
is not one of its own controls toggles that cabinet; `-` / `_` keys are
unchanged. Under forced colors, fills vanish and fronts and open trays are
outlined instead.

## Defaults

Every cabinet starts closed the first time a note shows in a session unless a
configured default opens it. A closed header still carries an honest summary —
the count, the field tally, or the first diagnostic — plus any attention chip
and Sync action, so nothing hides silently. Problems never open a cabinet: they
show only in the closed header's chip, summary, and Sync action. A Projects
header leads with the open count (`4 open · 4 closed`), adding ` · K nested`
only for nested open rows. Areas, Notebooks, and Albums keep `N <noun>s · K
nested`. Records leads with the integer on the stored `[!records]` head. Open
or closed is session-only view state: never frontmatter, never a vault write,
and never a bob spawn. An explicit session choice always wins over config.

The writer's `- **Closed**` group stays in place inside Projects: its rows
keep their order, links, and decorations, and no generated group duplicates
them. The group folds render-only, default folded, with the existing two-row
peek; expanding shows every closed row and collapsing restores the peek. The
control carries accurate `aria-expanded`, preserves focus, survives repaint,
and fails open with the stored group visible.

A threshold rule decides the cabinet's first paint in a session. Its result is
latched until the config changes; a later count change does not re-fold the
cabinet while it is being read. Fixed `open` and `closed` rules are not
count-dependent. A config edit re-resolves untouched cabinets on their next
paint.

| Cabinet | Count compared with `open_up_to` |
| --- | --- |
| Areas | Direct and nested rows in the stored `[!areas]` callout, or report rows when there is no stored callout |
| Projects | Open rows outside the Closed fold, including nested open rows |
| Notebooks and Albums | Member rows, direct and nested, excluding 🧩 owner-group bullets |
| Records | Leading integer on the stored `[!records]` head, or its `[[…]]` record rows |
| Prose | Direct child prose notes |
| Outline, Schema, Setup, Properties | No count in v1; threshold rules resolve closed |

## Configuring defaults

A `cabinets:` block in Bob's config opens (or closes) chosen cabinets per card
type. Map a card type (or `all`) to cabinets (or `all`) and `open`, `closed`,
or a one-key `{ open_up_to: N }` rule. `N` is a nonnegative YAML integer. A
threshold opens only when its cabinet has a known count from 1 through `N`;
zero never opens, and `open_up_to: 0` never auto-opens. The CLI ignores this
block.

```yaml
# Property-card cabinets (bob-ledger-tools; "Defaults" above). Every cabinet
# starts closed the first time a note shows in a session.
cabinets:
  all:
    notebooks: { open_up_to: 5 }
  album:
    schema: open
```

Card-type keys are the property-card kinds (`album`, `record`, `day`,
`week`, `quarter`, `year`, `bank`, `area`, `project`, `notebook`, `prose`,
`ref`) plus `all`, with `article` as an alias of `prose`. Cabinet keys are
`areas`, `projects`, `notebooks`, `albums`, `prose`, `records`, `outline`,
`schema`, `setup`, `properties`, plus `all`. `cabinets.prose.prose` means
the Prose cabinet on prose cards. Values are `open`, `closed`, or a mapping
with exactly one `open_up_to` key. Other mappings, bare numbers, quoted
numbers, floats, negative numbers, and extra keys are invalid. Precedence,
first match wins: (type, cabinet), then (type, `all`), then (`all`, cabinet),
then (`all`, `all`), then the built-in closed. A matched rule is final: if its
threshold does not open the cabinet, a broader `open` rule does not apply. A
valid pair a card never shows (for example `area.records`) is harmless.

Thresholds are accepted for every cabinet kind, but v1 supplies counts only
for Areas, Projects, Notebooks, Albums, Records, and Prose. Outline, Schema,
Setup, and Properties have no count and therefore stay closed under a
threshold rule. Avoid a broad `all: { all: { open_up_to: N } }` rule: it
applies to every cabinet and can open every counted collection at once.

If `cabinets` is not a mapping, the whole block is ignored; a bad key or value
ignores only that entry and keeps the rest, logging one warning per config.
Mobile, a missing file, or a parse error all fall back to closed. A config edit
reaches untouched cabinets on their next paint and invalidates their threshold
latches.

## The `-` pick

In Live Preview Vim normal mode, `-` routes on the extras above Properties:
zero extras falls back to the details fold, one extra toggles it at once, and
two or more arm a cancel-safe pick. Arming lights the digits on the headers
and pushes a footer overlay — `▤ Cabinets 1 Areas ▸ · 2 Projects ▸ · _
Properties esc` — with `▸`/`▾` naming each cabinet's state. A digit toggles
that cabinet; `-` again (`--`) toggles the highest-numbered open cabinet, or
opens cabinet `1` when none are open, even if Properties is open. `_` toggles
Properties, and any other key disarms. The pick snapshots semantic kinds,
never positions, and re-checks them before acting; a changed stack announces
itself instead of toggling the wrong cabinet. At 420 px the overlay sheds
`esc` first, then truncates nouns with an ellipsis; the label and the keycaps
never clip.

## Absorption and fail-open

A content cabinet stands in for the bob-owned catalog callout in the note
(`[!areas]`, `[!projects]`, `[!notebooks]`, `[!albums]`, `[!records]`). The
callout stays in the Markdown, byte-for-byte bob's; only its rendered section
— plus an H2 that labels nothing else — hides while a working cabinet is
mounted. Recognition mirrors `region.rs`: a malformed, duplicated, or
ambiguous region is never absorbed, and a row that no longer looks
machine-owned keeps the source visible. Every claim is fingerprinted and
released on unmount, file change, mode change, and unload. Prose is a derived
cabinet with no stored catalog: it lists direct child prose notes from the
tree index and stands in for no callout, so never generate a `## Prose`
section for it. A card painted before the index first warms gains its Prose
cabinet once the index builds. While a vault change has the index rebuilding,
a repainted card keeps the children it last saw rather than flashing the
cabinet away. Every mounted view of the same parent repaints together when
children are added, removed, or reparented; a failed repaint retries without
an endless loop. Title, first-alias, and one-line summary edits invalidate the
derived digest and the rendered link/dek, so mounted area, project, and prose
hosts update without touching the parent. A Prose row without a summary ends
in an inline `＋ Add summary` ghost; when any child lacks one the header
carries `⚠ no summary +N` (`summary-missing:N`), which never opens the
cabinet.

Fail-open is total: Source mode, embeds, hover previews, canvas, print,
mobile, a failed mount, uncertain evidence, and any denied context show the
stored section in the same frame. Heading links (`[[note#Projects]]`,
`#Records`) and the Outline pane open the matching cabinet, and a Find hit
inside a hidden range reveals the stored source. Painting, toggling, arming,
picking, cancelling, and the footer overlay never write the vault or spawn
bob; only an explicit **Sync** click invokes Bob's existing writer.

## Keys

In Live Preview Vim normal mode, `=` opens the species editor, `+` opens the
Property Editor, `_` toggles the Properties cabinet, and `-` routes as above.
The same dispatch backs **Toggle card details** (palette and Command Mode),
so arming also works in Reading view and digits work in any mode while armed.
Counts, registers, operator-pending keys, Source mode, insert and visual
modes, and views without a mounted foot keep Vim's motions.
