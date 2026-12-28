//! Materialize a checked draft. Input paths always come from the analyzer.
use super::*;
use crate::package_studio::{
    apply_plan_to_source, builders::BuilderPackageRequirement, minimal_source_edit,
    plan_apply_builder_configuration, ApplyBuilderConfigurationRequest, TextEdit,
};
use serde::Deserialize;
use std::io;

#[cfg(test)]
mod tests;

#[derive(Deserialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub(crate) enum Destination {
    Insert {
        path: PathBuf,
        source: String,
        start: usize,
        end: usize,
    },
    Single {
        path: PathBuf,
        collection: String,
    },
    Multiple {
        folder: PathBuf,
        collection: String,
    },
}

#[derive(Serialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub(crate) enum Outcome {
    Insert {
        body: String,
        setup: Option<TextEdit>,
    },
    Saved {
        path: PathBuf,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request {
    scope: String,
    id: String,
    revision: i64,
    default_engine: String,
    default_preamble: String,
    fingerprint: String,
    destination: Destination,
}

#[tauri::command]
pub(crate) async fn draft_output_cmd(
    state: State<'_, AppState>,
    request: Request,
) -> Result<Outcome, String> {
    let Request {
        scope,
        id,
        revision,
        default_engine,
        default_preamble,
        fingerprint,
        destination,
    } = request;
    let plan = checked_plan(
        &state,
        &scope,
        &id,
        revision,
        &default_engine,
        &default_preamble,
    )
    .await?;
    if plan.fingerprint != fingerprint {
        return Err("draft_sources_changed".into());
    }
    let product = tokio::task::spawn_blocking(move || render(&plan, destination))
        .await
        .map_err(|e| e.to_string())??;
    let guard = state.db_manager.lock().await;
    let db = guard
        .as_ref()
        .filter(|db| db.path == scope)
        .ok_or("draft_database_changed")?;
    match product {
        Product::Editor { body, setup } => {
            if latest(&db.pool, &id).await? != revision {
                return Err("draft_conflict".into());
            }
            Ok(Outcome::Insert { body, setup })
        }
        Product::Files(files) => {
            let path = publish(&db.pool, &id, revision, files).await?;
            Ok(Outcome::Saved { path })
        }
    }
}

async fn latest(pool: &SqlitePool, id: &str) -> Result<i64, String> {
    sqlx::query_scalar(
        "SELECT revision FROM creator_revisions WHERE draft_id=? ORDER BY revision DESC LIMIT 1",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .map_err(message)
}

enum Product {
    Editor {
        body: String,
        setup: Option<TextEdit>,
    },
    Files(Files),
}

struct Files {
    main: PathBuf,
    collection: String,
    engine: String,
    multiple: bool,
    document: String,
    parts: Vec<String>,
    assets: BTreeMap<PathBuf, String>,
}

struct Renderer<'a> {
    plan: &'a Composition,
    directory: PathBuf,
    multiple: bool,
    assets: BTreeMap<PathBuf, String>,
}

fn output_error(error: io::Error) -> String {
    if error.kind() == io::ErrorKind::AlreadyExists {
        "RESOURCE_EXISTS".into()
    } else {
        error.to_string()
    }
}

fn checked_path(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("draft_path".into());
    }
    let parent = path
        .parent()
        .ok_or("draft_path")?
        .canonicalize()
        .map_err(output_error)?;
    if !parent.is_dir() {
        return Err("draft_path".into());
    }
    Ok(parent.join(path.file_name().ok_or("draft_path")?))
}

fn relative_name(directory: &Path, path: &Path) -> Result<String, String> {
    let dir = directory.canonicalize().map_err(|_| "draft_path")?;
    let relative = pathdiff::diff_paths(path, dir)
        .filter(|p| p.is_relative())
        .ok_or("draft_path")?;
    let name = relative
        .to_str()
        .ok_or("draft_path")?
        .replace(std::path::MAIN_SEPARATOR, "/");
    if name.contains(['%', '#', '{', '}', '"', '\\', '\n', '\r', '$', '~', '^']) {
        return Err("draft_path".into());
    }
    Ok(name)
}

#[derive(Serialize)]
pub(crate) struct BasketSource {
    path: String,
    packages: Vec<String>,
}

// Use the same typed and JSON requirements even for unloaded collections.
async fn basket_sources(
    pool: &SqlitePool,
    ids: &HashSet<String>,
) -> Result<HashMap<String, BasketSource>, String> {
    Ok(resources(pool, ids)
        .await?
        .into_iter()
        .filter(|(_, row)| is_tex_path(&row.path))
        .map(|(id, row)| {
            let packages = row.package_names().map(str::to_owned).collect();
            let path = row.path;
            (id, BasketSource { path, packages })
        })
        .collect())
}

