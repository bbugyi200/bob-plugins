---
title: "Build and validate plugins"
description: "Run deterministic bundle, documentation, test, and manifest checks."
---

Run the source build after editing fragments, then check generated output and
the documentation inventory before committing:

```bash
npm run build
npm run build:check
npm run docs:gen
npm run docs:inventory:check
npm test
npm run validate
```

## Real Obsidian runner scratch

Home Cards, Cabinets, Card Foot, Property Editor, Intention Card, Record Card,
Title Block, Snooze Card, and Editor Viewport use a shared scratch lifecycle. By default, the
live vault, profile, report, and screenshots stay in the run directory under
Node's `os.tmpdir()` (usually `/tmp`). A failed run prints its retained path and
keeps only the newest helper-managed failure run per runner. A successful run
removes its scratch directory. The Snooze Card runner uses the repo's
`.tmp-sn-e2e/snooze-card` as its short, runner-owned root instead.

### Editor viewport probe

Run the focused incremental-decoration acceptance with:

```bash
npm run test:e2e:editor-viewport
```

It launches Obsidian on synthetic canonical daily (`YYYY/YYYYMMDD.md`) and bank
(`bank/YYYY-MM.md`) notes, plus a cross-note dependency target. It requires Tasks
and Dataview, with Live Preview inline-field pills enabled. Set
`BOB_E2E_TASKS_PLUGIN_DIR` or `BOB_E2E_DATAVIEW_PLUGIN_DIR` to choose installed
builds outside `~/bob/.obsidian/plugins/`.

The runner scrolls to each fixture family and verifies visible marks in the active
editor, then exercises scrolling, folds, edits, undo/redo, modes, selections, file
switches, plugin reload, cross-note metadata, and time-only refresh. Each step
compares visible decorations after a full plugin reload with the same note,
viewport, and selections restored. It also checks exact note bytes through
Obsidian's adapter and the scratch filesystem. Mismatches are recorded while later
scenarios continue; any missing family, action, or comparison fails the run. Copy
and dependency actions run in Live Preview.

Sanitized JSON reports contain labels, counts, classes, hashes, and digests, never
note text. Use `--fixture-date YYYY-MM-DD`, `--report PATH`, and `--keep` as needed.
The offline fixture checks run with
`node scripts/obsidian-editor-viewport-e2e.cjs --self-test`.

Final parity acceptance (2026-12-03): two consecutive real-Obsidian runs on the
clean tree `e1031d4c` matched all 27 rebuild comparisons with no coverage
failures (bob-cli `e8c5aa74`, bob 0.6.0, fixture 2026-12-02, schema v1, 473
shim calls, 0 unsupported). Mode flips use `editor:toggle-source` with a
layout-change gate, copy-chip feedback settles before comparison, and editor
containers carry no text label.

Only directories with that runner's prefix, created by the shared helper, and
owned by the current user are eligible for pruning. Older scratch directories
that predate the helper are left alone. Default reports and screenshots follow
the run directory; explicit `--out` and `--report` paths remain at the paths
chosen by the caller.

Set `BOB_E2E_KEEP_SCRATCH=1` to retain successful runs too and disable pruning
for deliberate debugging. For cargo targets and ad hoc harnesses, set `TMPDIR`
to a disk-backed directory to keep large builds and harness data off the `/tmp`
tmpfs. Keep Snap Obsidian's temporary socket path short when running the real
acceptance flows; this change does not move their live vaults off the existing
temporary root.

`npm test` first checks bundle freshness and generated documentation,
then runs the explicit Node test list in `package.json` (`test:unit`),
then runs CPU-budget files serially (`test:perf`). Both stages always
run after the freshness checks; the combined exit status is nonzero if
either stage fails. The unit list includes inventory scanner tests,
the private Obsidian profiler offline suite
(`scripts/test-obsidian-perf.cjs`), the plugin bundle ceiling gate
(`scripts/test-plugin-bundle-budgets.cjs`), and the background-work
operation budgets: shared-config fingerprint reuse, relation-scan
publications independent of chunk count, one shared minute timer with
zero hidden-minute wakeups, zero inactive command-chip wakeups, and one
queued execution per burst lane per release. Keeping membership explicit
makes the suite reviewable. Each test file belongs to exactly one
stage. The serial `test:perf` stage runs because `process.cpuUsage`
charges V8 helper threads that inflate under parallel allocation-heavy
siblings. It includes the synthetic editor-update CPU gate
(`scripts/test-editor-update-cpu-performance.cjs`), the plugin-background
CPU gate (`scripts/test-plugin-background-cpu-performance.cjs`), plus the
existing plugin performance budgets. The real-Obsidian profiler is the
separate `npm run profile:obsidian` command.

`npm run benchmark:dependency-gestures -- --samples 10 --output <file>.json` writes a
sanitized JSON report and a sibling Markdown table for a deterministic synthetic
fixture: 1,200 unrelated notes, a three-task cross-note dependency graph, and 12,000
freshness rows. Through test harnesses, it measures navigation's dependency stage, the
cycler's warm successor discovery and separate cold-fallback row, and ledger freshness
APIs. One-note changes use vault modify events. It reports body reads, peak concurrency,
row adaptations, freshness evaluations, and median/p95 timings for first, repeat, and
one-note-change access. Counters are test-harness instrumentation; no plugin API changes.
Its smaller smoke (`scripts/test-dependency-gestures-incremental-benchmark.cjs`) runs in
`test:perf`.

Unit and perf processes load `scripts/hermetic-bob-env.cjs` first
(`node --test --require`, and every plugin-booting `scripts/*harness*.cjs`).
On load it overwrites `BOB_DIR` with a sentinel path that never exists
(`/definitely/missing/bob-plugins-test-vault`), points `XDG_STATE_HOME` and
`BOB_VAULT_SYNC_LOCK_FILE` at a writable directory under `os.tmpdir()`, and
sets `BOB_VAULT_SYNC_NOTIFY=0`. A test that needs a vault sets `BOB_DIR`,
`-b`, or the adapter `basePath` to its fixture after that. Electron e2e
launchers (`scripts/obsidian-*-e2e.cjs`) keep their own explicit env.

`npm run validate` exits non-zero if any plugin's bundle, inventory, or
manifest validation fails, so it is safe to use in CI or a pre-commit
hook. It checks bundle and inventory drift, then runs
`scripts/validate-manifests.mjs` across every plugin. It verifies
required manifest fields, the folder/ID match, semantic version format, and
`main.js` syntax with `node --check`; it does not execute
plugin code.

Preview the mounted plugin docs through bob-cli. This does not run as
part of `npm test` and does not call npm:

```bash
BOB_CLI_DIR=<bob-cli-checkout> npm run docs:check
```

`docs:check` resolves bob-cli from `BOB_CLI_DIR`, then `../bob-cli`,
then a managed cache clone of bob-cli origin `master`. It runs
`just docs-check` with `BOB_DOCS_BOB_PLUGINS_DIR` set to this
repository. Set `BOB_CLI_DIR` to the checkout you are working in.

## Real Obsidian gesture profiler

`scripts/obsidian-perf.cjs` copies a private vault snapshot, launches an
owned Obsidian Electron process on an independent Xvfb display inside a
bubblewrap network namespace, and measures startup, idle, and editor
gestures. The live vault is copied read-only; Obsidian opens only that
scratch copy. The runner always deletes its private scratch root
(notes, config, profile, and raw CPU data), including on error, timeout,
SIGINT, and SIGTERM. It ignores `BOB_E2E_KEEP_SCRATCH`. A cleanup
failure is a failed measurement.

Prerequisites on athena: `xvfb-run`, `bwrap` with `--unshare-net`, the
Obsidian Electron binary (the Snap CLI shim is refused), a real `bob`
binary, and Node 22+ (Node 20 needs `node --experimental-websocket`).
The npm wrapper supplies the independent Xvfb display and WebSocket flag:

```bash
npm run profile:obsidian -- \
  -v ~/bob \
  -e /snap/obsidian/current/app/obsidian \
  -b <bob-binary> \
  -o /tmp/obsidian-perf.json
```

Public options (`-h` for the full list, alphabetical with short aliases):
`-g/--background-only`, `-b/--bob-binary`, `-e/--executable`,
`-f/--fixture-date`, `-h/--help`, `-i/--idle-ms` (default 1000 ms, finite positive
values up to 120000 ms), `-o/--output`, `-p/--plugin-root` (install managed
builds from another bob-plugins checkout; default is this repository),
`-r/--runs`
(default 10, minimum 1), `-s/--scenario`, `-v/--vault` (required),
`-w/--warmups` (default 3). The default matrix is three independent
copies of one snapshot:

1. `all-enabled` — every currently enabled community plugin, with current
   managed builds installed.
2. `without-metadata-menu-and-copy-chips` — the same set minus
   `metadata-menu` and `bob-copy-chips`.
3. `third-party-only` — third-party plugins only. Bob walk, close, and
   dependency-edit gestures are marked unsupported with a reason string.

