#!/usr/bin/env node
/**
 * `pnpm run perf:tauri` — real-app performance harness for the open path:
 * app start → database panel → collection → file → editor + PDF.
 *
 * It builds a probe-enabled frontend into dist-perf and a dedicated release
 * binary into src-tauri/target/perf, so the user's own `dist/` and
 * `src-tauri/target/release/DataTeX` are never overwritten. The app runs
 * against a throwaway copy of the app data directory and reports its marks to
 * a loopback HTTP endpoint owned by this script; nothing is written by the
 * webview.
 *
 * Usage:
 *   pnpm run perf:tauri                       # build once, 4 runs
 *   pnpm run perf:tauri -- --runs=6
 *   pnpm run perf:tauri -- --skip-build      # reuse last build
 *   pnpm run perf:tauri -- --cold-cache      # fresh XDG_CACHE_HOME per run
 *   pnpm run perf:tauri -- --require-pdf     # fail on missing target image
 *   pnpm run perf:tauri -- --pdf-resize      # drag the fit-width PDF splitter
 *   pnpm run perf:tauri -- --pdf-recompile   # compile a disposable six-page fixture
 *   pnpm run perf:tauri -- --pdf-scroll      # scroll the same fixture forward and back
 *   pnpm run perf:tauri -- --pdf-search      # two queries in a 100-page fixture
 *   pnpm run perf:tauri -- --wayland
 *   pnpm run perf:tauri -- --collection=testLatex --file=file_1.tex
 *   pnpm run perf:tauri -- --pause=700
 *   pnpm run perf:tauri -- --second-open          # also open a 2nd .tex file
 *   pnpm run perf:tauri -- --second-open --second-file=file_2.tex
 *   pnpm run perf:tauri -- --alternate-anim       # alternate runs with the
 *                                                 # sidebar width transition off
 *   pnpm run perf:tauri -- --second-panel         # switch section and come
 *                                                 # back, to time the return
 *   pnpm run perf:tauri -- --third-panel          # close the sidebar and
 *                                                 # reopen it on the panel
 *   pnpm run perf:tauri -- --alternate-dmabuf   # alternate runs with
 *                                                 # WEBKIT_DISABLE_DMABUF_RENDERER=1
 *   pnpm run perf:tauri -- --alternate-compositing  # alternate runs with
 *                                                 # WEBKIT_DISABLE_COMPOSITING_MODE=1
 *   pnpm run perf:tauri -- --data=/path/to/parent-of-datatex
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.DATATEX_PERF_PORT ?? 17831);
const FRONTEND_DIR = path.join(ROOT, "dist-perf");
const TARGET_DIR = path.join(ROOT, "src-tauri", "target", "perf");
const DEFAULT_BINARY = path.join(TARGET_DIR, "release", "DataTeX");
const WORK_DIR = path.join(ROOT, ".perf");
const RESULT_DIR = path.join(WORK_DIR, "results");
const LOG_DIR = path.join(WORK_DIR, "logs");
const WARM_CACHE_DIR = path.join(WORK_DIR, "cache");

/**
 * The perf binary lives outside the bundled app, so the resource overlay that
 * ships `pdfium/lib/libpdfium.so` next to the real binary is missing. Point the
 * loader at an existing copy instead of silently measuring an error state.
 */
