//! Compile only a verified revision, never publish a resource or edit the target.
use super::*;
use crate::{compiler, solution_preview::Previews};
use std::ops::RangeInclusive;
use tempfile::TempDir;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreviewRequest {
    #[serde(flatten)]
    draft: CheckedDraft,
    target: Option<Destination>,
    multiple: bool,
    trusted: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Preview {
    pdf_path: Option<PathBuf>,
    engine: String,
    error: Option<String>,
    log: String,
    node_id: Option<String>,
    line: Option<usize>,
}

struct Job {
    main: PathBuf,
    input: Option<PathBuf>,
    lines: Vec<RangeInclusive<usize>>,
    split: bool,
    engine: String,
}

// Kpathsea searches TEXINPUTS for ordinary names but bypasses it for ./ and ../.
// Rebase only literal file arguments; preserve the buffer's line numbering.
fn rebase(source: &str, parent: &Path, work: &Path) -> Result<String, String> {
    let masked = tex::masked(source);
    let mut result = String::new();
    let mut last = 0;
    for cmd in tex::commands(&masked, source) {
        if !matches!(
            cmd.name,
            "input" | "include" | "includegraphics" | "addbibresource" | "bibliography"
        ) || cmd.start < last
            || cmd.value.contains(['\\', '{', '}', '\n', '\r'])
        {
            continue;
        }
        let mut changed = false;
        let mut names = vec![];
        for value in cmd.value.splitn(
            if cmd.name == "bibliography" {
                usize::MAX
            } else {
                1
            },
            ',',
        ) {
            let name = value.trim().trim_matches('"');
            if cmd.name == "include" {
                // LaTeX also writes <name>.aux. Only mirror directory names
                // inside this job; Kpathsea finds the actual input in the project.
                let name = name.trim_start_matches("./");
                let path = Path::new(name);
                if path
                    .components()
                    .any(|part| !matches!(part, std::path::Component::Normal(_)))
                {
                    return Err("draft_path".into());
                }
                if let Some(dir) = path.parent() {
                    fs::create_dir_all(work.join(dir)).map_err(output_error)?;
                }
                names.push(name.to_owned());
                changed = true;
            } else if name.starts_with("../") || name.starts_with("./") {
                let path = relative_name(work, &parent.join(name))?;
                if cmd.name == "bibliography" && path.contains([' ', ',']) {
                    return Err("draft_path".into());
                }
                names.push(path);
                changed = true;
            } else {
                names.push(value.to_owned());
            }
        }
        if changed {
            result.push_str(&source[last..cmd.start + cmd.argument]);
            result.push_str(&format!("{{{}}}", names.join(",")));
            last = cmd.start + cmd.code.len();
        }
    }
    result.push_str(&source[last..]);
    Ok(result)
}

fn stage(
    plan: &Composition,
    target: Option<Destination>,
    split: bool,
    root: &Path,
) -> Result<Job, String> {
    if let Some(target) = target {
        let Destination::Insert {
            path,
            source,
            start,
            end,
        } = &target
        else {
            return Err(INVALID.into());
        };
        if !path.is_absolute() || !path.to_str().is_some_and(is_tex_path) || split {
            return Err("draft_target".into());
        }
        let (Product::Editor { body, setup }, lines) = render_mapped(plan, &target, false)? else {
            return Err(INVALID.into());
        };
        let parent = path
            .parent()
            .ok_or("draft_target")?
            .canonicalize()
            .map_err(output_error)?;
        // The preamble edit precedes the body; apply edits in reverse byte order.
        let mut copy = source.clone();
        copy.replace_range(*start..*end, &body);
        if let Some(edit) = setup {
            copy = apply_plan_to_source(&copy, &[edit])?;
        }
        // Avoid shadowing a project input named preview.tex or reusing its .aux.
        let main = root.join(format!("creator-{}.tex", uuid::Uuid::new_v4().simple()));
        fs::write(&main, rebase(&copy, &parent, root)?).map_err(output_error)?;
        return Ok(Job {
            main,
            input: Some(parent),
            lines,
            split,
            engine: tex::program(source).unwrap_or(&plan.engine).to_owned(),
        });
    }
    // Both standalone modes use a private copy of all assets. Only the multi-file
    // format splits the body into \input files.
    let destination = Destination::Multiple {
        folder: root.join("document"),
        collection: String::new(),
    };
    let (Product::Files(mut files), lines) = render_mapped(plan, &destination, split)? else {
        return Err(INVALID.into());
    };
    if !split {
        files.parts.clear();
    }
    let main = files.main.clone();
    let mut pending = write_files(files)?;
    // Transfer ownership to the enclosing TempDir.
    pending.files.clear();
    pending.directories.clear();
    Ok(Job {
        main,
        input: None,
        lines,
        split,
        engine: plan.engine.clone(),
    })
}

fn read_log(path: &Path) -> String {
    let mut bytes = vec![];
    if let Ok(file) = fs::File::open(path) {
        let _ = file.take(1024 * 1024).read_to_end(&mut bytes);
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

impl Job {
    fn run(&self, permit: &compiler::CompilationPermit) -> Result<(), String> {
        let cwd = self.main.parent().ok_or("draft_path")?;
        let name = self
            .main
            .file_name()
            .and_then(|v| v.to_str())
            .ok_or("draft_path")?;
        let tex = || {
            compiler::run_compilation_process(
                &self.engine,
                [
                    "-no-shell-escape",
                    "-no-parse-first-line",
                    "-interaction=nonstopmode",
                    "-halt-on-error",
                    "-file-line-error",
                ]
                .map(str::to_owned)
                .into(),
                name,
                cwd,
                permit,
                self.input.as_deref(),
            )
        };
        tex()?;
        let bib = if self.main.with_extension("bcf").is_file() {
            Some("biber")
        } else if read_log(&self.main.with_extension("aux")).contains("\\bibdata{") {
            Some("bibtex")
        } else {
            None
        };
        if let Some(tool) = bib {
            compiler::run_compilation_process(
                tool,
                vec![name.trim_end_matches(".tex").to_owned()],
                "",
                cwd,
                permit,
                self.input.as_deref(),
            )?;
            tex()?;
        }
        tex()?;
        if !self
            .main
            .with_extension("pdf")
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() > 0)
        {
            return Err("LaTeX produced no PDF.".into());
        }
        Ok(())
    }

    fn result(&self, plan: &Composition, failure: Option<String>) -> Preview {
        let mut log = read_log(&self.main.with_extension("log"));
        let bib = read_log(&self.main.with_extension("blg"));
        if !bib.is_empty() {
            log.push_str("\n\n");
            log.push_str(&bib);
        }
        let mut preview = Preview {
            engine: self.engine.clone(),
            pdf_path: None,
            error: None,
            log,
            node_id: None,
            line: None,
        };
        let Some(reason) = failure else {
            preview.pdf_path = Some(self.main.with_extension("pdf"));
            return preview;
        };
        preview.log.push('\n');
        preview.log.extend(reason.chars().take(65536));
        let location =
            regex::Regex::new(r"(?m)^([^\r\n]+?\.(?:tex|sty|cls|bbl)):(\d+):[ \t]*([^\r\n]+)")
                .unwrap();
        if let Some(caps) = location.captures(&preview.log) {
            let file = caps[1].replace('\\', "/");
            let file = file.trim_start_matches("./");
            preview.error = Some(caps[0].to_owned());
            if let Ok(line) = caps[2].parse::<usize>() {
                preview.line = Some(line);
                let index = if self.split {
                    file.strip_prefix("parts/")
                        .and_then(|s| s.strip_suffix(".tex"))
                        .and_then(|s| s.parse::<usize>().ok())
                        .and_then(|n| n.checked_sub(1))
                } else if self.main.ends_with(file) {
                    self.lines.iter().position(|range| range.contains(&line))
                } else {
                    None
                };
                preview.node_id = index
                    .and_then(|i| plan.parts.get(i))
                    .map(|p| p.node_id.clone());
            }
        } else {
            let entry = crate::log_parser::parse_log(&preview.log)
                .into_iter()
                .find(|e| e.r#type == "error");
            let message = entry.map(|e| e.message).unwrap_or_else(|| {
                reason
                    .lines()
                    .find(|l| l.contains("ERROR") || l.contains("couldn't open"))
                    .or_else(|| reason.lines().next())
                    .unwrap_or("LaTeX")
                    .to_owned()
            });
            preview.error = Some(message);
        }
        preview
    }
}

fn compile(
    plan: Composition,
    target: Option<Destination>,
    split: bool,
    permit: &compiler::CompilationPermit,
) -> Result<(Preview, TempDir), String> {
    permit.ensure_not_cancelled()?;
    let dir = tempfile::Builder::new()
        .prefix("datatex-creator-")
        .tempdir()
        .map_err(output_error)?;
    let job = stage(&plan, target, split, dir.path())?;
    let failure = job.run(permit).err();
    permit.ensure_not_cancelled()?;
    Ok((job.result(&plan, failure), dir))
}

fn stage_pdf(
    source: &Path,
    path: &Path,
) -> Result<(tempfile::NamedTempFile, fs::Metadata, usize), String> {
    use std::io::Write;
    let (bytes, pages) =
        crate::pdf_renderer::checked_export_pdf(source.to_str().ok_or("draft_path")?)
            .map_err(|e| format!("draft_incomplete: {e}"))?;
    let mut file = tempfile::NamedTempFile::new_in(path.parent().ok_or("draft_path")?)
        .map_err(output_error)?;
    file.write_all(&bytes).map_err(output_error)?;
    file.as_file().sync_all().map_err(output_error)?;
    let metadata = file.as_file().metadata().map_err(output_error)?;
    if metadata.len() != bytes.len() as u64 {
        return Err("draft_incomplete".into());
    }
    Ok((file, metadata, pages))
}

// PDF is a standalone deliverable. Only editable sources are registered as
// documents; never accept a webview-provided path to a temporary PDF.
pub(super) async fn export_pdf(
    state: &AppState,
    draft: CheckedDraft,
    path: PathBuf,
    compilation_id: String,
) -> Result<Outcome, String> {
    let permit = state.compilation_manager.begin(compilation_id)?;
    let path = checked_path(&path)?;
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
    {
        return Err("draft_path".into());
    }
    if path.symlink_metadata().is_ok() {
        return Err("RESOURCE_EXISTS".into());
    }
    let plan = draft.verify(state).await?;
    let (result, staged, path, permit) = tokio::task::spawn_blocking(move || {
        let (result, _dir) = compile(plan, None, false, &permit)?;
        let staged = result
            .pdf_path
            .as_deref()
            .map(|pdf| stage_pdf(pdf, &path))
            .transpose()?;
        Ok::<_, String>((result, staged, path, permit))
    })
    .await
    .map_err(|e| e.to_string())??;
    permit.ensure_not_cancelled()?;
    let Some((staged, metadata, pages)) = staged else {
        return Ok(Outcome::Pdf {
            path: None,
            pages: None,
            error: result.error,
            log: result.log,
        });
    };
    draft.verify(state).await?;
    let guard = state.db_manager.lock().await;
    let db = guard
        .as_ref()
        .filter(|db| db.path == draft.scope)
        .ok_or("draft_database_changed")?;
    if latest(&db.pool, &draft.id).await? != draft.revision {
        return Err("draft_conflict".into());
    }
    if checked_path(&path)? != path {
        return Err("draft_path".into());
    }
    if !unchanged(staged.path(), &metadata) {
        return Err("draft_incomplete".into());
    }
    permit.ensure_not_cancelled()?;
    staged
        .persist_noclobber(&path)
        .map_err(|e| output_error(e.error))?;
    Ok(Outcome::Pdf {
        path: Some(path),
        pages: Some(pages),
        error: None,
        log: result.log,
    })
}

#[tauri::command]
pub(crate) async fn draft_preview_cmd(
    state: State<'_, AppState>,
    previews: State<'_, Previews>,
    request: PreviewRequest,
    compilation_id: String,
) -> Result<Preview, String> {
    let PreviewRequest {
        draft,
        target,
        multiple,
        trusted,
    } = request;
    if !trusted {
        return Err("draft_trust".into());
    }
    let permit = state.compilation_manager.begin(compilation_id.clone())?;
    let mut plan = draft.verify(&state).await?;
    if let Some(Destination::Insert { path, .. }) = &target {
        if let Some(engine) = engine_name(&draft.default_engine) {
            plan.engine = engine.to_owned();
        }
        let pool = project(&state, &draft.scope).await?;
        let id: Option<String> = sqlx::query_scalar("SELECT id FROM resources WHERE path=?")
            .bind(path.to_str().ok_or("draft_path")?)
            .fetch_optional(&pool)
            .await
            .map_err(message)?;
        if let Some(id) = id {
            let rows = resources(&pool, &HashSet::from([id.clone()])).await?;
            if let Some(engine) = rows
                .get(&id)
                .and_then(|r| r.engine.as_deref())
                .and_then(engine_name)
            {
                plan.engine = engine.to_owned();
            }
        }
    }
    let (preview, dir) =
        tokio::task::spawn_blocking(move || compile(plan, target, multiple, &permit))
            .await
            .map_err(|e| e.to_string())??;
    draft.verify(&state).await?;
    if preview.pdf_path.is_some() {
        previews.keep(format!("creator:{compilation_id}"), dir);
    }
    Ok(preview)
}

#[tauri::command]
pub(crate) async fn release_draft_preview_cmd(
    previews: State<'_, Previews>,
    compilation_id: String,
) -> Result<(), String> {
    previews.release(&format!("creator:{compilation_id}"));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires XeLaTeX, DejaVu Serif and Poppler"]
    fn t07_grading_rules_in_public_pdf() {
        let draft = super::super::tests::choice_exam();
        let plan = analyze(&draft, &HashMap::new(), "xelatex", "builtin:article").unwrap();
        let permit = compiler::CompilationManager::default()
            .begin("t07".into())
            .unwrap();
        for split in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let job = stage(&plan, None, split, dir.path()).unwrap();
            job.run(&permit).unwrap();
            let output = std::process::Command::new("pdftotext")
                .arg(job.main.with_extension("pdf"))
                .arg("-")
                .output()
                .unwrap();
            assert!(output.status.success());
            let text = String::from_utf8(output.stdout)
                .unwrap()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            for expected in [
                "Απάντησε σε 3 από 5",
                "Η (+2,25)",
                "αφαίρεση 0,25",
                "αφαίρεση 0,5",
                "με bonus: 21",
            ] {
                assert!(text.contains(expected), "{text}");
            }
            assert!(!text.contains("PRIVATE"));
        }
    }

    #[test]
    #[ignore = "requires XeLaTeX, DejaVu Serif and Poppler"]
    fn t05_exam_groups_and_subquestions_in_pdf() {
        let body = "\\begin{enumerate}\n\\item First\n\\item Second\n\\end{enumerate}";
        let first = body.find("\\item First").unwrap();
        let second = body.find("\\item Second").unwrap();
        let end = body.find("\\end").unwrap();
        let mut draft = super::super::tests::configured("exam");
        draft["root"] = json!([
            {"nodeId":"s","kind":"section","numbered":true,"visible":true,"title":"Συναρτήσεις","latex":"Shared text","children":[
                {"nodeId":"q","kind":"exercise","visible":true,"numbered":true,"latex":body,"questions":{
                  "fingerprint":hash_content(body),"numberParts":true,"parts":[
                    {"partId":"b","start":second,"end":end,"included":true,"requires":[]},
                    {"partId":"a","start":first,"end":second,"included":true,"requires":[]}
                  ]}},
                {"nodeId":"q2","kind":"exercise","visible":true,"numbered":true,"examLabel":"X_2","latex":"Other"}
            ]},
            {"nodeId":"b1","kind":"exercise","numbered":true,"visible":true,"latex":"Next"}
        ]);
        let plan = analyze(&draft, &HashMap::new(), "xelatex", "builtin:article").unwrap();
        let permit = compiler::CompilationManager::default()
            .begin("t05-exam".into())
            .unwrap();
        for split in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let job = stage(&plan, None, split, dir.path()).unwrap();
            job.run(&permit).unwrap();
            let output = std::process::Command::new("pdftotext")
                .arg(job.main.with_extension("pdf"))
                .arg("-")
                .output()
                .unwrap();
            assert!(output.status.success());
            let text = String::from_utf8(output.stdout)
                .unwrap()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            assert_eq!(text.matches("Shared text").count(), 1);
            assert!(
                text.contains("Α Συναρτήσεις Shared text Α1 α) Second β) First X_2 Other Β Next"),
                "{text}"
            );
        }
    }

    #[test]
    #[ignore = "requires XeLaTeX, DejaVu Serif and Poppler"]
    fn t05_assignment_public_fields_in_pdf() {
        let mut draft = super::super::tests::configured("exam");
        draft["assessment"] = json!({"totalPoints":20,"step":0.25,"profile":{
            "kind":"project","topic":"Πιθανότητες","language":"el","questionCount":1,
            "assignment":{"deadline":"2027-05-04","deliverables":"PDF","instructions":"Δώστε παράδειγμα.",
                "weights":[{"label":"PRIVATE","basisPoints":10000}]}
        }});
        let plan = analyze(&draft, &HashMap::new(), "xelatex", "builtin:article").unwrap();
        let dir = tempfile::tempdir().unwrap();
        let permit = compiler::CompilationManager::default()
            .begin("t05-assignment".into())
            .unwrap();
        let job = stage(&plan, None, false, dir.path()).unwrap();
        job.run(&permit).unwrap();
        let text = std::process::Command::new("pdftotext")
            .arg(job.main.with_extension("pdf"))
            .arg("-")
            .output()
            .unwrap();
        assert!(text.status.success());
        let text = String::from_utf8(text.stdout).unwrap();
        for public in [
            "Πιθανότητες",
            "2027-05-04",
            "Παραδοτέα: PDF",
            "Δώστε παράδειγμα.",
        ] {
            assert!(text.contains(public), "{text}");
        }
        assert!(!text.contains("PRIVATE"));
    }

    #[test]
    #[ignore = "requires XeLaTeX, DejaVu Serif, TikZ, BibTeX, PDFium and Poppler"]
    fn t05_preview_matches_both_exports() {
        use sha2::{Digest, Sha256};
        use std::process::Command;

        let inputs = tempfile::tempdir().unwrap();
        let root = inputs.path();
        let source = root.join("Άσκηση 1.tex");
        fs::copy("icons/32x32.png", root.join("image 1.png")).unwrap();
        fs::write(
            root.join("refs.bib"),
            "@book{key,title={Algebra},author={Jane Smith},year={2026},publisher={Press}}",
        )
        .unwrap();
        fs::write(
            root.join("Προοίμιο.tex"),
            r"\documentclass{article}
\usepackage{fontspec}
\setmainfont{DejaVu Serif}
\usepackage{tikz}
\usepackage{graphicx}",
        )
        .unwrap();
        fs::write(
            &source,
            r"\input{Προοίμιο}
\begin{document}
Άσκηση \includegraphics[width=1cm]{image 1.png}
\begin{tikzpicture}\draw (0,0)--(2,1);\end{tikzpicture}
\newpage \cite{key}
\bibliographystyle{plain}
\bibliography{refs}
\end{document}",
        )
        .unwrap();
        let row = Resource {
            id: "q".into(),
            kind: "file".into(),
            path: source.display().to_string(),
            folder: None,
            preamble: None,
            engine: None,
            packages: json!([]),
            metadata: None,
        };
        let exercise =
            "Fragment\n\\begin{enumerate}\n\\item ONE\n\\item OMIT\n\\item TWO\n\\end{enumerate}";
        let offset = |s: &str| exercise.find(s).unwrap();
        let draft = json!({"engine":"xelatex","preamble":"auto","revision":0,"root":[
            {"nodeId":"a","visible":true,"resource":{"id":"q"}},
            {"nodeId":"b","kind":"exercise","visible":true,"latex":exercise,
              "answers":{"sourceHash":hash_content(exercise),"methods":[
                {"id":"private","kind":"short","text":"PRIVATE","partId":"one","solutionMethod":"SECRET",
                 "solutionGrade":"","solutionExtent":"","requiredConcepts":[]}
              ]},
              "questions":{"fingerprint":hash_content(exercise),"parts":[
                {"partId":"two","start":offset("\\item TWO"),"end":offset("\\end"),"included":true,"requires":[]},
                {"partId":"one","start":offset("\\item ONE"),"end":offset("\\item OMIT"),"included":true,"requires":["two"]},
                {"partId":"omit","start":offset("\\item OMIT"),"end":offset("\\item TWO"),"included":false,"requires":[]}
              ]}}
        ]});
        let plan = analyze(
            &draft,
            &HashMap::from([("q".into(), row)]),
            "xelatex",
            "auto",
        )
        .unwrap();
        let permit = compiler::CompilationManager::default()
            .begin("t05".into())
            .unwrap();
        let outputs = tempfile::tempdir().unwrap();
        let check = |job: Job| {
            job.run(&permit).unwrap();
            let pdf = job.main.with_extension("pdf");
            let saved = outputs.path().join("Τελικό.pdf");
            if !saved.exists() {
                let (staged, _, pages) = stage_pdf(&pdf, &saved).unwrap();
                assert_eq!(pages, 2);
                staged.persist_noclobber(&saved).unwrap();
                assert_eq!(fs::read(&pdf).unwrap(), fs::read(&saved).unwrap());
            }
            let extract = |tool: &str, args: &[&str]| {
                let out = Command::new(tool).args(args).arg(&pdf).output().unwrap();
                assert!(out.status.success());
                out.stdout
            };
            extract("pdftotext", &["-layout"]);
            let text = fs::read_to_string(pdf.with_extension("txt")).unwrap();
            assert!(
                text.contains("Άσκηση") && text.contains("Algebra") && text.contains("Fragment")
            );
            assert_eq!(text.matches('\x0c').count(), 2);
            assert_eq!(text.matches("Fragment").count(), 1);
            assert!(!text.contains("OMIT"));
            assert!(!text.contains("PRIVATE") && !text.contains("SECRET"));
            assert!(text.find("TWO").unwrap() < text.find("ONE").unwrap());
            let pages = extract("pdftoppm", &["-r", "144"]);
            assert!(pages.starts_with(b"P6"));
            (text, Sha256::digest(pages))
        };
        let mut reference = None;
        for split in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let preview = check(stage(&plan, None, split, dir.path()).unwrap());
            let destination = if split {
                Destination::Multiple {
                    folder: root.join("Νέος φάκελος"),
                    collection: "math".into(),
                }
            } else {
                Destination::Single {
                    path: root.join("single.tex"),
                    collection: "math".into(),
                }
            };
            let Product::Files(files) = render(&plan, destination).unwrap() else {
                panic!()
            };
            let mut main = files.main.clone();
            let _output = Staged::prepare(files).unwrap().install().unwrap();
            if split {
                let moved = outputs.path().join("Μεταφορά");
                fs::rename(main.parent().unwrap(), &moved).unwrap();
                main = moved.join("main.tex");
                for file in [
                    &source,
                    &root.join("Προοίμιο.tex"),
                    &root.join("image 1.png"),
                    &root.join("refs.bib"),
                ] {
                    fs::remove_file(file).unwrap();
                }
            }
            let exported = check(Job {
                main,
                input: None,
                lines: vec![],
                split,
                engine: plan.engine.clone(),
            });
            assert_eq!(preview, exported);
            assert_eq!(&preview, reference.get_or_insert(exported));
        }
    }

    #[test]
    #[ignore = "requires XeLaTeX, DejaVu Serif and Poppler"]
    fn t05_exam_editions_compile_with_distinct_materials() {
        use crate::creator::answers::{AnswerMaterial, MethodFile};

        let solution = "$x=2$ SECRET PROOF";
        let body = "Question PROMPT";
        let mut draft = super::super::tests::configured("exam");
        draft["title"] = json!("Διαγώνισμα");
        draft["assessment"] = json!({"totalPoints":20,"step":0.25,"profile":{
            "kind":"hourly","language":"el","topic":"Έλεγχος","questionCount":1,"minutes":45
        }});
        draft["root"] = json!([{
            "nodeId":"topic","kind":"section","title":"Θέμα","numbered":true,"visible":true,"children":[
                {"nodeId":"q","kind":"exercise","title":"Άσκηση","numbered":true,"visible":true,
                 "pointHundredths":1000,"latex":body,
                 "answers":{"sourceHash":hash_content(body),"methods":[
                    {"id":"short","kind":"short","text":"SHORT ANSWER 42",
                     "solutionMethod":"","solutionGrade":"","solutionExtent":"","requiredConcepts":[]},
                    {"id":"proof","kind":"proof","ownerId":"q","hash":"a".repeat(64),
                     "solutionMethod":"","solutionGrade":"","solutionExtent":"","requiredConcepts":[]}
                 ]}}
            ]
        }]);
        let temp = tempfile::tempdir().unwrap();
        let solution_path = temp.path().join("solution.tex");
        fs::write(&solution_path, solution).unwrap();
        let material = AnswerMaterial {
            files: HashMap::from([(
                "proof".into(),
                MethodFile {
                    path: solution_path,
                    content: solution.into(),
                },
            )]),
            stale: HashSet::new(),
        };
        let permit = compiler::CompilationManager::default()
            .begin("t05-editions".into())
            .unwrap();
        let text = |plan: &Composition| {
            let dir = tempfile::tempdir().unwrap();
            let job = stage(plan, None, false, dir.path()).unwrap();
            job.run(&permit).unwrap();
            let output = std::process::Command::new("pdftotext")
                .arg(job.main.with_extension("pdf"))
                .arg("-")
                .output()
                .unwrap();
            assert!(output.status.success());
            String::from_utf8(output.stdout)
                .unwrap()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        };
        let compose = |edition, material| {
            analyze_with_edition(
                &draft,
                &HashMap::new(),
                "xelatex",
                "builtin:article",
                edition,
                material,
            )
            .unwrap()
        };
        let student = text(&compose(Edition::Student, None));
        assert!(student.contains("Question PROMPT") && student.contains("Θέματα μαθητή"));
        assert!(!student.contains("SHORT ANSWER 42") && !student.contains("SECRET PROOF"));
        let teacher = text(&compose(Edition::Teacher, Some(material)));
        assert!(teacher.contains("Question PROMPT") && teacher.contains("Γ2"));
        assert!(teacher.contains("SHORT ANSWER 42") && teacher.contains("SECRET PROOF"));
        let answers = text(&compose(Edition::Answers, None));
        assert!(answers.contains("SHORT ANSWER 42") && answers.contains("Σύντομο απαντητικό"));
        assert!(!answers.contains("Question PROMPT") && !answers.contains("SECRET PROOF"));
        let sheet = text(&compose(Edition::AnswerSheet, None));
        assert!(sheet.contains("Άσκηση") && !sheet.contains("Question PROMPT"));
        assert!(!sheet.contains("SHORT ANSWER 42") && !sheet.contains("SECRET PROOF"));
        let grades = text(&compose(Edition::ScoreSheet, None));
        assert!(grades.contains("Ερώτηση") && grades.contains("Άσκηση"));
        assert!(grades.contains("10") && grades.contains("20"));
        assert!(!grades.contains("Question PROMPT") && !grades.contains("SECRET PROOF"));
    }

    #[test]
    #[ignore = "requires XeLaTeX, PDFium and Poppler"]
    fn t05_hints_match_preview_and_export_for_guided_and_booklet() {
        use sha2::{Digest, Sha256};
        use std::process::Command;

        let body = "Solve $x+1=2$.";
        let node = json!({
            "nodeId":"q","kind":"exercise","title":"Equation","numbered":true,"visible":true,"latex":body,
            "mistakes":{"fingerprint":hash_content(body),"entries":[{
                "id":"a","origin":"manual","kind":"procedural","reviewed":true,
                "wrong":"Try $x=3$","correct":"Private correction","explanation":"Private explanation",
                "concept":"Private concept","criterion":"Private criterion"
            }],"activity":{"mode":"spot","language":"en","ids":["a"]}},
            "hints":{"fingerprint":hash_content(body),"groups":[{
                "origin":"manual","levels":[
                    "Think about subtraction", "Use inverse operations", "Write $x = 2 - 1$"
                ]
            }]}
        });
        let plain = json!({"nodeId":"plain","kind":"exercise","title":"No hints","numbered":true,
            "visible":true,"latex":"PUBLIC ONLY"});
        for (mode, public_text) in [("guided", true), ("booklet", false)] {
            let draft = json!({
                "engine":"xelatex","preamble":"builtin:article","revision":0,
                "type":"worksheet","template":"worksheet",
                "hintOutput":{"mode":mode,"layout":"worksheet","language":"en","deduction":125},
                "root":[node.clone(), plain.clone()]
            });
            let plan = analyze(&draft, &HashMap::new(), "xelatex", "builtin:article").unwrap();
            assert!(
                !plan.blocked,
                "{:?}",
                crate::creator::composition::tests::issues_for_test(&plan)
            );
            assert!(plan.diagnostics.is_empty());
            let permit = compiler::CompilationManager::default()
                .begin("t05-hints".into())
                .unwrap();
            let preview_dir = tempfile::tempdir().unwrap();
            let exported_dir = tempfile::tempdir().unwrap();
            let extract = |job: Job| {
                job.run(&permit).unwrap();
                let pdf = job.main.with_extension("pdf");
                let out = Command::new("pdftotext")
                    .arg("-layout")
                    .arg(&pdf)
                    .output()
                    .unwrap();
                assert!(out.status.success());
                let text = fs::read_to_string(pdf.with_extension("txt")).unwrap();
                let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
                assert!(
                    flat.contains(
                        "Hint use: deduct 1.25 points once per exercise where help was used."
                    ),
                    "{flat}"
                );
                assert!(flat.contains("Think about subtraction"));
                assert!(flat.contains("Use inverse operations"));
                assert!(flat.contains("Write"));
                assert_eq!(flat.contains("PUBLIC ONLY"), public_text);
                assert_eq!(flat.contains("Find the mistake"), public_text);
                assert_eq!(flat.contains("Try"), public_text);
                assert!(!flat.contains("Private"));
                if mode == "booklet" {
                    assert!(flat.contains("Hint booklet") && flat.contains("1. Equation"));
                    assert!(!flat.contains("Solve"));
                } else {
                    assert!(flat.contains("Equation") && flat.contains("Solve"));
                }
                let pages = Command::new("pdftoppm")
                    .args(["-r", "144"])
                    .arg(&pdf)
                    .output()
                    .unwrap();
                assert!(pages.status.success() && pages.stdout.starts_with(b"P6"));
                let digest = Sha256::digest(&pages.stdout);
                (text, digest)
            };
            let preview = extract(stage(&plan, None, false, preview_dir.path()).unwrap());
            let Product::Files(files) = render(
                &plan,
                Destination::Single {
                    path: exported_dir.path().join("single.tex"),
                    collection: "math".into(),
                },
            )
            .unwrap() else {
                panic!()
            };
            let main = files.main.clone();
            let _output = Staged::prepare(files).unwrap().install().unwrap();
            let exported = extract(Job {
                main,
                input: None,
                lines: vec![],
                split: false,
                engine: plan.engine.clone(),
            });
            assert_eq!(preview, exported);
        }
    }

    #[test]
    fn stages_only_the_exported_content_and_maps_errors_by_occurrence() {
        let inputs = tempfile::tempdir().unwrap();
        let plan = super::super::tests::sheet(inputs.path());
        for split in [true, false] {
            let dir = tempfile::tempdir().unwrap();
            let job = stage(&plan, None, split, dir.path()).unwrap();
            let main = fs::read_to_string(&job.main).unwrap();
            let root = job.main.parent().unwrap();
            assert_eq!(main.contains("Τέλος"), !split);
            assert_eq!(root.join("parts/002.tex").exists(), split);
            assert_eq!(fs::read(root.join("assets/001.png")).unwrap(), b"image");
            let location = if split {
                "./parts/002.tex:1".to_owned()
            } else {
                format!("./main.tex:{}", line_at(&main, main.find("Τέλος").unwrap()))
            };
            fs::write(
                job.main.with_extension("log"),
                format!("{location}: Unknown macro.\n./main.tex:90: Follow-up."),
            )
            .unwrap();
            let result = job.result(&plan, Some("failed".into()));
            assert_eq!(result.node_id.as_deref(), Some("b"));
            assert!(result.error.unwrap().contains("Unknown macro"));
            assert!(result.pdf_path.is_none());
            drop(dir);
            assert!(!job.main.exists());
        }
    }

    #[test]
    fn active_preview_applies_the_same_utf8_selection_and_setup_to_a_private_copy() {
        let inputs = tempfile::tempdir().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = inputs.path().join("test.tex");
        fs::write(&path, "disk").unwrap();
        let plan = super::super::tests::sheet(inputs.path());
        let source = "% !TeX program = lualatex\r\n\\documentclass{article}\r\n\\begin{document}\r\nΑ επιλογή Ω\r\n\\end{document}";
        let start = source.find("επιλογή").unwrap();
        let target = Destination::Insert {
            path: path.clone(),
            source: source.into(),
            start,
            end: start + "επιλογή".len(),
        };
        let job = stage(&plan, Some(target), false, dir.path()).unwrap();
        let text = fs::read_to_string(&job.main).unwrap();
        assert_eq!(
            rebase("\\include{./sections/one}", inputs.path(), dir.path()).unwrap(),
            "\\include{sections/one}"
        );
        assert!(dir.path().join("sections").is_dir());
        assert!(rebase("\\include{../other}", inputs.path(), dir.path()).is_err());
        assert_eq!(job.engine, "lualatex");
        assert!(text.contains("Α ") && text.contains(" Ω") && !text.contains("επιλογή"));
        assert!(text.contains("\\usepackage{graphicx}"));
        assert!(job.lines[1].contains(&line_at(&text, text.find("Τέλος").unwrap())));
        assert_eq!(fs::read_to_string(path).unwrap(), "disk");
        assert_eq!(
            rebase("% \\input{../a}\n\\input{../b}", inputs.path(), dir.path()).unwrap(),
            format!(
                "% \\input{{../a}}\n\\input{{{}}}",
                relative_name(dir.path(), &inputs.path().join("../b")).unwrap()
            )
        );
    }
}
