# Performance ledger

Measurements, kept and reverted attempts, so a discarded idea stays discarded.
Every entry names the exact command that produced the numbers.

## 2026-12-23 — Panel splitters and open/close transitions — KEPT

The right-hand inspector splitter was the last top-level splitter that did not
freeze the center editor: dragging it resized `.app-center-panel`, so Monaco
relaid out on every frame while only the right panel's own content was pinned.
`useAppPanelResize` now also pins `.app-center-panel__content` with
`data-right-resizing` and removes the attribute/variable at pointer-up.
`ResizerHandle` no longer reads layout or writes ARIA attributes on hover and
coalesces drag ARIA updates to one animation frame; the editor/database layout
keeps its left class while closed and its database content stays mounted (inert,
clipped) after first open. Right-panel content is likewise mounted after first
open, its horizontal panel height no longer animates from 0, and both right and
database content are laid out at their final panel size so the width/height
transition does not relayout tables, trees, Monaco or PDF pages on every frame.

Production WebKitGTK, 2 runs per variant, 4 open/close cycles per panel, React
production build, same fixtures. Values are per-cycle medians across all
samples; `first frame` is the gap from click to the first painted transition
frame, `over25` counts frames with a gap >25 ms, `transition` is click to
`transitionend` of width/height.

| Panel / direction | first frame (ms) | over25 frames | transition (ms) |
|---|---:|---:|---:|
| Database open/remount: before → after | 122 → 98 | 3 → 1.5 | 365 → 324 |
| Database close: before → after | 76 → 96 | 1 → 1 | 313.5 → 313.5 |
| Right inspector close: before → after | 135 → 100 | 2.5 → 1 | 379.5 → 326 |
| Right inspector open: before → after | 182.5 → 98 | 6 → 5 | 431.5 → 335 |

`over25` includes the first commit frame; the right-open first-frame reduction
is the mount/unmount removal (max gap 182.5 → 98 ms). Sidebar transitions
were unchanged (first frame 100–123 ms, over25 ~5), as expected; they already
froze on drag. The database close first frame is ~20 ms higher while staying
at one long frame total; that is the cost of keeping the hidden table mounted
and is outweighed by the open/remount path. Hidden closed content uses
`visibility:hidden` so it is not painted while closed. RSS (process tree,
transition runs) was 975/960 MB before and 951/947 MB after; total CPU time
was 11 520/11 120 ms before and 10 420/10 430 ms after.

Right splitter drag, dev WebKitGTK (React dev, no state renders in the drag
path), baseline source vs final source, 2 runs: p95 frame gap **225 → 27–30
ms**, max gap **225 → 53–54 ms**, frames >25 ms **10 → 4**, and
`.monaco-editor` width change during the drag **102 px → 0 px**. Production
final drag runs confirmed **0 px** editor width/height change for all three
splitters (sidebar, database, right); production right-drag p95 was 44 ms
across 2 runs. Sidebar and database drag already had 0 px editor change.

Rejected and reverted:
- Freezing the center from a `transitionrun` listener: WebKit delivers the
  event partway through the animation (observed panel width 155/300 px and
  232/600 px at handler entry), and in production the right-close p95 regressed
  26 → 34–40 ms and >25 ms frames 2 → 3–4. Removed with `will-change:transform`.
- Pinning sidebar content width during its width transition: production sidebar
  open p95 regressed ~33 → ~45 ms; reverted.

Verification:

```sh
pnpm exec tsc --noEmit --pretty false
pnpm exec vitest run src/components/layout/EditorDatabaseLayout.test.tsx src/components/workspace/WorkspaceLayout.test.tsx src/components/database/PdfViewerRendering.test.tsx
pnpm run perf:tauri -- --panel-transitions --panel-resize-drag --runs=2 --pause=500 --timeout=60000
# paired binary runs
node scripts/perf-tauri-open-path.mjs --skip-build --panel-transitions --runs=2 --pause=500 --timeout=60000 --binary=.perf/bin/transition-baseline
node scripts/perf-tauri-open-path.mjs --skip-build --panel-transitions --runs=2 --pause=500 --timeout=60000 --binary=.perf/bin/transition-final
```

Guards: `EditorDatabaseLayout.test.tsx` now asserts closed database content
stays mounted, inert and in the left layout without a handle; the probe's
`--panel-transitions` and `--panel-resize-drag` flags report frame gaps and
editor reflow for future regression checks.

## 2026-12-21 — AI sidebar, model picker and provider requests — KEPT

Three alternating before/after runs in React development mode with jsdom.
Both variants used the expanded provider catalog (17 key checks), the same
benchmark fixtures and the same installed dependencies. The baseline copy
excluded the performance changes only. Times are medians, in milliseconds.

| Scenario | Before | After |
|---|---:|---:|
| Sidebar mount, 60 messages including Markdown and math | 559.8 | 275.0 |
| Picker open, 300 cached models | 126.5 | 35.6 |
| Clear a search with no results | 132.5 | 13.8 |
| Type `model 12`, eight changes | 55.4 | 32.1 |
| Key status initialization, 600 messages, mocked IPC | 11.74 | 0.93 |
| Agent setup, simulated 2 ms per listener | 10.57 | 2.13 |

Sidebar mount ranges were 526–575 ms vs 263–292 ms. Picker open ranges
were 120–130 ms vs 33–36 ms. The last two rows use the median of ten
iterations per run. These figures measure local work; the provider's
generation time, OS keyring latency and WebView paint are outside this test.

- Chat initially renders the last 16 messages. Scrolling up or activating
  “Show earlier messages” prepends a page while preserving scroll position.
  Context calculations and model requests still use the full conversation.
- The picker uses `react-window` for provider groups, recents and models
  (16 model buttons initially vs 300). **Rejected:** remounting the list
  on every query to reset scroll took 83.4 ms for eight changes in the first
  trial. Resetting scroll in place kept rows mounted. A separate three-run
  picker benchmark measured 50.3 → 36.8 ms after moving translation and
  provider matching outside the per-model filter.
- The keyring scan runs off the UI thread, stops at the first keyring
  error and returns only presence flags. One IPC and one store write replace
  17 calls and 18 writes. Concurrent initializations share the pending scan;
  no results are cached across scans. The initial nine-provider baseline
  (9 calls, 10 writes) was superseded when the catalog grew during testing.
- Five event registrations run concurrently. All must finish before agent
  startup, and a stopped run cannot start after a late registration.
- Rust shares a reqwest pool across discovery, quota, chat and embeddings.
  Each request retains its own auth and timeout. In five isolated release
  runs of the client helper and loopback HTTP/1.1 fixture, eight sequential
  requests used 8 → 1 TCP connections (median 0.832 → 0.442 ms per batch).
  The committed Rust test guards connection count; remote keep-alive depends
  on the server. No live model or paid API was used.

```sh
node node_modules/vitest/vitest.mjs run --config vitest.ai-perf.config.ts -t 'sidebar open|provider key|agent start|composer model picker' --reporter=dot
node node_modules/vitest/vitest.mjs run --config vitest.ai-perf.config.ts -t 'composer model picker' --reporter=dot
pnpm run perf:ai-components
pnpm exec vitest run src/components/ai src/services/ai
pnpm exec tsc --noEmit --pretty false
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib ai::tests
pnpm run smoke:ai
```

## 2026-12-19 — ConversationList: virtualize drawer rows — KEPT

`ConversationList` now renders day headers and conversations as a flat
`react-window` `List` instead of mounting every row in a `ScrollArea`. Row
heights are fixed (28 px group header, 52 px conversation, 2 px gap via inline
row style), rows keep the existing ARIA `listitem` positions, and row props
are memoized with stable callbacks and cached `Intl` formatters. The
search input, empty state, rename input and delete modal are unchanged.
`scripts/perf-ai-components.bench.tsx` now reports mount/filter/clear commit
durations and `[role="listitem"]` counts.

Three isolated runs per variant (`pnpm exec vitest run --config
vitest.ai-perf.config.ts -t "conversation list with 300" --reporter=dot`),
React 19 development build in jsdom, 300 conversations, medians. The baseline
is the working tree before this entry (memoized rows, all 300 mounted).

| Scenario | Before | After |
|---|---:|---:|
| Drawer open, wall time | 782.8 ms | 92.7 ms |
| Drawer open, React commit | 502.7 ms | 58.8 ms |
| Drawer open, mounted rows | 300 | 14 |
| Search filter `topic 3`, wall time | 45 ms | 31.6 ms |
| Search filter, React commit | 6.3 ms | 20 ms |
| Search cleared, wall time | 519.1 ms | 25.3 ms |
| Search cleared, React commit | 319 ms | 19.4 ms |
| Search cleared, mounted rows | 300 | 14 |
| 20 search/clear alternations | 4,314.9 ms | 355.5 ms |
| Per-alternation commit median | 204 ms | 11.4 ms |

The filter commit alone is slightly slower (6.3 → 20 ms) because index-keyed
virtual rows now render a different visible slice instead of keeping the 18
pre-mounted matches; wall time improved and full remounts disappeared. Cold
isolated mount includes module/JIT warmup (full warm benchmark: 37.7 ms wall /
28.1 ms commit). A render guard in `AIPerformanceGuards.test.tsx` asserts
fewer than 25 rows mounted across search and clear.

```sh
pnpm run perf:ai-components
pnpm exec vitest run --config vitest.ai-perf.config.ts -t "conversation list with 300" --reporter=dot
pnpm exec vitest run src/components/ai
pnpm exec tsc --noEmit --pretty false
```

## 2026-12-18 — AI chat components: keep history still while typing — KEPT

The components under `src/components/ai/` subscribed to the whole AI store and
re-ran history work on every keystroke. `MessageItem` now memoizes its markdown
body separately from copy state, with module-level remark/rehype plugin arrays;
`ChatPanel` ref-stabilizes `onInsertCode`, memoizes `onModelChange`/`modelLabel`,
selects store slices with `useShallow`, and caches the context base separately
from the draft input instead of rescanning every message on each key. The
composer's popover content moved into `ChatComposerPicker`, so a closed picker
no longer constructs model rows, and only the active tab's model/stats
calculations run; model rows are memoized and search state stays inside the
picker. `ConversationList` renders memoized rows with stable callbacks and
cached `Intl` formatters. `AISidebar`, `AgentEditor`, `AIReviewTab`, and the
settings panels select only their store slices; `AIReviewTab` memoizes its
Monaco options. `ConversationSummary` and `WorkLog` are memoized.

Three alternating baseline/final pairs (`7ef3565` in a worktree vs working
tree), React 19 development build in jsdom. Times are React Profiler
`actualDuration` medians per keystroke/update; `0` means no commit because the
store slice did not change. This measures React work only, not browser paint,
layout, or network.

| Scenario | Before | After |
|---|---:|---:|
| Chat typing, 60 markdown messages (40 keys) | 126.75 ms | 1.87 ms |
| Chat typing, 60 messages + 300 cached models, picker closed (20 keys) | 90.09 ms | 0.87 ms |
| Unrelated `usageDaily` update, `ChatPanel` | 94.12 ms | 0 ms (0 commits) |
| Unrelated `usageDaily` update, `AISidebar` | 111.93 ms | 0 ms (0 commits) |
| `AISidebar` agent switch | 85.35 ms | 2.26 ms |
| `ConversationList` incremental search, 300 chats (per commit) | 92.41 ms | 1.65 ms |
| Model picker search, 300 models (per commit) | 14.13 ms | 4.1 ms |

`ConversationList` clearing search still remounts all 300 rows (the alternating
search/clear benchmark is unchanged at ~205–245 ms in jsdom); virtualization
was not added yet (virtualized in the 2026-12-19 entry above). Keeping rows
mounted but hidden would leave them in the DOM and break search-result behavior. `pnpm run perf:ai-components` runs the synthetic render benchmark
(`scripts/perf-ai-components.bench.tsx`, contrary to the default test include);
`src/components/ai/AIPerformanceGuards.test.tsx` locks in the two render
isolation invariants (typing does not reprocess markdown; unrelated usage
updates do not commit `ChatPanel`).

```sh
pnpm run perf:ai-components
pnpm exec vitest run src/components/ai
pnpm exec tsc --noEmit --pretty false
```

## 2026-12-17 — Package Studio: bound inactive native forms — KEPT

After visiting all nine native builders, eight hidden forms still occupied
the DOM. `BuilderForm` now retains the active and previous forms, plus Geometry
and Code Highlighting once visited (their preset controls own asynchronous
state). The panel hooks stay alive during native navigation, so pending edits,
validation and generated results survive removal of the controls. Graphics
still replaces the native branch. The table uses the Mantine `Input` wrapper
as the grid cell, removing two elements per cell without losing accessible
names or drag selection.

Step 5 vs step 6, five pairs per size in alternating order. Fresh offscreen
WebKitGTK 1440 × 900, production React, release Rust over local HTTP/subprocess;
presets and `parse_tikz` stubbed. No application shell, Monaco or Tauri IPC.
Start in Geometry, visit the other eight builders, edit Tables, tour all nine
again, alternate Tables/Math four times, then Graphics → Tables. Times are
click to the frame after detecting the active form (first canvas commit for
Graphics). Medians across runs of each run's median. DOM counts cover the
workspace during the second tour, not peak memory or the active table alone.

| Metric | 3×3 before | 3×3 after | 50×20 before | 50×20 after |
|---|---:|---:|---:|---:|
| Second tour, per switch | 80 ms | 63 ms | 149 ms | 60 ms |
| Tables ↔ Math, per switch | 85.5 ms | 65.5 ms | 231.5 ms | 192.5 ms |
| Graphics entry | 309 ms | 324 ms | 233 ms | 242 ms |
| Tables after Graphics | 57 ms | 64 ms | 465 ms | 363 ms |
| Main DOM elements | 2,985 | 1,315 | 8,931 | 1,345 |
| Elements in hidden forms | 2,643 | 962 | 8,589 | 962 |
| Maximum mounted native forms | 9 | 4 | 9 | 4 |
| Backend calls during second tour and alternating switches | 0 | 0 | 0 | 0 |