#[tauri::command]
pub(crate) async fn basket_sources_cmd(
    state: State<'_, AppState>,
    scope: String,
    ids: HashSet<String>,
) -> Result<HashMap<String, BasketSource>, String> {
    let rows = basket_sources(&project(&state, &scope).await?, &ids).await?;
    project(&state, &scope).await?;
    Ok(rows)
}

// Resolve file references from the registered source, never from arbitrary IPC text.
#[tauri::command]
pub(crate) async fn basket_body_cmd(
    state: State<'_, AppState>,
    scope: String,
    id: String,
    path: PathBuf,
    target: PathBuf,
    source: String,
) -> Result<String, String> {
    let pool = project(&state, &scope).await?;
    let draft = json!({"schemaVersion":1,"engine":"auto","preamble":"auto","revision":0,"root":[
        {"nodeId":"basket","visible":true,"resource":{"id":id}}
    ]});
    let plan = prepare(&pool, draft, "xelatex", "auto").await?;
    project(&state, &scope).await?;
    if plan.files.get(&path).map(AsRef::as_ref) != Some(source.as_str()) {
        return Err("draft_sources_changed".into());
    }
    let part = plan
        .parts
        .first()
        .filter(|part| part.path.as_ref() == Some(&path) && !plan.blocked)
        .ok_or("draft_blocked")?;
    let mut renderer = Renderer {
        plan: &plan,
        directory: target.parent().ok_or("draft_path")?.to_owned(),
        multiple: false,
        assets: BTreeMap::new(),
    };
    renderer.rewrite(
        &part.body,
        &Origin {
            node_id: part.node_id.clone(),
            path: part.path.clone(),
            line: part.body_line,
        },
        0,
    )
}

// The quick basket's linked mode must keep a live reference. A full document
// needs the separate fragment produced by the multi-file draft destination.
#[tauri::command]
pub(crate) fn basket_input_cmd(
    source: String,
    path: PathBuf,
    target: PathBuf,
) -> Result<String, String> {
    let masked = tex::masked(&source);
    if !matches!(document_bounds(&masked), Ok(None))
        || masked.trim().is_empty()
        || analyze_latex_packages(&masked, 0)
            .declarations
            .iter()
            .any(|d| {
                matches!(
                    d.kind,
                    PackageDeclarationKind::DocumentClass
                        | PackageDeclarationKind::RequirePackage
                        | PackageDeclarationKind::UsePackage
                )
            })
    {
        return Err("inputDocument".into());
    }
    let path = path.canonicalize().map_err(output_error)?;
    let dir = target.parent().ok_or("draft_path")?;
    if dir.canonicalize().ok().as_deref() != path.parent()
        && tex::commands(&masked, &source).any(|c| {
            matches!(
                c.name,
                "input" | "include" | "includegraphics" | "bibliography" | "addbibresource"
            )
        })
    {
        return Err("draft_path".into());
    }
    Ok(format!("\\input{{\"{}\"}}", relative_name(dir, &path)?))
}

