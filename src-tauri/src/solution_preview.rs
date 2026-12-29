use crate::{assigned_preamble, compiler, latex_resource_id, log_parser, preambles, AppState};
use std::{collections::HashMap, fs, path::Path, sync::Mutex};
use tauri::State;
use tempfile::TempDir;

// Each successful revision owns its inputs and SyncTeX file until the webview
// replaces it or closes the tab. Never accept a deletion path from the client.
#[derive(Default)]
pub(crate) struct Previews(Mutex<HashMap<String, TempDir>>);

impl Previews {
    pub(crate) fn keep(&self, id: String, dir: TempDir) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).insert(id, dir);
    }

    pub(crate) fn release(&self, id: &str) {
        let dir = self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
        drop(dir);
    }

    pub fn clear(&self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request {
    source_path: String,
    solution_path: Option<String>,
    source: String,
    draft: String,
    engine: String,
    default_preamble: Option<String>,
    solution_preamble: Option<String>,
    shell_escape: bool,
    synctex: bool,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Preview {
    tex_path: Option<String>,
    line_offset: i32,
    entries: Vec<log_parser::LogEntry>,
    error: Option<String>,
}

async fn fragment_preamble(request: &Request, state: &AppState) -> Result<String, String> {
    if request.solution_preamble.is_none() {
        if let Some(prefix) = preambles::embedded_preamble(&request.source) {
            return Ok(prefix.to_owned());
        }
    }
    let path = {
        let guard = state.db_manager.lock().await;
        let db = guard.as_ref();
        let resource = if let Some(db) = db.filter(|_| request.solution_preamble.is_none()) {
            if let Some(id) = latex_resource_id(db, &request.source_path).await? {
                db.get_resource_by_id(&id).await?
            } else {
                None
            }
        } else {
            None
        };
        let (assigned, kind) = match (db, &resource) {
            (Some(db), Some(row)) => (assigned_preamble(db, row).await?, row.kind.as_str()),
            _ => (request.solution_preamble.clone(), "file"),
        };
        let Some(id) =
            preambles::external_selection(assigned, request.default_preamble.clone(), kind, false)
        else {
            return Ok(preambles::auto_fragment_preamble(&request.engine));
        };
        if let Some(template) = preambles::get(&id) {
            return Ok(preambles::with_engine(template, &request.engine));
        }
        db.ok_or("Database not initialized")?
            .get_resource_by_id(&id)
            .await?
            .filter(|row| row.kind == "preamble")
            .ok_or_else(|| format!("Preamble '{id}' not found"))?
            .path
    };
    tokio::fs::read_to_string(&path)
        .await
        .map_err(|error| format!("{path}: {error}"))
}

fn document(draft: String, prefix: Option<String>) -> (String, i32) {
    let Some(mut prefix) = prefix else {
        return (draft, 0);
    };
    prefix.push('\n');
    let wrap = !preambles::has_document_start(&draft);
    if wrap {
        prefix.push_str("\\begin{document}\n");
    }
    let offset = prefix.lines().count() as i32;
    prefix.push_str(&draft);
    if wrap {
        prefix.push_str("\n\\end{document}\n");
    }
    (prefix, offset)
}

fn build(
    request: Request,
    preamble: Option<String>,
    permit: compiler::CompilationPermit,
) -> Result<(Preview, TempDir), String> {
    permit.ensure_not_cancelled()?;
    if !compiler::is_latex_engine(&request.engine) {
        return Err(format!("Invalid LaTeX engine: {}", request.engine));
    }
    let dir = tempfile::Builder::new()
        .prefix("datatex-solution-")
        .tempdir()
        .map_err(|error| error.to_string())?;
    // TEXINPUTS also searches for auxiliary files. Avoid loading an unrelated
    // solution.aux (or .toc/.out) from the exercise's directory.
    let filename = format!("solution-{}.tex", uuid::Uuid::new_v4().simple());
    let tex = dir.path().join(&filename);
    let lines = request.draft.lines().count() as i32;
    let (content, line_offset) = document(request.draft, preamble);
    fs::write(&tex, content).map_err(|error| error.to_string())?;
    let mut args = vec!["-interaction=nonstopmode".to_owned()];
    if Path::new(&request.engine)
        .file_stem()
        .is_some_and(|s| s.eq_ignore_ascii_case("latexmk"))
    {
        args.push("-pdf".to_owned());
    }
    if request.synctex {
        args.push("-synctex=1".to_owned());
    }
    if request.shell_escape {
        args.push("-shell-escape".to_owned());
    }
    let result = compiler::run_compilation_process(
        &request.engine,
        args,
        &filename,
        dir.path(),
        &permit,
        // Linked answers can live outside the exercise's project.
        [
            request.solution_path.as_deref(),
            Some(request.source_path.as_str()),
        ]
        .into_iter()
        .flatten()
        .filter_map(|path| Path::new(path).parent())
        .filter(|dir| dir.is_absolute()),
    );
    permit.ensure_not_cancelled()?;
    let mut entries = fs::read(tex.with_extension("log"))
        .map(|data| log_parser::parse_log(&String::from_utf8_lossy(&data)))
        .unwrap_or_default();
    for entry in &mut entries {
        let line = entry.line - line_offset;
        entry.line = if (1..=lines).contains(&line) { line } else { 0 };
    }
    let error = result.err().or_else(|| {
        (!tex
            .with_extension("pdf")
            .metadata()
            .is_ok_and(|m| m.len() > 0))
        .then(|| "LaTeX produced no PDF.".to_owned())
    });
    let tex_path = error.is_none().then(|| tex.to_string_lossy().into_owned());
    Ok((
        Preview {
            tex_path,
            line_offset,
            entries,
            error,
        },
        dir,
    ))
}

#[tauri::command]
pub(crate) async fn compile_solution_cmd(
    request: Request,
    compilation_id: String,
    state: State<'_, AppState>,
    previews: State<'_, Previews>,
) -> Result<Preview, String> {
    let permit = state.compilation_manager.begin(compilation_id.clone())?;
    let prefix = if preambles::has_document_class(&request.draft) {
        None
    } else {
        Some(fragment_preamble(&request, &state).await?)
    };
    let (preview, dir) = tokio::task::spawn_blocking(move || build(request, prefix, permit))
        .await
        .map_err(|error| error.to_string())??;
    if preview.tex_path.is_some() {
        previews.keep(compilation_id, dir);
    }
    Ok(preview)
}

#[tauri::command]
pub(crate) async fn release_solution_preview_cmd(
    compilation_id: String,
    previews: State<'_, Previews>,
) -> Result<(), String> {
    previews.release(&compilation_id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wraps_only_fragments_and_excludes_the_question() {
        let source = "\\documentclass{article}\r\n% \\begin{document}\r\n\\def\\myvar{42}\r\n\\begin {document}Question";
        let prefix = preambles::embedded_preamble(source).unwrap().to_owned();
        let (text, offset) = document("\\myvar".into(), Some(prefix.clone()));
        assert_eq!(offset, 4);
        assert_eq!(text.lines().nth(offset as usize), Some("\\myvar"));
        assert!(!text.contains("Question"));
        let (text, offset) = document(
            "\\begin{document}Result\\end{document}".into(),
            Some(prefix),
        );
        assert_eq!(offset, 3);
        assert_eq!(text.matches("\\end{document}").count(), 1);
        assert_eq!(document(source.into(), None), (source.to_owned(), 0));
    }

    #[test]
    #[ignore = "requires a local TeX installation"]
    fn real_build_preserves_source_artifacts_and_maps_errors() {
        let source_dir = tempfile::tempdir().unwrap();
        let source = source_dir.path().join("solution.tex");
        for ext in ["tex", "pdf", "log", "aux", "synctex.gz"] {
            fs::write(source.with_extension(ext), "\\mustNotReadSource").unwrap();
        }
        fs::write(source_dir.path().join("included.tex"), "Answer").unwrap();
        let linked = tempfile::tempdir().unwrap();
        fs::write(linked.path().join("local-answer.tex"), "Linked").unwrap();
        fs::write(source_dir.path().join("local-answer.tex"), "\\wrongOrder").unwrap();
        let compile = |draft: &str| {
            let request = Request {
                source_path: source.to_string_lossy().into_owned(),
                solution_path: Some(
                    linked
                        .path()
                        .join("answer.tex")
                        .to_string_lossy()
                        .into_owned(),
                ),
                source: String::new(),
                draft: draft.into(),
                engine: "pdflatex".into(),
                default_preamble: None,
                solution_preamble: None,
                synctex: true,
                shell_escape: false,
            };
            let permit = compiler::CompilationManager::default()
                .begin("test".into())
                .unwrap();
            build(request, Some("\\documentclass{article}".into()), permit).unwrap()
        };
        let (first, dir) = compile("Answer here.\\par\n\\input{included}\\input{local-answer}");
        assert!(first.error.is_none(), "{:?}", first.error);
        let tex = first.tex_path.unwrap();
        let pdf = Path::new(&tex).with_extension("pdf");
        let sync = compiler::run_synctex(
            vec![
                "view".into(),
                "-i".into(),
                format!("{}:1:{tex}", first.line_offset + 1),
                "-o".into(),
                pdf.to_string_lossy().into_owned(),
            ],
            dir.path().to_str().unwrap(),
        )
        .unwrap();
        assert!(sync.contains("Page:1"), "{sync}");
        let (failed, _) = compile("First line\n\\undefinedcommand");
        assert!(failed.tex_path.is_none());
        assert!(failed
            .entries
            .iter()
            .any(|e| e.r#type == "error" && e.line == 2));
        assert!(fs::read(&pdf).unwrap().starts_with(b"%PDF-"));
        drop(dir);
        assert!(!pdf.exists());
        for ext in ["tex", "pdf", "log", "aux", "synctex.gz"] {
            assert_eq!(
                fs::read_to_string(source.with_extension(ext)).unwrap(),
                "\\mustNotReadSource"
            );
        }
    }
}