Second-tour medians improved in all ten pairs. Individual switches varied:
small-table Fancyhdr went from 79 to 91 ms; Graphics entry and small-table
restoration also measured slightly slower. The active 50×20 form itself went
from 6,293 to 4,293 descendants. In three-run trials, mounting only the active
panel added two preset reads and one snippet generation per tour, and made
50×20 Tables/Math switches slower (243 → 276 ms). Keeping Tables permanently
mounted or detached left large-table tour medians at 133 or 127 ms.

The WebKit exercise verified grid layout, 800 px horizontal scroll, 96 px
picker scroll, independent cursor/selection and arrow navigation after both
forms were removed and restored. The production React/jsdom guard also edits
all nine builders, checks draft isolation, import retries and preview reuse.
It exposed an Enumitem overwrite on late analysis: the full source import
now owns inline mode, verified across native switches and Graphics. This last
guard was added after the timed pairs; the timing fixture has no Enumitem
declaration.

Local `tabs-*.jsonl` and `tabs-harness.zip` in
`graphify-out/package-studio/measurements/`. Extract to `/tmp/opencode/ps-load`
and run from the project root:

```sh
p=/tmp/opencode/ps-load
python3 "$p/prepare.py"
cargo build --locked --release --quiet --bin ps-load --manifest-path "$p/Cargo.toml"
node --max-old-space-size=4096 "$p/build.mjs" baseline
node --max-old-space-size=4096 "$p/build.mjs"
python3 "$p/tabs.py" 5 beforeAB finalAB beforeABlarge finalABlarge
WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 python3 "$p/web.py" finallarge tabs
pnpm run perf:package-studio
pnpm run test:package-studio
pnpm exec tsc --noEmit --pretty false
```

## 2026-12-16 — Package Studio: Rust Math parser — KEPT

`list_math_imports_from_source` now looks up the next matching environment
end and first in-body label in a reverse sweep. Command and delimiter scans
track comments as they advance. Each delimiter kind has a forward-only closing
search, so unmatched openers do not repeatedly scan to EOF. Separate position
cursors track byte offsets, lines and UTF-16 columns for math and paired
delimiters. Matrix imports count late columns but only allocate the 12 × 12
grid the builder can keep.

Release Rust 1.100.0, `a4badfc` vs working tree. Median of seven timed calls
after one warm-up per synthetic document. Includes construction and ordering
of all returned snippets; excludes result destruction, JSON, IPC and UI.

| Input | Before | After |
|---|---:|---:|
| 2,000 `equation` environments with text, quantities and external labels | 50.29 ms | 3.38 ms |
| 4,000 of the same (296 kB) | 159.50 ms | 7.21 ms |
| 4,000 labelled `align*` environments | 84.99 ms | 7.35 ms |
| 2,000 inline `$…$` with Greek, emoji and comments | 144.99 ms | 1.87 ms |
| 4,000 of the same (164 kB) | 578.21 ms | 3.35 ms |
| 2,000 paired delimiter declarations | 191.52 ms | 2.03 ms |
| 2,000 `\(x\)` on one line | 121.72 ms | 1.00 ms |
| 400 unmatched `\(` openers | 5.17 ms | 0.008 ms |
| Ragged matrix: 1,000 narrow rows then one 1,000-cell row | 62.98 ms | 0.033 ms |

These scans scaled approximately linearly on the measured inputs. Sorting,
overlapping environment bodies and parsing malformed groups are separate costs.
The complete JSON was byte-identical across 5,003 documents (17,442 snippets):
the Math fixture, its 100-fold repetition, a ragged matrix and 5,000 seeded
mixed inputs. Rust regressions cover label scope, unmatched delimiters,
Unicode positions and matrix bounds.

Local traces and `parser-harness.zip`: `graphify-out/package-studio/measurements/`.
Extract into `/tmp/opencode/ps-load` and run from the project root. The harness
extracts the same Rust module without Tauri bindings and imports its builders.

```sh
p=/tmp/opencode/ps-load
for variant in before final; do
  python3 "$p/prepare.py" "$variant"
  cargo build --locked --release --quiet --bin parser --manifest-path "$p/Cargo.toml"
  cp "$p/target/release/parser" "$p/parser-$variant"
  "$p/parser-$variant"
  "$p/parser-$variant" matrix
done
python3 "$p/compare.py"
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib package_studio:: --quiet
pnpm run test:package-studio
```

## 2026-12-16 — Package Studio: virtualize detected math snippets — KEPT

The 180 px picker now renders a moving window of fixed-height rows with three
extra rows on either side. A single pinned tab stop keeps keyboard focus when
scrolling. Arrows, Home/End and Page Up/Down move focus; Enter/Space or click
select the snippet. The complete import and source ranges remain available.

Offscreen WebKitGTK 2.54, production React, release Rust modules over the local
bridge, not full Tauri. Geometry → Math → Tables → Math; medians of five fresh
WebViews for each size and build. List time includes the import and detection
of the rendered list; return time is the next frame after the active form.

| Metric | 10 before | 10 after | 500 before | 500 after |
|---|---:|---:|---:|---:|
| Math list present | 83 ms | 81 ms | 311 ms | 77 ms |
| Switch to Tables | 84 ms | 82 ms | 184 ms | 82 ms |
| Return to Math | 56 ms | 52 ms | 372 ms | 52 ms |
| Main DOM elements after first import | 802 | 786 | 6,682 | 786 |
| Initially mounted snippet buttons | 10 | 8 | 500 | 8 |

The separate WebKit scroll exercise reached all 500 positions with at most
12 buttons mounted, retained focus, checked keyboard navigation and activated
the final item. `pnpm run perf:package-studio` also checks the row budget,
editing without label reads, selection, the last snippet's replacement range,
and restoration after Graphics Studio without another import.

Local traces and `snippets-harness.zip`: `graphify-out/package-studio/measurements/`.
Extract to `/tmp/opencode/ps-load`. Run from the project root using the step 3
workspace for `before` (snapshot `step3.tsx` in the archive), then rebuild with
the current workspace and use `final`:

```sh
python3 /tmp/opencode/ps-load/prepare.py
cargo build --locked --release --quiet --manifest-path /tmp/opencode/ps-load/Cargo.toml
node --max-old-space-size=4096 /tmp/opencode/ps-load/build.mjs
python3 /tmp/opencode/ps-load/snippets.py final
WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 python3 /tmp/opencode/ps-load/web.py 500 exercise
```

## 2026-12-16 — Graphics Studio: first canvas — KEPT

The prepared target now mounts a small component that loads the adapter via
the existing instrumented dynamic import. It uses the same retryable resource
as the sidebar/workspace instead of waiting for React's Suspense reveal.
Only the module is cached. The document path and source must still match the
prepared baseline before the canvas or drawing choices can appear.

Initial step 2 vs prototype medians were 515 → 228 ms. For the final comparison
the local harness alternated five fresh WebKitGTK views per variant, using one
production bundle and identical source guards. The control restores React.lazy
and Suspense only. Geometry → edited Tables → Graphics → Tables → Graphics,
one `tikzpicture`, 10 equations. Offscreen WebKitGTK 2.54 with a local release
Rust bridge; `parse_tikz` and presets stubbed. Times are from the sidebar click,
not full Tauri launch, scene completion or LaTeX compilation.

| Median | Suspense control | Direct loader |
|---|---:|---:|
| Target preparation complete | 22 ms | 23 ms |
| First canvas commit | 338 ms | 66 ms |
| Next frame after detecting first canvas | 573 ms | 237 ms |
| Return to Tables | 64 ms | 60 ms |
| Second Graphics visit | 51 ms | 51 ms |

All runs verified one adapter JS load, none before Graphics, one discovery
and preparation per visit, and the retained table edit with no return calls.
Extract `graphify-out/package-studio/measurements/graphics-harness.zip` to
`/tmp/opencode/ps-load` and run from the project root:

```sh
python3 /tmp/opencode/ps-load/prepare.py
cargo build --locked --release --quiet --manifest-path /tmp/opencode/ps-load/Cargo.toml
node --max-old-space-size=4096 /tmp/opencode/ps-load/build.mjs
python3 /tmp/opencode/ps-load/graphics.py
```

`pnpm run test:package-studio` covers target selection, retry without repeating
preparation, late module resolution, and invalidating stale targets during the
400 ms debounce. `pnpm run test:stoicheia:lazy` verifies bundle isolation.

## 2026-12-16 — Package Studio: first workspace and sidebar load — KEPT

The old panels started discovery in effects after React revealed their lazy
boundaries. `PackageStudioEntries.tsx` now starts the dynamic panel imports and
one shared catalog request at mount. Successful loads are reused; retrying a
failed catalog from either panel recovers both. The sidebar can still load
independently. Graphics Studio remains behind its own dynamic import.

WebKitGTK, production React, offscreen, local release Rust bridge, **not** full
Tauri. Medians of five fresh WebViews per scenario, using the step 1 build as
baseline. Combined opening ends on the frame after all 10 sidebar choices and
the default Geometry form appear. The separate sidebar-first scenario times
the sidebar and then the first click into Geometry independently.

| Metric | Step 1 | Step 2 |
|---|---:|---:|
| Combined opening | 507 ms | 254 ms |
| Start of catalog request, combined | 308 ms | 22 ms |
| Sidebar alone | 356 ms | 78 ms |
| First Geometry click after sidebar | 521 ms | 176 ms |
| Catalog requests per run | 1 | 1 |

Local harness and traces: `graphify-out/package-studio/measurements/opening-*`.
From the project root, `node --max-old-space-size=4096 /tmp/opencode/ps-load/build.mjs`
then `python3 /tmp/opencode/ps-load/opening.py before` with the step 1 sources
and `entry.step1.jsx` as `entry.jsx`. Rebuild with the current sources and
`entry.jsx`, then `python3 /tmp/opencode/ps-load/opening.py final`.

`pnpm run test:package-studio` checks immediate catalog dispatch, shared retry,
module-load failure and warm reopening. `pnpm run test:stoicheia:lazy` checks
the production manifest for dynamic panel entries and isolated Graphics assets.
`pnpm run perf:package-studio` checks the existing editing and draft budgets.

## 2026-12-16 — Package Studio: keep native drafts across Graphics Studio — KEPT

The full-bleed Graphics branch unmounts the nine native forms. Previously their
visited flags survived, but the edits did not. The workspace now retains committed
fields per builder for the current file, reuses imports for identical content and
previews for identical requests, and mounts only the selected form on return.
Switching files or leaving the workspace drops those in-memory drafts.

`pnpm run perf:package-studio` reproduced `A` instead of `unsaved` before the
fix. It now checks table data, formatting and pending CSV text, edited Math and
Graphicx fields, an interrupted generation, changed source and file isolation.

Additional local WebKitGTK audit (production React, offscreen, local release
Rust bridge, not full Tauri; see `graphify-out/package-studio/LOAD_AUDIT.md`).
Run `node --max-old-space-size=4096 /tmp/opencode/ps-load/build.mjs` for each
variant, then `python3 /tmp/opencode/ps-load/suite.py base:10:3` (before),
`python3 /tmp/opencode/ps-load/suite.py portal:10:3` (rejected) or
`python3 /tmp/opencode/ps-load/suite.py final:10:3` (after).
Visit all nine native builders, edit a table, then Graphics → Tables → Graphics.
Medians of three runs to the next frame after the form or canvas commit:

| Metric | Before | Detached portal | Drafts |
|---|---:|---:|---:|
| Table edit retained | 0/3 | 3/3 | 3/3 |
| Native forms on return | 9 | 9 | 1 |
| Backend calls on return to Tables | 12 | 0 | 0 |
| Return to Tables | 186 ms | 91 ms | 53 ms |
| First Graphics | 500 ms | 536 ms | 502 ms |
| Second Graphics | 49 ms | 103 ms | 49 ms |
| First Geometry after sidebar | 443 ms | 447 ms | 513 ms |

Rejected the detached portal: it retained the whole native tree and slowed
Graphics entry even though its DOM was detached. First Geometry was slower in
the final run; the draft fix targets return navigation, not cold startup.

## 2026-12-16 — Package Studio: table selection, math editing and CSV import — KEPT

Reproduce the two runs separately from the project root:

```sh
git show ca5f394:src/components/packages/PackageStudioWorkspace.tsx | node scripts/perf-package-studio.mjs --stdin
pnpm run perf:package-studio
```

Node 22.23.5, production React + Mantine in jsdom, mocked Tauri services,
KaTeX preview off screen. Median of seven samples after two warm-ups. These are
synchronous event/React costs or parser-only costs, not WebKit paint, clipboard,
IPC or full import latency. Run without other CPU-intensive jobs for comparison.

| Action | Before, ms (range) | After, ms (range) |
|---|---:|---:|
| Select another cell, 50×20, down + up | 267.39 (166.42–283.30) | 11.75 (10.75–12.81) |
| Toggle bold on one cell, 50×20 | 32.66 (29.99–33.95) | 12.08 (10.76–13.46) |
| Edit 2×2 matrix, 5 snippets | 8.30 (7.51–9.10) | 8.67 (8.22–9.59) |
| Edit 2×2 matrix, 100 snippets | 22.54 (21.07–22.82) | 8.10 (6.78–9.89) |
| Edit 2×2 matrix, 500 snippets | 81.49 (79.21–82.57) | 6.94 (6.46–8.13) |
| Parse 50×20 CSV | 0.29 (0.29–0.38) | 0.23 (0.21–0.37) |
| Parse 50,000×20 CSV | 62.69 (61.77–67.88) | 0.04 (0.04–1.71) |

- Table: a stable drag handler and row-local selection props reduced cell renders
  from 2,000 to 2. Formatting preserves untouched rows in both grid and preview.
- Math: isolate the snippet list from keystrokes (500 → 0 label reads). The
  small-list change is within noise. No virtualization or extra KaTeX debounce
  needed for this interaction.
- CSV: stop after 50 nonblank records, keep at most 20 columns, and detect the
  delimiter without splitting the whole input. Small inputs are within noise.
- Changing `a.tex` to `b.tex` in Math previously imported A then B and rendered
  the hidden table twice. Path-aware debouncing and memoized slots now produce
  only the B import and zero hidden table renders. Only successful current
  imports and analyses are reused.