The input snapshot and effective fixture date are frozen once per profile. An explicit
`--fixture-date YYYY-MM-DD` pins the daily note across midnight; without it, the run
fails if the local day changes during profiling. Each scenario starts from an independent
copy of that same Markdown and configuration snapshot. The runner sets
`prettyRenderInlineFieldsInLivePreview=true` and records the source-input, effective
configuration, and fixture fingerprints. It gives the scratch-only `switcher:open`
command a Ctrl+O binding and the dependency editor
(`bob-navigation-hotkeys:edit-task-dependencies`) Ctrl+Shift+D, clears a copied
`delete-current-file` binding so that chord cannot delete a scratch note, records these
under `fixtureOverrides.hotkeys`, and preserves the remaining source hotkeys. The
private Bob config never copies the user's: gesture profiles define only the
`dependsOn` bullet property the dependency picker needs (recorded as
`fixtureOverrides.bobConfig`), and background-only profiles use an empty config. The source vault is mounted read-only inside the sandbox,
and the run refuses to start if it is writable. Concurrent edits to the live vault, such
as git sync commits during a long run, never reach the frozen copy; the report records
them as `input.sourceChangedDuringProfile`. Drift in the frozen input fails the profile.

`--background-only` runs only the `all-enabled` scenario. It measures cold startup,
the separately labelled census reload, and idle, then exits before gesture fixtures,
gesture setup, or gesture execution. Reports set `profileMode` to `background-only`,
state that gesture coverage was not requested, and contain no three-scenario gesture
matrix. For both profile modes, `startup.idleWindowRequestedMs` records the requested
duration and `startup.idleWindowActualMs` records the elapsed sampling window;
`startup.idleWindowMs` remains the requested duration for existing consumers.

A fresh scratch profile indexes the copied vault from scratch, and Obsidian keeps
parsing thousands of notes after the workspace, plugins, and Tasks report ready. Before
the first gesture, the runner therefore waits (untimed, bounded to 20 minutes) until
`metadataCache.isCacheClean()` holds, and records the wait as
`startup.metadataIndexWaitMs` (also in the Markdown summary). Gestures never run
mid-index: unindexed notes would be missing from task pools, and measured windows would
absorb indexing CPU. Background-only profiles skip this wait.

Each supported operation records one first-use sample, then the warmup
count, then the measured repetitions. Shared operations across all three
scenarios are open-today, type, switch-note, and save. The first two
scenarios also measure `]s` walk, Ctrl+Enter close, and a Ctrl+Shift+D dependency
edit. Percentiles are
nearest-rank: `sorted[ceil(p*n)-1]`, with sample count in the report.
The default full matrix is bounded to 180 minutes.

Open-today and switch-note use Obsidian's public quick switcher and verify the exact
target note and editor focus. Walk samples send three real `]s` gestures after setup,
then wait for the expected settled landing, including cross-file movement. Close uses
Ctrl+Enter on the prepared target and verifies its persisted completion even if the walk
moves to another note. Dependency edit starts on a fixed synthetic task in the daily
note, opens the real Depends on picker with Ctrl+Shift+D, types the marker of a fixed
synthetic task in `profiler-other.md`, waits until that row is selected, and commits
with Return. It succeeds only after the persisted source note carries the `dependsOn`
projection and managed Depends-On link and the persisted target note carries its `id`
projection with the BLOCKS mirror below it. Reset restores both rows and removes the
mirror before the next sample, and untimed setup then waits until the Tasks cache holds
the canonical target row, because the picker's pool comes from a Warm Tasks cache. A
selection failure reports sanitized stage diagnostics: query, pool, cache, and index
counts and flags plus `bob-cnp-` row classes, never row text. Save makes a unique fresh edit in the active daily note, sends
Ctrl+S, and confirms the new bytes through the vault adapter; Obsidian autosave remains
enabled. Setup and reset work stay outside each timed gesture. Failed gestures fail the
profile rather than using an internal helper or checkbox rewrite as a successful sample.
Each step's key input and its postcondition share one 20-second budget. CDP
acknowledges a key only after the renderer runs its handlers, so a key that starts
several seconds of main-thread work (a live-vault `]s` walk sometimes holds the thread
for about 4 s) is measured as a slow sample with its Long Task reported, instead of
failing a separate, shorter input deadline. A failure names its scenario, operation,
phase, sample, and stage (setup, gesture, or reset); an input timeout also reports how
long the renderer took to answer and the Long Tasks near the dispatch.

The JSON report is schema v1. It records host/OS/Node/Obsidian/Bob
versions, Bob executable hash, plugin source SHA and build hashes, tool source hash, a
dirty-state indicator, source and effective config fingerprints, fixture counts and
fingerprint, the frozen fixture date and augmentations, scenario enablement, supported and
unsupported operations, instrumentation coverage, first-use and
steady-state min/median/p95, leaf-frame CPU self-time attribution, Long
Tasks strictly over 50 ms, and registration/active-instance census. The
dirty-state indicator is `git status --porcelain` run by the unsandboxed parent with
the caller's git configuration, so it matches a developer's own `git status`: files the
caller's global excludes ignore, such as Python bytecode, do not count. The sandboxed
child has a private HOME and cannot see those excludes, so it receives only the
parent's verdict and refuses to profile without one. The
Markdown summary is rendered from that JSON and uses the same stem as
`-o`. CPU samples are leaf-frame self time in milliseconds; Long Tasks are
classified by task start time into non-overlapping, half-open windows. Startup CPU
profiling stops at the cold workspace-layout milestone; the instrumented renderer
reload and census are reported separately. Script IDs and verified plugin script URLs
attribute managed and third-party frames to `plugin:<id>`; unknown frames remain in an
explicit `unknown` bucket.

The reports contain no note names or text, account identifiers, absolute
private paths, unsanitized errors, script source, screenshots, or raw
profiles. Run a sentinel scan on the JSON and Markdown before publishing.
Athena numbers are a baseline versus a repeat of the same machine plus
the plugin-ablation matrix. Later Mac memory-pressure work uses its own
measurements. Incomplete instrumentation hooks are listed in the report
(`editorExtensions` and `viewPluginFactory` on the current tree) and
remain incomplete evidence. Live-vault notes that paint property or home
cards are focused by clicking a body line below those overlays; the
runner also enables CDP focus emulation so the Xvfb window can hold
editor focus. Direct workspace opens prepare and reset fixtures outside the measured
interval. Overlay Escape and setup mouse clicks treat
`Input.dispatchKeyEvent` / `Input.dispatchMouseEvent` timeouts as
best-effort because Chromium can stall those RPCs on Xvfb before a
markdown editor is presented. A public walk is successful only after the navigation
plugin settles on the expected focused editor and task. The profiler operates only in
its network-disabled scratch vault, not in the live desktop session.

Offline coverage is `node --test scripts/test-obsidian-perf.cjs` (part of
`test:unit`). Repeat-driver checks are in
`scripts/test-obsidian-perf-repeat.cjs` (`test:unit`). The synthetic-vault smoke
(`node scripts/test-obsidian-perf-smoke.cjs`) is a real Obsidian run
with `--runs 1 --warmups 0`; it is not the live-vault baseline.

For two comparable athena matrices, use the checked-in repeat driver after the synthetic
smoke. It copies the vault once to a private 0700 snapshot, fixes the fixture date, and
uses that same input for both full three-scenario runs. Before each run, the 1-minute
host load average must stay below 5 for three checks 60 seconds apart; waiting is
bounded to 120 minutes. Each matrix uses ten samples and three warmups, and a mismatch
in source/config/build/Bob/Obsidian identity or sample count aborts publication. Reports
are written only after both runs pass and private-data checks succeed:

```bash
node scripts/run-obsidian-perf-repeat.cjs \
  --vault ~/bob \
  --executable /snap/obsidian/current/app/obsidian \
  --bob-binary <bob-binary> \
  --output-dir /tmp/obsidian-perf-repeat \
  --fixture-date YYYY-MM-DD
```

The output directory receives `obsidian-perf-repeat-1.json/.md`,
`obsidian-perf-repeat-2.json/.md`, and `obsidian-perf-repeat-comparison.json/.md`.
The Markdown comparison reports per-operation median variation, cold startup versus
instrumented reload, idle CPU, Long Tasks, the actual plugin-set difference, top
steady-state CPU buckets, and the unknown fraction. It does not infer a speedup from
the ablation. A full pair can take several hours; keep the command under the SASE monitor
so owned processes and private input are cleaned up when it ends.

For a five-sample all-enabled startup/background baseline, use the same driver with
`--background-only`. It freezes one private input snapshot and fixture date for all five
independent Obsidian launches, requests a 70000 ms idle window in each, and rechecks the
below-5 load gate before every run. It rejects mismatched input, plugin build, Bob,
Obsidian, source, or profiler-tool hashes. The sanitized aggregate reports raw samples,
median, and nearest-rank p95 for cold startup and census reload duration and CPU self
time, idle CPU self time, actual idle duration, CPU milliseconds per actual idle second,
and Long Task count and duration. With five startup samples, nearest-rank p95 is the
maximum and is labelled as such. The repeat driver's load gate is bounded to 120 minutes
per sample; run the whole command under `/sase_monitor`.

```bash
node scripts/run-obsidian-perf-repeat.cjs \
  --background-only \
  --vault ~/bob \
  --executable /snap/obsidian/current/app/obsidian \
  --bob-binary <bob-binary> \
  --output-dir /tmp/obsidian-perf-background \
  --fixture-date YYYY-MM-DD
```

This mode writes `obsidian-perf-background-repeat.json` and `.md` only after all five
runs pass, the private snapshot stays unchanged, and the aggregate passes the path and
fixture privacy scan. Use `sase artifact create` to publish the sanitized reports; never
publish the private snapshot or raw CPU profiles.