function pdfiumLibraryPath() {
  if (process.env.DATATEX_PDFIUM_LIBRARY_PATH) {
    return process.env.DATATEX_PDFIUM_LIBRARY_PATH;
  }
  const candidates = [
    path.join(ROOT, "src-tauri", "target", "release", "pdfium", "lib", "libpdfium.so"),
    path.join(ROOT, "src-tauri", "target", "debug", "pdfium", "lib", "libpdfium.so"),
    path.join(ROOT, "src-tauri", "resources", "pdfium", "linux-x86_64", "lib", "libpdfium.so"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

const args = parseArgs(process.argv.slice(2));
const runs = Number(args.runs ?? 4);
const pauseMs = Number(args.pause ?? 3500);
const collection = args.collection ?? "testLatex";
const file = args.file ?? "file_1.tex";
const usePdfFixture = Boolean(args["pdf-recompile"] || args["pdf-scroll"] || args["pdf-search"]);
// open2 answers "what does the second file cost?" — the ceiling a persistent
// editor host can save, since `monaco.editor.create` only runs on first mount.
const secondOpen = Boolean(args["second-open"]);
// --second-panel: switch to Structure and back, to measure the panel's return.
const secondPanel = Boolean(args["second-panel"]);
// --third-panel: close the sidebar and reopen it on the database panel.
const thirdPanel = Boolean(args["third-panel"]);
const panelTransitions = Boolean(args["panel-transitions"]);
const panelResizeDrag = Boolean(args["panel-resize-drag"]);
const secondFile = args["second-file"] ?? null;
// One build can answer "is the panel's 300 ms width transition what delays the
// panel?" by alternating runs with the transition disabled (probe-side CSS).
const alternateAnim = Boolean(args["alternate-anim"]);
// --alternate-dmabuf: odd runs set WEBKIT_DISABLE_DMABUF_RENDERER=1, so one
// session gives a paired answer on the renderer without a second build.
const alternateDmabuf = Boolean(args["alternate-dmabuf"]);
// --dmabuf-start=off flips the parity, so a second session can repeat the same
// pairs in the opposite order and rule out a systematic order bias.
const dmabufStartOff = args["dmabuf-start"] === "off";
// --alternate-compositing: odd runs set WEBKIT_DISABLE_COMPOSITING_MODE=1, the
// last startup knob of plan section 5. Same pairing trick as --alternate-dmabuf.
const alternateCompositing = Boolean(args["alternate-compositing"]);
const compositingStartOff = args["compositing-start"] === "off";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseArgs(argv) {
  const parsed = { flags: new Set(), values: {} };
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue;
    const [key, value] = arg.slice(2).split("=");
    if (value === undefined) parsed.flags.add(key);
    else parsed.values[key] = value;
  }
  return new Proxy(parsed.values, {
    has: (target, key) => key in target || parsed.flags.has(key),
    get: (target, key) => (key in target ? target[key] : parsed.flags.has(key) ? true : undefined),
  });
}

function log(message) {
  process.stdout.write(`${message}\n`);
}

function runStep(label, command, commandArgs, env) {
  log(`\n▸ ${label}`);
  log(`  ${command} ${commandArgs.join(" ")}`);
  const result = spawnSync(command, commandArgs, {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}`);
  }
}

function build() {
  fs.mkdirSync(WORK_DIR, { recursive: true });
  runStep(
    "Build probe frontend (dist-perf)",
    process.execPath,
    [
      "--max-old-space-size=4096",
      path.join(ROOT, "node_modules", "vite", "bin", "vite.js"),
      "build", "--outDir", "dist-perf", "--emptyOutDir",
    ],
    { VITE_PERF_PROBE: "1" },
  );
  runStep(
    "Build ranked binary (src-tauri/target/perf)",
    path.join(ROOT, "node_modules", ".bin", "tauri"),
    [
      "build",
      "--no-bundle",
      "--config",
      JSON.stringify({
        build: {
          beforeBuildCommand: "true",
          frontendDist: "../dist-perf",
        },
      }),
    ],
    { CARGO_TARGET_DIR: TARGET_DIR },
  );
}

function prepareDataParent() {
  if (usePdfFixture && args.data) {
    throw new Error("The generated PDF fixture requires a temporary database copy");
  }
  const explicit = args.data;
  if (explicit) {
    const dataDir = path.join(explicit, "datatex");
    if (!fs.existsSync(dataDir)) {
      throw new Error(`--data must contain a datatex/ directory: ${dataDir}`);
    }
    return { parent: explicit, temporary: false };
  }

  const source = path.join(os.homedir(), ".local", "share", "datatex");
  if (!fs.existsSync(source)) {
    throw new Error(
      `no app data at ${source}; pass --data=<parent containing datatex/>`,
    );
  }
  // The Tauri filesystem scope permits non-hidden paths under HOME.
  const parent = fs.mkdtempSync(path.join(usePdfFixture ? os.homedir() : os.tmpdir(), "datatex-perf-data-"));
  fs.cpSync(source, path.join(parent, "datatex"), { recursive: true });
  return { parent, temporary: true };
}

// Never compile an existing source: point one row in the disposable database
// at a generated, self-contained TeX document in the same throwaway directory.
async function preparePdfFixture(parent) {
  if (args["pdf-search"] && (args["pdf-scroll"] || args["pdf-recompile"])) {
    throw new Error("--pdf-search requires its own 100-page fixture");
  }
  const { DatabaseSync } = await import("node:sqlite");
  const source = path.join(parent, "refresh-fixture.tex");
  const pages = args["pdf-search"]
    ? Array.from({ length: 100 }, (_, index) => [
        `Page ${index + 1}. ${index % 10 === 0 ? "quartz quartz" : "granite"}`,
        ...Array(12).fill("\\par A short paragraph with text, numbers 12345 and a formula $x^2+y^2=z^2$."),
      ].join("\n"))
    : Array.from({ length: 6 }, (_, index) => `Page ${index + 1}: $x^2 + y^2 = z^2$`);
  fs.writeFileSync(source, [
    "\\documentclass{article}", "\\begin{document}",
    pages.join("\n\\newpage\n"), "\\end{document}",
  ].join("\n"));
  runStep("Prepare PDF fixture", "pdflatex", [
    "-no-shell-escape", "-interaction=batchmode", `-output-directory=${parent}`, source,
  ]);
  const db = new DatabaseSync(path.join(parent, "datatex", "project.db"));
  try {
    const row = db.prepare("SELECT id, path FROM resources WHERE collection = ? AND type = 'file'")
      .all(collection).find((row) => path.basename(row.path) === file);
    if (!row) throw new Error(`Missing fixture row ${collection}/${file}`);
    db.prepare("UPDATE resources SET path = ?, metadata = NULL WHERE id = ?").run(source, row.id);
  } finally {
    db.close();
  }
  return source;
}

function startServer() {
  const state = { config: {}, waiter: null, pending: null };
  const server = http.createServer((request, response) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Cache-Control": "no-store",
    };
    if (request.method === "OPTIONS") {
      response.writeHead(204, headers);
      response.end();
      return;
    }
    if (request.method === "GET" && request.url === "/config") {
      response.writeHead(200, { ...headers, "Content-Type": "application/json" });
      response.end(JSON.stringify(state.config));
      return;
    }
    if (request.method === "POST" && request.url === "/probe") {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        let payload = null;
        try {
          payload = JSON.parse(body);
        } catch {
          payload = { ok: false, error: "invalid-probe-payload" };
        }
        if (state.waiter) {
          const resolve = state.waiter;
          state.waiter = null;
          resolve(payload);
        } else {
          state.pending = payload;
        }
        response.writeHead(204, headers);
        response.end();
      });
      return;
    }
    response.writeHead(404, headers);
    response.end("not found");
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", () => resolve({ server, state }));
  });
}

function waitForPayload(state, timeoutMs) {
  if (state.pending) {
    const payload = state.pending;
    state.pending = null;
    return Promise.resolve(payload);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      state.waiter = null;
      resolve(null);
    }, timeoutMs);
    state.waiter = (payload) => {
      clearTimeout(timer);
      resolve(payload);
    };
  });
}

const getconf = (key) =>
  Number(spawnSync("getconf", [key], { encoding: "utf8" }).stdout);
const ticksPerSecond = getconf("CLK_TCK");
const pageBytes = getconf("PAGESIZE");

// Snapshot of the live app + WebKit children, not PDF-only or peak usage.
function processTreeUsage(rootPid) {
  if (!rootPid || !fs.existsSync("/proc")) return {};
  const parentOf = new Map();
  const usage = new Map();
  for (const entry of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    try {
      const stat = fs.readFileSync(`/proc/${entry}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      parentOf.set(pid, Number(fields[1]));
      // fields starts at field 3 (state); utime, stime and rss are 14,15,24.
      usage.set(pid, {
        ticks: Number(fields[11]) + Number(fields[12]),
        pages: Number(fields[21]),
      });
    } catch {
      // process exited while reading
    }
  }
  if (!usage.has(rootPid)) return {};
  let pages = 0;
  let ticks = 0;
  const queue = [rootPid];
  const seen = new Set();
  while (queue.length > 0) {
    const pid = queue.pop();
    if (seen.has(pid)) continue;
    seen.add(pid);
    pages += usage.get(pid)?.pages ?? 0;
    ticks += usage.get(pid)?.ticks ?? 0;
    for (const [candidate, parent] of parentOf) {
      if (parent === pid) queue.push(candidate);
    }
  }
  return {
    rssKb: pageBytes ? Math.round((pages * pageBytes) / 1024) : null,
    cpuMs: ticksPerSecond ? Math.round((ticks * 1000) / ticksPerSecond) : null,
  };
}

function pdfCacheBytes(cacheDir) {
  const root = path.join(cacheDir, "datatex", "pdfium-render-cache");
  if (!fs.existsSync(root)) return 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) bytes += fs.statSync(path.join(entry.parentPath, entry.name)).size;
  }
  return bytes;
}