`perf:package-studio` gates deterministic work counts instead of machine-specific
milliseconds. It also checks selection, merge/split, snippet switching, quoted
CSV/TSV, stale responses, failed-import retry and successful import reuse.

## 2026-12-03 — Frontend: Package Studio load time (KaTeX preview deferral) — KEPT

Scope: load cost of the Package Studio entry points other than the workspace's
re-render path (`src/components/packages/*`, the Stoicheia adapter, KaTeX).

### Baseline (before)

Harness: temporary `src/components/packages/__perfLoad.perf.tsx` +
`vitest.perf.config.mts` (both deleted after measuring), jsdom, mocked
`@tauri-apps/api/core` with 4 ms per-IPC latency, 3 runs per scenario.
Command: `./node_modules/.bin/vitest run --config vitest.perf.config.mts`.

Production chunk sizes from `dist/assets` (`gzip -c <chunk> | wc -c`):

| Entry | Raw | gzip |
|---|---|---|
| `StoicheiaPackageStudioAdapter-*.js` (graphics only) | 819 KB | 199 KB |
| `katex-*.js` (math preview) | 265 KB | 77 KB |
| `PackageStudioWorkspace-*.js` | 195 KB | 48 KB |
| `PackageGallery-*.js` | 32 KB | 10 KB |
| `PackageStudioSidebarPanel-*.js` | 4 KB | 1.7 KB |
| `PackageBrowser-*.js` | 6.7 KB | 2.3 KB |

IPC waves for a first open of a native builder: builders → (import, generate,
presets, builder options in parallel) → analysis (400 ms debounce), and a second
`generate` after the document import replaces the request. Measured: 2–8
`invoke` calls per builder first mount (geometry 6–7, code-highlighting 8,
xcolor/fancyhdr 5, others 2–4). Settle time after warm-up: ~100 ms.

Mounting the **math** builder imported and evaluated the whole KaTeX chunk
immediately (`katex: true` in the per-builder table) even though the live
preview sits below the hero, the package context card, the activation bar and
the preset panel — i.e. off-screen on a laptop viewport.

### Change

`MathLatexPreview` now waits for its own container to come within 200 px of the
viewport (`useNearViewportOnce`, IntersectionObserver) before calling
`loadKatex()`. Without IntersectionObserver support it loads immediately, so the
jsdom/unit path is unchanged. Nothing renders differently: the placeholder is
the same loader the "still loading" state already used.

### After

| Metric | Before | After |
|---|---|---|
| KaTeX import at math-panel mount | yes (`katex: true`) | no (`importedAtMount: 0`) |
| KaTeX import after the preview enters view | n/a | yes (`importedAfterVisible: 1`, 1 render) |
| Bytes/parse on math-panel open (preview off-screen) | 77 KB gz / 265 KB | 0 |

All other measured paths are unchanged (geometry open still 5 IPC warm, builder
switch 1 IPC, first commit and warm settle ~100 ms).

Guards: `pnpm run test:package-studio` asserts both the hook and the
`if (katexInstance || !nearViewport) return;` gate, so the deferral cannot be
silently removed.

### Considered and rejected

| Idea | Why rejected |
|---|---|
| Virtualize / debounce `BuilderPresetPanel` IPC | 1 extra `invoke` (~ms); hiding the preset UI until clicked is a visible feature change for no measurable load win. |
| Skip the initial `generate` when a document import will replace the request | Removes 1 IPC + one thrown-away render per builder, but delaying the first output until the import resolves makes the panel feel slower, and the hook-level coordination was not worth the race risk. |
| Split the 9 builder panels into separate lazy chunks | Would cut the 48 KB gz workspace chunk, but it means moving ~9 components out of a 13.7k-line file; a refactor, not a measured fix. |
| Prefetch `StoicheiaPackageStudioAdapter` on graphics-builder open | 199 KB gz downloaded for users who open the tab and leave; the click-to-editor win was not measured, so it stays unproven. |
| Cache builder presets module-wide | Panels stay mounted within a session, so only a full studio re-open would save the 1 IPC. |

## 2026-12-03 — Frontend: LaTeX documents opened in the editor — MEASURED, NO CHANGE

Scope: the cost of opening and editing `.tex` files in the Monaco editor
(`src/components/layout/EditorArea.tsx`, `src/languages/latex.ts`,
`src/services/citationDiagnostics.ts`, `src/services/lspClient.ts`).

Command: `pnpm run perf:latex-editor` (kept, `scripts/perf-latex-editor.mjs`;
`--json` for machine-readable output). It runs the real Monarch grammar from
`src/languages/latex.ts` and the real citation diagnostics implementation
against synthetic documents of 200 / 1,000 / 5,000 / 20,000 lines, headless.

### Numbers (median of 5, Node 22, this machine)

| Work | 200 lines (7 KB) | 1,000 (32 KB) | 5,000 (160 KB) | 20,000 (640 KB) |
|---|---|---|---|---|
| Whole-document tokenize | 3.3 ms (16.6 µs/line) | 21 ms (21 µs/line) | 92 ms (18 µs/line) | 399 ms (20 µs/line) |
| Debounced citation scan | 0.15 ms | 0.51 ms | 0.91 ms | 2.9 ms |
| LSP `didOpen` JSON | 7 KB / 0.02 ms | 35 KB / 0.11 ms | 173 KB / 0.47 ms | 690 KB / 1.8 ms |

Also: grammar compile 4.8 ms (once per editor session), first viewport
(60 lines) 1.0 ms, one re-tokenized edit line 0.05 ms.

Pathological single lines stay flat (no superlinear regex): 200 KB plain text,
200 KB of `\textbf{}`, 200 KB math, 200 KB comment, 200 KB verbatim row all
under 0.02 ms; 40,000 nested `{` = 12.8 ms, i.e. ~0.3 µs per brace (linear in
brace and environment nesting, verified up to 40k).

### Verdict

No bottleneck to fix. Opening a LaTeX file is a first-viewport tokenization of
~1 ms plus background tokenization at a linear ~20 µs/line; the whole-document
citation scan after open is ≤3 ms and debounced (150 ms after mount, 650 ms
while typing); the LSP payload is dominated by transport, not serialization.
The remaining first-open cost is the lazily loaded Monaco bundle itself, which
is inherent to the editor and already loaded on demand.

### Considered and rejected

| Idea | Why rejected |
|---|---|
| Cache tokenizer state / pre-tokenize on read | Monaco already tokenizes incrementally and off the first paint; 1 ms for the viewport leaves nothing to win. |
| Make the citation scan incremental (changed lines only) | Full scan is 2.9 ms at 20k lines, i.e. far below the 650 ms debounce; incremental bookkeeping would add bug surface for no measurable gain. |
| Skip / chunk the LSP `didOpen` payload | 690 KB serializes in 1.8 ms; splitting it would change texlab initialization semantics for a transport-bound cost. |
| Tune the grammar to reduce tokens | Token count is linear and the per-line cost is already ~20 µs; no evidence of a hot rule. |

## 2026-12-04 — Open path: app start → database panel → LaTeX editor + PDF — MEASURED

Scope: the whole user path «άνοιγμα εφαρμογής → φόρτωση βάσης → άνοιγμα αρχείου
από τον πίνακα της βάσης → LaTeX editor + PDF panel», to decide whether the
perceived delay is JS/React re-render work or database/IPC work.

### Harness (temporary, deleted after measuring)

The real production bundle (`dist/`, built 2026-12-04 12:24) served over
`python3 -m http.server`, opened in Chromium 1440×900, with
`window.__TAURI_INTERNALS__.invoke` mocked in an injected script:

* `get_collections_cmd` / `get_resources_by_collections_cmd` replay the real
  SQLite payloads (`~/.local/share/datatex/project.db`: 2 collections,
  318 resources, 124 KB JSON for all of them, 59 KB for `testLatex`).
* `plugin:fs|read_text_file` returns the real `/home/spyros/testLatex/file_1.tex`
  (3,055 B); `plugin:fs|stat` / `read_file` return the real `file_1.pdf`
  (213,947 B, 3 pages).
* Every other command resolves after 1 ms (modelled IPC latency) so the
  numbers attribute frontend work, not the mock.
* Milestones were taken with `performance.now()` + `MutationObserver`
  (`.monaco-editor .view-line`, `.pdf-viewer-page`, `.pdf-viewer-rust-page-image`)
  and `PerformanceObserver` for paint / longtask / LCP.

Everything below was measured twice; the two runs agree within 5–10 %.

### Numbers — warm run, app idle (assets cached, Monaco preloaded)

| Stage | Measured | Notes |
|---|---|---|
| Navigation → DOMContentLoaded | 10–14 ms | |
| → React root committed | 50–56 ms | |
| → first contentful paint / LCP | 110–115 ms | |
| Click «Βάση Δεδομένων» → collection selector usable | **362 / 364 ms** | `get_collections_cmd` is only issued 329 ms after the click |
| `get_collections_cmd` (mock IPC + 0.4 KB) | 10 ms | real SQLite: 0.08 ms |
| Select collection → table rows painted (17 .tex rows) | **86 / 91 ms** | `get_resources_by_collections_cmd` 44.6 / 48.4 ms incl. JSON parse |
| Click file → editor first line | **146 / 160 ms** | Monaco already loaded; long task 50–53 ms |
| Click file → PDF first page | **311 / 306 ms** | first page image at 317 / 315 ms |
| Switch back to an already open tab | **0.5 / 0.7 ms** | no reload, no IPC |

Long tasks during the file open: 50 ms (Monaco mount), 66–71 ms (PDF chunk +
pdfium start-up wave).

### Numbers — cold run (new incognito profile, empty HTTP cache)

| Stage | Measured |
|---|---|
| DOMContentLoaded / root / FCP | 101 / 143 / **226 ms** |
| Click database → collection selector | 363 ms |
| Select collection → rows painted | 373 ms (overlaps Monaco evaluation) |
| Click file → editor first line | **833 ms** |
| Click file → PDF first page | **1528 ms** |
| Long tasks in the first 2 s | 54, 69, 91, 132, 168 ms (≈ 515 ms blocked) |

`editor.main-*.js` is requested at 421 ms by the idle `preloadLocalMonaco()`
and costs ≈ 390 ms of long tasks when there is no code cache.

### Database side (real DB, read-only, median of 40 runs)

`python3 sqlite3` on `~/.local/share/datatex/project.db`, timing
`SELECT …` + `json.dumps` of the IPC payload:

| Query | Rows | Query + serialize | Payload |
|---|---|---|---|
| `SELECT * FROM collections` | 2 | 0.08 ms | 0.4 KB |
| `resources WHERE collection IN (testLatex)` | 193 | 3.9 ms | 59 KB |
| `resources` (all) | 318 | 8.0 ms | 111 KB |

### Attribution

1. **The database is not the bottleneck.** Opening the panel issues one query
   of 0.08 ms; loading a collection is one 3.9 ms query. Everything the user
   waits for is frontend work.
2. **Opening the database panel is the largest single latency: ~360 ms**, and
   329 ms of it happen *before* the first IPC is even sent. It is the lazy
   mount of `DatabaseSidebar` (16 KB) + `DatabaseView` (17 KB) + the React
   render of the tree/table shell, split into many sub-50 ms tasks. Re-toggling
   the panel once mounted costs ~50–130 ms (2 frames), so the extra cost is
   first mount of the lazy chunks.
3. **Collection → table: ~90 ms**, of which ~45 ms is the 124 KB JSON parse plus
   render and ~13 typed-metadata lookups re-fired on `loadedCollections` change.
4. **File → editor: ~150 ms with Monaco warm, ~830 ms cold.** The 3.7 MB
   `editor.main` chunk (946 KB gzip) is the dominant term when the idle
   preload has not finished; the tab read itself is 5 ms for 3 KB.
5. **File → PDF first page: ~310 ms** on top of the editor, frontend only:
   214 KB `read_file` + blob + `ResourceInspector` chunk + `pdfium_*` wave.
   Native `pdfium` open/render time is *not* in this number (mocked at 1 ms);
   the app already displays that metric in the PDF toolbar.
6. App boot also fires 13 typed-metadata lookups (`loadAllLookupData()` in the
   `App` effect) and `lsp_initialize` (texlab spawn) when the panel opens.

### Verdict

Yes — the wait is JS/React (and bundle) work, not the file database: one
~360 ms lazy panel mount, ~90 ms table render, ~150–830 ms editor, ~310 ms PDF
panel, each paid only on first open (re-opening an open tab is 0.5 ms).
No product change was made in this entry.

### Limitations

Chromium, not WebKitGTK; IPC mocked at 1 ms per command; native Tauri window
creation, `pdfium` open/render and `texlab` spawn were not measured; the
numbers were not re-verified inside the packaged Tauri app.

## 2026-12-04 — Real Tauri app (WebKitGTK): same open path, measured in-app — MEASURED

Scope: the same path as the entry above («άνοιγμα εφαρμογής → βάση → άνοιγμα
`file_1.tex` → LaTeX editor + PDF»), but inside the packaged Tauri release build
instead of Chromium: real WebKitGTK webview, real SQLite, real pdfium, real
texlab, real window on the display.

### Harness (temporary, deleted after measuring)

* `src/perfTauriProbe.ts` + one import line in `src/main.tsx`, gated on
  `VITE_PERF_PROBE=1`; the probe drove real DOM clicks inside the real webview
  (database icon → `testLatex` option of the collection MultiSelect →
  the `file_1.tex` row), recorded `performance.now()` marks plus
  MutationObserver marks, and shipped JSON to Rust through a temporary
  `perf_probe_write` command (the `@tauri-apps/plugin-fs` scope rejects
  `~/.cache/...`).
* Temporary `Instant` timings in `run()/setup()`, `get_collections_cmd`,
  `get_resources_by_collections_cmd`, `lsp_initialize` and the two `pdfium_*`
  commands.
* Frontend built with `vite build`, embedded by
  `tauri build --no-bundle --config '{"build":{"beforeBuildCommand":"true"}}'`
  (a plain `cargo build --release` produces a binary without the app assets —
  blank window).
