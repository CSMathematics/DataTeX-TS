//! Private method choices. Public composition never fetches solution content.
use super::{
    hash_content, identifier, is_tex_path, load, message, project, read_small_source, AppState,
    INVALID,
};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
};
use tauri::State;

fn hash(value: &Value) -> bool {
    value.as_str().is_some_and(|s| {
        s.len() == 64
            && s.bytes()
                .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
    })
}

pub(super) fn validate(node: &Value) -> Result<(), &'static str> {
    let answers = &node["answers"];
    let methods = answers["methods"].as_array().ok_or(INVALID)?;
    if !matches!(node["kind"].as_str(), Some("exercise" | "theorem"))
        || !hash(&answers["sourceHash"])
        || methods.len() > 32
        || answers.get("review").is_some_and(|v| !v.is_boolean())
    {
        return Err(INVALID);
    }
    let mut ids = HashSet::new();
    for method in methods {
        let id = identifier(&method["id"])?;
        if !ids.insert(id)
            || id.len() > 128
            || method.get("partId").is_some_and(|id| {
                !node["questions"]["parts"]
                    .as_array()
                    .is_some_and(|parts| parts.iter().any(|p| p["partId"] == *id))
            })
            || !["solutionMethod", "solutionGrade", "solutionExtent"]
                .iter()
                .all(|key| {
                    method[*key]
                        .as_str()
                        .is_some_and(|s| s.chars().count() <= 200)
                })
            || method
                .get("estimatedMinutes")
                .is_some_and(|n| !n.as_u64().is_some_and(|n| n <= super::MAX_COUNTER as u64))
            || !method["requiredConcepts"].as_array().is_some_and(|list| {
                list.len() <= 100
                    && list.iter().all(|v| {
                        v.as_str()
                            .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 500)
                    })
            })
        {
            return Err(INVALID);
        }
        match method["kind"].as_str() {
            Some("short")
                if identifier(&method["text"])?.chars().count() <= 4000
                    && method.get("hash").is_none()
                    && method.get("ownerId").is_none() => {}
            Some("proof" | "solution") if hash(&method["hash"]) && method.get("text").is_none() => {
                identifier(&method["ownerId"])?;
            }
            _ => return Err(INVALID),
        }
    }
    Ok(())
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct OptionRow {
    id: String,
    owner_id: String,
    title: String,
    kind: String,
    number: i64,
    preferred: bool,
    finalized: bool,
    archived: bool,
    path: String,
    metadata: Value,
    #[sqlx(skip)]
    hash: Option<String>,
    #[sqlx(skip)]
    content: Option<String>,
}

// Use the library's catalog without running the editor's upgrade-on-open path.
async fn options(
    pool: &SqlitePool,
    owner: Option<&str>,
    ids: &HashSet<&str>,
) -> Result<Vec<OptionRow>, String> {
    if owner.is_none() && ids.is_empty() {
        return Ok(vec![]);
    }
    let mut items = sqlx::query_as::<_, OptionRow>(
        "SELECT s.id, r.id AS owner_id, s.title, s.kind, s.number, s.preferred,
         s.finalized, s.archived, s.path, s.metadata
         FROM solution_catalog s JOIN resources r ON r.path=s.source_path AND r.type='file'
         WHERE r.id=? OR s.id IN (SELECT value FROM json_each(?))
         ORDER BY s.position, s.id",
    )
    .bind(owner)
    .bind(json!(ids))
    .fetch_all(pool)
    .await
    .map_err(message)?;
    for row in &mut items {
        row.metadata = json!({
            "solutionMethod":row.metadata["solutionMethod"], "solutionGrade":row.metadata["solutionGrade"],
            "solutionExtent":row.metadata["solutionExtent"], "estimatedMinutes":row.metadata["estimatedMinutes"],
            "requiredConcepts":row.metadata["requiredConcepts"]
        });
        if row.finalized && !row.archived && is_tex_path(&row.path) {
            if let Some(text) = read_small_source(&row.path)
                .await
                .filter(|s| !s.trim().is_empty())
            {
                row.hash = Some(hash_content(&text));
                row.content = Some(text);
            }
        }
    }
    Ok(items)
}

async fn source_text(
    pool: &SqlitePool,
    resource_id: Option<&str>,
    latex: Option<&str>,
) -> Result<Option<String>, String> {
    if let Some(text) = latex {
        return Ok((text.len() <= 4 * 1024 * 1024).then(|| text.to_owned()));
    }
    let path: Option<String> =
        sqlx::query_scalar("SELECT path FROM resources WHERE id=? AND type='file'")
            .bind(resource_id)
            .fetch_optional(pool)
            .await
            .map_err(message)?;
    let Some(path) = path.filter(|p| is_tex_path(p)) else {
        return Ok(None);
    };
    Ok(super::read_source(&path, 4 * 1024 * 1024).await)
}

#[tauri::command]
pub(crate) async fn creator_answers_cmd(
    state: State<'_, AppState>,
    scope: String,
    resource_id: Option<String>,
    latex: Option<String>,
    owner_id: Option<String>,
    selected: Vec<String>,
) -> Result<Value, String> {
    let pool = project(&state, &scope).await?;
    if selected.len() > 32 {
        return Err(INVALID.into());
    }
    let ids = selected.iter().map(String::as_str).collect();
    let (source, items) = tokio::try_join!(
        source_text(&pool, resource_id.as_deref(), latex.as_deref()),
        options(&pool, owner_id.as_deref(), &ids)
    )?;
    project(&state, &scope).await?;
    Ok(json!({"sourceHash":source.as_deref().map(hash_content), "source":source, "items":items}))
}