function pdfSummary(payload) {
  const events = payload.pdfEvents ?? [];
  const starts = events.filter((event) => event.name === "pdf:render-start");
  const ends = events.filter((event) => event.name === "pdf:render-end");
  const errors = events.filter((event) => event.name === "pdf:render-error");
  const target = events.find((event) => event.name === "pdf:target-loaded");
  const firstImage = events.find((event) => event.name === "pdf:image-loaded");
  const byPage = {};
  for (const { data } of starts) {
    const key = `${data.docId}:${data.pageNumber}`;
    (byPage[key] ??= []).push(data.scale);
  }
  return {
    requests: starts.length,
    rasters: ends.filter(({ data }) => data.cacheHit === false).length,
    cacheHits: ends.filter(({ data }) => data.cacheHit === true).length,
    errors: errors.length,
    pending: starts.length - ends.length - errors.length,
    byPage,
    target: target?.data,
    firstToTargetMs: target && firstImage ? target.at - firstImage.at : null,
  };
}

function killTree(child) {
  return new Promise((resolve) => {
    if (!child.pid) {
      resolve();
      return;
    }
    const signalGroup = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {
        try {
          child.kill(signal);
        } catch {
          // already gone
        }
      }
    };
    signalGroup("SIGTERM");
    const force = setTimeout(() => signalGroup("SIGKILL"), 1500);
    const done = setTimeout(resolve, 4000);
    child.once("exit", () => {
      clearTimeout(force);
      clearTimeout(done);
      resolve();
    });
  });
}

/**
 * Startup marks printed by the Rust side (`src-tauri/src/perf_native.rs`, gated
 * by `DATATEX_PERF_NATIVE=1`). Each line carries wall-clock `epoch` ms, so the
 * marks join the spawn time this script recorded and the webview's
 * `performance.timeOrigin` in one timeline. `at` is put on the webview clock
 * (negative before navigation), which is what the stage `from`/`to` math uses.
 */
function nativeMarksFromLog(logPath) {
  let text;
  try {
    text = fs.readFileSync(logPath, "utf8");
  } catch {
    return [];
  }
  const marks = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line.startsWith("[perf-native] ")) continue;
    try {
      const entry = JSON.parse(line.slice("[perf-native] ".length));
      if (typeof entry?.name === "string" && Number.isFinite(entry.epoch)) {
        marks.push(entry);
      }
    } catch {
      // A truncated line from a killed process: skip it.
    }
  }
  return marks;
}

