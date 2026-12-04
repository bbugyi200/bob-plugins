---
title: "Track Card"
description: "Reference for the track title card: identity, tally, state pill, Records cabinet, rail, and record styling."
---

Bob Ledger Tools paints a **Track Card** at the top of a stored album track
(`<album>/tracks/<field>/<value>.md`) in desktop Live Preview and Reading
view. Tracks are bob-owned, read-only projections: `bob albums sync` is the
only writer. Track identity comes from the canonical path and stored
frontmatter, so the card can mount before the album report loads. The report's
`album_tracks_v1` capability is an optional patch for report-backed counts,
state, and navigation. The card never spawns bob and never writes the vault.

Native Properties are hidden only while the mounted card has confirmed
`props_v1` evidence and the current source bytes match Obsidian's cached
frontmatter. If the source read, metadata, capability, or title-slot mount is
missing or uncertain, native Properties and stored Markdown stay visible.
Live Preview uses a card widget at the frontmatter boundary when it cannot
adopt Obsidian's title slot. Reading starts its own source read, so it does
not need an earlier editor visit.

## Identity

The tile uses the stored choice emoji when present; otherwise the Track
species icon remains. The **TRACK · Album · Field** kicker uses the album
page and schema from Obsidian's cached metadata, with path-derived labels as
the local fallback. The dek reuses the stored `[!track]` tally (for example,
`3 zettels · 🌱 3 Seed`). A matching report item may patch the local label,
tally, and album details. Missing or mismatched report data leaves the local
card intact with `unknown` state, no pill, and no invented member count or
`1 of 1` ring. The card adds no bob process or vault mutation.

Only a matching report can show the red **Edited by hand** pill and enable
**Restore**. Restore asks for confirmation, moves the edited file to system
trash, syncs the album, and reopens the generated track when it returns.
Unknown, stale, and missing report data do not show a misleading operation
label.

The `=` key opens the album Schema Card at this track's field. `Ctrl+Shift+P`
on a track does the same, reading the track's field from cached frontmatter and
never falling through to the bullet picker. The title block carries a
**↗ Record** action that runs `bob-ledger-tools:open-track-record`.

Every stored frontmatter key (`type`, `album`, `track_field`,
`track_value`, `title`, `aliases`) is bob-owned and read-only, so the
Properties cabinet (`-0`) never invites an edit.

## The `[!track]` callout

The stored `[!track]` callout stays untouched in the file bytes and remains
visible while region ownership is unverified. Source mode and uncertain
contexts always show the stored callout. The callout type keeps its disc icon
and colour even with the card off.

## Records cabinet

A **Records** content cabinet lists the page's member sections — the file's
H2 headings from the metadata cache, in document order — under the tally
summary. Clicking a row scrolls to the section; in Live Preview the cursor
moves there. The cabinet header carries the same sync attention as other
generated cabinets when the album report is stale.

## The rail

When a matching report is available, the walk rail docks as the card floor:
`‹ prev · ↑ album · next ›` from the stored walk line, plus a `k of n` group
row from the track route. `]n` / `[n` step to the neighbouring track in the
field's ring (declared choice order, wrapping); `]N` / `[N` jump to the first
track of the neighbouring tracked field, wrapping across the album's fields
in schema order. Without the report patch, the card has no report-derived
rail. See
[Link walk](bob-navigation-hotkeys.md#link-walk). Missing siblings read as
ghosts with a sync hint; opening a missing canonical track syncs the album
instead of creating a note.

## Record sections

Record sections keep scoped styling only — no per-H2 widgets and no work
while scrolling or typing. A hairline rules each member H2 in both views
(Reading `.el-h2`, Live Preview `.cm-line.HyperMD-header-2`); the meta line
directly under each H2 is muted and small (Reading `.el-h2 + .el-p`, Live
Preview `.HyperMD-header-2 + .cm-line + .cm-line`, from bob's `## title`,
blank, meta bytes). `[!quote]` callouts render as a pull-quote with a 2px bar
in the album hue, and their authored titles remain visible. The meta line's `↗ Zettel` link opens the source record;
there is no click-to-open on the heading itself, so cursor placement in Live
Preview Vim stays clean.

The card is absent in Source mode, where the stored page already reads as a
clean document. The `mounts` real-Obsidian suite exercises cold Reading-first
and Live-Preview-first opens, a held card source read (with the hidden
editor's text also withheld, so Reading keeps native Properties until its own
read lands), report capability arrival, title-slot fallback, Source
restoration, unload cleanup, and byte preservation:

```sh
BOB_BIN="$(command -v bob)" xvfb-run -a node --experimental-websocket \
  scripts/obsidian-track-ui-e2e.cjs --suite mounts \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/track-card-mounts-report.json \
  -o /tmp/track-card-mounts-shots
```

## Edit guard and source record

The first edit in a typing burst shows one notice per burst: "Tracks are
generated — this edit stops bob from refreshing <choice label>. Edit the
<record noun> instead." **Open <record label>** opens the source record at the
matching heading; hold Mod while clicking to open it in a new tab. **Undo**
uses Obsidian's editor undo. The notice skips IME input, Bob's annotated
machine writes, and edits made while a modal is open.

The command **Open track record at this section** (`bob-ledger-tools:open-track-record`,
palette plus the card's **↗ Record** action) opens the enclosing record at the
matching section; outside any record section it opens the first record. It has
no default hotkey. A missing track names its album title from the cached album
report when available, falling back to the folder stem.