For a matched baseline-versus-final background comparison, reuse the same driver with
`--background-only`, `--plugin-root` pointing at reconstructed pre-runtime-change
plugin builds, and `--compare-plugin-root` pointing at the final checkout. The
driver freezes one private snapshot, records five samples per checkout, and
writes `obsidian-perf-background-baseline.json/.md`,
`obsidian-perf-background-final.json/.md`, and
`obsidian-perf-background-comparison.json/.md`. Plugin source SHA and managed
build hashes may differ; frozen input, Bob, Obsidian, fixture date, and profiler
tool hashes must match. Reconstruct the baseline checkout with `git worktree`
from this repository's history. Do not rewind the shared checkout or deploy
baseline builds.

```bash
node scripts/run-obsidian-perf-repeat.cjs \
  --background-only \
  --plugin-root <baseline-worktree> \
  --compare-plugin-root <final-checkout> \
  --vault ~/bob \
  --executable /snap/obsidian/current/app/obsidian \
  --bob-binary <bob-binary> \
  --output-dir /tmp/obsidian-perf-background-compare \
  --fixture-date YYYY-MM-DD
```

The comparison Markdown reports median and p95 for cold start, census reload,
idle CPU, Long Tasks, and per-plugin self time. Noisy or unchanged metrics stay
in the table. Deterministic publication, config-read, minute-timer, inactive-chip,
and burst-lane counts are package-test gates, not live-profile inferences.

For a matched baseline-versus-final gesture comparison, omit `--background-only`.
`--plugin-root` is the baseline checkout and `--compare-plugin-root` is the final
checkout. The driver freezes one private snapshot and fixture date, applies the
below-5 load gate before each matrix, and writes
`obsidian-perf-matrix-baseline.json/.md`, `-final.json/.md`, and
`-comparison.json/.md`. Frozen input, Bob, Obsidian, fixture date, and
profiler-tool hashes must match. Plugin source SHA and managed build hashes may
differ and are reported. Reconstruct the baseline with `git worktree`. Do not
rewind the shared checkout or deploy baseline builds.

```bash
node scripts/run-obsidian-perf-repeat.cjs \
  --plugin-root <baseline-worktree> \
  --compare-plugin-root <final-checkout> \
  --vault ~/bob \
  --executable /snap/obsidian/current/app/obsidian \
  --bob-binary <bob-binary> \
  --output-dir /tmp/obsidian-perf-matrix-compare \
  --fixture-date YYYY-MM-DD
```

The comparison reports per scenario and operation: first use, median and p95
with deltas, Long Tasks, top attributed CPU buckets, the unknown fraction,
`metadataIndexWaitMs`, and the actual plugin-set difference. It never infers a
speedup from the ablation scenarios. A pair can take several hours; run it
under `/sase_monitor`.

Published 2026-12-03 final-versus-`52934af1` matched matrix (final
`e1031d4c`, bob-cli `1b566fd65`, bob 0.6.0, Obsidian 1.15.1, fixture
2026-12-02, 10 samples plus 3 warmups): baseline
`file:explicit:f022c6fe165afd5855fd18aa` /
`file:explicit:72d89d5eab182356c28cae43`, final
`file:explicit:e0b1e873f69dde4870e503ac` /
`file:explicit:f73495d8c35391c98157211e`, comparison
`file:explicit:a67efad7874ba845791c6e7b` /
`file:explicit:6c106aba902736edac7d6d81`. The largest median swing is
all-enabled walk at +350.94%; the comparison discloses post-start drift and
claims no speedup.

## Plugin bundle and editor CPU budgets

After checkout or a `package-lock.json` change, run `npm ci` before tests. The
`test`, `test:unit`, and `test:perf` scripts first run
`scripts/test-preflight.cjs`, which checks that `@codemirror/state` and
`@codemirror/view` resolve and that `node_modules/.package-lock.json` is at least as
new as `package-lock.json`. It prints an actionable `npm ci` message when the install
is missing or stale; it never installs packages or accesses the network.

`scripts/plugin-bundle-budgets.json` is the reviewable ceiling file for
every manifest-backed `plugins/*/main.js`. Each ceiling is
`ceil(current_bytes * 1.05)` at the recorded SHA. The gate
(`scripts/test-plugin-bundle-budgets.cjs`, in `test:unit` after the
bundle freshness check) uses file byte sizes and rejects invalid,
missing, stale, and newly added entries. Diagnostics name the plugin,
actual bytes, ceiling, and excess. Normal `npm test` and `npm run build`
runs never regenerate or raise ceilings.

The synthetic editor-update CPU gate
(`scripts/test-editor-update-cpu-performance.cjs`, serial `test:perf`)
loads production ledger-tools and bob-chips bundles through their production setup
functions, captures registered extensions, and installs the title-slot update listener.
It rebuilds the historical timing workload after bob-chips settles, so the legacy
typing, cursor, selection, and viewport samples include `chips:livePreview`. The legacy
composition excludes only task-drawer and task-anatomy providers; the expanded workload
measures those under separate ceilings. It adds an expanded workload that registers all
21 migrated task, structure, link, snooze, daily-context, and chip providers through
production setup. The expanded report names each provider,
records which providers painted fixture output, and checks shared line facts, full-text
materialization, selection-only updates, viewport movement, and retained decorations.
Existing focused provider suites supply representative output fixtures for providers
whose output needs specific mail, clock, task, or relation context. The historical
workload exercises actual insertion/deletion transitions and cursor movement on
persistent editor instances, including a viewport-boundary move, with a 2,000-line
synthetic daily note and a bank note. Its output assertions cover task-requirement,
ledger-type, block, mail, Gmail, bank, Pomodoro-theme, calendar-event and event-time
renderers, plus command-chip live preview and the title-slot listener. bob-chips Live
Preview caches fence/frontmatter context per document and updates dirty visible spans;
`scripts/test-copy-chips-live-preview-performance.cjs` exercises the real builder plus
repeated viewport and selection updates. Fixture setup and first-use measurements stay
outside steady-state batches. Listener errors fail the gate.