fn selected<'a>(nodes: &'a Value, result: &mut Vec<&'a Value>) {
    for node in nodes.as_array().into_iter().flatten() {
        if node["answers"]["methods"]
            .as_array()
            .is_some_and(|v| !v.is_empty())
        {
            result.push(node);
        }
        selected(&node["children"], result);
    }
}

fn methods(node: &Value) -> impl Iterator<Item = &Value> {
    node["answers"]["methods"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| m["kind"] != "short")
}

#[derive(Clone)]
pub(super) struct MethodFile {
    pub(super) path: PathBuf,
    pub(super) content: String,
}

#[derive(Default)]
pub(super) struct AnswerMaterial {
    pub(super) files: HashMap<String, MethodFile>,
    pub(super) stale: HashSet<String>,
}

// Teacher editions need the exact private files behind reviewed links. Never
// reuse stale links or return their old bytes: the output is blocked instead.
pub(super) async fn teacher_material(
    pool: &SqlitePool,
    root: &Value,
) -> Result<AnswerMaterial, String> {
    let mut nodes = vec![];
    selected(root, &mut nodes);
    let ids = nodes
        .iter()
        .flat_map(|node| methods(node))
        .filter_map(|m| m["id"].as_str())
        .collect();
    let rows: HashMap<_, _> = options(pool, None, &ids)
        .await?
        .into_iter()
        .map(|row| (row.id.clone(), row))
        .collect();
    let mut material = AnswerMaterial::default();
    for node in nodes {
        let answers = &node["answers"];
        let mut stale = answers["review"] == true;
        let current = source_text(
            pool,
            node["resource"]["id"].as_str(),
            node["latex"].as_str(),
        )
        .await?
        .as_deref()
        .map(hash_content);
        stale |= current.is_none() || current.as_deref() != answers["sourceHash"].as_str();
        for method in methods(node) {
            let id = identifier(&method["id"])?;
            let row = rows.get(id).filter(|row| {
                row.finalized
                    && !row.archived
                    && row.hash.is_some()
                    && row.hash.as_deref() == method["hash"].as_str()
                    && method["kind"] == row.kind
                    && method["ownerId"] == row.owner_id
                    && row
                        .content
                        .as_deref()
                        .is_some_and(|content| !content.trim().is_empty())
            });
            if let Some(row) = row {
                material.files.entry(id.to_owned()).or_insert_with(|| {
                    MethodFile {
                        path: PathBuf::from(&row.path),
                        content: row.content.clone().unwrap_or_default(),
                    }
                });
            } else {
                stale = true;
            }
        }
        if stale {
            material
                .stale
                .insert(identifier(&node["nodeId"])?.to_owned());
        }
    }
    Ok(material)
}

// A stale link must not prevent saving other edits or exporting the questions.
// Only cache bytes read from the registered catalog that match the reviewed version.
pub(super) async fn inspect(
    pool: &SqlitePool,
    root: &Value,
    mut capture: Option<&mut HashMap<String, String>>,
) -> Result<Vec<String>, String> {
    let mut nodes = vec![];
    selected(root, &mut nodes);
    let ids = nodes
        .iter()
        .flat_map(|node| methods(node))
        .filter_map(|m| m["id"].as_str())
        .collect();
    let mut rows: HashMap<_, _> = options(pool, None, &ids)
        .await?
        .into_iter()
        .map(|row| (row.id.clone(), row))
        .collect();
    let mut review = vec![];
    for node in nodes {
        let answers = &node["answers"];
        let mut stale = answers["review"] == true;
        if capture.is_none() {
            let current = source_text(
                pool,
                node["resource"]["id"].as_str(),
                node["latex"].as_str(),
            )
            .await?
            .as_deref()
            .map(hash_content);
            stale |= current.is_none() || current.as_deref() != answers["sourceHash"].as_str();
        }
        for method in methods(node) {
            let Some(row) = rows.get_mut(identifier(&method["id"])?).filter(|r| {
                r.hash.is_some()
                    && r.hash.as_deref() == method["hash"].as_str()
                    && method["kind"] == r.kind
                    && method["ownerId"] == r.owner_id
            }) else {
                stale = true;
                continue;
            };
            if let Some(contents) = capture.as_deref_mut() {
                if let Some(text) = row.content.take() {
                    contents
                        .entry(identifier(&method["hash"])?.to_owned())
                        .or_insert(text);
                }
            }
        }
        if stale {
            review.push(identifier(&node["nodeId"])?.to_owned());
        }
    }
    Ok(review)
}

#[tauri::command]
pub(crate) async fn creator_answer_reviews_cmd(
    state: State<'_, AppState>,
    scope: String,
    id: String,
    revision: i64,
) -> Result<Vec<String>, String> {
    let pool = project(&state, &scope).await?;
    let draft: Value =
        serde_json::from_str(&load(&pool, &id, Some(revision)).await?).map_err(|_| INVALID)?;
    let review = inspect(&pool, &draft["root"], None).await?;
    project(&state, &scope).await?;
    Ok(review)
}