function attachNativeMarks(payload, logPath) {
  const native = nativeMarksFromLog(logPath);
  if (native.length === 0 || !payload) return 0;
  const origin = payload.timeOriginEpoch;
  const seen = new Set((payload.marks ?? []).map((mark) => mark.name));
  payload.marks = payload.marks ?? [];
  for (const entry of native) {
    if (seen.has(entry.name)) continue;
    seen.add(entry.name);
    payload.marks.push({
      name: entry.name,
      at: entry.epoch - origin,
      data: { epoch: entry.epoch, ms: entry.ms, native: true },
    });
  }
  return native.length;
}

/** Epoch of a native mark, for stages measured from the process spawn. */
function nativeEpoch(payload, name) {
  const entry = markMap(payload).get(name);
  return entry?.data?.native ? entry.data.epoch : null;
}

function markMap(payload) {
  const map = new Map();
  for (const mark of payload?.marks ?? []) {
    if (!map.has(mark.name)) map.set(mark.name, mark);
  }
  return map;
}

const STAGES = [
  {
    label: "spawn → process init (exec)",
    compute: (payload, spawnEpoch) => {
      const epoch = nativeEpoch(payload, "native:process-init");
      return epoch === null ? null : epoch - spawnEpoch;
    },
  },
  {
    label: "spawn → run() enter",
    compute: (payload, spawnEpoch) => {
      const epoch = nativeEpoch(payload, "native:run-enter");
      return epoch === null ? null : epoch - spawnEpoch;
    },
  },
  {
    label: "spawn → setup start",
    compute: (payload, spawnEpoch) => {
      const epoch = nativeEpoch(payload, "native:setup-start");
      return epoch === null ? null : epoch - spawnEpoch;
    },
  },
  {
    label: "setup (sync)",
    from: "native:setup-start",
    to: "native:setup-end",
  },
  {
    label: "vectors::load_store",
    from: "native:load-store-start",
    to: "native:load-store-end",
  },
  {
    label: "spawn → event loop ready",
    compute: (payload, spawnEpoch) => {
      const epoch = nativeEpoch(payload, "native:event-loop-ready");
      return epoch === null ? null : epoch - spawnEpoch;
    },
  },
  {
    label: "spawn → page load started",
    compute: (payload, spawnEpoch) => {
      const epoch = nativeEpoch(payload, "native:page-load-started");
      return epoch === null ? null : epoch - spawnEpoch;
    },
  },
  {
    label: "spawn → shell painted",
    from: "native:page-load-started",
    to: "app:shell-painted",
  },
  {
    label: "spawn → first paint (from page load)",
    compute: (payload, spawnEpoch) => {
      const epoch = nativeEpoch(payload, "native:page-load-started");
      const mark = markMap(payload).get("app:first-contentful-paint");
      if (epoch === null || !mark) return null;
      return epoch - spawnEpoch + (mark.data?.startTime ?? 0);
    },
  },
  {
    label: "spawn → navigation (native init)",
    compute: (payload, spawnEpoch) => payload.timeOriginEpoch - spawnEpoch,
  },
  {
    label: "FCP (from navigation)",
    compute: (payload) => {
      const mark = markMap(payload).get("app:first-contentful-paint");
      return mark ? mark.data?.startTime ?? null : null;
    },
  },
  {
    label: "spawn → first paint",
    compute: (payload, spawnEpoch) => {
      const mark = markMap(payload).get("app:first-contentful-paint");
      if (!mark) return null;
      return payload.timeOriginEpoch - spawnEpoch + (mark.data?.startTime ?? 0);
    },
  },
  {
    label: "click βάσης → panel ready",
    from: "db:nav-click",
    to: "db:panel-ready",
  },
  {
    label: "click βάσης → rows painted",
    from: "db:nav-click",
    to: "db:rows-painted",
  },
  {
    label: "collection click → rows painted",
    from: "db:collection-click",
    to: "db:rows-painted",
  },
  {
    label: "2ο click βάσης → panel ready",
    from: "db2:nav-click",
    to: "db2:panel-ready",
  },
  {
    label: "2ο click βάσης → rows painted",
    from: "db2:nav-click",
    to: "db2:rows-painted",
  },
  {
    label: "άνοιγμα sidebar → panel ready",
    from: "db3:nav-click",
    to: "db3:panel-ready",
  },
  {
    label: "άνοιγμα sidebar → rows painted",
    from: "db3:nav-click",
    to: "db3:rows-painted",
  },
  {
    label: "row click → content read",
    from: "db:row-click",
    to: "open:read:end",
  },
  {
    label: "read file (ipc)",
    from: "open:read:start",
    to: "open:read:end",
  },
  {
    label: "row click → tab committed",
    from: "db:row-click",
    to: "open:tab:set",
  },
  {
    label: "tab committed → editor attached",
    from: "open:tab:set",
    to: "editor:open:selected",
  },
  {
    label: "row click → editor open selected",
    from: "db:row-click",
    to: "editor:open:selected",
  },
  {
    label: "row click → monaco module ready",
    from: "db:row-click",
    to: "editor:module-ready",
  },
  {
    label: "row click → editor configure end",
    from: "db:row-click",
    to: "editor:configure:end",
  },
  {
    label: "row click → editor create start",
    from: "db:row-click",
    to: "editor:create:start",
  },
  {
    label: "row click → model created",
    from: "db:row-click",
    to: "editor:model-created",
  },
  {
    label: "row click → onMount",
    from: "db:row-click",
    to: "editor:create:end",
  },
  {
    label: "row click → first layout",
    from: "db:row-click",
    to: "editor:first-layout",
  },
  {
    label: "row click → first line painted",
    from: "db:row-click",
    to: "editor:first-line-painted",
  },
  {
    label: "row click → first line (dom)",
    from: "db:row-click",
    to: "editor:first-line-dom",
  },
  {
    label: "open2: row click → file selected",
    from: "open2:row-click",
    to: "open2:file-selected",
  },
  {
    label: "open2: row click → first line",
    from: "open2:row-click",
    to: "open2:first-line",
  },
  {
    label: "open2: file selected → first line",
    from: "open2:file-selected",
    to: "open2:first-line",
  },
  {
    label: "inspector click → panel mounted",
    from: "pdf:panel-click",
    to: "pdf:inspector-mounted",
  },
  {
    label: "row click → pdf url ready",
    from: "db:row-click",
    to: "pdf:url-ready",
  },
  {
    label: "row click → pdf viewer mounted",
    from: "db:row-click",
    to: "pdf:viewer-mount",
  },
  {
    label: "row click → PDF image",
    from: "db:row-click",
    to: "pdf:image",
  },
  {
    label: "database click → PDF image",
    from: "db:nav-click",
    to: "pdf:image",
  },
  {
    label: "pdf prewarm (idle)",
    from: "pdf:prewarm:start",
    to: "pdf:prewarm:ready",
  },
  {
    label: "pdf viewer mount → status ready",
    from: "pdf:viewer-mount",
    to: "pdf:status-ready",
  },
  {
    label: "status ready → open invoke",
    from: "pdf:status-ready",
    to: "pdf:open-invoke",
  },
  {
    label: "open invoke → document opened",
    from: "pdf:open-invoke",
    to: "pdf:document-opened",
  },
  {
    label: "document opened → PDF image",
    from: "pdf:document-opened",
    to: "pdf:image",
  },
  {
    label: "row click → PDF target loaded",
    from: "db:row-click",
    to: "pdf:target-loaded",
  },
  {
    label: "document opened → PDF target loaded",
    from: "pdf:document-opened",
    to: "pdf:target-loaded",
  },
  {
    label: "PDF target response → image load",
    compute: (payload) => markMap(payload).get("pdf:target-loaded")?.data?.imageLoadMs,
  },
  {
    label: "PDF first loaded → target loaded",
    compute: (payload) => pdfSummary(payload).firstToTargetMs,
  },
  ...["pageLoadTimeMs", "rasterTimeMs", "encodeTimeMs", "renderTimeMs"].map((key) => ({
    label: `PDF total ${key} (all requests)`,
    compute: (payload) => {
      const results = payload.pdfEvents?.filter((event) => event.name === "pdf:render-end");
      return results?.length
        ? results.reduce((sum, event) => sum + event.data[key], 0)
        : null;
    },
  })),
  {
    label: "pdf url → PDF image",
    from: "pdf:url-ready",
    to: "pdf:image",
  },
  {
    label: "pdf viewer mount → PDF image",
    from: "pdf:viewer-mount",
    to: "pdf:image",
  },
  {
    label: "PDF panel click → PDF image",
    from: "pdf:panel-click",
    to: "pdf:image",
  },
  {
    label: "monaco import (chunk eval)",
    from: "monaco:import:start",
    to: "monaco:import:end",
  },
  {
    label: "configureLatexMonaco",
    from: "editor:configure:start",
    to: "editor:configure:end",
  },
  {
    label: "create start → model created",
    from: "editor:create:start",
    to: "editor:model-created",
  },
  {
    label: "create start → native create start",
    from: "editor:create:start",
    to: "editor:native-create:start",
  },
  {
    label: "native monaco.editor.create",
    from: "editor:native-create:start",
    to: "editor:native-create:end",
  },
  {
    label: "native create end → onMount",
    from: "editor:native-create:end",
    to: "editor:create:end",
  },
  {
    label: "create start → onMount",
    from: "editor:create:start",
    to: "editor:create:end",
  },
  {
    label: "onMount → first layout",
    from: "editor:create:end",
    to: "editor:first-layout",
  },
  {
    label: "onMount → first line painted",
    from: "editor:create:end",
    to: "editor:first-line-painted",
  },
];