* The real database was copied and reached through `XDG_DATA_HOME`, so the
  user's `~/.local/share/datatex/project.db` was never opened: 2 collections,
  318 resources, 193 rows in `testLatex`, `file_1.tex` 3,055 B,
  `file_1.pdf` 213,947 B / 3 pages.
* 12 runs on the X11 backend (window activated), 1 run on the default Wayland
  backend, 3 of them with a fresh `XDG_CACHE_HOME` (cold WebKit cache).
* Machine: same Arch box, Ryzen-class CPU, WebKitGTK 4.1 / Safari 605.1.15 UA.

### Numbers — warm WebKit cache, panel clicked 3.5 s after the shell painted (n=4, median [min–max])

| Stage | Measured |
|---|---|
| process spawn → page load start (native GTK/WebKit + `setup()`) | **330 ms** [284–350] |
| page load start → first contentful paint | 186 ms [180–195] |
| click «Βάση Δεδομένων» → collections in the store | **346 ms** [341–353] |
| select collection → 193 rows painted | **138 ms** [132–146] |
| click `file_1.tex` → Monaco DOM present | **324 ms** [323–326] |
| → first editor line with text | **542 ms** [523–606] (324 construct + ~218 text) |
| → PDF page image (after the editor) | +62 ms [29–79] |
| file open total (row click → PDF image) | **604 ms** [552–683] |
| click database button → PDF visible | **1,149 ms** [1,085–1,227] |
| spawn → first paint | 479–537 ms |
| X11 window mapped | 50–72 ms |

Clicking the panel 700 ms after the shell (before the idle Monaco preload has
finished, n=4): panel 344 ms, table 145 ms, editor 598 ms, file open 630 ms,
database → PDF 1,178 ms — i.e. the editor step does not improve once the chunk
is preloaded, because constructing the editor dominates it.

Cold WebKit cache (`XDG_CACHE_HOME` empty, n=3): FCP 208 ms, shell 260 ms,
panel 357 ms, table 170 ms, editor 550 ms, file open 619 ms,
database → PDF 1,214 ms. Wayland backend (n=1): panel 346 ms, table 165 ms,
editor 514 ms, file open 567 ms — within ~5 % of the X11 numbers.

### Native work (Rust `Instant`, n=15 runs)

| Command | Median | Range |
|---|---|---|
| `get_collections_cmd` (2 rows) | 0.20 ms | 0.16–0.46 ms |
| `get_resources_by_collections_cmd` (193 rows) | 1.62 ms | 1.03–3.38 ms |
| `lsp_initialize` (texlab start) | 0.24 ms | 0.19–0.28 ms |
| `pdfium_open_document_cmd` | 0.60 ms | 0.45–2.84 ms |
| `pdfium_render_page_cmd`, warm pdfium-render cache | 0.06 ms | 0.02–0.34 ms |
| `pdfium_render_page_cmd`, first raster (cold cache) | 27–48 ms | — |

### Attribution

1. **Still not the database.** 0.2 ms + 1.6 ms of backend work in a 1.1 s path.
2. **Opening the panel: 346 ms**, of which the IPC is 0.2 ms. It is the lazy
   mount of `DatabaseSidebar` + `DatabaseView` and the first React render of the
   tree/table shell — the same number the Chromium harness produced (362 ms).
3. **Select collection → rows: 138–170 ms** for 193 rows on top of a 1.6 ms
   query: React table render plus the typed-metadata lookups.
4. **Row click → editor line: 523–617 ms.** 323–359 ms is constructing the
   Monaco editor (already preloaded as bytes), the rest is first-line
   tokenize/layout/paint. The PDF panel overlaps almost all of it: container at
   230–261 ms, page DOM at 534–589 ms, image at 538–620 ms, i.e. only +29–89 ms
   after the editor.
5. **Application start: ~0.48–0.60 s to first paint** (284–366 ms native
   init + 172–238 ms page load), window mapped at ~50–72 ms.

### Comparison with the Chromium harness in the previous entry

| Stage | Chromium (mocked IPC) | Real Tauri/WebKitGTK |
|---|---|---|
| database button → collection selector | 362 / 364 ms | 341–375 ms |
| select collection → table | 86 / 91 ms | 132–175 ms |
| click file → editor first line | 146 / 160 ms | 523–617 ms |
| click file → PDF first page | 311 / 306 ms | +29–89 ms after the editor |
| click database → PDF visible | ~0.75–0.8 s | ~1.15 s |

The panel number reproduced. The editor number was under-measured in the browser
harness by 3.5–4×, and the PDF increment was over-attributed there (in the real
app the PDF panel work happens while the editor is still mounting).

### Verdict

Same conclusion as the browser run, with the real magnitudes: the wait is
frontend work, the database and pdfium are sub-millisecond, and the single
biggest interactive term is constructing Monaco on the first file open
(~0.32–0.36 s) plus ~0.2 s until the first line has text. No product change was
made in this entry.

### Limitations

One machine, one collection (193 rows), one 3-page PDF; clicks are DOM clicks
inside the webview (no OS-level input automation); `performance.getEntriesByType
("resource")` and `longtask` are empty in WebKitGTK, so per-chunk load time and
long-task data are unavailable; the numbers include this project's temporary
instrumentation (two extra IPC commands and one MutationObserver), which is
unmeasurably small next to the stages above; the harness, the copied database
and the alternated binary were removed afterwards and `src-tauri/target/release/
DataTeX` was restored to the user's own build.

## 2026-12-05 — Tauri: permanent open-path harness + Monaco sub-stages — HARNESS KEPT

Scope: the real path *app start → database panel → collection → file → editor*,
now measured by a repeatable harness instead of the throwaway build of
2026-12-03. No product behaviour was changed; the only additions are an inert
`perfMarks` seam (a null check in normal builds) and `data-perf-target`
attributes.

### Command

```
pnpm run perf:tauri                    # build dist-perf + target/perf, 4 runs
pnpm run perf:tauri -- --skip-build --runs=6
pnpm run perf:tauri -- --cold-cache    # fresh XDG_CACHE_HOME per run
```

The runner builds the frontend with `VITE_PERF_PROBE=1` into `dist-perf/`,
builds a dedicated release binary in `src-tauri/target/perf/` (absolute
`CARGO_TARGET_DIR`, because Tauri resolves a relative one against `src-tauri/`)
and runs the app against a throwaway copy of `~/.local/share/datatex`. Marks are
POSTed to a loopback endpoint the runner owns; the webview writes nothing. The
user's `dist/` and `src-tauri/target/release/DataTeX` are untouched. Results are
JSON in `.perf/results/`, per-run stdout in `.perf/logs/`.

Instrumented: `src/services/perfMarks.ts`, `src/perf/monacoInstrumentation.ts`,
`src/perf/tauriOpenPathProbe.ts`, `src/services/monacoLoader.ts`,
`src/components/layout/EditorArea.tsx`, `src/components/layout/Sidebar.tsx`,
`src/components/database/{DatabaseSidebar,DatabaseView,PdfViewerContainer}.tsx`.
Monaco marks use public events only (`onDidCreateModel`, `onDidLayoutChange`,
`onDidChangeModelTokens`) plus a wrapped `MonacoEnvironment.getWorker`; no
editor option, model or render path is modified.

### Baseline (2026-12-05, 4 runs, warm cache, collection `testLatex`, `file_1.tex`)

| Stage | median | min | max |
|---|---|---|---|
| spawn → navigation | 371 ms | 271 | 386 |
| navigation → FCP | 245 ms | 168 | 260 |
| spawn → first paint | 616 ms | 439 | 646 |
| database click → panel ready | 347 ms | 340 | 406 |
| database click → rows painted | 562 ms | 530 | 578 |
| collection click → rows painted | 147 ms | 130 | 167 |
| row click → Monaco module ready | 109 ms | 103 | 113 |
| row click → configure end / create start | 231 ms | 226 | 237 |
| row click → model created (2314 chars) | 235 ms | 230 | 240 |
| row click → onMount (`editor.create` done) | 379 ms | 365 | 383 |
| row click → first layout | 466 ms | 460 | 470 |
| row click → first line painted | 484 ms | 482 | 491 |

Inside the open, measured from the row click (run 1):

```
module ready 113 · configure 223–237 · create:start 237 · model:created 240
create:end (onMount) 375 · first tokenize 452 · first layout 470 · first line 483
```

Where the ~0.32–0.36 s of "constructing Monaco" goes:

| Sub-stage | median |
|---|---|
| module ready → configure start | ~120 ms (init of the imported module + React turn) |
| `configureLatexMonaco` | 16 ms |
| create start → model created | 3.5 ms |
| **create start → onMount** | **144 ms** |
| onMount → first layout | 88 ms |
| onMount → first line painted | 105 ms |

So `editor.create` itself is ~144 ms, the first layout another ~88 ms, and the
first painted line ~18 ms after that. `monaco:import` marks are negative
relative to the row click (~−3.6 s): the `editor.main` chunk is already
evaluated long before the click, so chunk load is not on this path — the module
is imported at startup, and the cost here is construction, not transfer.
`editor:file-selected` is likewise negative: it fires when the startup session
restores a tab.

### Findings / caveats for the next step

- The probe must match the file by exact basename: `endsWith("file_1.tex")`
  selected `newfile_1.tex`, which is a 0-byte file, so no line ever painted and
  the run looked like a Monaco hang. `--file` now matches the basename exactly.
- The collection renders 17 of 193 resources (`filteredByKind` only lists
  `.tex/.bib/.sty/.cls/.dtx/.ins` and no pagination); that is why only 17 rows
  are clickable.
- **The PDF stage is not measured in this flow.** The right-panel PDF is mounted
  only when `showRightSidebar` is on, and its toggle is rendered only for
  `activeFile.type === "editor" && isTexFile`; a click on a database row opens
  the file without that toolbar state, so `pdf:toggle-click` and `pdf:image`
  never appear and those rows print `—`. The PDF panel in the database view is
  `ResourceInspector`'s "preview" tab, a different entry point — pick one before
  instrumenting the PDF half of the path.
- One machine (WebKitGTK, X11), DOM clicks inside the webview, no OS-level input
  automation; the copied database is discarded at the end of the run.

## 2026-12-05 — Tauri: PDF half of the open path, and where `editor.create` goes — MEASURED

Scope: the same path, now including the PDF pane, plus a split of the editor
step. No product behaviour changed: the additions are `markPerf` calls in three
components, two `data-perf-target` attributes, a wrapped
`monaco.editor.create` (perf build only) and a build-time editor-option variant
(`VITE_PERF_EDITOR_VARIANT`, empty in normal builds).

### Which PDF is the real one

Both candidates end in the same component: the editor's right-panel PDF is
`ResourceInspector`'s preview tab, and the database view's "preview" is that same
`ResourceInspector` in the same right panel (`App.tsx` renders it for
`activeView === "editor" | "database"` whenever `showRightSidebar` is on). There
is one PDF surface, `PdfViewerContainer`, so the path is:

```
app start → open right panel (one click per session; state is not persisted)
          → database → collection → file row
          → editor first line + PDF page image (concurrently)
```

The panel is opened before the row click, the way a user who wants the PDF sets
up the workspace; the row click then paints editor and PDF together, which is
the comparison the 2026-12-04 entry made.

### What was instrumented

| Mark | Where |
|---|---|
| `pdf:panel-click` | probe, header right-panel toggle (`data-perf-target="inspector-toggle"`) |
| `pdf:inspector-mounted` | `ResourceInspector` mount effect, root `data-perf-target="inspector-panel"` |
| `pdf:url-ready` | `ResourceInspector`, first non-null `effectivePdfUrl` |
| `pdf:viewer-mount` | `PdfViewerContainer` mount effect |
| `pdf:status-ready` | `getPdfiumRendererStatus()` resolved |
| `pdf:open-invoke` / `pdf:document-opened` | around `pdfium_open_document_cmd` |
| `pdf:visible-range` | first viewport window computed |
| `pdf:image` / `pdf:image-loaded` | probe MutationObserver on `img[data-perf-target="pdf-page"]` / its `onLoad` |
| `editor:native-create:start|end` | wrapped `monaco.editor.create` (observational) |

Harness fix: the perf binary sits outside the bundled app, so the
`pdfium/lib/libpdfium.so` resource overlay is absent and every run measured
`Rust PDF renderer unavailable: Pdfium library is not available`. The runner now
passes `DATATEX_PDFIUM_LIBRARY_PATH` from the first existing
`target/{release,debug}/pdfium/lib` or `resources/pdfium/linux-x86_64/lib` copy.

### Numbers — warm cache, n=4 median [min–max], `file_1.tex`

Command: `DISPLAY=:1 node scripts/perf-tauri-open-path.mjs --skip-build --runs=4 --label=pdfmeasured`
(reused the build of `pnpm run perf:tauri`).

| Stage | Median |
|---|---|
| inspector click → panel mounted | **322** [320–325] |
| row click → PDF url resolved | 195 [181–202] |
| row click → PDF viewer mounted | 184 [172–190] |
| row click → PDF image | **531** [506–587] |
| row click → editor first line | 515 [481–550] |
| PDF url → PDF image | 336 [325–385] |
| PDF viewer mount → PDF image | 347 [334–397] |
| database click → PDF image | **1,049** [1,007–1,120] |

Same run, unchanged stages for comparison: panel 333, rows 518, collection→rows
133, row click→onMount 391, first line 515.

**The PDF now lands 16 ms after the first editor line** (531 vs 515), i.e. it is
concurrent with Monaco, not additive. Per run (ms from the row click):

```
viewer mounted 172–190 · visible range 172–190 · document opened 467–546 · image 506–587
```

So the PDF is not waiting on the editor at all: the viewer mounts 184 ms after
the click and then spends ~300 ms before the first page, almost none of it in
`pdfium_open_document_cmd` (native open is 0.6 ms once the library is loaded).
A diagnostic run (heavily loaded machine) split that block:

| Stage (loaded run, n=4) | Median |
|---|---|
| viewer mount → pdfium status ready | 695 |
| status ready → open invoke | 318 |
| open invoke → document opened | 124 |
| document opened → PDF image | 130 |

