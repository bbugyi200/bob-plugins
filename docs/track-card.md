---
title: "Track Card"
description: "Reference for the track title card: identity, tally, state pill, Records cabinet, rail, and record styling."
---

Bob Ledger Tools paints a **Track Card** at the top of a stored album track
(`<album>/tracks/<field>/<value>.md`) in desktop Live Preview and Reading
view. Tracks are bob-owned, read-only projections: `bob albums sync` is the
only writer, and the card mounts only when the album report carries the
`album_tracks_v1` capability alongside the shared `props_v1` evidence.
Otherwise the note keeps native Properties. The card never spawns bob and
never writes the vault.

## Identity

The tile wears the choice emoji in the album hue, falling back to 💿. The
**TRACK · 📇 Album · Field** kicker names the album (linked) and the tracked
field; the album entry supplies the title and the report item supplies the
choice label without its emoji. The dek reuses the stored `[!track]` head
(`3 zettels · 🌱 3 Seed`), falling back to the count-only tally when the head
is unavailable. The hue resolves like the Album Card from cached data, so the
tile, the `[!quote]` bar, and the `[!track]` callout share the album accent in
both Reading and Live Preview without spawning bob.

The state pill shows only when the page is not current: **Refreshing…**
while a sync runs, **Missing — syncing…** for a planned-but-absent page,
and a red **Edited by hand** for a hand edit (bob never overwrites it).
**Restore** asks for confirmation, moves the edited file to system trash,
syncs the album, and reopens the generated track when it returns. Opening a
stale or missing track requests one sync for that report generation; repeated
opens while it is waiting do not queue duplicate refreshes.

The `=` key opens the album Schema Card at this track's field. `Ctrl+Shift+P`
on a track does the same, reading the track's field from cached frontmatter and
never falling through to the bullet picker. The title block carries a
**↗ Record** action that runs `bob-ledger-tools:open-track-record`.

Every stored frontmatter key (`type`, `album`, `track_field`,
`track_value`, `title`, `aliases`) is bob-owned and read-only, so the
Properties cabinet (`-0`) never invites an edit.

## The `[!track]` callout

The stored `[!track]` callout stays untouched in the file bytes and is
absorbed by the card while mounted in editing and reading views. Uncertain
contexts show the stored callout. The callout type keeps its disc icon and
colour even with the card off.

## Records cabinet

A **Records** content cabinet lists the page's member sections — the file's
H2 headings from the metadata cache, in document order — under the tally
summary. Clicking a row scrolls to the section; in Live Preview the cursor
moves there. The cabinet header carries the same sync attention as other
generated cabinets when the album report is stale.

## The rail

The walk rail docks as the card floor: `‹ prev · ↑ album · next ›` from the
stored walk line, plus a `k of n` group row from the track route. `]n` /
`[n` step to the neighbouring track in the field's ring (declared choice
order, wrapping); `]N` / `[N` jump to the first track of the neighbouring
tracked field, wrapping across the album's fields in schema order. See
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
in the album hue. The meta line's `↗ Zettel` link opens the source record;
there is no click-to-open on the heading itself, so cursor placement in Live
Preview Vim stays clean.

The card is absent in Source mode, where the stored page already reads as a
clean document.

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