fn render(plan: &Composition, destination: Destination) -> Result<Product, String> {
    if plan.blocked {
        return Err("draft_blocked".into());
    }
    let multiple = matches!(destination, Destination::Multiple { .. });
    let main = match &destination {
        Destination::Multiple { folder, .. } => checked_path(folder)?.join("main.tex"),
        Destination::Single { path, .. } if path.to_str().is_some_and(is_tex_path) => {
            checked_path(path)?
        }
        Destination::Insert { path, .. } => path.clone(),
        _ => return Err("draft_path".into()),
    };
    let directory = main.parent().ok_or("draft_path")?.to_owned();
    let mut renderer = Renderer {
        plan,
        directory,
        multiple,
        assets: BTreeMap::new(),
    };
    renderer.local_modules()?;
    let mut front = String::new();
    if let Some(page) = &plan.page {
        if let Some(path) = &page.logo {
            let logo = renderer.asset(path)?;
            front.push_str(&format!("\\par\\noindent\\includegraphics[width=.24\\linewidth,height=14mm,keepaspectratio]{{{logo}}}\\par\\smallskip\n"));
        }
        front.push_str(&page.front);
    }
    let mut parts = Vec::new();
    let mut preambles = vec![];
    if plan.preamble_owner.is_empty() && plan.preamble_path.is_some() {
        let origin = Origin {
            node_id: String::new(),
            path: plan.preamble_path.clone(),
            line: 1,
        };
        preambles.push(renderer.rewrite(&plan.preamble, &origin, 0)?);
    }
    for part in &plan.parts {
        let origin = Origin {
            node_id: part.node_id.clone(),
            path: part.path.clone(),
            line: part.body_line,
        };
        let text = renderer.rewrite(&part.body, &origin, 0)?;
        // Generated headings must not shift source line numbers during dependency resolution.
        parts.push(format!("{}{}", part.prefix, text.trim()));
        if !part.preamble.is_empty() {
            let origin = Origin {
                path: part.preamble_path.clone(),
                line: 1,
                ..origin
            };
            preambles.push(renderer.rewrite(&part.preamble, &origin, 0)?);
        }
    }
    if let Destination::Insert {
        source, start, end, ..
    } = &destination
    {
        let [boundary, first, last] =
            document_bounds(&tex::masked(source))?.ok_or("draft_position")?;
        if *start < first || *end > last || start > end || source.get(*start..*end).is_none() {
            return Err("draft_position".into());
        }
        let original = &source[..boundary];
        let proposed = merge_setup(plan, original, &preambles, true)?;
        let mut body = format!("{front}{}\n", parts.join("\n\n"));
        let mut setup = minimal_source_edit(original, &proposed);
        if source.contains("\r\n") {
            let crlf = |s: &str| s.replace("\r\n", "\n").replace('\n', "\r\n");
            body = crlf(&body);
            if let Some(edit) = &mut setup {
                edit.replacement = crlf(&edit.replacement);
            }
        }
        return Ok(Product::Editor { body, setup });
    }
    let collection = match destination {
        Destination::Single { collection, .. } | Destination::Multiple { collection, .. } => {
            collection
        }
        _ => return Err(INVALID.into()),
    };
    let origin = Origin {
        node_id: plan.preamble_owner.clone(),
        path: plan.preamble_path.clone(),
        line: 1,
    };
    let selected = renderer.rewrite(&plan.preamble, &origin, 0)?;
    let preamble = merge_setup(plan, &selected, &preambles, false)?;
    let body = if multiple {
        (1..=parts.len())
            .map(|n| format!("\\input{{parts/{n:03}.tex}}"))
            .collect::<Vec<_>>()
            .join("\n\n")
    } else {
        parts.join("\n\n")
    };
    let document = format!(
        "% !TeX program = {}\n{}\n\n\\begin{{document}}\n\n{front}{body}\n\n\\end{{document}}\n",
        plan.engine,
        preamble.trim_end()
    );
    Ok(Product::Files(Files {
        main,
        collection,
        engine: plan.engine.clone(),
        multiple,
        document,
        parts,
        assets: renderer.assets,
    }))
}