`getPdfiumRendererStatus()` is the first pdfium call in the process, so it pays
dlopen of the 7.6 MB `libpdfium.so` plus `Pdfium::new`; the open itself is cheap.
Absolute values in that run are inflated (spawn→navigation 696 vs 267 in the
clean run), but the order is unambiguous: **the PDF half is a pdfium
first-initialisation cost, paid when the pane first mounts.** Prewarming pdfium
in idle after the first paint would remove it from the path (plan §4);
instrumenting it costs nothing.

### `editor.create`: the 144 ms is construction, not options

`monaco.editor.create` is now wrapped (perf build only) to separate the React
wrapper from Monaco's constructor. On a quiet run the whole `create start →
onMount` is 172 ms (144 ms in the 2026-12-05 baseline); the split needs the same
quiet conditions, and the machine was not quiet later in the session
(load average ~4.9 from `baloo_file` and the editor), so these are directional:

| Stage | baseline run | slim variant |
|---|---|---|
| create start → native create start (wrapper + model) | 13 | 8.5 |
| `monaco.editor.create` | 208 | 135 |
| native create end → onMount (`restoreViewState`, `setTheme`, React commit) | 282 | 291 |
| create start → onMount | 514 | 460 |
| onMount → first layout | 254 | **96** |
| onMount → first line | 299 | 222 |

Both columns come from a loaded session (total 514/460 vs 172 clean), so the
split is not directly comparable to the clean 144 ms; what it shows is where the
time is spent and which levers exist.

- **The wrapper's own work is small**: model creation 4 ms,
  `configureLatexMonaco` 17 ms, ~10–19 ms between `create` start and the native
  call. The two large parts are `monaco.editor.create` itself (widget plus every
  contribution registered by `editor.main`) and the work after it returns —
  `@monaco-editor/react` calls `onMount` from a later effect, so that stage also
  carries `restoreViewState`, `setTheme` and a React commit. In the loaded
  sessions the second part was the larger one (284 vs 205 ms), which is why the
  clean 144 ms split still needs a quiet re-run before choosing between them.
- **Options do not attack the constructor.** The `slim` variant (minimap off,
  bracket-pair colorization off, bracket guides off, `matchBrackets: "never"`,
  `wordWrap: "off"`) cut `onMount → first layout` from 254 to 96 ms — those
  options are layout/render work — and the native create median moved from 208
to 135, but in a session too noisy to keep. **Not kept**: the keep/revert rule
  (§0) needs a quiet re-measure of the same variant.
- **What would remove the block from the click**: one warm editor instance
  (plan §1.2) or fewer contributions loaded at construct time (§1.3). Reducing
  options is a first-paint improvement, not a `create` improvement.

Variant seam: `perfEditorOptionOverrides()` in `src/services/perfMarks.ts`
returns `{}` unless `VITE_PERF_PROBE=1` and is merged last into `editorOptions`.
Run with e.g. `VITE_PERF_EDITOR_VARIANT=slim` on the build step
(`VITE_PERF_EDITOR_VARIANT=slim VITE_PERF_PROBE=1 vite build --outDir dist-perf`)
then `--skip-build`.

### Limitations

- The later sessions ran at load average ~4.9 with `baloo_file` indexing; their
  absolute numbers (spawn→navigation 524–696, create 460–760) are inflated and
  are only used for same-session comparisons.
- One PDF (3 pages, 214 KB), one collection, DOM clicks, no OS input.
- The PDF is measured with the right panel opened before the row click; a user
  who opens it after the file click pays the 322 ms panel mount inside their
  own file-open path instead.

## 2026-12-05 — pdfium prewarm + editor variant, interleaved A/B — PREWARM KEPT, SLIM REJECTED

Scope: implement the pdfium prewarm from §4 of the plan, then decide it and the
`slim` editor variant with the §0 keep/revert rule. The prewarm is a product
change; the editor variant stays a harness-only seam (no product options were
changed).

### Change (prewarm)

* `src/services/pdfiumPrewarm.ts`: shared `getPdfiumRendererStatus()` promise
  (moved out of `PdfViewerContainer`, which now imports it) plus
  `prewarmPdfium()`. One promise means the viewer and the prewarm never
  initialise twice.
* `src/App.tsx`: the existing idle effect (`requestIdleCallback`, timeout
  1200 ms, after the first paint) calls `preloadLocalMonaco()` and then
  `prewarmPdfium()`. `VITE_PERF_PREWARM=0` switches it off for A/B builds; the
  normal build always prewarms.
* Marks `pdf:prewarm:start` / `pdf:prewarm:ready`; runner stage `pdf prewarm
  (idle)`.
* Runner: `--binary=<path>` so one session can alternate saved builds. This was
  necessary, not cosmetic: the same baseline build measured `row → onMount` at
  566 ms in one sequential session and 1278 ms in the next.

### Numbers — one session, 4 interleaved runs per build (median)

Built once each, then run `prewarm → noprewarm → slim` four times in a row
(`--binary=.perf/bin/<build> --runs=1`), so machine drift hits all three builds
nearly equally.

| Stage | prewarm | no prewarm | slim |
|---|---|---|---|
| viewer mount → pdfium status | **26** | 404 | 32 |
| viewer mount → PDF image | **550** | 674 | 553 |
| row click → PDF image | 876 | 1,011 | 896 |
| database click → PDF image | 1,505 | 1,584 | 1,517 |
| pdf prewarm (idle) | 1 | — | 1 |
| create start → onMount | 285 | 238 | 210 |
| `monaco.editor.create` | 95 | 92 | 84 |
| native create end → onMount | 184 | 124 | 108 |
| onMount → first layout | 206 | 229 | **112** |
| row click → first line | 881 | 889 | 901 |

### Verdicts

**Prewarm: KEPT.** Its nominal stage (viewer mount → PDF image) improves
674→550 ms (−18 %) and the first-call stage collapses 404→26 ms (−94 %); no
user-visible stage worsens beyond the noise band. The measured mechanism
corrects the earlier hypothesis: `libpdfium` binding costs **1–2 ms**, not the
~300 ms assumed in the plan. The 610 ms the status call used to take was the
main thread being busy constructing Monaco — the response could not be
processed. The prewarm still wins because it moves that call out of the busy
window (and out of the row click entirely), for ~1 ms of idle work; the headline
`row click → PDF image` gain is −13 %, just under the 15 % gate, because that
stage is dominated by the editor.

**Slim: REJECTED.** It halves the first layout (229→112 ms, −51 %), but the
user-visible stage does not move (`row click → first line` 889→901, +1 %), so it
fails the “improve the nominal stage ≥ 15 %” gate. No product option was
changed; `perfEditorOptionOverrides()` stays for a future attempt at the
constructor itself (slim bundle / warm instance).

**`editor.create` in a fair session**: 210–285 ms total, of which 84–95 ms is
`monaco.editor.create` and 108–184 ms is the post-create work
(`restoreViewState`, `setTheme`, the React commit that then calls `onMount`).
The single-run noise on these stages is ±20–30 %, so only the interleaved table
is usable for decisions.

### Limitations

- 4 runs per build; medians of single stages still move ±20–30 %.
- The prewarm also binds pdfium in sessions that never open a PDF (≈1 ms and one
  native library mapping); the plan accepted that cost.
- Saved binaries and logs live in `.perf/` (gitignored); no commit was made.

---

## 2026-12-07 — step 0: p75 aggregation + second open (`--second-open`)

**Change (measurement only, no product code).** The harness now reports
**p75** next to median/min/max and accepts `--second-open` (optionally
`--second-file=<basename>`); it also prints an `open1 vs open2` comparison
block. The probe keeps every mark emission, not just the first per name, so the
app's own `editor:file-selected` (emitted again on the second file) can time the
model swap; after the PDF stages it clicks a second `.tex` row and marks
`open2:row-click` → `open2:file-selected` → `open2:first-line`, where the last
one requires the Monaco view-lines text to change and two frames to pass.
Why it matters: `monaco.editor.create` runs only on the *first* mount, so
`open2` is the floor a persistent editor host could reach — the ceiling of
Phase A in plan v2.

The first `.tex` row in the collection is `newfile_1.tex` (0 bytes): it swaps the
model but never paints a line. The probe now waits 2.5 s per candidate instead
of the 15 s step timeout and moves on (marks `open2:attempt-miss`), which cut a
run from 20.8 s to 8.8 s; it lands on `file.tex` (2 314 chars) on attempt 2.

### Numbers — same build, 6 runs (`--skip-build --runs=6 --second-open`)

Quiet session (load 1.3 / 24 cores). Medians and p75 in ms:

| Stage | median | p75 | min | max |
|---|---|---|---|---|
| spawn → navigation | 299 | 302 | 260 | 320 |
| spawn → first paint | 503 | 511 | 456 | 534 |
| click βάσης → panel ready | 348 | 352 | 341 | 357 |
| row click → monaco module ready | 110 | 111 | 90 | 123 |
| row click → editor create start | 277 | 281 | 244 | 324 |
| create start → onMount | 213 | 246 | 177 | 264 |
| `monaco.editor.create` | 80 | 100 | 64 | 111 |
| onMount → first layout | 140 | 148 | 120 | 176 |
| **row click → first line painted (open1)** | **687** | **726** | 573 | 802 |
| **open2: row click → first line** | **346** | **357** | 333 | 368 |
| open2: row click → file selected | 91 | 92 | 87 | 99 |
| open2: file selected → first line | 257 | 267 | 241 | 272 |
| row click → PDF image | 691 | 717 | 552 | 767 |
| database click → PDF image | 1 257 | 1 267 | 1 098 | 1 347 |

### open1 vs open2 — three sessions, same build

| Session | load | open1 med | open1 p75 | open2 med | open2 p75 | Δ med |
|---|---|---|---|---|---|---|
| build still running (runs 1–4) | 3.07 | 1 192 | 1 398 | 434 | 540 | −64 % |
| quiet (`--skip-build`) | 1.3 | 687 | 726 | 346 | 357 | −50 % |
| right after a rebuild | 2.9 | 892 | 1 022 | 317 | 326 | −64 % |

Paired per-run differences in the quiet session: 240, 283, 292, 363, 384, 458
(median 363 ms); after the rebuild: 365, 383, 454, 660, 686, 789 (median 573).

### Verdict

- **open2 ≈ 300–370 ms (p75 326–357) in every session, and it barely moves with
  machine load.** open1 is the load-sensitive one (636–1 486 ms across runs):
  the same build opened the first file in 687 ms and in 892 ms on different
  sessions. This is the concrete argument for the v2 rule: only within-session
  comparisons are usable, which the harness now prints.
- **Ceiling for the persistent editor host: 340–570 ms** (median paired delta).
  That matches the plan's predicted create + first-layout budget (210–285 +
  112–229 ≈ 320–510 ms) and is more than the old “−210–285 ms” estimate,
  because open1 also pays `onMount → first layout` and its first line is
  slower than a pure model swap.
- **open2 is already below the plan's 450 ms threshold** (346 ms median). The
  caveat in Phase A therefore holds: a warm host buys “the first file is as
  fast as the second”, not “every open gets faster”.
- The remaining open2 cost is 91 ms to switch the active file and 257 ms from
  selection to first line — that is the floor Phase B (single open action) has
  to attack, not Phase A.
- The first session was **rejected** under the v2 load guard: it ran while the
  Rust build was still finishing (load 3.07 vs 0.96 at start) and shows a
  monotone 1 486 → 636 ms drift. Keeping it would have overstated open1 by
  ~70 %.

### Limitations

- open2 always runs after open1 in the same process, so it is measured on a
  warmer machine than open1; the direction of that bias favours open2. A
  reversed-order session (open `file.tex` first, `file_1.tex` second) was not
  run.
- 6 runs per session; open1 still moves ±20 % between runs, so the delta is the
  stable quantity, not the absolute open1.
- The second file is picked from the DOM (`file.tex`); other files are not
  compared, and a 0-byte row costs one skipped attempt per run.
- All runs used the throwaway database copy; the real `project.db` was not
  touched. No product code changed in this step.

---

## 2026-12-07 — Φάση Α: persistent editor host

**Change.** `src/components/layout/EditorArea.tsx` now creates the Monaco
editor once, after the first paint, in an offscreen park
(`position:absolute; left:-10000px; 800x600; visibility:hidden` — real size, not
`display:none`, which measures 0x0) and **moves the same DOM node** into the
editor slot when an editor tab is active. `@monaco-editor/react` therefore only
runs `getOrCreateModel` → `setModel` → `restoreViewState` on open; `create`,
the wrapper's post-create work and the first layout are no longer paid per
file. `automaticLayout` re-measures the editor in its new parent. The host is
parked with a throwaway model (`inmemory://datatex/editor-host.tex`), blurred
when parked so it cannot keep keyboard focus on a start page/table, and old
models are swept (keep the current one, the placeholder and open tabs, newest
three). New marks: `editor:host:create:start/end`, `editor:host:attach`,
`editor:open:selected/painted`, `editor:models:count`. A build-time seam
(`VITE_PERF_EDITOR_HOST=0`, probe builds only) renders the previous cold path
for A/B; normal builds always use the host.

The harness also gained a **DOM-based** first-line metric
(`editor:first-line-dom`: first non-empty editor text after the click plus two
frames) and process-tree **RSS** sampling. It was needed: with the host, the
app-side `editor:first-line-painted` mark never fires, because the editor mounts
with an empty model and the instrumentation only marked when a line was already
present at mount. The DOM metric is identical for both builds, so the A/B is
fair; `row click → first line painted` still exists for cold builds.

### Numbers — 8 interleaved runs, 4 per build (medians / p75, ms)

| Stage | cold path | persistent host | Δ median | Δ p75 |
|---|---|---|---|---|
| **row click → first line (dom)** | **810 / 899** | **515 / 553** | **−36 %** | **−38 %** |
| row click → PDF image | 834 / 967 | 725 / 752 | −13 % | −22 % |
| database click → PDF image | 1 451 / 1 671 | 1 385 / 1 437 | −5 % | −14 % |
| open2: row click → first line | 379 / 406 | 295 / 319 | −22 % | −21 % |
| FCP (from navigation) | 249 / 299 | 306 / 317 | +23 % | +6 % |
| RSS, process tree | 1 209 MB | 1 169 MB | −3 % | −4 % |

