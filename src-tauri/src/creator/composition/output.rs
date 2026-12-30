//! Materialize a checked draft. Input paths always come from the analyzer.
use super::*;
use crate::package_studio::{
    apply_plan_to_source, builders::BuilderPackageRequirement, minimal_source_edit,
    plan_apply_builder_configuration, ApplyBuilderConfigurationRequest, TextEdit,
};
use serde::Deserialize;
use std::io;

pub(crate) mod preview;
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
    Pdf {
        path: PathBuf,
        trusted: bool,
        #[serde(rename = "compilationId")]
        compilation_id: String,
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
    Pdf {
        path: Option<PathBuf>,
        pages: Option<usize>,
        error: Option<String>,
        log: String,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request {
    #[serde(flatten)]
    draft: CheckedDraft,
    destination: Destination,
    #[serde(default)]
    rights_confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckedDraft {
    scope: String,
    id: String,
    revision: i64,
    default_engine: String,
    default_preamble: String,
    fingerprint: String,
    #[serde(default)]
    edition: Edition,
}

impl CheckedDraft {
    async fn verify(&self, state: &AppState) -> Result<Composition, String> {
        let plan = checked_plan(
            state,
            &self.scope,
            &self.id,
            self.revision,
            &self.default_engine,
            &self.default_preamble,
            self.edition,
        )
        .await?;
        if plan.fingerprint != self.fingerprint {
            return Err("draft_sources_changed".into());
        }
        Ok(plan)
    }
}

#[tauri::command]
pub(crate) async fn draft_output_cmd(
    state: State<'_, AppState>,
    request: Request,
) -> Result<Outcome, String> {
    let Request {
        draft,
        destination,
        rights_confirmed,
    } = request;
    if matches!(
        destination,
        Destination::Multiple { .. } | Destination::Pdf { .. }
    ) && !rights_confirmed
    {
        return Err("draft_rights".into());
    }
    if let Destination::Pdf {
        path,
        trusted,
        compilation_id,
    } = destination
    {
        if !trusted {
            return Err("draft_trust".into());
        }
        return preview::export_pdf(&state, draft, path, compilation_id).await;
    }
    let plan = draft.verify(&state).await?;
    let product = tokio::task::spawn_blocking(move || render(&plan, destination))
        .await
        .map_err(|e| e.to_string())??;
    let staged = match product {
        Product::Editor { body, setup } => {
            let pool = project(&state, &draft.scope).await?;
            if latest(&pool, &draft.id).await? != draft.revision {
                return Err("draft_conflict".into());
            }
            return Ok(Outcome::Insert { body, setup });
        }
        Product::Files(files) => tokio::task::spawn_blocking(move || Staged::prepare(files))
            .await
            .map_err(|e| e.to_string())??,
    };
    // Copying large dependencies can take time. Recheck before publication.
    draft.verify(&state).await?;
    let guard = state.db_manager.lock().await;
    let db = guard
        .as_ref()
        .filter(|db| db.path == draft.scope)
        .ok_or("draft_database_changed")?;
    let path = publish(&db.pool, &draft.id, draft.revision, staged).await?;
    Ok(Outcome::Saved { path })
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
    let split = matches!(destination, Destination::Multiple { .. });
    render_mapped(plan, &destination, split).map(|(product, _)| product)
}

// Count lines in the final, rewritten text, including preamble edits and
// generated headings. Occurrences of the same resource have separate ranges.
fn part_lines(parts: &[String], mut first: usize) -> Vec<std::ops::RangeInclusive<usize>> {
    parts
        .iter()
        .map(|part| {
            let last = first + part.bytes().filter(|b| *b == b'\n').count();
            let range = first..=last;
            first = last + 2;
            range
        })
        .collect()
}

type MappedProduct = (Product, Vec<std::ops::RangeInclusive<usize>>);

fn render_mapped(
    plan: &Composition,
    destination: &Destination,
    split: bool,
) -> Result<MappedProduct, String> {
    if plan.blocked {
        return Err("draft_blocked".into());
    }
    let multiple = matches!(destination, Destination::Multiple { .. });
    let main = match destination {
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
    } = destination
    {
        let [boundary, first, last] =
            document_bounds(&tex::masked(source))?.ok_or("draft_position")?;
        if *start < first || *end > last || start > end || source.get(*start..*end).is_none() {
            return Err("draft_position".into());
        }
        let original = &source[..boundary];
        let proposed = merge_setup(plan, original, &preambles, true)?;
        let first = line_at(&proposed, proposed.len())
            + source[boundary..*start].matches('\n').count()
            + front.matches('\n').count();
        let mut body = format!("{front}{}\n", parts.join("\n\n"));
        let mut setup = minimal_source_edit(original, &proposed);
        if source.contains("\r\n") {
            let crlf = |s: &str| s.replace("\r\n", "\n").replace('\n', "\r\n");
            body = crlf(&body);
            if let Some(edit) = &mut setup {
                edit.replacement = crlf(&edit.replacement);
            }
        }
        return Ok((Product::Editor { body, setup }, part_lines(&parts, first)));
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
    let body = if split {
        (1..=parts.len())
            .map(|n| format!("\\input{{parts/{n:03}.tex}}"))
            .collect::<Vec<_>>()
            .join("\n\n")
    } else {
        parts.join("\n\n")
    };
    let mut document = format!(
        "% !TeX program = {}\n{}\n\n\\begin{{document}}\n\n{front}",
        plan.engine,
        preamble.trim_end()
    );
    let lines = if split {
        Vec::new()
    } else {
        part_lines(&parts, line_at(&document, document.len()))
    };
    document.push_str(&body);
    document.push_str("\n\n\\end{document}\n");
    Ok((
        Product::Files(Files {
            main,
            collection: collection.clone(),
            engine: plan.engine.clone(),
            multiple,
            document,
            parts,
            assets: renderer.assets,
        }),
        lines,
    ))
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
    files: Vec<(PathBuf, fs::Metadata)>,
    directories: Vec<(PathBuf, fs::Metadata)>,
}

// A name can be reused between the exclusive move and a failed COMMIT. Keep
// replacements and in-place edits even if the new file has the same length.
fn unchanged(path: &Path, original: &fs::Metadata) -> bool {
    let Ok(current) = path.symlink_metadata() else {
        return false;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if (original.dev(), original.ino()) != (current.dev(), current.ino()) {
            return false;
        }
    }
    #[cfg(not(unix))]
    if current.created().ok() != original.created().ok() {
        return false;
    }
    current.file_type() == original.file_type()
        && (original.is_dir()
            || (current.len() == original.len()
                && current.modified().ok() == original.modified().ok()))
}

impl Drop for Pending {
    fn drop(&mut self) {
        for (path, original) in self.files.iter().rev() {
            if unchanged(path, original) && path.canonicalize().is_ok_and(|actual| actual == *path)
            {
                let _ = fs::remove_file(path);
            }
        }
        for (path, original) in self.directories.iter().rev() {
            if unchanged(path, original) && path.canonicalize().is_ok_and(|actual| actual == *path)
            {
                let _ = fs::remove_dir(path);
            }
        }
    }
}

impl Pending {
    fn directory(&mut self, path: &Path) -> Result<(), String> {
        fs::create_dir(path).map_err(output_error)?;
        self.directories.push((
            path.to_owned(),
            path.symlink_metadata().map_err(output_error)?,
        ));
        Ok(())
    }

    fn text(&mut self, path: &Path, text: &str) -> Result<(), String> {
        crate::write_new_resource(path, text).map_err(output_error)?;
        let metadata = path.symlink_metadata().map_err(output_error)?;
        if !metadata.is_file() || metadata.len() != text.len() as u64 {
            return Err("draft_incomplete".into());
        }
        self.files.push((path.to_owned(), metadata));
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
            let length = input.metadata().map_err(output_error)?.len();
            let copied = io::copy(&mut input, &mut output).map_err(output_error)?;
            output.sync_all().map_err(output_error)?;
            drop(output);
            let metadata = path.symlink_metadata().map_err(output_error)?;
            if length == 0 || copied != length || !metadata.is_file() || metadata.len() != length {
                return Err("draft_incomplete".into());
            }
            pending.files.push((path, metadata));
        }
    }
    pending.text(&files.main, &files.document)?;
    Ok(pending)
}

// Keep staging on the destination filesystem. Relative links were rendered
// against the final path, not the staging directory.
struct Staged {
    main: PathBuf,
    engine: String,
    collection: String,
    multiple: bool,
    dir: tempfile::TempDir,
    pending: Pending,
}

impl Staged {
    fn prepare(mut files: Files) -> Result<Self, String> {
        let main = files.main.clone();
        let multiple = files.multiple;
        let destination = if multiple {
            main.parent().ok_or("draft_path")?
        } else {
            &main
        };
        let dir = tempfile::Builder::new()
            .prefix(".datatex-export-")
            .tempdir_in(destination.parent().ok_or("draft_path")?)
            .map_err(output_error)?;
        files.main = dir.path().join(if multiple {
            "output/main.tex"
        } else {
            "output"
        });
        let engine = std::mem::take(&mut files.engine);
        let collection = std::mem::take(&mut files.collection);
        let count = if multiple {
            1 + files.parts.len() + files.assets.len()
        } else {
            1
        };
        let pending = write_files(files)?;
        if pending.files.len() != count {
            return Err("draft_incomplete".into());
        }
        Ok(Self {
            main,
            engine,
            collection,
            multiple,
            dir,
            pending,
        })
    }

    fn install(mut self) -> Result<Pending, String> {
        let from = self.dir.path().join("output");
        let to = if self.multiple {
            self.main.parent().ok_or("draft_path")?
        } else {
            &self.main
        };
        if checked_path(to)? != to {
            return Err("draft_path".into());
        }
        // A directory move includes every entry. Reject untracked additions too.
        let mut entries = 1;
        for (path, metadata) in &self.pending.directories {
            if !unchanged(path, metadata) {
                return Err("draft_incomplete".into());
            }
            for entry in fs::read_dir(path).map_err(output_error)? {
                entry.map_err(output_error)?;
                entries += 1;
            }
        }
        if entries != self.pending.directories.len() + self.pending.files.len() {
            return Err("draft_incomplete".into());
        }
        let relocate = |(path, metadata): &(PathBuf, fs::Metadata)| {
            if !unchanged(path, metadata) {
                return Err("draft_incomplete".to_owned());
            }
            let suffix = path.strip_prefix(&from).map_err(|_| "draft_path")?;
            let target = if suffix.as_os_str().is_empty() {
                to.to_owned()
            } else {
                to.join(suffix)
            };
            Ok((target, metadata.clone()))
        };
        // Do not arm the rollback guard for the destination until the exclusive
        // move succeeds. A concurrent creator may own the entire target.
        let files = self
            .pending
            .files
            .iter()
            .map(relocate)
            .collect::<Result<_, String>>()?;
        let directories = self
            .pending
            .directories
            .iter()
            .map(relocate)
            .collect::<Result<_, _>>()?;
        if self.multiple {
            move_directory(&from, to).map_err(output_error)?;
        } else {
            tempfile::TempPath::from_path(from)
                .persist_noclobber(to)
                .map_err(|e| output_error(e.error))?;
        }
        self.pending.files = files;
        self.pending.directories = directories;
        Ok(self.pending)
    }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn move_directory(from: &Path, to: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE).map_err(Into::into)
}

#[cfg(target_os = "windows")]
fn move_directory(from: &Path, to: &Path) -> io::Result<()> {
    // Windows refuses replacement when moving directories.
    if to.try_exists()? {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    fs::rename(from, to)
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
fn move_directory(_: &Path, _: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

async fn publish(
    pool: &SqlitePool,
    id: &str,
    revision: i64,
    files: Staged,
) -> Result<PathBuf, String> {
    let path = files.main.clone();
    let mut tx = pool.begin().await.map_err(message)?;
    // Reserve the unique path and check both the collection and current
    // revision under the SQLite write lock before publishing the staged output.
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
    let mut pending = tokio::task::spawn_blocking(move || files.install())
        .await
        .map_err(|e| e.to_string())??;
    tx.commit().await.map_err(message)?;
    pending.files.clear();
    pending.directories.clear();
    Ok(path)
}