impl Renderer<'_> {
    fn local_modules(&mut self) -> Result<(), String> {
        for dep in &self.plan.dependencies {
            if !matches!(dep.kind, "class" | "package") {
                continue;
            }
            // Renaming modules can break \ProvidesPackage and relative imports.
            if dep.argument.contains('/')
                || (!self.multiple && dep.path.parent() != Some(&self.directory))
                || self.plan.dependencies.iter().any(|d| {
                    d.origin.path.as_ref() == Some(&dep.path)
                        && !matches!(d.kind, "class" | "package")
                })
            {
                return Err("draft_module".into());
            }
            if self.multiple {
                let name = dep
                    .path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .ok_or("draft_path")?
                    .to_owned();
                if self
                    .assets
                    .iter()
                    .any(|(path, file)| file.eq_ignore_ascii_case(&name) && path != &dep.path)
                {
                    return Err("draft_module".into());
                }
                self.assets.insert(dep.path.clone(), name);
            }
        }
        Ok(())
    }

    fn asset(&mut self, path: &Path) -> Result<String, String> {
        if self.multiple {
            let n = self.assets.len() + 1;
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .ok_or("draft_path")?;
            return Ok(self
                .assets
                .entry(path.to_owned())
                .or_insert_with(|| format!("assets/{n:03}.{ext}"))
                .clone());
        }
        relative_name(&self.directory, path)
    }

    // Rewrite parsed commands only. An identical path inside a comment, macro
    // example or verbatim block must never become an active file reference.
    fn rewrite(&mut self, source: &str, origin: &Origin, depth: usize) -> Result<String, String> {
        if depth > 32 {
            return Err("draft_blocked".into());
        }
        let masked = tex::masked(source);
        if masked.contains("\\endinput")
            || (depth > 0 && !matches!(document_bounds(&masked), Ok(None)))
        {
            return Err("draft_dynamic".into());
        }
        let mut out = String::new();
        let mut last = 0;
        for cmd in tex::commands(&masked, source) {
            if tex::definition(cmd.name) {
                let inner = &masked[cmd.start + 1..cmd.start + cmd.code.len()];
                if tex::commands(inner, inner).any(|c| {
                    matches!(
                        c.name,
                        "input" | "include" | "includegraphics" | "addbibresource" | "bibliography"
                    )
                }) {
                    return Err("draft_dynamic".into());
                }
            }
            let kind = match cmd.name {
                "input" => "input",
                "include" => "include",
                "includegraphics" => "image",
                "addbibresource" | "bibliography" => "bibliography",
                "graphicspath" => "search",
                _ => continue,
            };
            if cmd.start < last {
                return Err("draft_dynamic".into());
            }
            out.push_str(&source[last..cmd.start]);
            last = cmd.start + cmd.code.len();
            if kind == "search" {
                continue;
            }
            let args = if cmd.name == "bibliography" {
                cmd.value.split(',').collect()
            } else {
                vec![cmd.value.as_str()]
            };
            let mut paths = Vec::new();
            for arg in args {
                let dep = self
                    .plan
                    .dependencies
                    .iter()
                    .find(|d| {
                        d.origin.node_id == origin.node_id
                            && d.origin.path == origin.path
                            && d.origin.line == origin.line + cmd.line - 1
                            && d.kind == kind
                            && d.argument == arg.trim()
                    })
                    .ok_or("draft_dynamic")?;
                if matches!(kind, "input" | "include") {
                    let nested = self
                        .plan
                        .files
                        .get(&dep.path)
                        .ok_or("draft_sources_changed")?;
                    let child = Origin {
                        node_id: origin.node_id.clone(),
                        path: Some(dep.path.clone()),
                        line: 1,
                    };
                    let text = self.rewrite(nested, &child, depth + 1)?;
                    if kind == "include" {
                        out.push_str("\n\\clearpage\n");
                    }
                    out.push_str(&text);
                    if !text.ends_with('\n') {
                        out.push('\n');
                    }
                    if kind == "include" {
                        out.push_str("\\clearpage\n");
                    }
                } else {
                    let mut path = self.asset(&dep.path)?;
                    if cmd.name == "bibliography" {
                        if path.contains([',', ' ']) {
                            return Err("draft_path".into());
                        }
                        path.truncate(path.len() - 4);
                    }
                    paths.push(path);
                }
            }
            if !paths.is_empty() {
                out.push_str(&cmd.code[..cmd.argument]);
                out.push('{');
                out.push_str(&paths.join(","));
                out.push('}');
            }
        }
        out.push_str(&source[last..]);
        Ok(out)
    }
}

fn merge_setup(
    plan: &Composition,
    base: &str,
    others: &[String],
    editor: bool,
) -> Result<String, String> {
    let analysis = analyze_latex_packages(&tex::masked(base), 0);
    if analysis.document_class.is_none() {
        return Err("draft_preamble".into());
    }
    let mut requirements = vec![];
    let mut required = plan.required.clone();
    if let Some(page) = plan.page.as_ref().filter(|_| !editor) {
        for name in &page.packages {
            required.entry((*name).into()).or_default();
        }
    }
    for (name, options) in &required {
        if let Some(current) = analysis.declarations.iter().find(|d| {
            matches!(
                d.kind,
                PackageDeclarationKind::UsePackage | PackageDeclarationKind::RequirePackage
            ) && d.name == *name
        }) {
            if !options.iter().all(|o| current.options.contains(o)) {
                return Err(format!("draft_options: {name}"));
            }
        } else {
            requirements.push(BuilderPackageRequirement {
                package_id: name.clone(),
                options: options.clone(),
            });
        }
    }
    let changes = plan_apply_builder_configuration(ApplyBuilderConfigurationRequest {
        source: base.into(),
        revision: 0,
        enabled: true,
        builder_id: "creator".into(),
        managed_package_ids: vec![],
        requirements,
        generated_blocks: vec![],
    })?;
    if let Some(error) = changes.diagnostics.iter().find(|d| {
        matches!(
            d.severity,
            crate::package_studio::PackageDiagnosticSeverity::Error
        )
    }) {
        return Err(error.message.clone());
    }
    let mut result = apply_plan_to_source(base, &changes.edits)?;
    let mut known = HashMap::new();
    for (index, text) in std::iter::once(base)
        .chain(others.iter().map(String::as_str))
        .enumerate()
    {
        let masked = tex::masked(text);
        for cmd in tex::commands(&masked, text) {
            let key = match cmd.name {
                "setmainfont" if !editor => "font".to_owned(),
                "addbibresource" => format!("bib:{}", cmd.value),
                "definecolor" | "colorlet" => format!("color:{}", cmd.value),
                name if tex::definition(name) => cmd.value,
                _ => continue,
            };
            if let Some(prior) = known.insert(key.clone(), cmd.code.to_owned()) {
                if prior != cmd.code {
                    return Err(format!("draft_definition: {key}"));
                }
            } else if index > 0 {
                result.push('\n');
                result.push_str(cmd.code);
                result.push('\n');
            }
        }
    }
    for (name, code) in &plan.definitions {
        if name.starts_with("tikz:") && !result.contains(code) {
            result.push_str(&format!("\n{code}\n"));
        }
    }
    if let Some(page) = plan.page.as_ref().filter(|_| !editor) {
        result.push('\n');
        result.push_str(&page.setup);
    }
    Ok(result)
}