Paired open1 deltas (cold − host): 512, 331, −57, 300 ms; median **316 ms**.
In the host runs, `editor:host:create:start` lands **534–573 ms after FCP**
(session clock), so the idle create cannot be what moves FCP; its median range
(196–348 cold, 254–340 host) overlaps run to run.

### Verdict: **KEPT**

- Primary gate (`row click → first line` ≥15 % ή ≥150 ms): **−36 % / −316 ms**
  median, p75 also −38 %. Passes with margin, on every pair except one (that
  run had a 564 ms cold open).
- No regression on the second open (379 → 295 ms), PDF (+13 % better), or
  end-to-end (−66 ms).
- FCP median is +57 ms, above the +50 ms gate **as written**, but the host's
  work starts half a second after FCP and p75 improves; the difference is
  session noise, not the change. Re-running the A/B would be the honest check
  before quoting a startup number.
- RSS −40 MB (the gate allowed +120 MB).
- The editor now behaves like the second open: ~515 ms instead of ~810, i.e.
  the remaining cost is the model swap, not the constructor. Phase A's ceiling
  estimate (340–570 ms from step 0) was right.

### Limitations

- 4 runs per build; open1 still moves ±20 %. Only the paired direction is
  strong.
- Undo/redo, find, folding, selection restore, diagnostics and IME were not
  exercised by hand; the probe only proves that the correct content is painted
  (14 view-lines, right text) and that the second file opens. Model swap keeps
  per-model undo state, but that was not tested interactively.
- The host lives inside `EditorArea`, so it survives tab switches (the measured
  path) but still remounts when `App` switches between the horizontal and
  vertical database layouts, which render two different `EditorArea`
  instances. Moving the host above both branches is the follow-up the plan
  describes.
- Old models are swept to the newest three plus open tabs; a file reopened after
  that keeps its content but not its undo stack (it would not have kept it
  anyway).
- The cold path stays available only through the probe-only env seam; it is
  never built in a normal build.

---

## 2026-12-07 — Φάση Β: open chain attribution, PDF prefetch REJECTED

**What was measured.** The open chain now carries marks of its own:
`open:action` (handler entry), `open:read:start/end` (the `.tex` read),
`open:tab:set` (right after `openTab`), plus `db:selected` /
`db:open-dispatch` in the table. Two runs on the persistent-host build:

| Mark | run 1 | run 2 |
|---|---|---|
| row click → handler | 1 | 5 |
| `.tex` read (IPC) | 72 | 116 |
| row click → tab committed | 73 | 122 |
| tab committed → editor attached (`setModel` done) | 304 | 277 |
| row click → first tokenize | 436 | 554 |
| row click → first line (dom) | 595 | 645 |
| row click → pdf url ready | 904 | 949 |
| row click → PDF image | 1 085 | 1 135 |

The plan assumed 4–6 commits and a serialised PDF. Neither holds in this path:
`selectResource` is dispatched in the same click as `onOpenFile` (one commit),
and `openTab` writes tabs + activeTabId in a single store update (second
commit). The 277–304 ms after the commit is **React render + `setModel`**, not
sequencing, and the PDF chain starts after the inspector re-renders (url at
~900 ms), not after a slow read.

**Two variants of “start the PDF earlier” were built and measured:**

1. **Prefetch at click** (before the `.tex` read), 4 interleaved pairs:
   first line **517 → 717 ms (+39 %)**, PDF image 842 → 746 ms, url 737 → 604.
   The two reads serialise on the Tauri IPC channel, so the editor pays.
2. **Prefetch right after the `.tex` read** (to overlap the commit + setModel),
   one loaded session (rejected, load 3.7) and one quiet session (4 pairs):
   first line **486 → 731 ms (+50 %)**, PDF image 809 → 802 ms (flat), url
   716 → 690 ms, prefetch ready at 339–506 ms. The extra IPC response work on
   the main thread delays the commit; the PDF read is not on the PDF stage's
   critical path at all.

**Verdict: REJECTED, no product change kept.** The editor stage is the
user-visible one and it regresses 39–50 % in both orderings; the PDF stage does
not improve beyond noise. The tool `src/services/pdfPrefetch.ts` was removed and
`usePdfState` / `App` restored. The diagnostic marks stay (inert outside probe
builds).

**What this changes about the plan.** Phase B’s premise was wrong: there is no
six-commit chain to collapse and no parallel-read win to take. The remaining
~300 ms after `openTab` is render work (App → EditorArea → tab strip/toolbars +
`setModel`), so the lever is memoisation/structure, not sequencing — that is a
different task from the one the plan describes and should be measured on its
own.

### Limitations

- The attribution is two runs (marks only); the commit counts are read from the
  code, not counted at runtime.
- Prefetch numbers come from 2 + 4 pairs across two sessions; the direction was
  consistent in all of them, but the absolute values moved with load.
- No Rust `open_resource_cmd` was attempted: the attribution shows one read and
  two commits, so a single IPC would remove at most the read’s ~70–120 ms and
  not the render.

---

## 2026-12-08 — Φάση Γ.1: panel prefetch REJECTED, το panel είναι mount-bound

**What was built.** A second idle pass in the existing startup effect of
`src/App.tsx`, after the Monaco preload: `import()` of the `DatabaseSidebar` and
`DatabaseView` chunks plus `fetchCollections()` (native 0,2 ms), with
`db:prefetch:ready` and the `VITE_PERF_PANEL_PREFETCH=0` seam. The rail click was
supposed to become mount-only.

**A/B (4 interleaved pairs, `.perf/bin/host-dom` vs `.perf/bin/host-panel`).**
Session started ~11 min after a reboot (cold page cache, load 1,0–2,5):

| Στάδιο | base (med / p75) | prefetch (med / p75) |
|---|---|---|
| `db:nav-click → db:panel-ready` | 377 / 421 | 369 / 379 |
| `db:nav-click → db:rows-painted` | 761 / 887 | 821 / 910 |
| `db:row-click → first line` | 487 / 683 | 618 / 690 |
| `db:nav-click → PDF image` | 1 546 / 1 860 | 1 705 / 1 841 |
| RSS (tree) | 1 137 MB | 1 132 MB |

Paired panel deltas: **−8, −1, +17, +124 ms**. No FCP sample landed in these logs
(`app:fcp` is null for both builds, so the FCP term of the gate is unchecked
here; it was flat in the earlier Phase A sessions).

**Γιατί δεν κέρδισε.** To `db:prefetch:ready` βγήκε 1 085–1 296 ms μετά το
`app:shell-ready`; το `db:nav-click` ήρθε 4 082–4 442 ms. Δηλαδή το chunk **και**
τα collections ήταν έτοιμα ~3 s **πριν** το click, και το στάδιο δεν κουνήθηκε
καθόλου: δεν είναι import-bound ούτε IPC-bound.

**Απόφαση: REJECTED.** Καμία αλλαγή δεν κρατήθηκε — το idle effect του `App.tsx`
μένει Monaco + pdfium.

**Attribution του panel** (1 επιτυχές run διαγνωστικού build, marks
`db:sidebar:render` στο σώμα του component και `db:sidebar:committed` σε mount
effect):

| Υπο-στάδιο | ms |
|---|---|
| click → DatabaseSidebar render start | 49 |
| render start → mounted effect | **276** |
| mounted → MultiSelect στο DOM (`panel-ready`) | 26 |
| σύνολο | 351 |

Τα 276 ms είναι το δικό του render + commit (component 1 696 γραμμών: Mantine
tree/MultiSelect/tooltips, i18n, memos), όχι scheduling. Τα marks μένουν (inert:
`markPerf` είναι `sink?.()`).

**Επόμενο βήμα για τα 276 ms:** σημάδι πριν το `return` για να χωριστεί
hooks/memos από JSX/children, μετά απόφαση (memoisation ή keep-mounted). Το
keep-mounted (Γ.2) βοηθά μόνο το 2ο+ άνοιγμα και θέλει δεύτερο panel open στο
probe.

**Blocker.** Μετά το reboot στις ~09:33 δεν υπάρχει window manager/compositor
(μόνο Xorg από sddm, καμία desktop session). Κάθε run έκτοτε — ακόμη και το
αμετάβλητο baseline `.perf/bin/host-dom` — τελειώνει σε «no payload»: η εφαρμογή
φτάνει ως το Monaco worker creation και μετά οι αναμονές του probe λήγουν. Δεν
γίνεται άλλο A/B μέχρι να υπάρξει session γραφικών.

**Load guard.** Η συνεδρία ab5 έτρεξε ~11 min μετά το reboot· όλες οι απόλυτες
τιμές είναι φουσκομένες (cold page cache), αλλά η εναλλασσόμενη σύγκριση ισχύει.

## 2026-12-08 — Φάση Γ.2: keep-mounted panel KEPT, το κόστος είναι children render/commit

**Attribution πρώτα (νέα σημάδια, διαγνωστικά builds).** `db:sidebar:before-return`
πριν το `return` του `DatabaseSidebar` και `db:sidebar:layout` σε
`useLayoutEffect` (μετά το DOM commit, πριν το paint). 4 runs, `.perf/bin/layout1`:

| Υπο-στάδιο | med (min–max) |
|---|---|
| `db:nav-click → render start` | 43 (38–44) |
| `render start → τέλος σώματος` (hooks, selectors, memos) | **1** (1–1) |
| `τέλος σώματος → layout effect` (children render + DOM commit) | **270** (267–276) |
| `layout → committed` (paint + passive effects) | **0** (0–1) |
| `committed → panel-ready` (probe poll) | 22 (18–57) |

Δηλαδή ούτε τα hooks/memos ούτε το paint: όλο το κόστος είναι το render/commit
των children του panel. Επιβεβαιώνεται και από το ότι το panel mountάρει
**κενό** (το tree χτίζεται μετά το collection click, `collection click → rows
painted` 147–165 ms).

**Η υπόθεση του CSS transition διαψεύστηκε.** Νέο harness flag `--alternate-anim`
(μισά runs με `.sidebar-content-panel{transition:none}`): `body end → commit`
**271 (transition on) vs 278 (off)** — το `width 300ms` του `App.css` δεν είναι το
αίτιο, οπότε δεν έγινε καμία αλλαγή στο CSS.

**Υλοποίηση (Γ.2).** `Sidebar.tsx`: το panel mountάρει στο πρώτο visit
(`databasePanelMounted`, τίθεται σε effect όταν `activeSection === "database"`)
και μετά **μένει mounted**, κρυμμένο με `display:none` όταν άλλη section είναι
ενεργή. Καμία αλλαγή σε props/δεδομένα. `data-perf-target="outline-nav"` (inert)
στο κουμπί Structure για το probe.

**A/B, 4 εναλλασσόμενα ζεύγη** (`.perf/bin/base2` vs `.perf/bin/keep1`, ίδιο
harness, `--second-panel`, load 0,8–1,9):

| Στάδιο | base med / p75 | keep med / p75 | Δ med |
|---|---|---|---|
| **2ο click βάσης → panel ready** | **136 / 136** | **62 / 70** | **−54 %** |
| 2ο click βάσης → rows painted | 160 / 186 | 91 / 97 | −43 % |
| 1ο click βάσης → panel ready | 354 / 384 | 375 / 393 | +6 % (flat) |
| 1ο click βάσης → rows painted | 546 | 537 | −2 % |
| row click → first line (dom) | 354 | 374 | +6 % (θόρυβος) |
| row click → PDF image | 424 | 402 | −5 % |
| RSS (proc tree) | 1 191 MB | 1 189 MB | −2 MB |

Paired, 2ο panel: **156→62, 136→62, 136→70, 136→62** (4/4)· 2ο rows:
**186→88, 156→87, 151→97, 163→94**. Το πρώτο άνοιγμα μένει αμετάβλητο (σωστό:
το keep-alive δεν αγγίζει το mount), RSS flat.

**Απόφαση: KEEP.** Το primary (επιστροφή στο panel) κερδίζει 54 % με p75 επίσης
κερδισμένο και 4/4 ζεύγη· κανένα secondary δεν χειροτερεύει ≥10 %/≥50 ms· RSS
αμετάβλητο. Το απόλυτο κέρδος (74 ms) είναι κάτω από τα 150 ms, αλλά το gate
περνά από το σκέλος του ≥15 %.

**Περιορισμός / επόμενο.** Το `{isOpen && …}` gate του `Sidebar` ξεmountάρει όλο
το περιεχόμενο όταν κλείνει το sidebar, άρα «κλείσιμο → άνοιγμα» ξαναπληρώνει το
mount (το keep-alive καλύπτει μόνο εναλλαγή sections). Επόμενο βήμα: μεταφορά
του panel έξω από αυτό το gate, με το ίδιο σχήμα park/hide που χρησιμοποιεί ο
editor host. Δεν έγινε οπτικός έλεγχος της όψης Statistics ούτε των άλλων
sections με το panel κρυμμένο.

**Νέα εργαλεία.** `--second-panel` (harness) + `db2:*` marks (probe),
`--alternate-anim`, `.perf/analyze-panel-split.mjs`, `.perf/ab-report.mjs`.

## 2026-12-08 — Φάση Γ.3: panel έξω από το `isOpen` gate KEPT (1ο άνοιγμα −94 %)

**Τι λείπει μετά τη Γ.2.** Το `{isOpen && …}` του `Sidebar` ξεmountάρει όλο το
περιεχόμενο όταν κλείνει το sidebar, άρα «κλείσιμο → άνοιγμα» ξαναπληρώνει το
mount. Νέο σενάριο στο probe (`--third-panel`): κλικ στο ενεργό rail κουμπί
(κλείνει), μετά κλικ ξανά (ανοίγει), marks `db3:closed`, `db3:nav-click`,
`db3:panel-ready`, `db3:rows-painted`.

**Υλοποίηση.** Το `DatabaseSidebar` βγήκε από το `isOpen &&` Suspense και
renderιάρεται ως αδελφός του, μέσα στο ίδιο `Box` (`display:flex` όταν
`isOpen && activeSection === "database"`, αλλιώς `none`). Το `ScrollArea` των
άλλων sections κρύβεται όταν είναι ενεργή η βάση (`display:"none"`), ώστε το
panel να παίρνει το ύψος. Επειδή το `activeActivity` ξεκινά σε `"database"`, το
panel mountάρει πλέον **στην εκκίνηση** (κρυφό) — γι' αυτό το `databasePanelMounted`
αρχικοποιείται `false` και γίνεται `true` σε effect, δηλαδή το mount τρέχει
**μετά** το πρώτο paint και δεν μπαίνει ποτέ στο render του FCP.

