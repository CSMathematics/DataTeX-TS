#!/usr/bin/env node
/**
 * `pnpm run smoke:ai` — desktop E2E smoke test for the AI tool layer.
 *
 * Builds a probe-enabled frontend into dist-smoke and an incremental Tauri
 * binary into src-tauri/target/perf (never touching dist/ or the user's
 * release binary), copies app data into a throwaway XDG_DATA_HOME, launches
 * the real WebKitGTK desktop app, and lets src/perf/aiDesktopSmokeProbe.ts
 * drive:
 *   app ready → workspace layout controls → wizard prefill →
 *   real backend mock chat roundtrip → inline approval card approve/reject writes.
 *
 * Usage:
 *   pnpm run smoke:ai
 *   pnpm run smoke:ai -- --skip-build
 *   pnpm run smoke:ai -- --timeout=90000
 *   pnpm run smoke:ai -- --binary=src-tauri/target/perf/release/DataTeX
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.DATATEX_SMOKE_PORT ?? 17832);
const FRONTEND_DIR = path.join(ROOT, "dist-smoke");
const TARGET_DIR = path.join(ROOT, "src-tauri", "target", "perf");
const DEFAULT_BINARY = path.join(TARGET_DIR, "release", "DataTeX");
const LOG_DIR = path.join(ROOT, ".perf", "logs");
const RESULT_DIR = path.join(ROOT, ".perf", "results");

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
    get: (target, key) =>
      key in target ? target[key] : parsed.flags.has(key) ? true : undefined,
  });
}

const args = parseArgs(process.argv.slice(2));
const timeoutMs = Number(args.timeout ?? 120000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function runStep(label, command, commandArgs, env) {
  console.log(`\n▸ ${label}`);
  console.log(`  ${command} ${commandArgs.join(" ")}`);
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
  runStep(
    "Build smoke frontend (dist-smoke)",
    process.execPath,
    [
      "--max-old-space-size=4096",
      path.join(ROOT, "node_modules", "vite", "bin", "vite.js"),
      "build",
      "--outDir",
      "dist-smoke",
      "--emptyOutDir",
      "--logLevel",
      "warn",
    ],
    { VITE_AI_SMOKE_PROBE: "1" },
  );
  runStep(
    "Build Tauri binary with smoke frontend (src-tauri/target/perf)",
    path.join(ROOT, "node_modules", ".bin", "tauri"),
    [
      "build",
      "--no-bundle",
      "--config",
      JSON.stringify({
        build: {
          beforeBuildCommand: "true",
          frontendDist: "../dist-smoke",
        },
      }),
    ],
    { CARGO_TARGET_DIR: TARGET_DIR },
  );
}

function prepareDataParent() {
  const source = path.join(os.homedir(), ".local", "share", "datatex");
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "datatex-ai-smoke-data-"));
  if (fs.existsSync(source)) {
    fs.cpSync(source, path.join(parent, "datatex"), { recursive: true });
  } else {
    fs.mkdirSync(path.join(parent, "datatex"), { recursive: true });
  }
  return { parent, temporary: true };
}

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

function startServer(getConfig) {
  const state = { waiter: null, pending: null };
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
      response.end(JSON.stringify(getConfig()));
      return;
    }
    if (request.method === "POST" && request.url === "/probe") {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        let payload;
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

function waitForPayload(state, waitMs) {
  if (state.pending) {
    const payload = state.pending;
    state.pending = null;
    return Promise.resolve(payload);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      state.waiter = null;
      resolve(null);
    }, waitMs);
    state.waiter = (payload) => {
      clearTimeout(timer);
      resolve(payload);
    };
  });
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

async function main() {
  if (!args["skip-build"]) build();
  const binary = args.binary ? path.resolve(ROOT, String(args.binary)) : DEFAULT_BINARY;
  if (!fs.existsSync(binary)) {
    throw new Error(`missing smoke binary at ${binary}; run without --skip-build`);
  }
  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.mkdirSync(RESULT_DIR, { recursive: true });

  const { parent: dataParent, temporary } = prepareDataParent();
  const smokeRoot = fs.mkdtempSync(path.join(os.homedir(), "datatex-smoke-project-"));
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "datatex-ai-smoke-cache-"));
  const pdfium = pdfiumLibraryPath();
  const logPath = path.join(LOG_DIR, "ai-smoke.log");
  const logStream = fs.createWriteStream(logPath);

  const { server, state } = await startServer(() => ({
    smokeRoot,
    timeoutMs: Number(args.timeout ?? 60000),
  }));

  let payload = null;
  let spawnError = null;
  try {
    console.log(`\n▸ Launch desktop smoke (binary ${path.relative(ROOT, binary)})`);
    const child = spawn(binary, [], {
      cwd: ROOT,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        XDG_DATA_HOME: dataParent,
        XDG_CACHE_HOME: cacheDir,
        ...(pdfium ? { DATATEX_PDFIUM_LIBRARY_PATH: pdfium } : {}),
        ...(args.wayland ? {} : { GDK_BACKEND: "x11" }),
      },
    });
    child.stdout.pipe(logStream);
    child.stderr.pipe(logStream);
    child.once("error", (error) => {
      spawnError = error;
    });
    payload = await waitForPayload(state, timeoutMs + 20000);
    await killTree(child);
    await new Promise((resolve) => logStream.end(resolve));
  } finally {
    server.close();
    fs.rmSync(cacheDir, { recursive: true, force: true });
    fs.rmSync(smokeRoot, { recursive: true, force: true });
    if (temporary) fs.rmSync(dataParent, { recursive: true, force: true });
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const resultPath = path.join(RESULT_DIR, `ai-smoke-${stamp}.json`);
  const report = {
    createdAt: new Date().toISOString(),
    binary: path.relative(ROOT, binary),
    log: path.relative(ROOT, logPath),
    spawnError: spawnError ? String(spawnError) : null,
    payload,
  };
  fs.writeFileSync(resultPath, JSON.stringify(report, null, 2));
  console.log(`\nΑποτελέσματα: ${path.relative(ROOT, resultPath)}`);
  console.log(`Log: ${path.relative(ROOT, logPath)}`);

  if (!payload) {
    console.error("\n✗ smoke probe produced no payload (see log)");
    process.exitCode = 1;
    return;
  }
  for (const entry of payload.steps ?? []) {
    console.log(
      `  ${entry.ok ? "✓" : "✗"} ${entry.name} (${entry.ms} ms)${entry.detail ? ` — ${entry.detail}` : ""}`,
    );
  }
  if (!payload.ok) {
    console.error(`\n✗ smoke failed: ${payload.error ?? "unknown error"}`);
    process.exitCode = 1;
    return;
  }
  console.log("\n✓ AI desktop E2E smoke passed");
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
