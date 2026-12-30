//! Read-only preparation of a specific draft revision. No TeX execution or writes.
mod assessment;
mod editions;
mod grading;
pub(crate) mod hints;
pub(super) mod layout;
pub(crate) mod mistakes;
pub(crate) mod output;
mod page;
pub(super) mod questions;
#[cfg(test)]
mod tests;
mod tex;

use super::{
    answers::{self, AnswerMaterial},
    identifier, load, message, project, validate_nodes, INVALID,
};
pub(crate) use editions::Edition;
use crate::{
    bibliography::parser::parse_bibliography,
    history::hash_content,
    is_tex_path,
    package_studio::{analyze_latex_packages, document_bounds, PackageDeclarationKind},
    preambles, AppState,
};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::State;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Composition {
    blocked: bool,
    first_error: Option<usize>,
    fingerprint: String,
    edition: Edition,
    #[serde(skip)]
    files: BTreeMap<PathBuf, Arc<str>>,
    #[serde(skip)]
    required: BTreeMap<String, Vec<String>>,
    #[serde(skip)]
    preamble_owner: String,
    revision: i64,
    engine: String,
    preamble: String,
    preamble_path: Option<PathBuf>,
    page: Option<page::Page>,
    parts: Vec<Part>,
    packages: BTreeMap<String, Vec<String>>,
    definitions: BTreeMap<String, String>,
    dependencies: Vec<Dependency>,
    labels: BTreeMap<String, Origin>,
    references: Vec<Use>,
    citations: Vec<Use>,
    diagnostics: Vec<Issue>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Part {
    node_id: String,
    path: Option<PathBuf>,
    prefix: String,
    body: String,
    body_line: usize,
    preamble: String,
    preamble_path: Option<PathBuf>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Origin {
    node_id: String,
    path: Option<PathBuf>,
    line: usize,
}

impl Origin {
    fn at(&self, line: usize) -> Self {
        Self {
            line: self.line + line.saturating_sub(1),
            ..self.clone()
        }
    }
}

#[derive(Serialize)]
struct Use {
    origin: Origin,
    name: String,
}

#[derive(Serialize)]
struct Dependency {
    origin: Origin,
    kind: &'static str,
    argument: String,
    path: PathBuf,
}

#[derive(Serialize)]
struct Issue {
    origin: Origin,
    code: &'static str,
    detail: String,
}

#[derive(sqlx::FromRow)]
struct Resource {
    id: String,
    path: String,
    kind: String,
    folder: Option<String>,
    preamble: Option<String>,
    engine: Option<String>,
    packages: Value,
    metadata: Option<Value>,
}

impl Resource {
    fn package_names(&self) -> impl Iterator<Item = &str> {
        [
            Some(&self.packages),
            self.metadata
                .as_ref()
                .and_then(|m| m.get("requiredPackages")),
        ]
        .into_iter()
        .flatten()
        .filter_map(Value::as_array)
        .flatten()
        .filter_map(Value::as_str)
        .map(|name| name.trim_end_matches(".sty"))
    }
}

async fn resources(
    pool: &SqlitePool,
    ids: &HashSet<String>,
) -> Result<HashMap<String, Resource>, String> {
    let rows = sqlx::query_as::<_, Resource>(
        "SELECT r.id, r.path, r.type AS kind, c.path AS folder, r.metadata,
         COALESCE(NULLIF(TRIM(json_extract(r.metadata,'$.preambleId')), ''),
                  NULLIF(TRIM(json_extract(r.metadata,'$.preamble')), ''),
                  f.preamble_id, d.preamble_id, g.preamble_id) AS preamble,
         COALESCE(json_extract(r.metadata,'$.buildCommand'), f.build_command, d.build_command, g.build_command) AS engine,
         (SELECT json_group_array(package_id) FROM (
            SELECT package_id FROM resource_file_packages WHERE resource_id=r.id
            UNION SELECT package_id FROM resource_table_packages WHERE resource_id=r.id
            UNION SELECT package_id FROM resource_figure_packages WHERE resource_id=r.id
         )) AS packages
         FROM resources r LEFT JOIN collections c ON c.name=r.collection
         LEFT JOIN resource_files f ON r.id=f.resource_id
         LEFT JOIN resource_documents d ON r.id=d.resource_id
         LEFT JOIN resource_figures g ON r.id=g.resource_id
         WHERE r.id IN (SELECT value FROM json_each(?))",
    )
    .bind(json!(ids))
    .fetch_all(pool)
    .await
    .map_err(message)?;
    Ok(rows.into_iter().map(|row| (row.id.clone(), row)).collect())
}

async fn checked_resource_path(
    pool: &SqlitePool,
    id: &str,
    fingerprint: &str,
    conflict: &str,
) -> Result<String, String> {
    let path: String = sqlx::query_scalar("SELECT path FROM resources WHERE id=? AND type='file'")
        .bind(id)
        .fetch_one(pool)
        .await
        .map_err(message)?;
    let (path, source) = tokio::task::spawn_blocking(move || {
        questions::source(None, Some(path.clone())).map(|s| (path, s))
    })
    .await
    .map_err(|e| e.to_string())??;
    if source["fingerprint"] != fingerprint {
        return Err(conflict.into());
    }
    Ok(path)
}

#[tauri::command]
pub(crate) async fn question_source_cmd(
    state: State<'_, AppState>,
    scope: String,
    resource_id: Option<String>,
    latex: Option<String>,
) -> Result<Value, String> {
    let pool = project(&state, &scope).await?;
    let path = match resource_id.filter(|_| latex.is_none()) {
        Some(id) => sqlx::query_scalar::<_, String>("SELECT path FROM resources WHERE id = ?")
            .bind(id)
            .fetch_optional(&pool)
            .await
            .map_err(message)?,
        None => None,
    };
    let source = tokio::task::spawn_blocking(move || questions::source(latex, path))
        .await
        .map_err(|error| error.to_string())??;
    project(&state, &scope).await?;
    Ok(source)
}

// Run the same diagnostics for a single registered source without saving a draft.
async fn check_resource(
    pool: &SqlitePool,
    resource_id: &str,
    default_engine: &str,
    default_preamble: &str,
) -> Result<Composition, String> {
    let draft = json!({
        "schemaVersion":1, "revision":0, "engine":"auto", "preamble":"auto",
        "type":"worksheet", "template":"worksheet",
        "root":[{"nodeId":resource_id, "visible":true, "kind":"exercise",
            "resource":{"id":resource_id}, "children":[]}]
    });
    prepare(pool, draft, default_engine, default_preamble).await
}

#[tauri::command]
pub(crate) async fn check_exercise_cmd(
    state: State<'_, AppState>,
    scope: String,
    resource_id: String,
    default_engine: String,
    default_preamble: String,
) -> Result<Composition, String> {
    let pool = project(&state, &scope).await?;
    let plan = check_resource(&pool, &resource_id, &default_engine, &default_preamble).await?;
    project(&state, &scope).await?;
    Ok(plan)
}

#[tauri::command]
pub(crate) async fn compose_draft_cmd(
    state: State<'_, AppState>,
    scope: String,
    id: String,
    revision: i64,
    default_engine: String,
    default_preamble: String,
    edition: Option<Edition>,
) -> Result<Composition, String> {
    checked_plan(
        &state,
        &scope,
        &id,
        revision,
        &default_engine,
        &default_preamble,
        edition.unwrap_or_default(),
    )
    .await
}

async fn checked_plan(
    state: &AppState,
    scope: &str,
    id: &str,
    revision: i64,
    default_engine: &str,
    default_preamble: &str,
    edition: Edition,
) -> Result<Composition, String> {
    let pool = project(state, scope).await?;
    let payload = load(&pool, id, None).await?;
    let mut draft: Value = serde_json::from_str(&payload).map_err(|_| INVALID)?;
    if draft["revision"] != revision || draft["id"] != id {
        return Err("draft_conflict".into());
    }
    let mut refs = vec![];
    validate_nodes(&mut draft["root"], scope, &mut HashSet::new(), &mut refs)?;
    let plan = prepare_with(
        &pool,
        draft,
        default_engine,
        default_preamble,
        edition,
    )
    .await?;
    project(state, scope).await?;
    if load(&pool, id, None).await? != payload {
        return Err("draft_conflict".into());
    }
    Ok(plan)
}

fn visible<'a>(nodes: &'a Value, result: &mut Vec<&'a Value>) {
    for node in nodes.as_array().into_iter().flatten() {
        if node["visible"] == true {
            result.push(node);
            visible(&node["children"], result);
        }
    }
}

async fn prepare(
    pool: &SqlitePool,
    draft: Value,
    default_engine: &str,
    default_preamble: &str,
) -> Result<Composition, String> {
    prepare_with(
        pool,
        draft,
        default_engine,
        default_preamble,
        Edition::Student,
    )
    .await
}

async fn prepare_with(
    pool: &SqlitePool,
    draft: Value,
    default_engine: &str,
    default_preamble: &str,
    edition: Edition,
) -> Result<Composition, String> {
    if draft["schemaVersion"] != 1 {
        return Err(INVALID.into());
    }
    if edition != Edition::Student && draft["type"] != "exam" {
        return Err(INVALID.into());
    }
    let mut nodes = Vec::new();
    visible(&draft["root"], &mut nodes);
    let mut ids: HashSet<_> = nodes
        .iter()
        .filter_map(|n| n["resource"]["id"].as_str().map(str::to_owned))
        .collect();
    if let Some(id) = draft["settings"]["logoId"]
        .as_str()
        .filter(|id| !id.is_empty())
    {
        ids.insert(id.into());
    }
    let mut library = resources(pool, &ids).await?;
    let selected = identifier(&draft["preamble"])?;
    let mut preambles: HashSet<_> = library
        .values()
        .filter_map(|row| row.preamble.clone())
        .collect();
    preambles.extend([selected.to_owned(), default_preamble.to_owned()]);
    preambles.retain(|id| id != "auto" && !id.starts_with("builtin:"));
    if !preambles.is_empty() {
        library.extend(resources(pool, &preambles).await?);
    }
    let defaults = (default_engine.to_owned(), default_preamble.to_owned());
    let answer_material = if edition == Edition::Teacher {
        Some(answers::teacher_material(pool, &draft["root"]).await?)
    } else {
        None
    };
    tokio::task::spawn_blocking(move || {
        analyze_with_edition(
            &draft,
            &library,
            &defaults.0,
            &defaults.1,
            edition,
            answer_material,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Default)]
struct Analyzer {
    plan: Composition,
    answer_material: Option<AnswerMaterial>,
    stack: Vec<PathBuf>,
    images: Vec<PathBuf>,
    bibliography: HashSet<String>,
    bib_files: HashSet<PathBuf>,
    class: Option<String>,
    class_count: usize,
    engine_hint: Option<(String, Origin)>,
    native: Option<Origin>,
    bytes: usize,
    visits: usize,
}

fn engine_name(value: &str) -> Option<&str> {
    let file = value.rsplit(['/', '\\']).next()?.trim_end_matches(".exe");
    matches!(file, "xelatex" | "lualatex" | "pdflatex").then_some(file)
}

pub(super) fn validate_settings(draft: &Value) -> Result<(), &'static str> {
    grading::read(draft)?;
    hints::output(draft)?;
    page::settings(draft).map(|_| ())
}

fn analyze(
    draft: &Value,
    library: &HashMap<String, Resource>,
    default_engine: &str,
    default_pre: &str,
) -> Result<Composition, String> {
    analyze_with_edition(
        draft,
        library,
        default_engine,
        default_pre,
        Edition::Student,
        None,
    )
}

fn analyze_with_edition(
    draft: &Value,
    library: &HashMap<String, Resource>,
    default_engine: &str,
    default_pre: &str,
    edition: Edition,
    answer_material: Option<AnswerMaterial>,
) -> Result<Composition, String> {
    let mut a = Analyzer {
        answer_material,
        ..Default::default()
    };
    a.plan.edition = edition;
    a.plan.revision = super::counter(&draft["revision"])?;
    let mut nodes = vec![];
    visible(&draft["root"], &mut nodes);
    let greek = Edition::greek(draft);
    let mut printed_answers = false;
    let document = Origin {
        node_id: String::new(),
        path: None,
        line: 1,
    };
    let selected = identifier(&draft["preamble"])?;
    let settings = page::settings(draft)?;
    let hint_output = hints::output(draft)?;
    let booklet = hint_output.as_ref().is_some_and(hints::Output::booklet);
    let mut printed_hints = false;
    if let Some(settings) = &settings {
        a.package(&document, "xcolor", &[]);
        if draft["settings"]["logoId"] != "" {
            a.package(&document, "graphicx", &[]);
        }
        if settings.uses_font() {
            a.native = Some(document.clone());
        }
    }
    let mut builtins = vec![];
    if selected != "auto" {
        if selected.starts_with("builtin:") {
            if let Some(template) = preambles::get(selected) {
                a.scan(&document, template, None, true);
            } else {
                a.issue(&document, "missing", selected);
            }
        } else if let Some((text, path)) = a.external(selected, library, &document) {
            a.plan.preamble = text;
            a.plan.preamble_path = Some(path);
        }
    }
    let document_images = a.images.clone();
    let mut numbers = HashMap::new();
    let exam_labels = layout::exam_labels(draft);
    let instructions =
        grading::read(draft)?.and_then(|rules| match rules.instructions(draft, &exam_labels) {
            Ok(text) => Some(text),
            Err(reason) => {
                a.issue(&document, "gradingRules", reason);
                None
            }
        });
    for node in nodes.iter().copied() {
        let row = node["resource"]["id"]
            .as_str()
            .and_then(|id| library.get(id));
        let mut origin = Origin {
            node_id: identifier(&node["nodeId"])?.into(),
            path: None,
            line: 1,
        };
        let local = node["latex"].as_str();
        let kind = node["kind"].as_str().unwrap_or_default();
        let section = matches!(kind, "section" | "subsection");
        let heading = layout::heading(node, &mut numbers, exam_labels.get(origin.node_id.as_str()));
        if booklet && node.get("hints").is_none() {
            continue;
        }
        let mut heading = if booklet {
            let title = node["title"].as_str().unwrap_or_default().trim();
            let title = if title.is_empty() {
                hint_output
                    .as_ref()
                    .map(hints::Output::exercise_title)
                    .unwrap_or("Exercise")
            } else {
                title
            };
            let label = if node["numbered"] == true {
                format!(
                    "{}. {}",
                    numbers.get(kind).copied().unwrap_or(0),
                    layout::plain_title(title)
                )
            } else {
                layout::plain_title(title)
            };
            format!("\\par\\noindent\\textbf{{{label}}}\\par")
        } else {
            heading
        };
        let mut prefix = String::new();
        if !booklet && node["newPage"] == true && kind != "pageBreak" {
            prefix.push_str("\\clearpage\n");
        }
        if !heading.is_empty() && node["keepWithNext"] == true {
            a.package(&origin, "needspace", &[]);
            prefix.push_str("\\Needspace{4\\baselineskip}\n");
        }
        if section && node["title"].as_str().is_none_or(|s| s.trim().is_empty()) {
            a.issue(&origin, "empty", kind);
        }
        let mut root = None;
        if let Some(row) = row {
            origin.path = Some(PathBuf::from(&row.path));
            root = allowed_root(row);
            if let Some(engine) = row.engine.as_deref().and_then(engine_name) {
                a.hint(&origin, engine);
            }
            if !booklet {
                for name in row.package_names() {
                    a.package(&origin, name, &[]);
                }
            }
        }
        let image = row.filter(|r| kind == "figure" && super::is_figure_path(&r.path));
        let text: Arc<str> = if let Some(text) = local {
            if !a.accept_text(&origin, text.len(), kind) {
                continue;
            }
            Arc::from(text)
        } else if let Some(image) = image {
            let name = Path::new(&image.path)
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or(INVALID)?;
            if name.trim() != name
                || name.contains(['\\', '"', '#', '%', '{', '}', '$', '^', '~', '\r', '\n'])
            {
                a.issue(&origin, "dynamic", name);
                continue;
            }
            Arc::from(format!("\\noindent\\includegraphics[width=\\linewidth,height=.7\\textheight,keepaspectratio]{{{name}}}\\par"))
        } else if let Some(row) = row.filter(|r| is_tex_path(&r.path)) {
            let Some(source) = a.read(&origin, Path::new(&row.path)) else {
                continue;
            };
            if node["resource"]["snapshotId"]
                .as_str()
                .is_some_and(|hash| hash_content(&source) != hash)
            {
                a.issue(&origin, "changed", &row.path);
            }
            source
        } else if let Some(reference) = node.get("resource") {
            a.issue(
                &origin,
                "missing",
                reference["path"].as_str().unwrap_or_default(),
            );
            continue;
        } else {
            match kind {
                "pageBreak" => Arc::from("\\newpage"),
                "answerSpace" => Arc::from(layout::answer_space(node)),
                "section" | "subsection" => Arc::from(std::mem::take(&mut heading)),
                _ => {
                    a.issue(&origin, "empty", "");
                    continue;
                }
            }
        };
        if !heading.is_empty() {
            prefix.push_str(&heading);
            prefix.push('\n');
        }
        if let Some(engine) = tex::program(&text) {
            a.hint(&origin, engine);
        }
        let masked = tex::masked(&text);
        let bounds = match document_bounds(&masked) {
            Ok(range) => range,
            Err(error) => {
                let offset = error
                    .split("byte ")
                    .nth(1)
                    .and_then(|s| s.split(|c: char| !c.is_ascii_digit()).next()?.parse().ok())
                    .unwrap_or(0);
                a.issue(&origin.at(line_at(&text, offset)), "malformed", error);
                continue;
            }
        };
        let (before, start, end) =
            bounds.map_or((0, 0, text.len()), |[pre, from, to]| (pre, from, to));
        let body_line = line_at(&text, start);
        let original = &text[start..end];
        let mut body = if let Some(questions) = node.get("questions") {
            let Some(arranged) = questions::arrange(original, questions, &exam_labels) else {
                a.issue(&origin.at(body_line), "questions", "");
                continue;
            };
            arranged
        } else {
            original.to_owned()
        };
        if edition == Edition::ScoreSheet {
            continue;
        }
        if edition == Edition::Answers {
            match kind {
                "section" | "subsection" => {
                    if !heading.is_empty() {
                        body = std::mem::take(&mut heading);
                    }
                }
                "pageBreak" => {}
                "exercise" if editions::is_final_exercise(node) => {
                    if let Some(content) = editions::short_key_body(node, &exam_labels, greek) {
                        body = content;
                        printed_answers = true;
                    } else {
                        continue;
                    }
                }
                _ => continue,
            }
        }
        if edition == Edition::AnswerSheet {
            match kind {
                "section" | "subsection" => {
                    if !heading.is_empty() {
                        body = std::mem::take(&mut heading);
                    }
                }
                "pageBreak" => {}
                "exercise" if editions::is_final_exercise(node) => {
                    body = editions::answer_sheet_body(node, &exam_labels, greek).unwrap_or_default();
                }
                _ => continue,
            }
        }
        if matches!(edition, Edition::Student | Edition::Teacher) {
            if !booklet && node["mistakes"].get("activity").is_some() {
                let Some(content) = mistakes::render(node, original, draft) else {
                    a.issue(&origin, "mistakes", "");
                    continue;
                };
                if !content.is_empty() {
                    if !a.accept_text(&origin, content.len(), "mistakes") {
                        continue;
                    }
                    body.push_str("\n\n");
                    body.push_str(&content);
                }
            }
            if let Some(policy) = hint_output.as_ref().filter(|_| node.get("hints").is_some()) {
                let Some(content) = policy.render(node, original) else {
                    a.issue(&origin, "hints", "");
                    continue;
                };
                if booklet && content.is_empty() {
                    continue;
                }
                if !content.is_empty() {
                    if !a.accept_text(&origin, content.len(), "hints") {
                        continue;
                    }
                    printed_hints = true;
                    if booklet {
                        body = content;
                    } else {
                        body.push_str("\n\n");
                        body.push_str(&content);
                    }
                }
            }
        }
        // A booklet uses the document preamble, never the prompt's private setup.
        let bounds = bounds.filter(|_| !booklet);
        let before = if booklet { 0 } else { before };
        let mut preamble = text[..before].to_owned();
        let mut preamble_path = if bounds.is_some() {
            origin.path.clone()
        } else {
            None
        };
        // A registered figure must not fall back to a namesake in \graphicspath.
        if image.is_some() {
            a.images.clear();
        } else {
            a.images.clone_from(&document_images);
        }
        if !booklet && bounds.is_none() && image.is_none() && (row.is_some() || local.is_some()) {
            let assigned = preambles::external_selection(
                row.and_then(|r| r.preamble.clone()),
                (selected == "auto").then(|| default_pre.into()),
                row.map_or("file", |r| &r.kind),
                false,
            );
            if let Some(id) = assigned {
                if id.starts_with("builtin:") {
                    builtins.push((a.plan.parts.len(), id, origin.clone()));
                } else if let Some((content, path)) = a.external(&id, library, &origin) {
                    preamble = content;
                    preamble_path = Some(path);
                }
            }
        }
        if let Some(path) = origin.path.as_ref().and_then(|p| p.canonicalize().ok()) {
            a.stack.push(path);
        }
        if bounds.is_some() {
            let previous = a.class_count;
            a.scan(&origin, &text[..before], root.as_deref(), true);
            if a.class_count != previous + 1 {
                a.issue(&origin, "malformed", "\\documentclass");
            }
        }
        if selected == "auto"
            && builtins.is_empty()
            && a.plan.preamble.is_empty()
            && !preamble.trim().is_empty()
        {
            a.plan.preamble.clone_from(&preamble);
            a.plan.preamble_path.clone_from(&preamble_path);
            a.plan.preamble_owner.clone_from(&origin.node_id);
        }
        if body.trim().is_empty() {
            a.issue(&origin.at(body_line), "empty", "");
        }
        a.scan(&origin.at(body_line), &body, root.as_deref(), false);
        a.stack.clear();
        let node_id = origin.node_id.clone();
        a.plan.parts.push(Part {
            node_id,
            path: origin.path.clone(),
            prefix,
            body,
            body_line,
            preamble,
            preamble_path,
        });
        if edition == Edition::Teacher
            && a.append_teacher_answers(node, &origin, &exam_labels, greek)
        {
            printed_answers = true;
        }
    }
    if edition == Edition::ScoreSheet {
        let table = editions::score_sheet_table(draft, &nodes, &exam_labels, greek);
        a.scan(&document, &table, None, false);
        a.plan.parts.push(Part {
            node_id: String::new(),
            path: None,
            prefix: String::new(),
            body: table,
            body_line: 1,
            preamble: String::new(),
            preamble_path: None,
        });
    }
    if edition == Edition::Guide {
        a.issue(&document, "rubric", "missing");
    } else if matches!(edition, Edition::Teacher | Edition::Answers)
        && !printed_answers
        && !a.plan.diagnostics.iter().any(|d| d.code == "answers")
    {
        a.issue(&document, "answers", "missing");
    }
    if let Some(policy) = hint_output {
        if printed_hints {
            if let Some(first) = a.plan.parts.first_mut() {
                first.prefix.insert_str(0, &policy.instructions());
            }
        } else if booklet {
            a.issue(&document, "noHints", "");
        }
    }
    let engine = identifier(&draft["engine"])?;
    let mut chosen = a
        .engine_hint
        .as_ref()
        .map_or(default_engine, |(name, _)| name.as_str());
    if engine != "auto" {
        chosen = engine;
    } else if a.native.is_some() && chosen == "pdflatex" {
        chosen = "xelatex";
    }
    a.plan.engine = engine_name(chosen).ok_or(INVALID)?.to_string();
    if let Some((hint, origin)) = a.engine_hint.take() {
        if hint != a.plan.engine {
            a.issue(&origin, "engine", format!("{hint} / {}", a.plan.engine));
        }
    }
    if let Some(template) = preambles::get(selected) {
        a.plan.preamble = preambles::with_engine(template, &a.plan.engine);
        a.scan(
            &document,
            preambles::engine_block(&a.plan.engine),
            None,
            true,
        );
    }
    for (index, id, owner) in builtins {
        let Some(template) = preambles::get(&id) else {
            a.issue(&owner, "missing", id);
            continue;
        };
        let content = preambles::with_engine(template, &a.plan.engine);
        a.scan(
            &Origin {
                path: None,
                ..owner
            },
            &content,
            None,
            true,
        );
        a.plan.parts[index].preamble.clone_from(&content);
        if a.plan.preamble.is_empty() && selected == "auto" {
            a.plan.preamble = content;
        }
    }
    if a.plan.engine == "pdflatex" {
        if let Some(origin) = a.native.take() {
            a.issue(&origin, "engine", "fontspec / pdflatex");
        }
    }
    // Optional packages in the automatic fallback must not leak into an existing editor.
    a.plan.required.clone_from(&a.plan.packages);
    if a.plan.preamble.is_empty() {
        // A complete document needs unconditional package declarations. The
        // fragment fallback guards alphabeta behind a distribution-specific file.
        let content = if settings.is_some() {
            preambles::with_engine(
                preambles::get("builtin:article").ok_or(INVALID)?,
                &a.plan.engine,
            )
        } else {
            preambles::auto_fragment_preamble(&a.plan.engine)
        };
        a.scan(&document, &content, None, true);
        a.plan.preamble = content;
    }
    if let Some(settings) = settings {
        settings.apply(
            draft,
            &mut a,
            library,
            &document,
            instructions.as_deref().unwrap_or_default(),
            edition,
        )?;
    } else if let (Some(text), Some(first)) = (instructions, a.plan.parts.first_mut()) {
        first.prefix.insert_str(0, &text);
    }
    for reference in a
        .plan
        .references
        .iter()
        .filter(|r| !a.plan.labels.contains_key(&r.name))
    {
        a.plan.diagnostics.push(Issue {
            origin: reference.origin.clone(),
            code: "reference",
            detail: reference.name.clone(),
        });
    }
    for cite in a
        .plan
        .citations
        .iter()
        .filter(|c| !a.bibliography.contains(&c.name))
    {
        a.plan.diagnostics.push(Issue {
            origin: cite.origin.clone(),
            code: "citation",
            detail: cite.name.clone(),
        });
    }
    use sha2::{Digest, Sha256};
    // Keep the report in source order while linking to the first blocking issue.
    a.plan.first_error = a.plan.diagnostics.iter().position(|d| {
        !matches!(
            d.code,
            "changed" | "class" | "label" | "reference" | "citation" | "bibKey"
        )
    });
    a.plan.blocked = a.plan.parts.is_empty() || a.plan.first_error.is_some();
    let mut digest = Sha256::new();
    serde_json::to_writer(&mut digest, &a.plan).map_err(|e| e.to_string())?;
    for text in a.plan.files.values() {
        digest.update(hash_content(text));
    }
    // Images aren't parsed as text. Track changes without loading large binaries.
    for image in a.plan.dependencies.iter().filter(|d| d.kind == "image") {
        let metadata = image.path.metadata().map_err(|_| "draft_sources_changed")?;
        digest.update(metadata.len().to_le_bytes());
        if let Ok(time) = metadata.modified() {
            serde_json::to_writer(&mut digest, &time).map_err(|e| e.to_string())?;
        }
    }
    a.plan.fingerprint = format!("{:x}", digest.finalize());
    Ok(a.plan)
}

fn line_at(text: &str, offset: usize) -> usize {
    1 + text.bytes().take(offset).filter(|b| *b == b'\n').count()
}

fn allowed_root(row: &Resource) -> Option<PathBuf> {
    let parent = Path::new(&row.path).parent()?.canonicalize().ok()?;
    let root = row
        .folder
        .as_ref()
        .and_then(|f| fs::canonicalize(f).ok())
        .filter(|root| root.parent().is_some() && parent.starts_with(root))
        .unwrap_or(parent);
    root.parent().is_some().then_some(root)
}

impl Analyzer {
    fn scan_solution_preamble(&mut self, origin: &Origin, text: &str) {
        let masked = tex::masked(text);
        let analysis = analyze_latex_packages(&masked, 0);
        for declaration in analysis.declarations {
            let loc = origin.at(declaration.range.start.line);
            match declaration.kind {
                PackageDeclarationKind::UsePackage
                | PackageDeclarationKind::RequirePackage => {
                    self.package(&loc, &declaration.name, &declaration.options);
                }
                PackageDeclarationKind::TikzLibrary => {
                    self.package(&loc, "tikz", &[]);
                    self.plan
                        .definitions
                        .insert(format!("tikz:{}", declaration.name), declaration.raw);
                }
                _ => {}
            }
        }
        for command in tex::commands(&masked, text) {
            let loc = origin.at(command.line);
            let value = command.value.trim();
            let name = command.name;
            if !tex::definition(name) && name != "setmainfont" {
                continue;
            }
            let key = if name == "setmainfont" {
                self.native.get_or_insert_with(|| loc.clone());
                name.into()
            } else if matches!(name, "definecolor" | "colorlet") {
                format!("color:{value}")
            } else {
                value.to_string()
            };
            if self
                .plan
                .definitions
                .get(&key)
                .is_some_and(|existing| existing != command.code)
            {
                self.issue(&loc, "definition", key);
            } else {
                self.plan.definitions.insert(key, command.code.into());
            }
        }
    }

    fn append_teacher_answers(
        &mut self,
        node: &Value,
        origin: &Origin,
        labels: &HashMap<&str, String>,
        greek: bool,
    ) -> bool {
        if !node["answers"]["methods"]
            .as_array()
            .is_some_and(|methods| !methods.is_empty())
        {
            return false;
        }
        let material = self.answer_material.take();
        if material
            .as_ref()
            .is_some_and(|material| material.stale.contains(&origin.node_id))
        {
            self.issue(origin, "answers", "stale");
            self.answer_material = material;
            return false;
        }
        let ordered = editions::ordered_methods(node, labels, greek);
        let mut printed = false;
        for (label, method) in ordered {
            let kind = method["kind"].as_str().unwrap_or_default();
            let heading = editions::teacher_heading(label.as_deref(), method, greek);
            let prefix = format!(
                "\\par\\medskip\\noindent\\textbf{{{heading}}}\\par\\smallskip\n"
            );
            if kind == "short" {
                let Some(text) = method["text"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                if !self.accept_text(origin, text.len(), "answers") {
                    continue;
                }
                let body = text.to_owned();
                let sol_origin = Origin {
                    node_id: origin.node_id.clone(),
                    path: origin.path.clone(),
                    line: 1,
                };
                self.scan(&sol_origin, &body, None, false);
                self.plan.parts.push(Part {
                    node_id: origin.node_id.clone(),
                    path: origin.path.clone(),
                    prefix,
                    body,
                    body_line: 1,
                    preamble: String::new(),
                    preamble_path: None,
                });
                printed = true;
                continue;
            }
            let id = method["id"].as_str().unwrap_or_default();
            let Some(file) = material.as_ref().and_then(|m| m.files.get(id)).cloned() else {
                self.issue(origin, "answers", "stale");
                continue;
            };
            if !self.accept_text(origin, file.content.len(), "answers") {
                continue;
            }
            let masked = tex::masked(&file.content);
            let bounds = match document_bounds(&masked) {
                Ok(bounds) => bounds,
                Err(_) => {
                    self.issue(origin, "answers", "invalid");
                    continue;
                }
            };
            let (preamble, body) = match bounds {
                Some([pre, from, to]) => (
                    file.content[..pre].to_owned(),
                    file.content[from..to].to_owned(),
                ),
                None => (String::new(), file.content.clone()),
            };
            if body.trim().is_empty() {
                self.issue(origin, "answers", "empty");
                continue;
            }
            let path = match file.path.canonicalize() {
                Ok(path) if path.is_file() => path,
                _ => {
                    self.issue(origin, "answers", "missing");
                    continue;
                }
            };
            if !self.plan.files.contains_key(&path) {
                self.plan
                    .files
                    .insert(path.clone(), Arc::from(file.content.as_str()));
            }
            let root = path.parent().filter(|parent| parent.parent().is_some());
            let sol_origin = Origin {
                node_id: origin.node_id.clone(),
                path: Some(path.clone()),
                line: 1,
            };
            self.stack.push(path.clone());
            if !preamble.trim().is_empty() {
                self.scan_solution_preamble(&sol_origin, &preamble);
            }
            self.scan(&sol_origin, &body, root, false);
            self.stack.clear();
            let preamble_path = (!preamble.trim().is_empty()).then(|| path.clone());
            self.plan.parts.push(Part {
                node_id: origin.node_id.clone(),
                path: Some(path),
                prefix,
                body,
                body_line: 1,
                preamble,
                preamble_path,
            });
            printed = true;
        }
        self.answer_material = material;
        printed
    }

    fn issue(&mut self, origin: &Origin, code: &'static str, detail: impl Into<String>) {
        self.plan.diagnostics.push(Issue {
            origin: origin.clone(),
            code,
            detail: detail.into(),
        });
    }

    fn hint(&mut self, origin: &Origin, engine: &str) {
        if let Some((prior, _)) = &self.engine_hint {
            if prior != engine {
                self.issue(origin, "engine", format!("{prior} / {engine}"));
            }
        } else {
            self.engine_hint = Some((engine.to_owned(), origin.clone()));
        }
    }

    fn package(&mut self, origin: &Origin, name: &str, options: &[String]) {
        if name.is_empty() {
            return;
        }
        if matches!(name, "fontspec" | "unicode-math" | "polyglossia") {
            self.native.get_or_insert_with(|| origin.clone());
        }
        for (one, two) in [
            ("color", "xcolor"),
            ("subfigure", "subcaption"),
            ("natbib", "biblatex"),
            ("babel", "polyglossia"),
        ] {
            if (name == one && self.plan.packages.contains_key(two))
                || (name == two && self.plan.packages.contains_key(one))
            {
                self.issue(origin, "packages", format!("{one} / {two}"));
            }
        }
        let current = self.plan.packages.entry(name.to_string()).or_default();
        for option in options {
            if current.contains(option) {
                continue;
            }
            if let Some(old) = current.iter().find(|old| {
                old.split('=').next() == option.split('=').next()
                    || matches!(
                        (old.as_str(), option.as_str()),
                        ("draft", "final")
                            | ("final", "draft")
                            | ("inline", "display")
                            | ("display", "inline")
                    )
            }) {
                let detail = format!("{name}: {old} / {option}");
                self.issue(origin, "packages", detail);
                return;
            }
            current.push(option.clone());
        }
    }

    const LIMIT: usize = 32 * 1024 * 1024;
    const MAX_FILE: usize = 4 * 1024 * 1024;

    // Local edits and repeated inputs share the same composition budget.
    fn accept_text(&mut self, origin: &Origin, size: usize, name: &str) -> bool {
        if self.bytes > Self::LIMIT {
            return false;
        }
        self.bytes += size;
        if size > Self::MAX_FILE || self.bytes > Self::LIMIT {
            self.issue(origin, "limit", name);
            return false;
        }
        true
    }

    fn read(&mut self, origin: &Origin, path: &Path) -> Option<Arc<str>> {
        if self.bytes > Self::LIMIT {
            return None;
        }
        let text = if let Some(text) = self.plan.files.get(path) {
            text.clone()
        } else {
            let mut text = String::new();
            if !path.is_file()
                || fs::File::open(path)
                    .and_then(|f| f.take(Self::MAX_FILE as u64 + 1).read_to_string(&mut text))
                    .is_err()
            {
                self.issue(origin, "missing", path.display().to_string());
                return None;
            }
            Arc::<str>::from(text)
        };
        if !self.accept_text(origin, text.len(), &path.to_string_lossy()) {
            return None;
        }
        self.plan.files.insert(path.to_owned(), text.clone());
        Some(text)
    }

    fn external(
        &mut self,
        id: &str,
        library: &HashMap<String, Resource>,
        owner: &Origin,
    ) -> Option<(String, PathBuf)> {
        let Some(row) = library
            .get(id)
            .filter(|r| r.kind == "preamble" && is_tex_path(&r.path))
        else {
            self.issue(owner, "missing", id);
            return None;
        };
        let path = PathBuf::from(&row.path);
        let origin = Origin {
            path: Some(path.clone()),
            line: 1,
            ..owner.clone()
        };
        let text = self.read(&origin, &path)?;
        let masked = tex::masked(&text);
        if !matches!(document_bounds(&masked), Ok(None)) || masked.trim().is_empty() {
            self.issue(&origin, "malformed", id);
        }
        self.plan.dependencies.push(Dependency {
            origin: owner.clone(),
            kind: "preamble",
            argument: id.into(),
            path: path.clone(),
        });
        if let Ok(actual) = path.canonicalize() {
            self.stack.push(actual);
        }
        let previous = self.class_count;
        self.scan(&origin, &text, allowed_root(row).as_deref(), true);
        if self.class_count != previous + 1 {
            self.issue(&origin, "malformed", "\\documentclass");
        }
        self.stack.clear();
        Some((text.to_string(), path))
    }

    fn scan(&mut self, origin: &Origin, text: &str, root: Option<&Path>, preamble: bool) {
        let masked = tex::masked(text);
        let analysis = analyze_latex_packages(&masked, 0);
        for d in analysis.declarations {
            let loc = origin.at(d.range.start.line);
            match d.kind {
                PackageDeclarationKind::DocumentClass => {
                    if !preamble {
                        self.issue(&loc, "malformed", d.raw);
                        continue;
                    }
                    self.class_count += 1;
                    self.local_module(&loc, root, "class", &d.name);
                    let mut options = d.options;
                    options.sort();
                    let class = format!("{}[{}]", d.name, options.join(","));
                    if self
                        .class
                        .as_ref()
                        .is_some_and(|previous| previous != &class)
                    {
                        self.issue(
                            &loc,
                            "class",
                            format!("{} / {class}", self.class.as_deref().unwrap_or_default()),
                        );
                    } else {
                        self.class = Some(class);
                    }
                }
                PackageDeclarationKind::RequirePackage | PackageDeclarationKind::UsePackage => {
                    if !preamble {
                        self.issue(&loc, "malformed", &d.raw);
                    }
                    self.package(&loc, &d.name, &d.options);
                    self.local_module(&loc, root, "package", &d.name);
                }
                PackageDeclarationKind::TikzLibrary => {
                    self.package(&loc, "tikz", &[]);
                    self.plan
                        .definitions
                        .insert(format!("tikz:{}", d.name), d.raw);
                }
                _ => {}
            }
        }
        for command in tex::commands(&masked, text) {
            let loc = origin.at(command.line);
            let value = command.value.trim();
            let name = command.name;
            if tex::definition(name) || name == "setmainfont" {
                let key = if name == "setmainfont" {
                    self.native.get_or_insert_with(|| loc.clone());
                    name.into()
                } else if matches!(name, "definecolor" | "colorlet") {
                    format!("color:{value}")
                } else {
                    value.to_string()
                };
                if self
                    .plan
                    .definitions
                    .get(&key)
                    .is_some_and(|existing| existing != command.code)
                {
                    self.issue(&loc, "definition", key);
                } else {
                    self.plan.definitions.insert(key, command.code.into());
                }
                continue;
            }
            match name {
                "begin" => match value {
                    "document" => self.issue(&loc, "malformed", command.code),
                    "tikzpicture" => self.package(&loc, "tikz", &[]),
                    "align" | "align*" | "cases" | "matrix" | "gather" | "gather*" | "split"
                    | "pmatrix" => self.package(&loc, "amsmath", &[]),
                    "tblr" | "longtblr" => self.package(&loc, "tabularray", &[]),
                    "longtable" | "tabularx" => self.package(&loc, value, &[]),
                    _ => {}
                },
                "graphicspath" => {
                    if let Some(dir) = origin.path.as_deref().and_then(Path::parent) {
                        self.images = value
                            .split('}')
                            .filter_map(|s| s.trim().strip_prefix('{'))
                            .map(|s| dir.join(s))
                            .collect();
                    }
                }
                "input" | "include" | "includegraphics" | "addbibresource" | "bibliography" => {
                    if name == "includegraphics" {
                        self.package(&loc, "graphicx", &[]);
                    }
                    if name == "bibliography" {
                        for item in value.split(',') {
                            self.dependency(&loc, root, name, item.trim(), preamble);
                        }
                    } else {
                        self.dependency(&loc, root, name, value, preamble);
                    }
                }
                "label" => {
                    if self.plan.labels.contains_key(value) {
                        self.issue(&loc, "label", value);
                    } else {
                        self.plan.labels.insert(value.into(), loc);
                    }
                }
                "bibitem" => self.bib_key(&loc, value),
                _ => {
                    let uses = if name.contains("cite") {
                        &mut self.plan.citations
                    } else {
                        &mut self.plan.references
                    };
                    for part in value.split(',').map(str::trim).filter(|v| *v != "*") {
                        uses.push(Use {
                            origin: loc.clone(),
                            name: part.into(),
                        });
                    }
                }
            }
        }
    }

    fn bib_key(&mut self, origin: &Origin, key: &str) {
        if !self.bibliography.insert(key.into()) {
            self.issue(origin, "bibKey", key);
        }
    }

    // A bare module name can refer to an installed TeX package. Follow it
    // only when there is a local file; explicit paths must always resolve.
    fn local_module(&mut self, origin: &Origin, root: Option<&Path>, kind: &str, name: &str) {
        let ext = if kind == "class" { "cls" } else { "sty" };
        let local = self
            .stack
            .first()
            .and_then(|path| path.parent())
            .is_some_and(|dir| {
                !name.contains(['/', '\\', ':']) && dir.join(format!("{name}.{ext}")).is_file()
            });
        if local || name.contains(['/', '\\']) || name.ends_with(&format!(".{ext}")) {
            self.dependency(origin, root, kind, name, true);
        }
    }

    fn dependency(
        &mut self,
        origin: &Origin,
        root: Option<&Path>,
        name: &str,
        raw: &str,
        preamble: bool,
    ) {
        self.visits += 1;
        if self.visits > 4096 || self.stack.len() >= 32 {
            if self.visits <= 4097 {
                self.issue(origin, "limit", raw);
            }
            return;
        }
        let (kind, extensions): (_, &[&str]) = match name {
            "includegraphics" => ("image", &["pdf", "png", "jpg", "jpeg", "eps", "svg"]),
            "bibliography" | "addbibresource" => ("bibliography", &["bib"]),
            "include" => ("include", &["tex"]),
            "class" => ("class", &["cls"]),
            "package" => ("package", &["sty"]),
            _ => ("input", &["tex"]),
        };
        let arg = raw.trim_matches('"');
        let Some((dir, root)) = origin.path.as_deref().and_then(Path::parent).zip(root) else {
            self.issue(origin, "missing", raw);
            return;
        };
        if arg.starts_with("//") {
            self.issue(origin, "outside", raw);
            return;
        }
        if arg.is_empty() || arg.contains(['\\', '#', '{', '}', '$']) {
            self.issue(origin, "dynamic", raw);
            return;
        }
        let mut path = None;
        let extra = if kind == "image" {
            self.images.as_slice()
        } else {
            &[]
        };
        // TeX normally resolves nested paths relative to the main input file.
        let main = self
            .stack
            .first()
            .and_then(|path| path.parent())
            .filter(|p| *p != dir);
        for base in main
            .into_iter()
            .chain(std::iter::once(dir))
            .chain(extra.iter().map(PathBuf::as_path))
        {
            for ext in extensions {
                let file = base.join(arg);
                let candidate = match file.extension() {
                    None => file.with_extension(ext),
                    Some(e) if e.eq_ignore_ascii_case(ext) => file,
                    _ => continue,
                };
                if let Ok(actual) = fs::canonicalize(candidate) {
                    if !actual.starts_with(root)
                        || !actual
                            .extension()
                            .is_some_and(|e| e.eq_ignore_ascii_case(ext))
                    {
                        self.issue(origin, "outside", raw);
                        return;
                    }
                    if actual.is_file() {
                        path = Some(actual);
                        break;
                    }
                }
            }
            if path.is_some() {
                break;
            }
        }
        let Some(path) = path else {
            self.issue(origin, "missing", raw);
            return;
        };
        self.plan.dependencies.push(Dependency {
            origin: origin.clone(),
            kind,
            argument: raw.into(),
            path: path.clone(),
        });
        if kind == "image" || (kind == "bibliography" && !self.bib_files.insert(path.clone())) {
            return;
        }
        if self.stack.contains(&path) {
            self.issue(origin, "cycle", raw);
            return;
        }
        let nested = Origin {
            node_id: origin.node_id.clone(),
            path: Some(path.clone()),
            line: 1,
        };
        let Some(text) = self.read(&nested, &path) else {
            return;
        };
        if kind == "bibliography" {
            let bib = parse_bibliography(&text);
            let mut last = 0;
            let mut line = 1;
            for entry in bib.entries {
                line += text[last..entry.byte_start]
                    .bytes()
                    .filter(|b| *b == b'\n')
                    .count();
                last = entry.byte_start;
                self.bib_key(&nested.at(line), &entry.citation_key);
            }
            for error in bib.diagnostics {
                self.issue(
                    &nested.at(line_at(&text, error.byte_start)),
                    "bib",
                    error.message,
                );
            }
        } else {
            self.stack.push(path);
            self.scan(&nested, &text, Some(root), preamble);
            self.stack.pop();
        }
    }
}