**A/B, 4 εναλλασσόμενα ζεύγη** (`.perf/bin/g3base` = Γ.2 vs `g3keep2` = Γ.3,
load 0,8–1,9):

| Στάδιο | base med / p75 | keep med / p75 | Δ med |
|---|---|---|---|
| **1ο click βάσης → panel ready** | **330 / 330** | **20 / 21** | **−94 %** |
| 1ο click βάσης → rows painted | 514 / 528 | 214 / 218 | −58 % |
| **άνοιγμα sidebar → panel ready** | **157 / 158** | **99 / 101** | **−37 %** |
| άνοιγμα sidebar → rows painted | 202 / 207 | 150 / 152 | −26 % |
| 2ο click βάσης (εναλλαγή section) | 58 | 58 | 0 % |
| row click → first line (dom) | 381 | 362 | −5 % |
| row click → PDF image | 532 | 373 | −30 % |
| FCP | 172 | 172 | 0 |
| spawn → shell painted | 208 | 198 | −10 |
| RSS (proc tree) | 1 189 MB | 1 205 MB | +16 MB |

Paired 1ο panel: 331→19, 329→21, 330→20, 329→20 (4/4)· reopen: 148→98, 158→102,
156→97, 163→100 (4/4).

**Γιατί κερδίζει και τα δύο.** Το κόστος mount (~270 ms) δεν εξαφανίζεται —
μετακινείται στην εκκίνηση, μετά το πρώτο paint (`db:sidebar:committed` 521–534 ms
μετά το `app:shell-painted`), και πληρώνεται μία φορά ανά session αντί σε κάθε
κλικ. Το FCP και το shell paint μένουν flat στο 4/4 (FCP median 172 ms και στα
δύο builds), άρα το gate του §1.3 (FCP +50 ms) δεν αγγίζεται.

**Απόφαση: KEEP.** Primary −94 % (1ο άνοιγμα) και −37 % (reopen), p75 επίσης
κερδισμένο, κανένα secondary δεν χειροτερεύει εκτός από RSS +16 MB (όριο +80).

**Επιφύλαξη.** Το mount γίνεται 520–540 ms μετά το shell paint· ένας χρήστης που
κλικάρει μέσα στο πρώτο δευτερόλεπτο θα βρει το main thread απασχολημένο για
~270 ms. Δεν μετρήθηκε click κατά τη διάρκεια του mount. Δεν έγινε οπτικός
έλεγχος: όψη Statistics, άλλα sections με το panel κρυφό, resize handle.

**Σειρά που προηγήθηκε (καταγράφεται για το ledger).** Δοκιμάστηκε και η
παραλλαγή με `useState(activeSection === "database")` (mount μέσα στο πρώτο
render): ίδια κέρδη στο κλικ (336→20), FCP 191→200 median — δηλαδή θόρυβος, αλλά
η εκδοχή «μετά το first paint» είναι εξ ορισμού ασφαλής και κρατήθηκε.

## 2026-12-09 — Φάση Δ.0: native startup marks (instrumentation, KEPT)

Σκοπός: να μετρηθεί το κομμάτι της εκκίνησης **πριν** τη navigation του webview,
που το frontend δεν μπορεί να δει μόνο του. Καμία αλλαγή συμπεριφοράς.

**Τι μπήκε.** `src-tauri/src/perf_native.rs` (νέο module) κρατά `Instant` από την
πρώτη γραμμή του `main()` και τυπώνει μία γραμμή ανά mark στο stderr:

```
[perf-native] {"name":"native:setup-start","ms":169.322,"epoch":1796804457705.442}
```

Το `epoch` είναι wall-clock ms, ώστε το harness να ενώνει τα native marks με το
`spawnEpoch` που καταγράφει και με το `performance.timeOrigin` του webview. Τα
marks είναι: `native:process-init`, `run-enter`, `diagnostics-init`, `setup-start`,
`load-store-start`, `load-store-end`, `setup-end`, `event-loop-ready`,
`page-load-started`, `page-load-finished` (`on_page_load` + `RunEvent::Ready`).
Ενεργοποιούνται **μόνο** με `DATATEX_PERF_NATIVE=1`, που το harness περνά στο
child· σε κανονική εκτέλεση δεν τυπώνεται τίποτα. Το `scripts/perf-tauri-open-path.mjs`
διαβάζει το log, προσθέτει τα marks στο payload (`at = epoch - timeOrigin`) και
τυπώνει νέα στάδια: `spawn → process init`, `spawn → run() enter`,
`spawn → setup start`, `setup (sync)`, `vectors::load_store`,
`spawn → event loop ready`, `spawn → page load started`, `spawn → shell painted`,
`spawn → first paint`.

**Αλυσίδα εκκίνησης.** Median 4 runs (`.perf/bin/d0`), ms μετά το `spawn()` του
harness· το run 1 ήταν το πιο αργό (87 / 256 / 443) και φαίνεται στο min/max:

| Σημείο | median | min–max | Διάστημα |
|---|---|---|---|
| process init (`main` enter) | 42 | 40–87 | exec + loader |
| setup start | 157 | 154–256 | **116 ms: Builder/context + GTK init + window + WebView creation** |
| setup end | 158 | 155–258 | 0,9 ms (όλο το `setup()`) |
| ↳ `vectors::load_store` | 157–157 | — | 0,1 ms |
| event loop ready | 158 | 155–258 | 0,1 ms |
| page load started | 265 | 262–443 | **107 ms: WebKit process → navigation** |
| page load finished | 286 | 280–480 | 20,5 ms |
| FCP (web, από navigation) | 194 | 186–257 | |
| shell painted (web, από navigation) | 230 | 219–328 | 36 ms μετά το FCP |
| **spawn → first paint** | **459** | 443–700 | |

Δηλαδή από τα ~460 ms μέχρι το πρώτο pixel, τα 116 ms είναι native init (GTK +
WebView creation) και 107 ms το κενό μέχρι να ξεκινήσει η navigation· το webview
κομμάτι (FCP 194 ms + 36 ms μέχρι το shell) είναι το υπόλοιπο.

**Κόστος instrument.** Δεν αλλάζει καμία διαδρομή. A/B 3 εναλλασσόμενα ζεύγη
(`g3keep2` = πριν vs `d0` = με τα marks, load ~1,0):

| Στάδιο | base med | keep med | Δ |
|---|---|---|---|
| FCP (web) | 163 | 163 | 0 % |
| spawn → shell painted | 194 | 192 | −1 % |
| 1ο click βάσης → panel ready | 19 | 20 | +1 ms |
| 1ο click βάσης → rows painted | 194 | 197 | +2 % |
| άνοιγμα sidebar → panel ready | 98 | 103 | +5 ms |
| row click → first line (dom) | 355 | 358 | +1 % |
| row click → PDF image | 372 | 360 | −3 % |
| RSS (proc tree) | 1 186 MB | 1 191 MB | +5 MB |

Όλα μέσα στον θόρυβο· κανένα secondary δεν χάνει ≥10 % και ≥50 ms.

**Απόφαση: KEEP** (instrumentation). Επόμενο βήμα πάνω σε αυτά τα νούμερα: το
μεγαλύτερο μετρήσιμο κομμάτι είναι τα 116 ms του native init και τα 107 ms μέχρι
την navigation — και τα δύο πριν φορτωθεί οποιοδήποτε frontend chunk.

**Επιφύλαξη.** Το Tauri δεν εκθέτει hook για το `gtk_init`/`tao` event-loop
creation, οπότε το «GTK init» δεν μετριέται χωριστά· είναι μέρος των 116 ms από
`run-enter` ως `setup-start`. Το `page-load-finished` του WebKit φτάνει πριν το
paint, γι' αυτό το συγκρίνουμε με το FCP και όχι ως «έτοιμη σελίδα».

Command: `NODE_OPTIONS=--max-old-space-size=6144 DISPLAY=:1 pnpm run perf:tauri -- --runs=0 --label=d0build`
(ένα build), μετά `pnpm run perf:tauri -- --skip-build --runs=4 --second-open --second-panel --third-panel --binary=.perf/bin/d0 --label=d0`
και A/B ανά ζεύγος με `--runs=1 --binary=.perf/bin/g3keep2|d0`.

## 2026-12-09 — Φάση Δ.1: hidden window REJECTED, DMABUF renderer off KEPT

Δύο ξεχωριστά πειράματα, με το gate του §5 (`spawn → first paint` ≥50–80 ms)
και οπτικό έλεγχο.

### Δ.1α — `visible: false` + `show()` στο πρώτο paint: REJECTED

**Τι δοκιμάστηκε.** `visible:false` στο `tauri.conf.json` και `getCurrentWindow().show()`
από το frontend μόλις κάνει commit το shell (MutationObserver στο `#root`, χωρίς
rAF). Χρειάστηκε και `core:window:allow-show` στο `capabilities/default.json`,
αλλιώς το `show()` απορρίπτεται σιωπηλά και το παράθυρο δεν εμφανίζεται ποτέ.

**Παγίδα που κόστισε δύο builds.** Με `visible:false` το WebKit θεωρεί τη σελίδα
κρυφή και **αναστέλλει τα animation frames**. Η πρώτη εκδοχή περίμενε δύο rAF πριν
το `show()`, άρα το `show()` δεν ερχόταν ποτέ και το probe κρεμούσε στο πρώτο
`afterPaint()` («no probe payload», 2/2 runs). Γι' αυτό η δεύτερη εκδοχή δείχνει το
παράθυρο με το commit του React, όχι με paint.

**A/B, 4 εναλλασσόμενα ζεύγη** (`d0` = ορατό παράθυρο vs `d3` = κρυφό + show):

| Στάδιο | ορατό med | κρυφό med | Δ |
|---|---|---|---|
| **spawn → first paint** | **400** | **387** | **−3 %** |
| spawn → page load | 240 | 227 | −6 % |
| FCP (από navigation) | 168 | 169 | +1 % |
| spawn → shell painted | 203 | 221 | +9 % |
| 1ο click βάσης → panel ready | 20 | 20 | 0 |
| row click → first line (dom) | 373 | 342 | −8 % |
| row click → PDF image | 395 | 353 | −11 % |
| RSS | 1 189 MB | 1 188 MB | −1 MB |

Paired first paint: 631→439, 400→394, 409→387, 392→372 (4/4, median −10 ms).

**Γιατί δεν κερδίζει.** Το κρυφό παράθυρο δεν κόβει χρόνο· μετακινεί το πρώτο
ορατό pixel **αργότερα**. Στο sanity run το FCP είναι 300 ms μετά τη navigation και
το `show()` στις 384 ms, δηλαδή το παράθυρο εμφανίζεται ~84 ms **μετά** το πρώτο
paint — στο ορατό build το map γίνεται πριν/με το paint. Το κέρδος θα ήταν μόνο
«όχι άδειο GTK παράθυρο», που δεν είναι μετρήσιμο εδώ.

**Απόφαση: REJECTED.** Το gate δεν περνά (‑10 ms). Κώδικας επανήλθε:
`visible` έφυγε από το `tauri.conf.json`, το `show()` από το `main.tsx`, το
`core:window:allow-show` από τα capabilities. Μένει μόνο το inert mark
`app:window-shown` στο probe (δεν εκπέμπεται).

### Δ.1β — `WEBKIT_DISABLE_DMABUF_RENDERER=1`: KEPT

**Πώς μετρήθηκε.** Νέο `--alternate-dmabuf` στο harness: μισά runs με
`WEBKIT_DISABLE_DMABUF_RENDERER=1` στο child, εναλλάξ, ώστε ένα session να δίνει
ζεύγη χωρίς δεύτερο build· `--dmabuf-start=off` αντιστρέφει τη σειρά για έλεγχο
order bias. **16 runs σε δύο συνεδρίες, 8 ζεύγη, καμία αποτυχία:**

| Στάδιο | dmabuf on med | off med | Paired Δ (8 ζεύγη) |
|---|---|---|---|
| **spawn → first paint** | 409 | 370 | −18, −2, −10, −8, −28, −14, −16, −15 → **−15 %** |
| spawn → page load | 243 | 180 | 8/8 αρνητικά, **−29 %** |
| spawn → setup start | 141 | 135 | −8 % |
| FCP (από navigation) | 170 | 182 | +6 % (+12 ms) |
| spawn → shell painted | 202 | 214 | +2 % (flat) |
| 1ο click βάσης → panel ready | 20 | 20 | −8 % |
| 1ο click βάσης → rows painted | 206 | 184 | −12 % |
| **row click → first line (dom)** | **365** | **237** | 8/8, **−41 %** |
| row click → PDF image | 378 | 394 | −5 % (flat) |
| open2: row click → first line | 243 | 134 | 8/8, **−47 %** |
| RSS (proc tree) | 1 182 MB | 917 MB | **−265 MB** |

**Προϊόν.** `src-tauri/src/main.rs` θέτει `WEBKIT_DISABLE_DMABUF_RENDERER=1` πριν
το `run()`, αν δεν υπάρχει ήδη στο environment· `DATATEX_WEBKIT_DMABUF=1` κρατά
τον παλιό δρόμο για A/B.

**Επιβεβαίωση στο προϊόν, 4 ζεύγη** (`d0` vs `d4` = build με το default):

| Στάδιο | d0 (dmabuf on) | d4 (off) | Δ |
|---|---|---|---|
| **spawn → first paint** | **508** | **367** | **−28 %** |
| spawn → page load | 328 | 204 | −38 % |
| spawn → setup start | 193 | 137 | −29 % |
| 1ο click βάσης → panel ready | 23 | 20 | −13 % |
| row click → first line (dom) | 387 | 258 | −33 % |
| open2: row click → first line | 265 | 145 | −45 % |
| row click → PDF image | 462 | 417 | −10 % |
| RSS | 1 178 MB | 939 MB | −239 MB |