function computeStage(stage, payload, spawnEpoch) {
  if (stage.compute) return stage.compute(payload, spawnEpoch);
  const marks = markMap(payload);
  const from = marks.get(stage.from);
  const to = marks.get(stage.to);
  if (!from || !to) return null;
  return to.at - from.at;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

/** Linear-interpolated percentile; p75 is the decision metric in plan v2. */
function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function summarize(values) {
  return {
    median: median(values),
    p75: percentile(values, 0.75),
    min: Math.min(...values),
    max: Math.max(...values),
    n: values.length,
  };
}

function stageValues(samples, label) {
  const stage = STAGES.find((entry) => entry.label === label);
  if (!stage) return [];
  return samples
    .map((sample) => computeStage(stage, sample.payload, sample.spawnEpoch))
    .filter((value) => typeof value === "number" && Number.isFinite(value));
}

function formatDelta(open1, open2) {
  if (!open1 || !Number.isFinite(open2)) return "—";
  const pct = ((open2 - open1) / open1) * 100;
  return `${pct > 0 ? "+" : ""}${pct.toFixed(0)}%`;
}

/** open1 vs open2 in the same build — the size of what a warm host can save. */
function printOpenComparison(samples) {
  const open1 = stageValues(samples, "row click → first line (dom)");
  const open2 = stageValues(samples, "open2: row click → first line");
  if (open1.length === 0 || open2.length === 0) return;
  const a = summarize(open1);
  const b = summarize(open2);
  log("\nopen1 vs open2 (ίδιο build, ms)");
  log(
    `  ${"Στάδιο".padEnd(34)}${"open1 med".padStart(10)}${"open2 med".padStart(11)}${"Δ med".padStart(8)}${"open1 p75".padStart(11)}${"open2 p75".padStart(11)}${"Δ p75".padStart(8)}`,
  );
  log("  " + "─".repeat(93));
  log(
    `  ${"row click → first line".padEnd(34)}${formatMs(a.median).padStart(10)}${formatMs(b.median).padStart(11)}${formatDelta(a.median, b.median).padStart(8)}${formatMs(a.p75).padStart(11)}${formatMs(b.p75).padStart(11)}${formatDelta(a.p75, b.p75).padStart(8)}`,
  );
}

function formatMs(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toFixed(value < 10 ? 2 : 0);
}

function printSummary(samples, failures) {
  log("\n══════════════════════════════════════════════════════════════════════");
  log(`  ${samples.filter(({ payload }) => payload.ok).length} επιτυχημένα runs` + (failures ? `, ${failures} αποτυχίες` : ""));
  log("══════════════════════════════════════════════════════════════════════");
  log(
    `${"Στάδιο".padEnd(38)}${"median".padStart(9)}${"p75".padStart(8)}${"min".padStart(8)}${"max".padStart(8)}${"n".padStart(4)}`,
  );
  log("─".repeat(76));
  for (const stage of STAGES) {
    const values = stageValues(samples, stage.label);
    if (values.length === 0) continue;
    const stats = summarize(values);
    log(
      `${stage.label.padEnd(38)}${formatMs(stats.median).padStart(9)}${formatMs(stats.p75).padStart(8)}${formatMs(stats.min).padStart(8)}${formatMs(stats.max).padStart(8)}${String(stats.n).padStart(4)}`,
    );
  }

  printOpenComparison(samples);

  for (const { runLabel, pdf, cpuMs, cacheBytesBefore, cacheBytesAfter } of samples) {
    if (!pdf.requests) continue;
    log(`\n${runLabel} PDF: ${pdf.requests} requests · ${pdf.rasters} rasters · ${pdf.cacheHits} cache hits · ${pdf.errors} errors · ${pdf.pending} pending`);
    for (const [page, scales] of Object.entries(pdf.byPage)) {
      log(`  ${page} · ${scales.map((scale) => `${(scale * 100).toFixed(1)}%`).join(" → ")}`);
    }
    log(`  PDF cache: ${cacheBytesBefore} → ${cacheBytesAfter} bytes · CPU (live process tree): ${cpuMs ?? "—"} ms`);
  }

  const rss = samples
    .map((sample) => sample.rssKb)
    .filter((value) => typeof value === "number" && value > 0)
    .map((value) => value / 1024);
  if (rss.length > 0) {
    const stats = summarize(rss);
    log(
      `\nRSS (proc tree)${String(Math.round(stats.median)).padStart(6)} MB median${String(Math.round(stats.min)).padStart(6)} min${String(Math.round(stats.max)).padStart(6)} max`,
    );
  }

  const first = samples[0]?.payload;
  if (first) {
    const marks = markMap(first);
    const editorMarks = [
      "editor:file-selected",
      "editor:module-ready",
      "monaco:import:start",
      "monaco:import:end",
      "editor:configure:start",
      "editor:configure:end",
      "editor:create:start",
      "editor:model-created",
      "editor:native-create:start",
      "editor:native-create:end",
      "editor:create:end",
      "editor:first-tokenize",
      "editor:first-layout",
      "editor:first-line-painted",
      "pdf:panel-click",
      "pdf:inspector-mounted",
      "pdf:url-ready",
      "pdf:viewer-mount",
      "pdf:prewarm:start",
      "pdf:prewarm:ready",
      "pdf:status-ready",
      "pdf:open-invoke",
      "pdf:document-opened",
      "pdf:image",
      "pdf:image-loaded",
      "pdf:target-loaded",
    ];
    const rowClick = marks.get("db:row-click");
    log("\nΛεπτομέρειες Monaco (run 1, ms από το row click):");
    for (const name of editorMarks) {
      const mark = marks.get(name);
      if (!mark) continue;
      const relative = rowClick ? mark.at - rowClick.at : mark.at;
      log(`  ${name.padEnd(30)}${formatMs(relative).padStart(8)}`);
    }
    const open2Click = marks.get("open2:row-click");
    if (open2Click) {
      log("\nΛεπτομέρειες δεύτερου ανοίγματος (run 1, ms από το open2 row click):");
      log(`  path: ${String(open2Click.data?.path ?? "—")}`);
      for (const name of ["open2:row-click", "open2:file-selected", "open2:first-line"]) {
        const entry = marks.get(name);
        if (!entry) continue;
        log(`  ${name.padEnd(30)}${formatMs(entry.at - open2Click.at).padStart(8)}`);
      }
      if (marks.get("open2:failed")) log("  open2: κανένα δεύτερο αρχείο δεν ζωγραφίστηκε");
      if (marks.get("open2:unavailable")) log("  open2: κανένα δεύτερο .tex row");
    }
    const model = marks.get("editor:model-created");
    if (model?.data) log(`  model: ${JSON.stringify(model.data)}`);
    const workers = marks.get("monaco:worker:request");
    if (workers) log(`  worker: ${JSON.stringify(workers.data)}`);
    const rows = marks.get("db:rows-painted");
    if (rows?.data) log(`  rows: ${JSON.stringify(rows.data)}`);
  }
}

async function main() {
  if (Number(args.help)) {
    log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]);
    return;
  }
  if (!args["skip-build"]) build();
  // `--binary` lets one session alternate between saved builds (baseline and a
  // variant), which is the only fair comparison when the machine's load drifts.
  const binary = args.binary
    ? path.resolve(ROOT, String(args.binary))
    : DEFAULT_BINARY;
  if (!fs.existsSync(binary)) {
    throw new Error(`missing probe binary at ${binary}; run without --skip-build`);
  }

  fs.mkdirSync(RESULT_DIR, { recursive: true });
  fs.mkdirSync(LOG_DIR, { recursive: true });

  const { parent: dataParent, temporary } = prepareDataParent();
  const pdfiumLibrary = pdfiumLibraryPath();
  if (pdfiumLibrary) log(`\nPdfium: ${path.relative(ROOT, pdfiumLibrary)}`);
  else log("\nPdfium: not found (the PDF stage will measure the error state)");
  if (!args["cold-cache"]) fs.mkdirSync(WARM_CACHE_DIR, { recursive: true });

  const { server, state } = await startServer();
  log(`\nProbe endpoint: http://127.0.0.1:${PORT}`);

  const samples = [];
  const failures = [];

  try {
    const fixturePath = usePdfFixture ? await preparePdfFixture(dataParent) : undefined;
    for (let index = 0; index < runs; index += 1) {
      const runLabel = `${args.label ?? "run"}-${index + 1}`;
      state.config = {
        run: index + 1,
        label: runLabel,
        pauseMs,
        collection,
        file: fixturePath ? path.basename(fixturePath) : file,
        recompilePath: args["pdf-recompile"] ? fixturePath : undefined,
        pdfScroll: Boolean(args["pdf-scroll"]),
        pdfSearch: Boolean(args["pdf-search"]),
        requirePdf: Boolean(args["require-pdf"] || args["pdf-resize"] || usePdfFixture),
        pdfResize: Boolean(args["pdf-resize"]),
        secondOpen,
        secondFile,
        secondPanel,
        thirdPanel,
        panelTransitions,
        panelResizeDrag,
        stepTimeoutMs: Number(args.timeout ?? 15000),
        killPanelAnim: alternateAnim
          ? index % 2 === 1
          : Boolean(args["kill-anim"]),
        dmabufDisabled: alternateDmabuf
          ? (index % 2 === 1) !== dmabufStartOff
          : false,
        compositingDisabled: alternateCompositing
          ? (index % 2 === 1) !== compositingStartOff
          : false,
      };
      state.pending = null;

      const cacheDir = args["cold-cache"]
        ? fs.mkdtempSync(path.join(os.tmpdir(), "datatex-perf-cache-"))
        : WARM_CACHE_DIR;
      const logPath = path.join(LOG_DIR, `${runLabel}.log`);
      const logStream = fs.createWriteStream(logPath);

      log(
        `\n▸ run ${index + 1}/${runs} (${runLabel}, cache ${args["cold-cache"] ? "cold" : "warm"}${alternateDmabuf ? ((index % 2 === 1) !== dmabufStartOff ? ", dmabuf off" : ", dmabuf on") : ""}${alternateCompositing ? ((index % 2 === 1) !== compositingStartOff ? ", compositing off" : ", compositing on") : ""})`,
      );
      const cacheBytesBefore = pdfCacheBytes(cacheDir);
      const spawnEpoch = Date.now();
      const child = spawn(binary, [], {
        cwd: ROOT,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          XDG_DATA_HOME: dataParent,
          XDG_CACHE_HOME: cacheDir,
          ...(pdfiumLibrary ? { DATATEX_PDFIUM_LIBRARY_PATH: pdfiumLibrary } : {}),
          // Native startup marks (src-tauri/src/perf_native.rs).
          DATATEX_PERF_NATIVE: "1",
          ...(args.wayland ? {} : { GDK_BACKEND: "x11" }),
          ...(alternateCompositing && (index % 2 === 1) !== compositingStartOff
            ? { WEBKIT_DISABLE_COMPOSITING_MODE: "1" }
            : {}),
          ...(alternateDmabuf
            ? (index % 2 === 1) !== dmabufStartOff
              ? { WEBKIT_DISABLE_DMABUF_RENDERER: "1" }
              : { DATATEX_WEBKIT_DMABUF: "1" }
            : {}),
        },
      });
      child.stdout.pipe(logStream);
      child.stderr.pipe(logStream);

      const payload = await waitForPayload(state, Number(args.timeout ?? 60000) + 15000);
      // Sample while the window is still open: the probe closes it right after
      // posting, so this is the only moment the full process tree exists.
      const usage = processTreeUsage(child.pid);
      await killTree(child);
      await new Promise((resolve) => logStream.end(resolve));
      const cacheBytesAfter = pdfCacheBytes(cacheDir);
      if (args["cold-cache"]) {
        fs.rmSync(cacheDir, { recursive: true, force: true });
      }

      if (!payload) {
        failures.push({ runLabel, error: "no probe payload", logPath });
        log(`  ✗ no payload (log: ${path.relative(ROOT, logPath)})`);
        continue;
      }
      const pdf = pdfSummary(payload);
      if (state.config.requirePdf && payload.ok && (!pdf.target || pdf.errors || pdf.pending)) {
        payload.ok = false;
        payload.error = "Missing PDF target image or incomplete PDF render trace";
      }
      if (args["pdf-resize"] && payload.ok) {
        const resize = payload.marks.find((entry) => entry.name === "pdf:resize-complete");
        if (!resize) {
          payload.ok = false;
          payload.error = "Missing PDF resize probe; rebuild without --skip-build";
        } else {
          log(`  PDF resize: ${JSON.stringify(resize.data)}`);
        }
      }
      if (args["pdf-search"] && payload.ok) {
        const search = payload.marks.find((entry) => entry.name === "pdf:search-complete");
        if (!search) {
          payload.ok = false;
          payload.error = "Missing PDF search probe; rebuild without --skip-build";
        } else {
          log(`  PDF search: ${JSON.stringify(search.data)}`);
        }
      }
      if (args["pdf-scroll"] && payload.ok) {
        const scroll = payload.marks.find((entry) => entry.name === "pdf:scroll-complete");
        if (!scroll) {
          payload.ok = false;
          payload.error = "Missing PDF scroll probe; rebuild without --skip-build";
        } else {
          log(`  PDF scroll: ${JSON.stringify(scroll.data)}`);
        }
      }
      if (args["pdf-recompile"] && payload.ok) {
        const refresh = payload.marks.find((entry) => entry.name === "pdf:refresh-complete");
        if (!refresh) {
          payload.ok = false;
          payload.error = "Missing PDF recompile probe; rebuild without --skip-build";
        } else {
          log(`  PDF refresh: ${JSON.stringify(refresh.data)}`);
        }
      }
      if (args["panel-transitions"] && payload.ok) {
        const transitions = payload.marks.find((entry) => entry.name === "panel:transitions");
        if (!transitions) {
          payload.ok = false;
          payload.error = "Missing panel transition probe; rebuild without --skip-build";
        } else {
          for (const [panel, samples] of Object.entries(transitions.data ?? {})) {
            log(`  panel ${panel}: ${JSON.stringify(samples)}`);
          }
        }
      }
      if (args["panel-resize-drag"] && payload.ok) {
        const drag = payload.marks.find((entry) => entry.name === "panel:drag");
        if (!drag) {
          payload.ok = false;
          payload.error = "Missing panel drag probe; rebuild without --skip-build";
        } else {
          log(`  panel drag: ${JSON.stringify(drag.data)}`);
        }
      }
      if (!payload.ok) {
        failures.push({ runLabel, error: payload.error, logPath });
        log(`  ✗ ${payload.error ?? "probe failed"}`);
      }
      const nativeCount = attachNativeMarks(payload, logPath);
      samples.push({ runLabel, spawnEpoch, payload, ...usage, cacheBytesBefore, cacheBytesAfter, pdf });
      log(`  ${payload.ok ? "✓" : "·"} ${Math.round((payload.timeOriginEpoch - spawnEpoch) * 10) / 10} ms native · ${payload.marks.length} marks (${nativeCount} from Rust)`);
    }
  } finally {
    if (temporary) fs.rmSync(dataParent, { recursive: true, force: true });
    else log(`\nData left in ${path.join(dataParent, "datatex")} (--data)`);
    server.close();
  }

  if (samples.length > 0) printSummary(samples, failures.length);

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const resultPath = path.join(
    RESULT_DIR,
    `${args.label ?? "open-path"}-${stamp}.json`,
  );
  fs.writeFileSync(
    resultPath,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        config: { runs, pauseMs, collection, file, secondOpen, secondFile, secondPanel, thirdPanel, panelTransitions, panelResizeDrag, coldCache: Boolean(args["cold-cache"]), wayland: Boolean(args.wayland), alternateAnim, alternateDmabuf },
        failures,
        runs: samples,
      },
      null,
      2,
    ),
  );
  log(`\nΑποτελέσματα: ${path.relative(ROOT, resultPath)}`);

  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