// Keep only paths actually created by this attempt. A rollback must not
// recursively remove another application's files or a pre-existing directory.
#[derive(Default)]
struct Pending {
    files: Vec<PathBuf>,
    directories: Vec<PathBuf>,
}

impl Drop for Pending {
    fn drop(&mut self) {
        for path in self.files.iter().rev() {
            let _ = fs::remove_file(path);
        }
        for path in self.directories.iter().rev() {
            let _ = fs::remove_dir(path);
        }
    }
}

impl Pending {
    fn directory(&mut self, path: &Path) -> Result<(), String> {
        fs::create_dir(path).map_err(output_error)?;
        self.directories.push(path.to_owned());
        Ok(())
    }

    fn text(&mut self, path: &Path, text: &str) -> Result<(), String> {
        crate::write_new_resource(path, text).map_err(output_error)?;
        self.files.push(path.to_owned());
        Ok(())
    }
}

fn write_files(files: Files) -> Result<Pending, String> {
    let mut pending = Pending::default();
    if files.multiple {
        let root = files.main.parent().ok_or("draft_path")?;
        pending.directory(root)?;
        pending.directory(&root.join("parts"))?;
        if files
            .assets
            .values()
            .any(|name| name.starts_with("assets/"))
        {
            pending.directory(&root.join("assets"))?;
        }
        for (index, part) in files.parts.iter().enumerate() {
            pending.text(
                &root.join(format!("parts/{:03}.tex", index + 1)),
                &format!("{part}\n"),
            )?;
        }
        for (source, name) in &files.assets {
            if source.canonicalize().map_err(output_error)? != *source || !source.is_file() {
                return Err("draft_sources_changed".into());
            }
            let mut input = fs::File::open(source).map_err(output_error)?;
            let path = root.join(name);
            let mut output = fs::File::create_new(&path).map_err(output_error)?;
            pending.files.push(path);
            io::copy(&mut input, &mut output).map_err(output_error)?;
            output.sync_all().map_err(output_error)?;
        }
    }
    pending.text(&files.main, &files.document)?;
    Ok(pending)
}

async fn publish(
    pool: &SqlitePool,
    id: &str,
    revision: i64,
    files: Files,
) -> Result<PathBuf, String> {
    let path = files.main.clone();
    let mut tx = pool.begin().await.map_err(message)?;
    // Reserve the unique path and check both the collection and current
    // revision under the SQLite write lock before creating anything on disk.
    let insert = sqlx::query(
        "INSERT INTO resources(id,path,type,collection,title,metadata)
        SELECT ?,?,'document',name,?,? FROM collections WHERE name=?
        AND (SELECT MAX(revision) FROM creator_revisions WHERE draft_id=?)=?",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(path.to_str().ok_or("draft_path")?)
    .bind(
        if files.multiple {
            path.parent().and_then(Path::file_name)
        } else {
            path.file_name()
        }
        .and_then(|n| n.to_str()),
    )
    .bind(json!({"buildCommand":files.engine}))
    .bind(&files.collection)
    .bind(id)
    .bind(revision)
    .execute(&mut *tx)
    .await
    .map_err(|e| {
        if e.as_database_error()
            .is_some_and(|db| db.is_unique_violation())
        {
            "RESOURCE_EXISTS".to_owned()
        } else {
            message(e)
        }
    })?;
    if insert.rows_affected() != 1 {
        tx.rollback().await.map_err(message)?;
        return Err(if latest(pool, id).await? != revision {
            "draft_conflict"
        } else {
            "draft_collection"
        }
        .into());
    }
    let mut pending = tokio::task::spawn_blocking(move || write_files(files))
        .await
        .map_err(|e| e.to_string())??;
    tx.commit().await.map_err(message)?;
    pending.files.clear();
    pending.directories.clear();
    Ok(path)
}