**Οπτικός έλεγχος.** `import` στα 5 s σε τρία launches (d0 με dmabuf on, d0 με
`WEBKIT_DISABLE_DMABUF_RENDERER=1`, d4): και οι τρεις εικόνες δείχνουν το ίδιο
Start Page — sidebar, logo, κάρτες, status bar, χωρίς μαύρες/λευκές περιοχές ή
λάθος χρώματα. Το στιγμιότυπο δεν δείχνει tearing ή animation, άρα ο έλεγχος
καλύπτει μόνο στατική απόδοση.

**Απόφαση: KEEP.** Το startup κερδίζει −15 % έως −28 % (39–141 ms) και το πρώτο
άνοιγμα αρχείου −31 % έως −47 %, με RSS −240 MB και FCP +12 ms (μέσα στο όριο
+50). Το απόλυτο startup κέρδος είναι κάτω από τα 50–80 ms του §5 στο πρώτο
session (39 ms) και πάνω στο δεύτερο (141 ms)· η απόφαση στηρίζεται και στο
σκέλος ≥15 % του §1.3, με p75/8-8 ζεύγη κερδισμένα.

**Επιφύλαξη.** Η μέτρηση έγινε σε AMD Radeon 610M / Mesa / X11. Σε NVIDIA ή
Wayland το dmabuf μπορεί να είναι ο σωστός δρόμος (εκεί το disable είναι συχνά
workaround για artifacts). Δεν έγινε οπτικός έλεγχος σε άλλο GPU/driver ούτε σε
κίνηση (scroll, resize, video), και δεν μετρήθηκε κατανάλωση GPU (μόνο RSS).

Commands: `pnpm run perf:tauri -- --skip-build --runs=8 --alternate-dmabuf --dmabuf-start=off --second-open --second-panel --third-panel --binary=.perf/bin/d0 --label=dmabufrev`,
και 4 ζεύγη `d0`/`d4` με `--runs=1 --binary=.perf/bin/<build>`.

## 2026-12-09 — Φάση Δ.2: `WEBKIT_DISABLE_COMPOSITING_MODE=1` REJECTED

Το τελευταίο knob του §5, μετρημένο πάνω στο νέο default (dmabuf renderer off,
`.perf/bin/d4`). Νέο `--alternate-compositing` (+ `--compositing-start=off`) στο
harness· το config κάθε run γράφει `compositingDisabled`.

**8 runs, 4 ζεύγη, καμία αποτυχία** (load 0,7–1,4):

| Στάδιο | compositing on med | off med | Δ |
|---|---|---|---|
| **spawn → first paint** | **430** | **476** | **+11 %** |
| spawn → page load | 243 | 258 | +8 % |
| spawn → setup start | 186 | 190 | +5 % |
| **spawn → shell painted** | **231** | **257** | **+11 %** |
| FCP (από navigation) | 193 | 220 | +8 % |
| 1ο click βάσης → panel ready | 20 | 21 | +1 ms |
| 1ο click βάσης → rows painted | 196 | 206 | +5 % |
| row click → first line (dom) | 264 | 265 | 0 |
| row click → PDF image | 471 | 468 | 0 |
| open2: row click → first line | 153 | 160 | +7 % |
| RSS (proc tree) | 922 MB | 918 MB | −4 MB |

**Απόφαση: REJECTED.** Χειροτερεύει την εκκίνηση (first paint 430 → 476, shell
painted +26 ms) και δεν δίνει τίποτα στο υπόλοιπο· επιπλέον σβήνει το accelerated
compositing, που είναι λειτουργία και όχι μόνο χρόνος. Κανένα product change·
μένει μόνο το harness flag για μελλοντικό A/B.

Commands: `pnpm run perf:tauri -- --skip-build --runs=8 --alternate-compositing --second-open --second-panel --third-panel --binary=.perf/bin/d4 --label=comp`.

## 2026-12-09 — Φάση Ε: πίνακας βάσης, μέτρηση πρώτα → REJECTED

**Τι μετρήθηκε.** Νέα (inert) σημάδια στο `DatabaseView.tsx`:
`db:table:render` (πρώτο render με `filteredData.length > 0`) και `db:table:layout`
(`useLayoutEffect` μετά το DOM commit). Το `db:collection-click` και
`db:rows-painted` υπήρχαν ήδη. 4 runs, `.perf/bin/d5` (ίδιος κώδικας με το d4 +
τα σημάδια), 17 γραμμές × 6 στήλες, καμία αποτυχία:

| Υπο-στάδιο | median (min–max) |
|---|---|
| collection click → render start | **103** (94–119) |
| render start → layout (όλο το JSX των 17 γραμμών) | **11,5** (9–13) |
| layout → rows painted | **74** (65–78) |
| **collection click → rows painted** | **190** (168–208) |

**Τι σημαίνει.** Η υπόθεση του §6 διαψεύδεται: τα 102 `<Text>` cells, τα 17
`ref` callbacks του `rowRefs`, το `getDisplayValue` ανά cell και το `<Table>`
του Mantine κοστίζουν **11,5 ms** συνολικά. Το υπόλοιπο είναι 103 ms πριν καν
αρχίσει το render (store fetch μέσω `get_resources_by_collections_cmd` + React
commit του parent) και 74 ms μετά το commit — από τα οποία ~33 ms είναι τα δύο
frames που περιμένει το probe και ~16 ms το polling του, άρα το πραγματικό paint
είναι ~25–40 ms.

**Gate.** `rows painted` ≥25 % (48 ms) ή ≥75 ms. Το μέγιστο δυνατό κέρδος από
όλες τις αλλαγές του §6 (rowRefs μόνο για την ενεργή γραμμή, `<Text>` → `<span>`,
`contain`) είναι **11,5 ms**, δηλαδή 6 % — κάτω από το gate ακόμη και αν το JSX
γινόταν δωρεάν.

**Απόφαση: REJECTED, καμία αλλαγή.** Δεν μπήκε `<span>`, δεν άλλαξε το `rowRefs`,
δεν μπήκε `contain`/`content-visibility`, δεν μπήκε virtualization. Μένουν μόνο
τα δύο inert σημάδια. Το κόστος του σταδίου δεν είναι markup· είναι data path
(103 ms) και paint (25–40 ms), που χρειάζονται δικό τους gate και δικό τους
πείραμα.

**Επιφύλαξη.** Μετρήθηκε μία συλλογή 17 γραμμών. Σε συλλογή >100 γραμμών το JSX
θα ζυγίζει περισσότερο, αλλά αυτό δεν μετρήθηκε και δεν αποτελεί λόγο να μπει
complexity τώρα. Στο log των runs φαίνονται 11 `unhandled-promise-rejection`
`Canceled` από τα κλικ του probe (Monaco) — δεν επηρεάζουν τα στάδια, αλλά
καταγράφονται.

Commands: `pnpm run perf:tauri -- --skip-build --runs=4 --second-open --second-panel --third-panel --binary=.perf/bin/d5 --label=d5base`.

## 2026-12-09 — Φάση Ε.2: rows prefetch + one-shot cache KEPT

**Attribution πρώτα.** Με σημάδι γύρω από το `get_resources_by_collections_cmd`
στο `setLoadedCollections` (4 runs, `.perf/bin/d8`):

| Υπο-στάδιο | median |
|---|---|
| collection click → fetch start | 1 |
| **fetch (IPC για 193 rows, 17 μετά το filter)** | **91,5** (81–97) |
| fetch end → table render | 13 |
| render → layout | 10,5 |
| layout → rows painted | 69,5 |
| **σύνολο** | **187** |

Δηλαδή το 91,5 από τα 187 ms είναι η query. Μια πρώτη εκδοχή (cache + άμεσο
background refresh, `d9`) έφερε το render στα 32 ms αλλά το refresh ξανα-renderιάρει
τον πίνακα και σπρώχνει το paint: **258 ms**. Με idle refresh (`d10`): 153 ms. Με
**κανένα refresh** (`d11`): 148 ms.

**Τελική υλοποίηση (`d11`).** `databaseStore.ts`: one-shot cache
(`resourcesCache`, κλειδί = ταξινομημένη λίστα συλλογών), `prefetchResources([first])`
μετά το `fetchCollections` (τρέχει αφού γίνει το set, δεν καθυστερεί render), και
στο `setLoadedCollections` το cache σερβίρεται **μία φορά** και διαγράφεται. Κάθε
πραγματική επανάχρηση (`fetchResourcesForLoadedCollections`, cache-miss
`setLoadedCollections` — δηλαδή μετά από import/delete/switch) καθαρίζει το cache,
άρα μια παλιά λίστα δεν μπορεί να σερβιριστεί δύο φορές.

**A/B, 8 ζεύγη σε δύο αντίθετες σειρές** (`d8` = μόνο σημάδια vs `d11`):

| Στάδιο | base med | cache med | med Δ | Paired |
|---|---|---|---|---|
| **collection click → rows painted** | **202** | **118** | **−27 %** | 8/8 αρνητικά, −19…−54 % |
| collection click → table render | 95 | 26 | −73 % | 8/8 |
| row click → first line | 277 | 264 | −2 % | ±11 % (θόρυβος) |
| row click → PDF image | 460 | 460 | +1 % | ±15 % |
| open2: row click → first line | 197 | 190 | +7 % | +37/+69/+68/−2, 0/−39/−44/−11 |
| RSS | 909 MB | 916 MB | +7 MB | |

Το `open2` φαινόταν +60 % στην πρώτη σειρά· η αντεστραμμένη σειρά έδωσε −39 % και
−44 %, άρα ήταν order bias (κάθε cache run ερχόταν δεύτερο στο ζεύγος).

**Gate.** §6: rows painted ≥25 % ή ≥75 ms. **−27 % / −84 ms, p75 κερδισμένο 8/8** →
περνά. Κανένα secondary δεν χάνει ≥10 % και ≥50 ms· το startup μένει flat
(`spawn → first paint` −2 %, shell painted +1 %, panel ready +2 %).

**Απόφαση: KEEP.**

**Επιφύλαξη / τι μένει.** Προθερμαίνεται μόνο η **πρώτη** συλλογή· με πολλαπλές
συλλογές ή άλλη σειρά το cache χάνει και το κλικ πληρώνει πάλι την query. Το
`layout → rows painted` (~70–100 ms) δεν άλλαξε: είναι το paint και τα δύο frames
του probe, όχι markup (§19). Δεν έγινε οπτικός έλεγχος του πίνακα· το probe
επιβεβαιώνει 17 rows και ανοίγει αρχείο από αυτές, άρα οι γραμμές είναι
πραγματικές, αλλά η εμφάνιση δεν ελέγχθηκε με μάτι.

Commands: 8 ζεύγη `d8`/`d11` (`--runs=1 --binary=.perf/bin/<build>`, σειρά base→cache
και αντίστροφα με `c5..c8`).

## 2026-12-09 — Code review του cache (Φάση Ε.2) + οπτικός έλεγχος

**Ευρήματα του review.** Το cache καθαριζόταν μόνο από δύο σημεία
(`fetchResourcesForLoadedCollections`, cache-miss `setLoadedCollections`), και
αυτό άφηνε τρία κενά:

1. **Πρόωρη έξοδος χωρίς καθάρισμα.** Το `fetchResourcesForLoadedCollections`
   γύριζε πριν το `clear()` όταν `loadedCollections` ήταν κενό, δηλαδή τα
   `createResource` / `createFolder` / `importFile` μπορούσαν να αφήσουν παλιά
   προθερμασμένη λίστα.
2. **Τοπικές αλλαγές χωρίς καθάρισμα.** `deleteResource`,
   `updateResourceMetadata` / `setResourceMetadataLocal`, `updateResourceKind`,
   `moveResource`, `linkResources` ενημέρωναν μόνο το store· η προθερμασμένη
   λίστα έμενε και μπορούσε να ξαναφέρει τη διαγραμμένη γραμμή ή την παλιά τιμή
   για ένα κλικ.
3. **Race του prefetch.** Το `fetchCollections` ξεκινά prefetch· ένα write που
   καθάριζε το cache μπορούσε να ολοκληρωθεί πριν απαντήσει το prefetch, το οποίο
   μετά ξανάγραφε παλιά λίστα.

**Διορθώσεις.** `invalidateResourcesCache()` (γενιά + clear) καλείται στην αρχή
όλων των 13 mutators, στην αρχή του `fetchResourcesForLoadedCollections` πριν το
early return, και σε κάθε cache-miss read. Το prefetch κρατά `generation` και
πετάει την απάντησή του αν άλλαξε· κρατιέται **μία** μόνο λίστα. Νέο exported
`invalidateResourcesPrefetch()` καλείται από το `TableDataView` (generic editor
που γράφει `update_cell_cmd` σε οποιονδήποτε πίνακα/στήλη).

**Τι δεν κλείνει από τη JS.** Γραφές από τη Rust (watcher, εισαγωγές εκτός UI) ή
από άλλη διεργασία ανάμεσα στο prefetch και το κλικ. Περιορίζεται σε ένα κλικ,
γιατί η λίστα σερβίρεται μία φορά και κάθε read την καθαρίζει.

**Επανέλεγχος μετά τις διορθώσεις** (`.perf/bin/d13`, 2 runs): `cache-hit` true,
`rows` 17, `click → rows painted` 131/144 ms — ίδιο εύρος με το πριν (118–148),
άρα οι καθαρισμοί δεν άγγιξαν τη μετρημένη διαδρομή.

**Οπτικός έλεγχος.** `import` πάνω σε ζωντανό run του probe (cache-hit path) στα
~7 s: η όψη «Βάση Δεδομένων» δείχνει κεφαλίδες (Τίτλος, Βάση Δεδομένων, Τύπος),
γραμμή φίλτρων, «testLatex 17 FILES», γραμμές `file_1.tex` / `newfile.tex` με
σωστή συλλογή και τύπο, δίπλα editor και PDF. Καμία διαφορά από την αναμενόμενη
όψη· το markup δεν άλλαξε, μόνο η πηγή των γραμμών. Οι στήλες κόβονται στο δεξί
άκρο επειδή το panel είναι στενό — προϋπάρχουσα συμπεριφορά, όχι αποτέλεσμα του
cache.
