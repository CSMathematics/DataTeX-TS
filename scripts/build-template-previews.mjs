#!/usr/bin/env node
/**
 * Builds PDF and page-image previews for every LaTeX document template.
 *
 * Source of truth:  src/templates/latex/<id>/<lang>.tex
 * Output:           public/template-previews/<id>/<lang>/{preview.pdf,thumb.png,page-N.png}
 * Manifest:         src/templates/generated/previewManifest.json (source hash + page count)
 *
 * Usage:
 *   node scripts/build-template-previews.mjs            # build all
 *   node scripts/build-template-previews.mjs --check    # validate only (no TeX needed)
 *   node scripts/build-template-previews.mjs --only exam --lang el
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(root, "src", "templates", "latex");
const outputRoot = path.join(root, "public", "template-previews");
const manifestPath = path.join(
  root,
  "src",
  "templates",
  "generated",
  "previewManifest.json",
);
const fieldsPath = path.join(root, "src", "templates", "catalogFields.json");
const catalogFields = JSON.parse(await readFile(fieldsPath, "utf8"));
const LANGUAGES = ["el", "en"];
const CONCURRENCY = 4;
const COMPILE_TIMEOUT_MS = 180_000;

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const optionValue = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};
const onlyId = optionValue("--only");
const onlyLang = optionValue("--lang");

const computeSourceHash = async (filePath, id, lang) => {
  const raw = await readFile(filePath);
  const fields = catalogFields[id]?.fields ?? [];
  return createHash("sha256")
    .update(raw)
    .update("\n")
    .update(JSON.stringify({ lang, fields }))
    .digest("hex");
};

const formatDefaultValue = (field, lang) => {
  const raw = field.defaultValue?.[lang] ?? "";
  return field.multiline
    ? raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .join(" \\\\ ")
    : raw.trim();
};

const renderTemplateWithDefaults = (rawSource, id, lang) => {
  const fields = catalogFields[id]?.fields ?? [];
  let rendered = rawSource;
  for (const field of fields) {
    const value = formatDefaultValue(field, lang);
    rendered = rendered.split(`<<${field.token}>>`).join(value);
  }
  const leftover = rendered.match(/<<[A-Z_]+>>/g);
  if (leftover) {
    throw new Error(
      `${id}/${lang}: unresolved placeholders ${[...new Set(leftover)].join(", ")}`,
    );
  }
  return rendered;
};

const relative = (filePath) => path.relative(root, filePath);

async function discoverJobs() {
  const entries = await readdir(sourceRoot, { withFileTypes: true });
  const jobs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const id = entry.name;
    if (onlyId && id !== onlyId) continue;
    for (const lang of LANGUAGES) {
      if (onlyLang && lang !== onlyLang) continue;
      const sourcePath = path.join(sourceRoot, id, `${lang}.tex`);
      if (existsSync(sourcePath)) jobs.push({ id, lang, sourcePath });
    }
  }
  return jobs.sort((a, b) => a.id.localeCompare(b.id) || a.lang.localeCompare(b.lang));
}

async function readManifest() {
  try {
    return JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    return {};
  }
}

async function writeManifest(manifest) {
  await mkdir(path.dirname(manifestPath), { recursive: true });
  const sorted = Object.fromEntries(
    Object.keys(manifest)
      .sort()
      .map((id) => [
        id,
        Object.fromEntries(
          LANGUAGES.filter((lang) => manifest[id]?.[lang]).map((lang) => [
            lang,
            manifest[id][lang],
          ]),
        ),
      ]),
  );
  await writeFile(manifestPath, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
}

async function checkPreviews() {
  const manifest = await readManifest();
  const jobs = await discoverJobs();
  const errors = [];

  for (const { id, lang, sourcePath } of jobs) {
    const entry = manifest[id]?.[lang];
    const sourceHash = await computeSourceHash(sourcePath, id, lang);
    if (!entry) {
      errors.push(`${id}/${lang}: missing manifest entry`);
      continue;
    }
    if (entry.sourceHash !== sourceHash) {
      errors.push(`${id}/${lang}: preview is stale (source changed)`);
    }
    const dir = path.join(outputRoot, id, lang);
    const required = ["preview.pdf", "thumb.png", "page-1.png"];
    for (const file of required) {
      if (!existsSync(path.join(dir, file))) {
        errors.push(`${id}/${lang}: missing ${relative(path.join(dir, file))}`);
      }
    }
    for (let page = 2; page <= (entry.pageCount ?? 0); page += 1) {
      if (!existsSync(path.join(dir, `page-${page}.png`))) {
        errors.push(`${id}/${lang}: missing page-${page}.png`);
      }
    }
  }

  if (errors.length > 0) {
    console.error("Template preview validation failed:");
    for (const error of errors) console.error(`  - ${error}`);
    return false;
  }
  console.log(`Template previews are up to date (${jobs.length} templates checked).`);
  return true;
}

async function compileOne({ id, lang, sourcePath }) {
  const workDir = await mkdtemp(path.join(tmpdir(), `datatex-template-${id}-${lang}-`));
  const sourceHash = await computeSourceHash(sourcePath, id, lang);
  const outDir = path.join(outputRoot, id, lang);

  try {
    const workSource = path.join(workDir, "document.tex");
    const rawSource = await readFile(sourcePath, "utf8");
    await writeFile(
      workSource,
      renderTemplateWithDefaults(rawSource, id, lang),
      "utf8",
    );
    try {
      await execFileAsync(
        "latexmk",
        [
          "-pdf",
          "-interaction=nonstopmode",
          "-halt-on-error",
          "-file-line-error",
          "document.tex",
        ],
        { cwd: workDir, timeout: COMPILE_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
      );
    } catch (error) {
      let logTail = "";
      try {
        const log = await readFile(path.join(workDir, "document.log"), "utf8");
        logTail = log.split("\n").slice(-25).join("\n");
      } catch {
        logTail = String(error?.stderr ?? error?.message ?? error);
      }
      throw new Error(`${id}/${lang} failed to compile:\n${logTail}`);
    }

    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });
    const pdfPath = path.join(workDir, "document.pdf");
    await copyFile(pdfPath, path.join(outDir, "preview.pdf"));

    await execFileAsync(
      "pdftoppm",
      ["-png", "-scale-to", "1200", pdfPath, path.join(outDir, "page")],
      { timeout: 60_000 },
    );
    await execFileAsync(
      "pdftoppm",
      ["-png", "-f", "1", "-l", "1", "-singlefile", "-scale-to", "480", pdfPath, path.join(outDir, "thumb")],
      { timeout: 60_000 },
    );

    // pdftoppm zero-pads page numbers when the PDF has 10+ pages
    // (page-01.png); normalize so the catalog URL is always page-1.png.
    for (const file of await readdir(outDir)) {
      const match = /^page-0*(\d+)\.png$/.exec(file);
      if (!match) continue;
      const normalized = `page-${Number(match[1])}.png`;
      if (file !== normalized) {
        await rename(path.join(outDir, file), path.join(outDir, normalized));
      }
    }

    const pageFiles = (await readdir(outDir)).filter((file) =>
      /^page-\d+\.png$/.test(file),
    );
    return {
      id,
      lang,
      entry: { pageCount: pageFiles.length, sourceHash },
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

async function buildPreviews() {
  const jobs = await discoverJobs();
  if (jobs.length === 0) {
    console.error("No template sources found.");
    process.exit(1);
  }
  const manifest = await readManifest();
  const failures = [];
  let nextJob = 0;
  let completed = 0;

  const worker = async () => {
    while (nextJob < jobs.length) {
      const job = jobs[nextJob];
      nextJob += 1;
      try {
        const result = await compileOne(job);
        manifest[result.id] ??= {};
        manifest[result.id][result.lang] = result.entry;
        completed += 1;
        console.log(
          `[${completed}/${jobs.length}] ${result.id}/${result.lang} (${result.entry.pageCount} page${result.entry.pageCount === 1 ? "" : "s"})`,
        );
      } catch (error) {
        failures.push({ job, error });
        console.error(`FAILED ${job.id}/${job.lang}`);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, () => worker()),
  );

  if (failures.length > 0) {
    for (const { job, error } of failures) {
      console.error(`\n${job.id}/${job.lang}:\n${error.message}`);
    }
    process.exit(1);
  }

  await writeManifest(manifest);
  console.log(`\nWrote ${relative(manifestPath)} and previews for ${jobs.length} template variants.`);
}

if (checkOnly) {
  const ok = await checkPreviews();
  if (!ok) process.exit(1);
} else {
  await buildPreviews();
}