Enforcement uses best-of-batch CPU time: 3 warmups and 7 measured batches of 20
operations, with `process.cpuUsage()` divided by batch size. The checked-in
historical ceilings are calibrated on both athena runtimes, Node 22.14.0 and
system Node 20.19.2, using three unchanged-tree runs each. Applying max run-best ×
1.25, rounded up to 0.5 ms, sets the checked-in legacy ceilings to 12.5 ms
for typing and 6.5 ms for cursor plus scroll. Legacy typing remains below
14 ms. The [editor performance inventory](editor-performance.md#current-cross-runtime-calibration-and-bundle-deltas)
records the per-runtime A/B, candidate source and scratch SHAs, diff digest,
accepted load windows, all six calibration samples, bundle sizes and SHA-256
values, and the derived ceilings. Candidate typing means were lower on both
runtimes; cursor plus scroll improved 66.13% on Node 22 and 64.82% on Node 20.

The comparison used candidate source SHA
`d8f17974fae271e9b055e9e29707125b33c1e08f`, an empty working-diff SHA-256
`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`, and
baseline-to-source diff SHA-256
`d607d2684f73bfc2bd387ad7f348127d5d9e5a0f41c7d3b1ae10398f02a7e779`.
The same-harness baseline and candidate scratch SHAs were
`c651833a2697865f25887623d4233a8fd1fc8253` and
`9314a096e989ff3cdd81884812229daf46ddc979`.

| Runtime | Typing mean, baseline → candidate | Cursor + scroll mean, baseline → candidate | Improvement |
| --- | ---: | ---: | ---: |
| Node 22.14.0 | 10.433 → 9.270 ms | 12.103 → 4.100 ms | 66.13% |
| Node 20.19.2 | 12.770 → 11.107 ms | 13.550 → 4.767 ms | 64.82% |

All accepted comparison and calibration load windows were below 5 on athena's
64 CPUs. One initial Node 22 baseline attempt exceeded the load guard and was
discarded before retry. The inventory table records every accepted load window
and all six calibration rows.

The expanded workload has separate enforced best-of-batch ceilings: typing
47.5 ms, cursor plus scroll 34.5 ms, pure selection 1.5 ms, and viewport-only
movement 34 ms. Each uses the same max run-best × 1.25 rule across both
runtimes and does not relax the legacy limits. Min, median, p95, and first-use
remain diagnostics in the linked inventory. A deliberately expensive update
must still fail the legacy gate.

The five changed generated bundle deltas were: bob-chips +29,811 bytes,
bob-command-mode +8,384, bob-ledger-tools +466,485, bob-navigation-hotkeys
+163,473, and task-status-cycler +66,256, for +734,409 bytes total. The
inventory includes the exact baseline and candidate byte counts and SHA-256
for each bundle.

Change a ceiling only with reviewed measurements that record the SHA, host,
fixture, load, and samples. The five generated bundles changed by a total of
734,409 bytes from baseline to the candidate. At source SHA
`d8f17974fae271e9b055e9e29707125b33c1e08f`, first-parent history attributes
the bob-ledger-tools increase of 466,485 bytes as +124,796 bytes from commits
tagged to this editor epic and +341,689 bytes from concurrent work. The
[editor performance inventory](editor-performance.md#current-cross-runtime-calibration-and-bundle-deltas)
records all five exact baseline/candidate sizes and SHA-256 values. Epic commits
carry `SASE_BEAD=bob-cli-s9.15.1.*`.

| Commit | Byte delta | Scope |
| --- | ---: | --- |
| `1c01e1a8` | +2,076 | concurrent |
| `443f9e7e` | +11,517 | concurrent |
| `bee22015` | +4,265 | concurrent |
| `82720477` | +5,572 | concurrent |
| `87f352b5` | +16,260 | concurrent |
| `d2f141ba` | +10,055 | concurrent |
| `9569c9e0` | +7,521 | concurrent |
| `0e41ceee` | +7,699 | concurrent |
| `335e444c` | +339 | concurrent |
| `f488a4c8` | +58,734 | concurrent |
| `bacf5d52` | +28,391 | concurrent |
| `243c4f3d` | +47,525 | concurrent |
| `d507182a` | +348 | concurrent |
| `096ddcf7` | +3,190 | concurrent |
| `6ed82c08` | +36 | concurrent |
| `c239fe98` | +31,105 | concurrent |
| `b3c3bfc3` | +18,971 | concurrent |
| `52934af1` | +1,616 | concurrent |
| `38f5880c` | +9,510 | concurrent |
| `572e8336` | +14,049 | concurrent |
| `33b4bfe1` | +18,650 | editor epic |
| `04d79925` | +11,613 | editor epic |
| `4a257f62` | +32,361 | editor epic |
| `22c3cf62` | +19,400 | editor epic |
| `db304faf` | +2,339 | editor epic |
| `2cceb14b` | +1,202 | concurrent |
| `d9f08fb5` | +22,272 | editor epic |
| `4e45d0c5` | +21,135 | concurrent |
| `e02ab2a0` | +947 | concurrent |
| `5a425242` | +30,085 | concurrent |
| `33490e2e` | +977 | concurrent |
| `0b56e743` | +15,218 | concurrent |
| `56117a70` | +13,682 | concurrent |
| `e29f61e4` | +578 | concurrent |
| `cc25d831` | +1,285 | concurrent |
| `872f2fdd` | +51,077 | concurrent |
| `a11850c0` | +55,230 | concurrent |
| `861186f7` | +9,800 | concurrent |
| `cfffc8b2` | +16,182 | concurrent |
| `da3fc66b` | +70,344 | concurrent |
| `d8456388` | +21,701 | concurrent |
| `606b394c` | +211 | concurrent |
| `c30348e4` | +2,849 | concurrent |
| `27bd635c` | +167 | editor epic |
| `62a19581` | +266 | concurrent |
| `e1031d4c` | +163 | editor epic |
| `86b12ac3` | +13,393 | editor epic |
| `f6363af5` | +5,361 | concurrent |
| `b2836326` | +551 | editor epic |
| `4700a4dc` | +3,887 | editor epic |

After this landing's source changes, run `scripts/test-plugin-bundle-budgets.cjs`.
Only raise the bob-ledger-tools ceiling if this landing's own bytes require it;
leave every unrelated plugin ceiling unchanged.

The plugin-background CPU gate
(`scripts/test-plugin-background-cpu-performance.cjs`, serial `test:perf`)
measures 50 cached shared-config snapshot loads and one burst-lane coalescing
flush. Both use best-of-batch CPU with 3 warmups and 7 samples. The checked-in
ceilings are 5 ms each. They sit well above the measured athena bests and keep
headroom; they do not replace the deterministic count gates. After the
background-work phases, every managed bundle still fit its existing ceiling
and `ceil(current_bytes * 1.05)` did not fall below that ceiling, so no
bundle ceiling was raised or tightened.

The offline wrapper `scripts/test-obsidian-frontmatter-ownership-spike.cjs`
is part of `npm test`. It checks fixtures, the S1 verdict, and page-source
syntax without launching Obsidian. Run the real go/no-go probe with
`xvfb-run -a node scripts/obsidian-frontmatter-ownership-spike.cjs`. The
report records the actual Add file property command, its callback shape,
effective hotkeys, and observed dispatch. On Obsidian 1.15.1 the command is
`markdown:add-metadata-property`; another metadata command is not a substitute.
The [takeover matrix](#frontmatter-takeover) verifies production adapters.

The offline wrapper `scripts/test-obsidian-vim-yank-flash-e2e.cjs` is part of
`npm test`. It checks the scratch-vault fixture without launching Obsidian;
run the real CDP check on athena after an Obsidian upgrade, as described in
[Bob Vim Yank Flash](https://bobs-org.github.io/reference/plugins/bob-vim-yank-flash/#verification).

The offline wrapper `scripts/test-obsidian-bank-ui-e2e.cjs` is part of `npm test`;
run the real CDP walkthrough with `xvfb-run -a node scripts/obsidian-bank-ui-e2e.cjs`.

The album UI and schema-writer wrappers are part of `npm test`; their real-Bob
checks are reported as skipped when `BOB_BIN` is absent. For acceptance, set
`BOB_BIN` to the verified current checkout binary. Run the isolated real-CDP
walkthrough with `BOB_BIN=/path/to/bob xvfb-run -a node
scripts/obsidian-album-ui-e2e.cjs -e /snap/bin/obsidian -r /tmp/album-schema.json
-o /tmp/album-schema-shots`; its JSON report records the binary path and version.
Run the writer matrix with `BOB_BIN=/path/to/bob node
scripts/obsidian-album-schema-writer-e2e.cjs --self-test`.

The Projects UI offline wrapper is part of `npm test`; it validates the fixture
and probes without launching Obsidian. For acceptance, build Bob from the
current bob-cli checkout and provide both `BOB_BIN` and `BOB_CLI_DIR` so the
runner can verify and record the binary's source checkout. It seeds an isolated
Git vault, invokes real projects JSON commands, opens only that vault in an
owned Obsidian process/profile, and records a JSON report and screenshots. Run
the real walkthrough under an independent Xvfb display:

```bash
BOB_BIN=<bob-cli-cargo-target>/debug/bob \
BOB_CLI_DIR=<bob-cli-checkout> \
xvfb-run -a node scripts/obsidian-projects-ui-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/projects-ui-e2e.json -o /tmp/projects-ui-e2e-shots
```

Review every screenshot and the report's checks, note-byte hashes, and logged
Bob sync/list calls. The offline self-test is fixture coverage only; it does
not count as real Obsidian acceptance.

The Record Card wrapper in `npm test` checks fixtures, selective Properties hiding,
byte boundaries, freshness assertions, and the stdin-forwarding writer recorder
without Obsidian or Bob. This is offline coverage only.

For real acceptance, use athena's Obsidian Electron binary and a clean copy
of the current bob-cli checkout and bob-plugins source under a disposable
directory. Build `bob` from that checkout and place the exact binary at its
`target/debug/bob`. Then run:

```bash
BOB_CLI_DIR=<disposable-bob-cli-checkout> \
BOB_BIN=<disposable-bob-cli-checkout>/target/debug/bob \
xvfb-run -a node scripts/obsidian-record-card-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/record-card-e2e.json -o /tmp/record-card-e2e-shots
```

The runner refuses a missing or incompatible supplied binary; it records the
bob-cli source SHA, binary SHA256, version, and the real `record_values_v1`
capability from `bob albums list`. If a build coordinator transports uncommitted
CLI changes, it must also provide `BOB_CLI_PROVENANCE` (a JSON file) and
`BOB_CLI_PROVENANCE_SHA256` (that file's SHA256). The version-1 manifest contains
`schema_version: 1`, `sourceSha` (base commit), `sourcePatchSha256` (SHA256 of
`git diff --binary --no-color --no-ext-diff --no-textconv --no-renames HEAD`), and
`binarySha256`. Freeze the source before building and check it again afterward;
transport the base, exact patch, manifest and resulting binary together. The runner
checks all four against the transported checkout, refuses untracked source inputs,
and records the manifest and patch hashes. Without a manifest the checkout must be
clean. This provenance check does not replace the build and test gates.

It creates a unique scratch Git vault with a
local bare remote, an owned Obsidian profile/process/debug port, and explicit
`BOB_DIR` plus a missing test-config path. The scratch app starts with native
Properties and the inline title enabled. Per-key probes require title/schema rows
hidden and other metadata visible, including after file/mode changes. Cursor checks
reach the body boundary in Live Preview and the YAML closing delimiter in Source,
where the native Properties widget does not replace YAML. Hover checks use an
authored body link, independently of the record walk rail. It preserves a failure
report and screenshots for diagnosis, records pass/fail/skipped assertions and console
exceptions, and never opens the live vault. Copy the report and screenshots back
from athena and inspect every PNG; `--self-test` is not real-Obsidian acceptance.

The default `--scope full` requires every sheet and interaction assertion. It loads
ledger-tools, navigation-hotkeys and Command Mode, exercises real controls and keyboard
input, and records writer stdin/results separately from previews across seven
typed stages, Undo, refusal drafts, YAML return, Schema Card navigation, and Markdown
byte boundaries. Failed workflows retain keyboard focus and subprocess evidence.
Field selection clicks the label and requires native focus with an unchanged active
note; a populated value may be a navigable link, so the row centre is never the
gesture. The YAML, invalid-number, and stale-edit checks keep the refusal, draft,
field, focus, and bytes intact with no writer call, and Done restores Live Preview
on the same field. Missing workflows fail the run. `--scope sheet` proves rendering
only and cannot stand for full acceptance.

The intention card wrapper in `npm test` checks fixtures, clocks, byte
boundaries, keys, and probe syntax only. For real acceptance, build Bob from the
current bob-cli checkout and run the isolated walkthrough under Xvfb:

```bash
BOB_BIN=<bob-cli-cargo-target>/debug/bob \
BOB_CLI_DIR=<bob-cli-checkout> \
xvfb-run -a node scripts/obsidian-intention-card-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/intention-card-e2e.json -o /tmp/intention-card-e2e-shots
```

It seeds day, week, and quarter notes relative to the run's local date (plus
fixed ISO year-boundary notes), records the test clock, bob provenance, plugin
hashes, every writer call with stdin, and screenshots. The run proves Reading
and Live Preview placement and seven-key ownership, fail-open cases, `=`,
`[n=r`, `=[r`, guarded edits with Undo, navigation, entry points, the YAML
excursion, a two-pane stale draft, body-edit survival, and an emulated old bob.
Its landing checks hold metadataCache back to prove the applied-write overlay,
retry a stale remove by target, race keys and clicks against Undo, and capture
the Reflection summary context, auto-growth, and Alt+J animation in light,
dark, and narrow views. Any unrun check fails the run. Inspect every PNG
before claiming acceptance.

2026-12-03 verdicts on bob-plugins `751dc496` (bob-cli `e8c5aa74`, bob 0.6.0):
record-card full passes 82 with 46 failing on the demoted-embed entry timeout;
intention-card full passes 81 with 4 failing on the native fail-open recovery.
Both failure sets are byte-identical on the pre-epic `52934af1` baseline, so
both are pre-existing and no editor-epic regression.

The live-vault coverage audit requires Python 3 with PyYAML (also used by the docs
tooling). It is independent of the scratch UI walkthrough and never repairs the vault:

```bash
python3 scripts/record-card-vault-coverage.py --vault ~/bob \
  --bob /absolute/path/to/bob --report /tmp/record-coverage.json
```

It discovers canonical records across non-hidden Markdown and cross-checks album
folders against `bob albums list`, then calls only `bob records show`. Each authored
YAML key must have exactly one home in properties, identity or other. Absent schema
rows are counted separately. Duplicate YAML keys, malformed inputs, misplaced records,
failed reads and unexpected findings fail explicitly. Reports retain paths, keys,
hashes and finding codes, without publishing values. `--expected-findings` accepts a
JSON array of exact `path`, `code`, `field` (or null), and nonempty `reason` entries;
unused entries fail, so a blanket warning allowlist cannot hide new findings.
Rejected reads retain Bob's error code and remain failures; their authored keys do not
contribute to the covered-key count. An expected warning cannot excuse a rejected read.

Up to eight independent read-only Bob processes run concurrently (`--workers`, 1–8)
to shorten the live audit window. Each has a 30-second timeout (`--timeout`), and the
audit hashes all inspected Markdown before and after. Results remain ordered by path;
each discovered record is checked even when multiple paths resolve to the same route.
Concurrent changes are recorded as unstable reads
and trigger at most two snapshot retries (`--retries`). Successful record reads can be
reused within a run only when all paths, all frontmatter, and complete album and record
bytes remain unchanged. Ordinary-note body activity therefore triggers a fresh scan
without repeating every successful subprocess. Rejections and timeouts are always
retried. The report records executed/reused reads per attempt, and the final full
snapshot must settle; a settled retry never claims the original run was byte-neutral.
The report must live outside the vault. Symlinks are reported without following them.
The registered offline test exercises positive
coverage and deliberate omissions, duplicates, read failures and concurrent changes.

## Command chip preview and e2e

`scripts/preview-command-chips.cjs` renders every command-chip face from
the built `plugins/bob-chips/main.js` and `styles.css` in headless Chromium.
It uses the real scanner, builders, run store, paint model, and painter
under the shared Obsidian baseline in
`scripts/preview-obsidian-baseline.cjs` (the same 2.1.2 button rules and
default light/dark palettes as the copy-chip preview, including
`--color-blue` and `--text-on-accent`). Command Mode's own resolver
produces the verdicts from
`scripts/fixtures/command-mode-resolve-vectors.json`. The page puts chips
on plain, Blocked, Next, and WIP rows beside cyan inline code and accent
links, and captures light, dark, a 390 px viewport, dark with reduced
motion, print, and the cards in light and dark. It fails when a Live
Preview span and a Reading button compute a different fill, border,
shadow, ink, padding, font, or outline in any state; when a state changes
the chip's or the well's size; when a sweep of 7,272 layouts per surface
(widths 120–420 px, 0–11 lead words, six faces) strands the well, wraps
an end cap alone, overshoots by more than the end padding, or shifts when
the tooltip shows; when face ink falls under 4.5:1 or the glyph under 3:1
on its fill; when the progress bar is not on the face; when a payload
appears in an attribute or the ARIA names are wrong; when a card's Run
button changes width between Run and Output, or a copy-only card's Copy
button changes width between Copy, Copied ✓, and Copy failed; when reduced
motion still animates; or when any state prints as more than plain inline
code. Set `CHROMIUM_PATH` when no Chrome is on `PATH`:

```bash
node scripts/preview-command-chips.cjs --out /tmp/command-chips-preview
```

`scripts/obsidian-command-chips-e2e.cjs` drives chips in a real Obsidian
with trusted CDP mouse input. The profile, home, XDG tree, and vault live
under one `/tmp` run root. Command Mode's `bobPath` names a stub `bob`
that serves a fixture catalog, logs every invocation, and writes only its
own scratch note. The stub is also first on `PATH`, and no other `bob`
candidate exists. The runner refuses to launch if any of that isolation
fails. Tasks and Dataview are copied from `--query-plugins DIR` (default
`~/bob/.obsidian/plugins`), and the cases need them. The wrappers
`scripts/test-obsidian-command-chips-e2e.cjs` and
`scripts/test-command-chips-preview.cjs` run in `npm test`. They check the
fixture, the stub, the isolation boundaries, and the preview matrix
offline; they are not acceptance. Run the real check on athena, whose
Node 20 needs `--experimental-websocket`:

```bash
xvfb-run -a node --experimental-websocket scripts/obsidian-command-chips-e2e.cjs \
  --out /tmp/command-chips-e2e
```

Its `report.json` records each case, the stub's full invocation log,
and the Tasks, Dataview, Bob Chips, and Command Mode versions.
`scripts/obsidian-command-chips-look-e2e.cjs` adds the look cases: a labeled
ready chip as a Live Preview span and a Reading button computes one look
at rest and under a trusted CDP hover, the tooltip shows about 0.4 s after
the hover, a trusted click turns the well green, and a `ref/` chip wears
the copy well. Hover captures force `:hover` through DevTools.
`scripts/test-command-chips-look.cjs` statically checks the run styles.
`scripts/obsidian-command-mode-status-chip-e2e.cjs` is the matching Command Mode status-chip acceptance (reveal, ticking clock, settle fade). The 2026-12-03 reruns on the stale-DOM guard build pass: base, look, author, and keymap suites.

## Copy chip preview and e2e

`scripts/preview-copy-chips.cjs` renders copy chips and `bob-copy` cards
from the built `plugins/bob-chips/main.js` and `styles.css` in headless
Chromium, using the real scanner, builders, and feedback under Obsidian
2.1.2's own button rules and default light and dark palettes. The page
puts chips on plain, Blocked, Next, and WIP rows beside cyan inline code
and accent links, and captures light, dark, a 390 px viewport, dark with
reduced motion, print, and the cards in light and dark. It fails when a
Live Preview span and a Reading button compute a different fill, border,
shadow, ink, padding, font, or outline in any state (rest, hover, pressed,
keyboard focus, copied, failed); when a state changes the chip's or the
well's size; when a sweep of 3,636 layouts per surface (widths 120–420 px,
0–11 lead words, three faces) strands the glyph, wraps an end cap alone,
overshoots by more than the end padding, or shifts when the tooltip shows;
when face ink falls under 4.5:1 or the glyph under 3:1 on its fill; when
the tooltip is not hidden at rest, not delayed 0.4 s, or not shown above
the chip with the builder's text; when any state prints as more than plain
inline code or a card prints chrome; when reduced motion still animates;
when a payload appears in an attribute or the ARIA names and descriptions
are wrong; or when a card's Copy button takes Obsidian's button look or
changes width between Copy, Copied ✓, and Copy failed. Set `CHROMIUM_PATH`
when no Chrome is on `PATH`:

```bash
node scripts/preview-copy-chips.cjs --out /tmp/copy-chips-preview
```

`scripts/obsidian-copy-chips-e2e.cjs` checks one labeled chip in a real
Obsidian scratch vault: the Live Preview span and the Reading button
compute one look at rest and under a trusted CDP mouse hover, the tooltip
shows about 0.4 s after the hover, and a trusted click turns the well
green and copies byte-exact. It saves `copy-chip-{live,reading}-{rest,hover,copied}.png`
to `--out`. A clipped screenshot drops a trusted hover in Electron, so the
hover captures force `:hover` through DevTools. `scripts/test-copy-chips-look.cjs`
statically checks the copy styles, and `scripts/test-copy-chips-preview.cjs`
and `scripts/test-obsidian-copy-chips-e2e.cjs` run the offline self-tests
in `npm test`; they are not acceptance. Run the real check on athena from a
fresh `/tmp` copy of the working tree, never from `~/bob`:

```bash
xvfb-run -a node --experimental-websocket scripts/obsidian-copy-chips-e2e.cjs \
  --out /tmp/copy-chips-e2e
```

The 2026-12-03 rerun on the stale-DOM guard build passes end to end
(Alt+Click, Mod+Shift+Y save, reversed visual wrap, palette, byte-exact note).

## Section Map preview

`scripts/preview-section-map.cjs` renders the production Section Map painter
(`createSectionMapHost` from `src/474-section-map-view.js`) plus
`plugins/bob-navigation-hotkeys/styles.css` in headless Chromium. Models come
from the built bundle's `buildFittedSectionMap`, and placement comes from the
production `computeSectionMapPlacement` over the fixture pane's measured
rects, so the PNGs show what the shipped code paints. Each scene sets its own
pane height. The page captures twelve scenes in light and dark: margin mode
with the from-ring and both chips, a windowed 42-heading note in overlay
mode, a wrap on a 3-heading daily note, the compact strip, the only-section
state, odd and untitled labels, a two-press mid-slide (re-measured after the
140 ms pill slide settles), a Notice nudging the overlay card, reduced
motion, a 220 px short pane that keeps the current row, a long current label
that wraps, and a reduced-motion wrap whose badge reports
`animation-name: none`. It fails when the card does not paint, escapes the
pane, clips a row, misses the current row with the pill, shows the wrong
mode, renders the only-section counter wrong, lets the compact strip exceed
one line, or when body ink falls under 4.5:1 on the surface in either theme.
Set `CHROMIUM_PATH` when no Chrome is on `PATH`:

```bash
node scripts/preview-section-map.cjs --out /tmp/section-map-preview
```

`scripts/test-navigation-section-map-view.cjs` covers the same painter and
placement in a fake DOM (mode boundaries, keyed reconciliation, slide versus
crossfade, chips, ring, gaps, compact content, entrance replay, hostile
labels, malformed models) and runs in `npm test`; it is not acceptance.

Real-Obsidian acceptance lives in `scripts/obsidian-section-map-e2e.cjs`: it
drives real Ctrl+J / Ctrl+K keys over CDP in an owned scratch vault, proving
the insert / non-Vim `hotkeys.json` route and the Vim normal-mode route
independently (Vim maps off for the hotkey case; `hotkeyManager.setHotkeys`
clears the JSON bindings for the Vim case; the vault's exmap+nnoremap pair
emulated with the CodeMirror Vim API, recorded in the report). It then checks
the linger lifecycle and every dismissal reason — `j`/`k` enter normal mode
before the map is shown, `q` still records a Vim macro, and a pop-out Escape
dismisses — plus the wrap pill, chip-target parity, 42-heading windowing with
exact gap counts, a short horizontal split, a long current label, reduced-motion
wrap, the compact strip in a narrow split, margin mode with readable line
length, the pinned peek, unchanged note hashes, and a clean console, with
light and dark screenshots. `scripts/test-obsidian-section-map-e2e.cjs` runs
its offline self-test in `npm test`:

```bash
xvfb-run -a node scripts/obsidian-section-map-e2e.cjs \
  -e /snap/bin/obsidian -r /tmp/section-map/report.json -o /tmp/section-map/shots
```

## Prose-field walkthrough

`scripts/obsidian-prose-field-e2e.cjs` drives `[[` completion through the real
Work summary (S1), Task Card review and scheduled reason (S10, S11), Intention Card
reflection (S14), and Record Card text and link stages (S15). It uses trusted CDP keys
in one owned Obsidian on a scratch Git vault. On each surface it filters, drills `#`,
accepts with Enter and a held Enter, undoes once with Ctrl+Z, closes the band with
Escape, submits, and checks the written note text. `BOB_BIN` is the bob the plugins
spawn. Run it on athena from a fresh `/tmp` copy of the working tree:

```bash
BOB_BIN=$HOME/.cargo/bin/bob xvfb-run -a node --experimental-websocket \
  scripts/obsidian-prose-field-e2e.cjs -r /tmp/prose-walk.json -o /tmp/prose-walk-shots
```

## Prose-task walkthrough

`scripts/obsidian-prose-task-e2e.cjs` drives `((` completion through the real
Work summary (S1), dense successor cancel reason (S6), Task Card review and
scheduled reason (S10, S11), Intention Card reflection (S14), and Record Card
text and link stages (S15). On each surface it accepts an identified task,
names an ID-less task, undoes once, checks Enter safety and the Esc ladder,
submits, and confirms `[[target#^id]]` in the written note. It then runs
`bob task reconcile` and checks the target's `🪢 LINKED FROM` row for a `💬`
mention chip with no Task Link or relation. `BOB_BIN` is the bob the plugins
spawn. Run it on athena from a fresh `/tmp` copy of the working tree:

```bash
BOB_BIN=$HOME/.cargo/bin/bob xvfb-run -a node --experimental-websocket \
  scripts/obsidian-prose-task-e2e.cjs -r /tmp/prose-task-walk.json -o /tmp/prose-task-shots
```

## Group-jump walkthrough

`scripts/obsidian-group-jump-e2e.cjs` proves `[N` / `]N` in one owned Obsidian.
Real bob scaffolds the period notes and syncs a `walk_by` album in a scratch Git
vault. A logging shim lets the plugins reach only the period, album, and record
commands. The run covers weeks, quarters, years, dailies, and authored `«` / `»`
nav lines. It also covers grouped records, creatable and ghost stops, `]}`, and
rail and footer clicks with `<C-o>`. It needs Templater and a bob that reports
`record_walk_groups_v1`:

```bash
BOB_BIN=$HOME/.cargo/bin/bob xvfb-run -a node \
  scripts/obsidian-group-jump-e2e.cjs -r /tmp/group-jump.json -o /tmp/group-jump-shots
```

## Tree-note link-walk walkthrough

`scripts/test-obsidian-tree-walk-e2e.cjs` validates the synthetic fixture set,
the eight keys, and the screenshot inventory without launching Obsidian. That
offline check is not real acceptance. Run the full walkthrough on athena
against the current source build:

```bash
xvfb-run -a node scripts/obsidian-tree-walk-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/tree-walk.json -o /tmp/tree-walk-shots
```

The runner creates a scratch Git vault and owned Obsidian profile with the
`pig/foo/bar/baz/goo/alpha/beta/zoo` tree, top-level and nested areas, open
and closed sibling projects, notebooks nested three deep, two prose notes
under one parent, malformed parents, the inline-code hazard note, an authored
nav-line note, and a 64-child project parent. It never opens the live vault
and puts a refusing `bob` shim first on `PATH`. The run covers all eight
keys on all four types, rail/footer/key agreement, the card-floor invariant
on tree, day, and record cards, live reparent/rename/`^prj` updates,
stale-stop re-validation (`The stop changed — try again`), passivity (zero
vault writes and zero bob spawns), zero console errors, and Reading
card-paint perf on the 64-child host. Capture every type in Live Preview and
Reading, in light and dark, at 420 px, and in forced colors. Inspect every
PNG and record a visual verdict before calling the bead GO. Retain the
reports, the review, and the screenshots with `/sase_artifact`.

## Area and Project card walkthrough

The offline wrapper `scripts/test-obsidian-home-cards-e2e.cjs` is part of `npm test`.
It checks the synthetic fixtures, screenshot inventory, probe syntax, and acceptance
rules without launching Obsidian, and is not real-app acceptance. Run the real
walkthrough on athena from a fresh `/tmp` copy of the working tree under an
independent Xvfb display:

```bash
xvfb-run -a node scripts/obsidian-home-cards-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/home-cards-e2e.json -o /tmp/home-cards-e2e-shots
```

It seeds an isolated Git vault with synthetic Area and Project notes only, copies the
built ledger-tools plus navigation-hotkeys, task-status-cycler, and Tasks, pins
`2026-11-24` through `BOB_NOW` and an in-page `Date` override, and owns the Obsidian
process/profile/CDP target. A `bob` shim on `PATH` records every subprocess. The run
proves both species in Live Preview and Reading, extra fixtures (archived terminal,
late H1, deep ancestry, long summary, shadowed/invalid clock, cap-off, created
stamps, nested inbox, nested `^prj`, untyped control), `--` collapse and `-0` drawer in both
modes, Settings/chip handoff to the browse editor, missing-editor inert rendering,
modifier crumbs, Source/eligibility/rename/delete, injected mount failure with native
title restore, denied embed/print/mobile contexts, native Properties hidden only while
the ownership gate is valid and restored on failure, Task Card open/close on `^prj`
with `Esc`/`q`/`Ctrl+[`, and Ctrl+Enter on a separate completion fixture. Screenshots
cover light/dark × wide/narrow (narrow card
containers at or below the 420 px breakpoint), collapsed, open-drawer, and reduced
motion, with recorded container geometry and visual verdicts. Review every PNG and
the report's checks, note-byte hashes, and bob invocation log. Copy the report and
screenshots back from athena and retain them through `/sase_artifact`.

The cursor walkthrough puts Vim on body text below an Area card and a Project card.
After each Live Preview `-0` drawer open/close and `--` collapse/expand, it checks that
the editor head is unchanged, the card height changed, and the painted block cursor is
within 2 px of `coordsAtPos(head, 1)`. The report records the checks
`underscore-open-cursor-tracks-text`, `underscore-close-cursor-tracks-text`,
`minus-collapse-cursor-tracks-text`, `minus-expand-cursor-tracks-text`,
`minus-project-collapse-cursor-tracks-text`, and `minus-project-expand-cursor-tracks-text`.
It also checks Project `--` collapse/expand. Each step keeps the same editor head,
changes card height, and leaves the drawn block cursor within 2 px of the text.

## Bank and home-card takeover evidence

The production-adapter runner, `scripts/obsidian-frontmatter-takeover-e2e.cjs`, opens
synthetic notes in an isolated vault. Area, sub-area, inbox (INBOX pill), active
Project, terminal Project, and Bank each show one card, one title, and one Properties
foot, with native Properties hidden, in Live Preview and Reading. Untyped `area.md` and
`project.md` stay native type notes. Untyped `root.md` mounts the Root Card. Area notes
under `_templates/`, `done/`, and `_conflicts/` stay
native. A `props_v1`-only bob keeps Area and Project native (fail open) while Bank stays
owned. Bank never takes Area ownership.

On Area and Project in Live Preview, `-0` toggles the Properties drawer and `--` folds the details.
`=` opens species Settings, bare `+` opens the generic editor, and Esc, `q`, and
Ctrl+`[` close it. Vim `k`/`gg` and Up land on visible body text. The active `^prj` line
keeps its byte hash through selection and adjacent typing. CDP IME composition does not
compose on that line, so IME is not covered. Shared checks cover capability,
source/cache, context, mount, path, and unload recovery.

The 2026-11-27 runs at bob-plugins `0ffb4511` with bob `dc96ef4c` are GO 76/76 twice:
38/38 Live Preview, 14/14 Reading, and 24/24 shared. Each run has 78 screenshots and no
console exceptions. All 32 Area, inbox, and Project PNGs pass review and are identical
across runs. Evidence: `file:explicit:dc34d1462acc604726734526`. The three earlier
GO 63/63 runs, before the Area and Project fixtures, are report
`file:explicit:660cabc9cf32530dcf480887` and bundle
`file:explicit:d254ed707483200bbaaca14f`.

## Card foot walkthrough

`scripts/obsidian-card-foot-e2e.cjs` proves the shared property-card foot and
drawer in an isolated Obsidian vault with a real bob. It covers album, record,
day, week, quarter, year, and bank setup feet in Reading and Live Preview,
including identity-only notes and collapsed record/bank states. It proves the
disclosure and `-0` toggle the same drawer, normal `=` still opens the
appropriate editor, palette/Command Mode work without a Vim prefix, cursor and
selection stay unchanged on `-`, typing `a-b` in Vim's `/` search prompt leaves
the drawer unchanged, opening an off-screen foot scrolls it into
view while collapse does not scroll, `y` rows carry source lines (including
duplicate and invalid-YAML recovery), nested schema/setup links reach existing
editors, per-note session survives walk-away and two panes share state with
unique disclosure IDs, and paint/fold/toggle/collapse write no Markdown and
spawn no bob. The offline wrapper `scripts/test-obsidian-card-foot-e2e.cjs`
is part of `npm test`; it checks fixtures, probe syntax, keys, and the runner
file without launching Obsidian or bob, and is not acceptance. Run the real
walkthrough on athena from a fresh `/tmp` copy of the working tree under an
independent Xvfb display:

```bash
BOB_BIN=<bob-cli-cargo-target>/debug/bob \
BOB_CLI_DIR=<bob-cli-checkout> \
xvfb-run -a node scripts/obsidian-card-foot-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/card-foot-e2e.json -o /tmp/card-foot-e2e-shots
```

It seeds a scratch Git vault with album, record, temporal, bank, duplicate,
invalid, unclosed, identity-only, and missing-created fixtures, copies the
built ledger-tools (plus hotkeys and Command Mode for `--scope full`),
verifies the explicit current bob binary with the same clean-tree or pinned
provenance gate as the record-card runner, and records the bob-cli source SHA,
binary SHA256, version, plugin hashes, every writer invocation, note-byte
hashes, console exceptions, and the full screenshot matrix. Coverage limits:
`--scope full` requires every species, both modes, the drawer/entry-point
matrix, and the no-write/no-spawn gates; `--scope foot` proves rendering only
and its result cannot stand for full acceptance. Review every PNG and the
report's checks, note-byte hashes, and logged bob invocations. Copy the report
and screenshots back from athena and retain them through `/sase_artifact`.
The 2026-12-03 real run on bob-plugins `751dc496` (bob-cli `e8c5aa74`, bob
0.6.0) passes 117/117.

## Property Editor walkthrough

`scripts/obsidian-property-editor-e2e.cjs` proves the generic `+` Property
Editor in an isolated Obsidian vault with a real bob. Write-path coverage
includes project, day, plain, and record notes: exact disk bytes after edit,
add, delete, undo, and redo; Tab completion and Shift+Enter literal names;
checkbox, datetime, tags, ordered list, and null versus empty-string
preservation; derived and identity refusals with YAML targets; invalid,
unclosed, and duplicate YAML recovery; old-bob read-only; and record-field
handoff. Parity coverage on a dedicated fixture note adds keyboard rename
(including duplicate and protected-destination refusals) with undo and redo;
source-order reorder with traveling comments, boundary no-ops, the filter
lockout, and reduced-motion moves; mark and visual-range batch delete with
undo plus mixed-protected refusal; incremental filtering with focus return,
empty results, Esc layering, and marks reset; source-exact copy (comments
included) with protected-row and opaque cases; overwrite paste with
New/Replace/Skipped review, stale-preview invalidation, malformed and
all-skipped blocking, and one undoable batch; the multiline YAML value stage
(save, malformed drafts, and opaque refusals); local kind conversion with the
`created`-to-datetime warning and undo; and the separately confirmed vault
property-type change confined to the scratch vault. Interaction coverage adds
the menu/stage/filter/modal close ladder, native clipboard inside text
inputs, two-pane unsaved renames, and unload during paste reads and previews.
Surface coverage includes two panes of one note with unsaved editor
text, a stale draft that keeps its preview, history across close and reopen,
`y` then Done restoring Live Preview and the same key, duplicate occurrence, or
nearest surviving row, the Esc / `q` / Ctrl+[ close ladder (`q` types in a
field; Ctrl+[ never does), plugin unload with no late reopen, and every entry
point (`+` and Shift+`=` in Live Preview Vim normal, with `=+` falling
through, palette **Edit note properties**, Command Mode, drawer key-label /
Add property / Edit all, and
`openPropertyEditor`) on ordinary and invalid-YAML notes. Screenshot coverage
adds light/dark and narrow/wide views of the marked rows, filter, rename,
YAML, paste-preview, and conversion/global-warning states, each with layout
probes for clipping, overlap, overflow, focus, and selected-versus-marked
contrast.

Area/project settings have a separate scenario module,
`scripts/obsidian-property-editor-e2e-settings.cjs`, called by the same real
Obsidian runner. It uses contract-shaped area, project, and top-level project
fixtures. It checks Settings and chip focus, `+`/`=` routing, ready-cap ghost
→ override → clear with exact undo/redo bytes, Summary and Review stages,
Stats root set/clear and top-level refusal,
project-task navigation without scheduling writes, managed/loose-row parity,
and independent old-Bob and missing-contract fallbacks. Warning cases save
and undo long summaries and colliding Capture names; copy cases preserve
legacy theme and both clock keys, while a ghost leaves the clipboard alone.
The run also deletes and restores retired counts, exercises IME Enter on a
Summary draft, and visits every rendered policy chip.

The area and project fixtures live at the vault root with unique stems
(`settings-acceptance-area.md`, `settings-acceptance-project.md`), because
Capture names only collide between routable capture targets. Before
launching Obsidian, the supplied Bob must recognize the fixture's exact
`#task … ^prj` line and its nested/top-level Stats root distinction, and a
dry run of `Garden` on the project must return
`project_name_aliases_conflict` without writing. Bank routing probes the
setup modal separately from the persistent inline bank panel. Consecutive
Stats root toggles await the confirmed contract and completed save, since
file replacement precedes that response.

Warnings are read only after Bob's guarded preview is ready for exactly the
draft the stage currently builds. The local `Preview ·` line paints before
Bob answers, so it is never treated as Bob's verdict.

Screenshots cover populated area and project settings, plus all four simple
stages (Summary, Ready cap, Review, Capture names), in light/dark and
wide/narrow layouts. Each stage is captured holding a valid changed draft
with its Bob preview settled. Esc then cancels it, and the note bytes must
be unchanged. Header probes require the badge, titles, and actions not to
overlap or leave the header, and the title column to stay readable. Narrow
modals wrap the actions onto their own row. Stage screenshots require
visible controls and the preview inside an uncompressed stage, and long
settings values must wrap inside their rows. Controls are scrolled into
view after each resize; an offscreen stage is not visual acceptance.

The offline wrapper verifies these fixtures and registers all settings
coverage in the report. It does not replace the real application run or
screenshot inspection.

The offline wrapper `scripts/test-obsidian-property-editor-e2e.cjs` is part of
`npm test`. It checks fixtures, fake-bob JSON, probes, coverage mapping, and
the runner file without launching Obsidian or bob, and is not acceptance.
`--self-test` on the runner is the same offline gate.

For real acceptance, use athena's Obsidian Electron binary and a clean copy of
the current bob-cli checkout and bob-plugins source under a disposable
directory. Build `bob` from that checkout and place the exact binary at its
`target/debug/bob`. Then run:

```bash
BOB_CLI_DIR=<disposable-bob-cli-checkout> \
BOB_BIN=<disposable-bob-cli-checkout>/target/debug/bob \
xvfb-run -a node scripts/obsidian-property-editor-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/property-editor-e2e.json -o /tmp/property-editor-e2e-shots
```

The runner refuses a missing or incompatible supplied binary and records the
bob-cli source SHA, binary SHA256, version, plugin hashes, and the real
`props_v1` capability from `bob props show`. If a build coordinator transports
uncommitted CLI changes, it must also provide `BOB_CLI_PROVENANCE` and
`BOB_CLI_PROVENANCE_SHA256` as the record-card runner does. Without a manifest
the checkout must be clean.

It seeds a unique scratch Git vault, copies built ledger-tools plus
navigation-hotkeys and Command Mode, enables Vim mode and a Ctrl+P command
palette binding, and never opens the live vault. The report retains pass, skip,
and fail assertions, console exceptions, Bob invocations, light/dark
narrow/wide screenshots, and per-image layout metrics (clipping, key/value
overlap, adjacent-row overlap, value overflow, selected-row contrast,
locked-row contrast, focus ring). The runner's layout probes are automated
geometry checks (`visualVerdict: layout-probed`); they do not inspect the PNG
pixels. Open and review every PNG, record per-image hashes and verdicts on the
report, and only then claim visual acceptance. The offline self-test is not
real-Obsidian acceptance. Copy the report and screenshots back from athena and
retain them through `/sase_artifact`.

## Frontmatter takeover

`scripts/obsidian-frontmatter-takeover-e2e.cjs` tests production album,
record, and temporal adapters in a disposable Git vault and owned Obsidian
profile/process. It never opens the live vault or manually claims ownership.
Build bob from the current primary checkout and supply it explicitly:

```bash
BOB_CLI_DIR=<disposable-bob-cli-checkout> \
BOB_BIN=<disposable-bob-cli-checkout>/target/debug/bob \
xvfb-run -a node scripts/obsidian-frontmatter-takeover-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/frontmatter-takeover.json -o /tmp/frontmatter-takeover-shots
```

Use athena's existing isolated execution route when the current host lacks
Obsidian/Xvfb. Transported CLI builds use the same `BOB_CLI_PROVENANCE` and
`BOB_CLI_PROVENANCE_SHA256` contract as the property-editor runner above.
The report records source SHAs, binary and plugin hashes, capability,
Obsidian version, command invocations, skips, console exceptions, and
per-image hashes. Its offline wrapper,
`scripts/test-obsidian-frontmatter-takeover-e2e.cjs`, belongs to `npm test`;
an offline pass is not real-app acceptance.

The required matrix covers automatic ownership in Live Preview and Reading
for day, week, record, and album, plus quarter/year and identity-only days,
`foreign-refresh-keeps-ownership` (one unrelated write, ownership held 1.5 s),
Source, navigation, malformed/unclosed YAML, cache skew, denied contexts
(embeds, hover, canvas, print, mobile), failed mounts, container replacement,
disable/unload, capability cases (pending/absent/failed probes, bob-path
switches, late replies), focus checks (Vim `k`/`gg`, Up at line zero,
Tab/Shift+Tab, body typing), autosave and slow-reparse ownership
(`live-autosave-keeps-ownership`, `live-slow-reparse-keeps-card`), Add mode
via Mod+`;`, shortcut, and command dispatch, and helper focus with
failed-opener fallback. Ordinary/bank notes and the File Properties sidebar
stay native. Container/attribute restoration is probed at the transaction or
frame boundary so settling waits cannot hide stale ownership.

Protected fixture hashes must stay unchanged during passive rendering;
invocation logs check for unexpected paint subprocesses. Native fallback
actions that may write use a separate disposable note. Screenshots dismiss
every editor layer, reset scroll/drawer state, and cover light/dark by
narrow/wide card views in both modes, bank's native controls, the Add editor,
Source, and malformed fallback. Open every PNG, verify its digest/size, and
record an individual visual verdict. Retain the raw and inspected reports, all
images, logs, and exact provenance through `/sase_artifact`.

The 2026-11-24 acceptance on Obsidian 1.15.1 passed 51/51 checks
(22 Live Preview, 8 Reading, 21 shared) and all 46 individually reviewed
captures, with no capture failures or console exceptions. Both desktop
modes support takeover; no mode-specific per-row-only restriction remains.
Bank and the denied contexts above retain native access. The tested plugin
commit is `3824ce558a08174d74addcc6f14687303dfd635a`; CLI source is
`8d82c621b25d1595ec8a495c30f6087fbc87f524`. The complete retained acceptance
archive is `file:explicit:85b3b710894edb85fafa6063`; phase `bob-cli-pf.6.1.4`
records exact binary/bundle hashes and the separate, reproduced baseline
aggregate-suite exceptions (`bob-cli-n0` and `bob-cli-km`). Those exceptions
do not represent failures in the real-app takeover matrix.

The 2026-12-03 real run on bob-plugins `751dc496` (bob-cli `e8c5aa74`, bob
0.6.0) passes 79/80; the sole failure is an Area-drawer timeout that is
byte-identical on the pre-epic `52934af1` baseline, so it is pre-existing.

## Real-Obsidian Cabinets acceptance

`scripts/test-obsidian-cabinets-e2e.cjs` validates the synthetic fixture set,
probe syntax, and screenshot inventory without launching Obsidian. That offline
check is not real acceptance. Run the full walkthrough on athena against the
current source build:

```bash
xvfb-run -a node scripts/obsidian-cabinets-e2e.cjs \
  -e /snap/obsidian/current/app/obsidian \
  -r /tmp/cabinets-e2e.json -o /tmp/cabinets-e2e-shots
```

The runner creates a scratch Git vault and owned Obsidian profile with synthetic
area, project, album, bank, prose, notebook, record, ref, and period notes. It
writes the accepted `open_up_to: 5` defaults and album Schema choice into the
profile's isolated Bob config; it never opens or writes the live vault. Named
fixtures cover `love.md`, `dev.md`, `sase.md`, `bob.md`, `sase_blog.md`,
`sase_blog_contents.md`, `movies.md`, and `eat.md`, including the first-paint
thresholds, the Projects open/closed header counts, the `--` ladder (fill
from the bottom, drain from the top, Properties first when open, rungless
temporal cards step Properties), a live
arm/preview/`--` check per card family (area, project, album, record,
notebook, prose with and without children, ref, bank, day, week, quarter,
year), the Prose/Outline key pick, the Records threshold, the six-notebook
session latch and reload, and config change re-resolution. The runner puts a
refusing `bob` shim first on `PATH`. The report records every Live Preview
and Reading species, keyboard and fail-open checks (Source mode, embeds,
hover, print, a forced mount error, and plugin disable), Find strict-inside
reveal of a hidden catalog, Outline-pane reveal of Projects and Records,
same-note `#Records` heading-link reveal, content parity of each cabinet body
against the stored callout rows in the note's bytes, cabinet paint timings,
markdown hashes, unexpected Bob spawns, armed-state family screenshots, and
each captured screenshot's hash and dimensions. The
cabinet-vs-inline perf budget needed the closed preview gate, so it retired at
go-live; the acceptance GO evidence on `bob-cli-qq.8` holds it.

Inspect every PNG in the screenshot directory, including the light/dark,
narrow/wide, Live Preview/Reading, reduced-motion, forced-colors, and
Source-mode captures.
Record a visual verdict for each image before calling the bead GO. Retain the
report and all screenshots with `/sase_artifact`. A runner error, failed check,
missing screenshot, or unreviewed capture is NO-GO; fix it in scope or record
the follow-up on the phase bead.

## Focused suites

Navigation Hotkeys, Task Status Cycler, and Block ID Prompt tests are
organized by behavior area and share their corresponding harness:

```bash
node --test scripts/test-navigation-hotkeys-*.cjs
node --test scripts/test-task-status-cycler-*.cjs
node --test scripts/test-block-id-prompt-*.cjs
```

Ledger Tools freshness has six focused files and shares
`scripts/ledger-tools-harness.cjs`. Keep their filenames explicit
because a `freshness-*.cjs` glob also selects other related suites:

```bash
node --test scripts/test-ledger-tools-freshness-placement.cjs scripts/test-ledger-tools-freshness-states.cjs scripts/test-ledger-tools-freshness-namespace.cjs scripts/test-ledger-tools-freshness-review-model.cjs scripts/test-ledger-tools-freshness-queue.cjs scripts/test-ledger-tools-freshness-tracking.cjs
```

The dependency-stage tests share
`scripts/navigation-dependencies-stage-harness.cjs`:

```bash
node --test scripts/test-navigation-dependencies-stage-ranker-and-pool.cjs scripts/test-navigation-dependencies-stage-entry-and-view.cjs scripts/test-navigation-dependencies-stage-writes.cjs scripts/test-navigation-dependencies-stage-mirror-and-badge.cjs scripts/test-navigation-dependencies-stage-stale-guards.cjs scripts/test-navigation-dependencies-stage-performance.cjs
```

The tie suites cover the §22 twins and absorption, plus stage copy, guarded
chord hints, live footer refresh, release alternatives, and kept-relation
notices:
`scripts/test-navigation-plain-link-ties.cjs` (mirrored PT vectors plus the
PT22+ planner vectors), with DW20–DW22 in
`scripts/test-navigation-dependencies-writer.cjs` and RBP12–RBP13 in
`scripts/test-navigation-blocks-edit.cjs`; `scripts/test-navigation-tie-chords.cjs`,
`scripts/test-navigation-tie-change-writer.cjs`,
`scripts/test-navigation-counted-tie-absorption.cjs`, and
`scripts/test-navigation-dependency-link-consumption.cjs` and
`scripts/test-navigation-tie-stage-copy.cjs` cover navigation tie dispatch,
combined writes, counted absorption through the counted entrypoints, Pomodoro
consumption, and stage copy.

The source-build suite is `scripts/test-plugin-build.cjs`. It
covers fragment manifests, deterministic output, read-only freshness checks,
and parity comparison. The full test command also checks that Ledger Tools
owns the `\p` Pomodoro-increment mapping and Navigation Hotkeys
owns `\s` for tab pinning.

## Related

- [Plugin architecture](architecture.md) — generated bundles and inventory files.
- [Deployment](deployment.md) — sync validated source into a vault.
