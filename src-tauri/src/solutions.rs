use crate::{search, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{SqliteConnection, SqlitePool};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SolutionLink {
    id: String,
    source_path: String,
    path: String,
    kind: String,
    number: i64,
    title: String,
    method: Option<String>,
    finalized: bool,
    preferred: bool,
    archived: bool,
}

/// One batch, no TeX reads. Include the other endpoint even if its collection
/// is not loaded, so an imported answer can still navigate to its source.
pub(crate) async fn attach_links(
    pool: &SqlitePool,
    collections: &[String],
    rows: &mut [crate::database::entities::Resource],
) -> Result<(), String> {
    use std::collections::HashMap;
    let paths: HashMap<_, _> = rows
        .iter()
        .enumerate()
        .filter(|(_, row)| row.kind == "file")
        .map(|(index, row)| (row.path.clone(), index))
        .collect();
    if paths.is_empty() {
        return Ok(());
    }
    let links = sqlx::query_as::<_, SolutionLink>(
        "WITH loaded AS (SELECT value FROM json_each(?))
         SELECT s.id,s.source_path,s.path,s.kind,s.number,s.title,s.finalized,s.archived,d.preferred,
            json_extract(COALESCE(answer.metadata,d.metadata),'$.solutionMethod') AS method
         FROM solution_files s JOIN solution_details d ON d.solution_id=s.id
         LEFT JOIN resources owner ON owner.path=s.source_path
         LEFT JOIN resources answer ON answer.path=s.path
         WHERE owner.collection IN loaded OR answer.collection IN loaded
         ORDER BY d.position",
    ).bind(json!(collections)).fetch_all(pool).await.map_err(message)?;
    for link in links {
        if let Some(&index) = paths.get(&link.source_path) {
            rows[index].solution_links.push(link.clone());
        }
        if let Some(&index) = paths.get(&link.path) {
            rows[index].solution_links.push(link);
        }
    }
    Ok(())
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Solution {
    id: String,
    title: String,
    kind: String,
    number: i64,
    path: String,
    finalized: bool,
    archived: bool,
    preferred: bool,
    linked: bool,
    created_at: String,
    resource_id: Option<String>,
    collection: Option<String>,
    metadata: Value,
    #[sqlx(skip)]
    content: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Catalog {
    items: Vec<Solution>,
    registered: bool,
    default_kind: &'static str,
    defaults: Value,
    collection: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Action {
    Create {
        kind: String,
        title: String,
        content: String,
        finalized: bool,
        #[serde(default)]
        metadata: Option<Value>,
    },
    Link {
        path: String,
        kind: String,
        title: String,
    },
    Unlink,
    Details {
        title: String,
        metadata: Value,
        expected: Value,
    },
    Prefer {
        preferred: bool,
    },
    Move {
        up: bool,
    },
    Save {
        expected: String,
        content: String,
        finalized: bool,
    },
    Rename {
        title: String,
    },
    Reopen,
    Archive,
    Restore,
}

fn message(e: impl std::fmt::Display) -> String {
    e.to_string()
}

async fn pool(state: &AppState) -> Result<SqlitePool, String> {
    let guard = state.db_manager.lock().await;
    Ok(guard
        .as_ref()
        .ok_or("Database not initialized")?
        .pool
        .clone())
}

async fn list(pool: &SqlitePool, source: &str) -> Result<Catalog, String> {
    let mut conn = pool.acquire().await.map_err(message)?;
    let (owner, collection, defaults) = source_defaults(&mut conn, source).await?;
    // Upgrade old answers on first access, including exercises added to a
    // collection after the solution was originally written.
    let pending = "SELECT s.id FROM solution_details d JOIN solution_files s ON s.id=d.solution_id
        WHERE s.source_path=?1 AND (d.metadata IS NULL OR
            (?2 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM resource_file_solutions
                WHERE file_id=?2 AND solution_id=d.resource_id)))";
    let registered = sqlx::query(pending)
        .bind(source)
        .bind(&owner)
        .fetch_optional(&mut *conn)
        .await
        .map_err(message)?
        .is_some();
    if registered {
        use sqlx::Connection;
        let mut tx = conn.begin_with("BEGIN IMMEDIATE").await.map_err(message)?;
        let ids: Vec<String> = sqlx::query_scalar(pending)
            .bind(source)
            .bind(&owner)
            .fetch_all(&mut *tx)
            .await
            .map_err(message)?;
        for id in ids {
            register(&mut tx, source, &id, None).await?;
        }
        tx.commit().await.map_err(message)?;
    }
    let mut items = sqlx::query_as::<_, Solution>(
        "SELECT * FROM solution_catalog WHERE source_path = ? ORDER BY position",
    )
    .bind(source)
    .fetch_all(&mut *conn)
    .await
    .map_err(message)?;
    drop(conn);
    let theorem = matches!(
        defaults["fileTypeId"].as_str(),
        Some("theorem" | "lemma" | "proposition")
    );
    for item in &mut items {
        // A missing file must never look like an empty, writable draft.
        item.content = tokio::fs::read_to_string(&item.path).await.ok();
    }
    Ok(Catalog {
        items,
        registered,
        default_kind: if theorem { "proof" } else { "solution" },
        defaults,
        collection,
    })
}

#[tauri::command]
pub(crate) async fn list_solutions_cmd(
    source_path: String,
    state: State<'_, AppState>,
) -> Result<Catalog, String> {
    list(&pool(&state).await?, &source_path).await
}

fn destination(source: &Path, kind: &str, number: i64) -> Result<PathBuf, String> {
    let folder = match kind {
        "solution" => "Solutions",
        "proof" => "Proofs",
        _ => return Err("Invalid solution type".into()),
    };
    let stem = source
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or("Invalid source name")?;
    Ok(source
        .parent()
        .ok_or("Missing source directory")?
        .join(folder)
        .join(format!("{stem}-{kind}-{number:02}.tex")))
}

fn title(value: &str) -> Result<&str, String> {
    let value = value.trim();
    if value.chars().count() > 120 || value.contains(char::is_control) {
        return Err("Invalid solution title".into());
    }
    Ok(value)
}

const INHERITED: &[&str] = &[
    "fieldId",
    "chapters",
    "sections",
    "subsections",
    "preambleId",
    "buildCommand",
];
const EDITABLE: &[&str] = &[
    "solutionMethod",
    "solutionGrade",
    "solutionExtent",
    "fileDescription",
    "customTags",
    "date",
];

async fn source_defaults(
    conn: &mut SqliteConnection,
    source: &str,
) -> Result<(Option<String>, Option<String>, Value), String> {
    let owner = sqlx::query_as::<_, (String, String, Value)>(
        "SELECT id,collection,metadata FROM solution_resource_metadata WHERE path=? AND type='file'",
    ).bind(source).fetch_optional(conn).await.map_err(message)?;
    let Some((id, collection, raw)) = owner else {
        return Ok((None, None, json!({})));
    };
    let mut defaults = json!({});
    for &key in INHERITED.iter().chain(["customTags", "fileTypeId"].iter()) {
        if !raw[key].is_null() {
            defaults[key] = raw[key].clone();
        }
    }
    Ok((Some(id), Some(collection), defaults))
}

fn merge_details(mut base: Value, edits: &Value) -> Result<Value, String> {
    let profile: serde_json::Map<_, _> = ["estimatedMinutes", "requiredConcepts"]
        .into_iter()
        .filter_map(|key| {
            edits
                .get(key)
                .filter(|v| base.get(key) != Some(*v))
                .map(|value| (key.to_owned(), value.clone()))
        })
        .collect();
    let mut normalized = profile.clone();
    crate::exercise_profile::normalize(&profile, &mut normalized, None)?;
    for key in profile.keys() {
        // Explicit null also clears the registered resource's previous value.
        base[key] = normalized.remove(key).unwrap_or(Value::Null);
    }
    for &key in INHERITED.iter().chain(EDITABLE) {
        if let Some(value) = edits.get(key) {
            if matches!(key, "chapters" | "sections" | "subsections" | "customTags") {
                if !value
                    .as_array()
                    .is_some_and(|values| values.iter().all(Value::is_string))
                {
                    return Err(format!("Invalid {key}"));
                }
            } else if !value.is_null() && !value.is_string() {
                return Err(format!("Invalid {key}"));
            }
            if matches!(key, "solutionGrade" | "solutionExtent")
                && value.as_str().is_some_and(|s| s.chars().count() > 200)
            {
                return Err(format!("Invalid {key}"));
            }
            base[key] = value.clone();
        }
    }
    if let Some(command) = edits["buildCommand"].as_str() {
        if !crate::compiler::is_latex_engine(command) && command != "latex" {
            return Err("Invalid LaTeX engine".into());
        }
    }
    if let Some(date) = edits["date"].as_str() {
        chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(message)?;
    }
    Ok(base)
}

async fn save_details(
    conn: &mut SqliteConnection,
    id: &str,
    resource: Option<&str>,
    mut meta: Value,
) -> Result<(), String> {
    if let Some(resource) = resource {
        meta = crate::save_typed_metadata_on(conn, resource.into(), "file".into(), meta).await?;
        sqlx::query("UPDATE resource_files SET date=? WHERE resource_id=?")
            .bind(meta["date"].as_str())
            .bind(resource)
            .execute(&mut *conn)
            .await
            .map_err(message)?;
    }
    sqlx::query("UPDATE solution_details SET metadata=?, resource_id=? WHERE solution_id=?")
        .bind(meta)
        .bind(resource)
        .bind(id)
        .execute(conn)
        .await
        .map_err(message)?;
    Ok(())
}

async fn register(
    conn: &mut SqliteConnection,
    source: &str,
    id: &str,
    edits: Option<Value>,
) -> Result<(), String> {
    let (owner, collection, mut defaults) = source_defaults(conn, source).await?;
    let (path, kind, name, snapshot, created): (String, String, String, Option<Value>, String) =
        sqlx::query_as(
            "SELECT s.path,s.kind,s.title,d.metadata,date(d.created_at) FROM solution_files s
         JOIN solution_details d ON d.solution_id=s.id WHERE s.id=? AND s.source_path=?",
        )
        .bind(id)
        .bind(source)
        .fetch_one(&mut *conn)
        .await
        .map_err(message)?;
    let existing: Option<(String, String, Value)> =
        sqlx::query_as("SELECT id,type,metadata FROM solution_resource_metadata WHERE path=?")
            .bind(&path)
            .fetch_optional(&mut *conn)
            .await
            .map_err(message)?;
    let resource = if let Some((rid, typ, meta)) = existing {
        // Adopting an existing resource must not replace its type, tags or title.
        if typ != "file" {
            return Err("SOLUTION_LINK_INVALID".into());
        }
        sqlx::query("UPDATE solution_details SET resource_id=?, metadata=? WHERE solution_id=?")
            .bind(&rid)
            .bind(meta)
            .bind(id)
            .execute(&mut *conn)
            .await
            .map_err(message)?;
        Some(rid)
    } else {
        let rid = if let Some(collection) = collection {
            sqlx::query(
                "INSERT INTO resources(id,path,type,collection,title) VALUES(?,?,'file',?,?)",
            )
            .bind(id)
            .bind(&path)
            .bind(collection)
            .bind(if name.is_empty() {
                Path::new(&path)
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned()
            } else {
                name
            })
            .execute(&mut *conn)
            .await
            .map_err(message)?;
            Some(id.to_owned())
        } else {
            None
        };
        defaults["customTags"] = json!([]);
        defaults["fileTypeId"] = json!(kind);
        defaults["date"] = json!(created);
        let meta = merge_details(snapshot.unwrap_or(defaults), &edits.unwrap_or_default())?;
        save_details(conn, id, rid.as_deref(), meta).await?;
        rid
    };
    if let Some(resource) = resource {
        // Check both generations of links, even for an unregistered owner.
        let taken: bool = sqlx::query_scalar(
            "SELECT EXISTS(
                SELECT 1 FROM resource_file_solutions WHERE
                    (solution_id=?1 AND file_id IS NOT ?2) OR file_id=?1 OR solution_id=?2
                UNION ALL
                SELECT 1 FROM resource_files WHERE
                    (solution_id=?1 AND resource_id IS NOT ?2) OR
                    (resource_id=?1 AND solution_id IS NOT NULL) OR solution_id=?2
            )",
        )
        .bind(&resource)
        .bind(&owner)
        .fetch_one(&mut *conn)
        .await
        .map_err(message)?;
        if taken {
            return Err("SOLUTION_LINK_INVALID".into());
        }
        let Some(owner) = owner else { return Ok(()) };
        for rid in [&owner, &resource] {
            sqlx::query("INSERT OR IGNORE INTO resource_files(resource_id) VALUES(?)")
                .bind(rid)
                .execute(&mut *conn)
                .await
                .map_err(message)?;
        }
        sqlx::query("INSERT OR IGNORE INTO resource_file_solutions(file_id,solution_id,solution_path) VALUES(?,?,?)")
            .bind(owner).bind(resource).bind(path).execute(conn).await.map_err(message)?;
    }
    Ok(())
}

async fn reorder(
    conn: &mut SqliteConnection,
    source: &str,
    id: &str,
    up: bool,
) -> Result<(), String> {
    let ids: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM solution_catalog WHERE source_path=? AND NOT archived
         AND finalized=(SELECT finalized FROM solution_files WHERE id=?) ORDER BY position",
    )
    .bind(source)
    .bind(id)
    .fetch_all(&mut *conn)
    .await
    .map_err(message)?;
    let index = ids
        .iter()
        .position(|other| other == id)
        .ok_or("SOLUTION_CONFLICT")?;
    let neighbor = ids
        .get(if up { index.wrapping_sub(1) } else { index + 1 })
        .ok_or("SOLUTION_CONFLICT")?;
    let (a,b): (i64,i64) = sqlx::query_as(
        "SELECT a.position,b.position FROM solution_details a,solution_details b WHERE a.solution_id=? AND b.solution_id=?",
    ).bind(id).bind(neighbor).fetch_one(&mut *conn).await.map_err(message)?;
    sqlx::query("UPDATE solution_details SET position=CASE WHEN solution_id=? THEN ? ELSE ? END WHERE solution_id IN (?,?)")
        .bind(id).bind(b).bind(a).bind(id).bind(neighbor).execute(conn).await.map_err(message)?;
    Ok(())
}

// Keep the typed and JSON views in sync without registering standalone files
// in an arbitrary collection. Archived drafts remain recoverable.
async fn sync_completion(conn: &mut SqliteConnection, source: &str) -> Result<(), String> {
    let solved: Option<bool> =
        sqlx::query_scalar("SELECT solved FROM solution_completion WHERE source_path=?")
            .bind(source)
            .fetch_optional(&mut *conn)
            .await
            .map_err(message)?;
    sqlx::query(
        "INSERT INTO resource_files(resource_id, solved_prooved)
         SELECT id, ? FROM resources WHERE path=? AND type='file'
         ON CONFLICT(resource_id) DO UPDATE SET solved_prooved=excluded.solved_prooved",
    )
    .bind(solved.unwrap_or(false))
    .bind(source)
    .execute(&mut *conn)
    .await
    .map_err(message)?;
    sqlx::query(
        "UPDATE resources SET metadata=json_set(
            CASE WHEN json_type(metadata)='object' THEN metadata ELSE '{}' END,
            '$.solvedProoved', json(?), '$.solutionManaged', json(?))
         WHERE path=? AND type='file'",
    )
    .bind(if solved == Some(true) {
        "true"
    } else {
        "false"
    })
    .bind(if solved.is_some() { "true" } else { "false" })
    .bind(source)
    .execute(&mut *conn)
    .await
    .map_err(message)?;
    Ok(())
}

struct Write {
    path: PathBuf,
    before: Option<String>,
    content: String,
}

impl Write {
    fn apply(&self) -> Result<(), String> {
        let parent = self.path.parent().ok_or("Missing solution directory")?;
        if parent.is_symlink() || self.path.is_symlink() {
            return Err("Refusing to overwrite a symbolic link".into());
        }
        if let Some(expected) = &self.before {
            if std::fs::read_to_string(&self.path).map_err(message)? != *expected {
                return Err("SOLUTION_CONFLICT".into());
            }
            return search::atomic_write(&self.path, self.content.as_bytes());
        }
        std::fs::create_dir_all(parent).map_err(message)?;
        let mut file = tempfile::NamedTempFile::new_in(parent).map_err(message)?;
        file.write_all(self.content.as_bytes()).map_err(message)?;
        file.as_file().sync_all().map_err(message)?;
        file.persist_noclobber(&self.path).map_err(message)?;
        Ok(())
    }

    fn rollback(&self) -> Result<(), String> {
        if std::fs::read_to_string(&self.path).map_err(message)? != self.content {
            return Err("SOLUTION_CONFLICT".into());
        }
        match &self.before {
            Some(old) => search::atomic_write(&self.path, old.as_bytes()),
            None => std::fs::remove_file(&self.path).map_err(message),
        }
    }
}

async fn record_event(conn: &mut SqliteConnection, path: &str, event: &str) -> Result<(), String> {
    // Missing files can still be archived or unlinked. Never create an empty
    // restore point or use unsaved text from the exercise in their place.
    if let Ok(content) = tokio::fs::read_to_string(path).await {
        crate::history::save_snapshot_on(conn, path, &content, Some(event), false, true).await?;
    }
    Ok(())
}

async fn change(pool: &SqlitePool, source: &str, id: &str, action: Action) -> Result<(), String> {
    let path = Path::new(source);
    if !path.is_absolute() || !crate::is_tex_path(source) || !path.is_file() {
        return Err("SOLUTION_SOURCE_REQUIRED".into());
    }
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid solution ID".into());
    }
    match &action {
        Action::Create {
            content,
            finalized: true,
            ..
        }
        | Action::Save {
            content,
            finalized: true,
            ..
        } if content.trim().is_empty() => return Err("SOLUTION_EMPTY".into()),
        _ => {}
    }
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await.map_err(message)?;
    let write = if matches!(action, Action::Create { .. } | Action::Link { .. }) {
        let is_answer: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM solution_files WHERE path=?)")
                .bind(source)
                .fetch_one(&mut *tx)
                .await
                .map_err(message)?;
        if is_answer {
            return Err("SOLUTION_LINK_INVALID".into());
        }
        let (kind, name, content, finalized, metadata, linked) = match action {
            Action::Create {
                kind,
                title,
                content,
                finalized,
                metadata,
            } => (kind, title, content, finalized, metadata, None),
            Action::Link {
                path: candidate,
                kind,
                title,
            } => {
                let file = Path::new(&candidate);
                if !file.is_absolute()
                    || !file.is_file()
                    || file.is_symlink()
                    || !crate::is_tex_path(&candidate)
                {
                    return Err("SOLUTION_LINK_INVALID".into());
                }
                let file = file.canonicalize().map_err(message)?;
                let candidate = file.to_str().ok_or("SOLUTION_LINK_INVALID")?;
                let used: bool = sqlx::query_scalar(
                    "SELECT EXISTS(SELECT 1 FROM solution_files WHERE path=? OR source_path=?)",
                )
                .bind(candidate)
                .bind(candidate)
                .fetch_one(&mut *tx)
                .await
                .map_err(message)?;
                if used || path.canonicalize().map_err(message)? == file {
                    return Err("SOLUTION_LINK_INVALID".into());
                }
                tokio::fs::read_to_string(&file).await.map_err(message)?;
                (kind, title, String::new(), false, None, Some(file))
            }
            _ => unreachable!(),
        };
        let mut number: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(number),0)+1 FROM solution_files WHERE source_path=? AND kind=?",
        )
        .bind(source)
        .bind(&kind)
        .fetch_one(&mut *tx)
        .await
        .map_err(message)?;
        let external = linked.is_some();
        let file = if let Some(file) = linked {
            file
        } else {
            loop {
                let file = destination(path, &kind, number)?;
                if !file.try_exists().map_err(message)? && !file.is_symlink() {
                    let reserved: bool = sqlx::query_scalar(
                        "SELECT EXISTS(SELECT 1 FROM resources WHERE path=?1
                            UNION ALL SELECT 1 FROM solution_files WHERE path=?1 OR source_path=?1)",
                    ).bind(file.to_string_lossy().as_ref()).fetch_one(&mut *tx).await.map_err(message)?;
                    if !reserved {
                        break file;
                    }
                }
                number += 1;
            }
        };
        sqlx::query(
            "INSERT INTO solution_files(id,source_path,path,kind,number,title,finalized) VALUES(?,?,?,?,?,?,?)",
        ).bind(id).bind(source).bind(file.to_string_lossy().as_ref()).bind(kind)
            .bind(number).bind(title(&name)?).bind(finalized)
            .execute(&mut *tx).await.map_err(message)?;
        sqlx::query(
            "INSERT INTO solution_details(solution_id,position,linked)
            SELECT ?,COALESCE(MAX(position),0)+1,? FROM solution_details",
        )
        .bind(id)
        .bind(external)
        .execute(&mut *tx)
        .await
        .map_err(message)?;
        register(&mut tx, source, id, metadata).await?;
        if external {
            record_event(&mut tx, &file.to_string_lossy(), "solution.history.linked").await?;
        } else {
            let event = if finalized {
                "solution.history.finalized"
            } else {
                "solution.history.created"
            };
            crate::history::save_snapshot_on(
                &mut tx,
                &file.to_string_lossy(),
                &content,
                Some(event),
                false,
                true,
            )
            .await?;
        }
        (!external).then_some(Write {
            path: file,
            before: None,
            content,
        })
    } else {
        let item = sqlx::query_as::<_, Solution>(
            "SELECT * FROM solution_catalog WHERE source_path=? AND id=?",
        )
        .bind(source)
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(message)?
        .ok_or("Solution not found for this source")?;
        let mut finalized = item.finalized;
        let mut archived = item.archived;
        let mut name = item.title.clone();
        let mut write = None;
        let event = match &action {
            Action::Details { .. } | Action::Rename { .. } => Some("solution.history.details"),
            Action::Archive => Some("solution.history.archived"),
            Action::Restore => Some("solution.history.restored"),
            Action::Reopen => Some("solution.history.reopened"),
            Action::Unlink => Some("solution.history.unlinked"),
            _ => None,
        };
        if let Some(event) = event {
            record_event(&mut tx, &item.path, event).await?;
        }
        match action {
            Action::Details {
                title: new,
                metadata,
                expected,
            } if !archived => {
                if item.metadata != expected {
                    return Err("SOLUTION_METADATA_CONFLICT".into());
                }
                name = title(&new)?.to_owned();
                let updated = merge_details(item.metadata, &metadata)?;
                save_details(&mut tx, id, item.resource_id.as_deref(), updated).await?;
            }
            Action::Prefer { preferred } if !archived && finalized => {
                sqlx::query(
                    "UPDATE solution_details SET preferred=(solution_id=? AND ?)
                    WHERE solution_id IN (SELECT id FROM solution_files WHERE source_path=?)",
                )
                .bind(id)
                .bind(preferred)
                .bind(source)
                .execute(&mut *tx)
                .await
                .map_err(message)?;
            }
            Action::Move { up } if !archived => reorder(&mut tx, source, id, up).await?,
            Action::Unlink if !archived => {
                sqlx::query("UPDATE resource_files SET solution_id=NULL WHERE solution_id=? AND resource_id=(SELECT id FROM resources WHERE path=?)")
                    .bind(&item.resource_id).bind(source).execute(&mut *tx).await.map_err(message)?;
                sqlx::query("DELETE FROM resource_file_solutions WHERE solution_id=? AND file_id=(SELECT id FROM resources WHERE path=?)")
                    .bind(item.resource_id).bind(source).execute(&mut *tx).await.map_err(message)?;
                sqlx::query("DELETE FROM solution_files WHERE id=?")
                    .bind(id)
                    .execute(&mut *tx)
                    .await
                    .map_err(message)?;
                sync_completion(&mut tx, source).await?;
                return tx.commit().await.map_err(message);
            }
            Action::Restore if archived => archived = false,
            Action::Archive if !archived => archived = true,
            Action::Rename { title: new } if !archived => name = title(&new)?.to_owned(),
            Action::Reopen if !archived && finalized => finalized = false,
            Action::Save {
                content,
                expected,
                finalized: done,
            } if !archived && !finalized => {
                finalized = done;
                let summary = if done {
                    "solution.history.finalized"
                } else {
                    "solution.history.saved"
                };
                crate::history::save_snapshot_on(
                    &mut tx,
                    &item.path,
                    &content,
                    Some(summary),
                    false,
                    done,
                )
                .await?;
                write = Some(Write {
                    path: PathBuf::from(&item.path),
                    before: Some(expected),
                    content,
                });
            }
            _ => return Err("SOLUTION_CONFLICT".into()),
        }
        if item.preferred && (!finalized || archived) {
            sqlx::query("UPDATE solution_details SET preferred=0 WHERE solution_id=?")
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(message)?;
        }
        if !item.linked && name != item.title {
            sqlx::query("UPDATE resources SET title=? WHERE id=?")
                .bind(if name.is_empty() {
                    Path::new(&item.path)
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned()
                } else {
                    name.clone()
                })
                .bind(item.resource_id)
                .execute(&mut *tx)
                .await
                .map_err(message)?;
        }
        sqlx::query("UPDATE solution_files SET title=?, finalized=?, archived=? WHERE id=?")
            .bind(name)
            .bind(finalized)
            .bind(archived)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(message)?;
        write
    };
    sync_completion(&mut tx, source).await?;
    let write = if let Some(write) = write {
        Some(
            tokio::task::spawn_blocking(move || write.apply().map(|()| write))
                .await
                .map_err(message)??,
        )
    } else {
        None
    };
    if let Err(error) = tx.commit().await {
        if let Some(write) = write {
            write.rollback()?;
        }
        return Err(message(error));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn change_solution_cmd(
    source_path: String,
    id: String,
    action: Action,
    state: State<'_, AppState>,
) -> Result<Catalog, String> {
    let pool = pool(&state).await?;
    change(&pool, &source_path, &id, action).await?;
    list(&pool, &source_path).await
}

#[derive(Serialize, Deserialize, PartialEq, Debug)]
pub(crate) struct Relocation {
    from: PathBuf,
    to: PathBuf,
}

async fn plan(
    conn: &mut SqliteConnection,
    from: &str,
    to: &str,
) -> Result<Vec<Relocation>, String> {
    let rows = sqlx::query_as::<_, (String,String,i64,bool)>(
        "SELECT s.path,s.kind,s.number,d.linked FROM solution_files s JOIN solution_details d ON d.solution_id=s.id
         WHERE s.source_path=? ORDER BY s.rowid",
    )
    .bind(from)
    .fetch_all(&mut *conn)
    .await
    .map_err(message)?;
    rows.into_iter()
        .map(|(path, kind, number, linked)| {
            Ok(Relocation {
                to: if linked {
                    path.clone().into()
                } else {
                    destination(Path::new(to), &kind, number)?
                },
                from: path.into(),
            })
        })
        .collect()
}

#[tauri::command]
pub(crate) async fn plan_solution_move_cmd(
    from: String,
    to: String,
    state: State<'_, AppState>,
) -> Result<Vec<Relocation>, String> {
    let mut conn = pool(&state).await?.acquire().await.map_err(message)?;
    plan(&mut conn, &from, &to).await
}

// Unlike rename(), a hard link cannot replace a file created after the preview.
fn move_file(from: &Path, to: &Path) -> Result<(), String> {
    let parent = to.parent().ok_or("Missing destination directory")?;
    if !from.is_file() || from.is_symlink() || parent.is_symlink() {
        return Err(format!(
            "Cannot move {} to {}",
            from.display(),
            to.display()
        ));
    }
    std::fs::create_dir_all(parent).map_err(message)?;
    std::fs::hard_link(from, to).map_err(|error| format!("{}: {error}", to.display()))?;
    if let Err(error) = std::fs::remove_file(from) {
        let _ = std::fs::remove_file(to);
        return Err(message(error));
    }
    Ok(())
}

async fn relocate(
    pool: &SqlitePool,
    from: &str,
    to: &str,
    expected: &[Relocation],
    together: bool,
) -> Result<(), String> {
    if !Path::new(from).is_absolute()
        || !Path::new(to).is_absolute()
        || !crate::is_tex_path(from)
        || !crate::is_tex_path(to)
    {
        return Err("A linked exercise must remain a .tex file".into());
    }
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await.map_err(message)?;
    let mut files = plan(&mut tx, from, to).await?;
    if files.is_empty() || files != expected || !plan(&mut tx, to, to).await?.is_empty() {
        return Err("Solution list changed. Review the move again.".into());
    }
    if !together {
        files.clear();
    }
    files.retain(|pair| pair.from != pair.to);
    files.push(Relocation {
        from: from.into(),
        to: to.into(),
    });
    sqlx::query("UPDATE solution_files SET source_path=? WHERE source_path=?")
        .bind(to)
        .bind(from)
        .execute(&mut *tx)
        .await
        .map_err(message)?;
    for pair in &files {
        for update in [
            "UPDATE solution_files SET path=? WHERE path=?",
            "UPDATE resource_file_solutions SET solution_path=? WHERE solution_path=?",
            "UPDATE resources SET path=? WHERE path=?",
            "UPDATE file_history SET file_path=? WHERE file_path=?",
        ] {
            sqlx::query(update)
                .bind(pair.to.to_string_lossy().as_ref())
                .bind(pair.from.to_string_lossy().as_ref())
                .execute(&mut *tx)
                .await
                .map_err(message)?;
        }
    }
    let mut moved = 0;
    let result = async {
        for pair in &files {
            move_file(&pair.from, &pair.to)?;
            moved += 1;
        }
        tx.commit().await.map_err(message)
    }
    .await;
    if let Err(mut error) = result {
        for pair in files[..moved].iter().rev() {
            if let Err(rollback) = move_file(&pair.to, &pair.from) {
                error.push_str(&format!("\n{rollback}"));
            }
        }
        return Err(error);
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn move_solution_source_cmd(
    from: String,
    to: String,
    expected: Vec<Relocation>,
    together: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    relocate(&pool(&state).await?, &from, &to, &expected, together).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::DatabaseManager;
    use std::fs;

    fn create(kind: &str, content: &str, finalized: bool) -> Action {
        Action::Create {
            kind: kind.into(),
            title: "Method".into(),
            content: content.into(),
            finalized,
            metadata: None,
        }
    }

    async fn database() -> (tempfile::TempDir, SqlitePool, String) {
        let dir = tempfile::tempdir().unwrap();
        let db = DatabaseManager::new(dir.path().to_str().unwrap())
            .await
            .unwrap();
        let source = dir
            .path()
            .join("ALG-001.tex")
            .to_string_lossy()
            .into_owned();
        fs::write(&source, "Question").unwrap();
        sqlx::query("INSERT INTO collections(name,type) VALUES('math','files')")
            .execute(&db.pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO resources(id,path,type,collection) VALUES('q',?,'file','math')")
            .bind(&source)
            .execute(&db.pool)
            .await
            .unwrap();
        (dir, db.pool, source)
    }

    async fn solved(pool: &SqlitePool) -> bool {
        let (typed, json): (bool, bool) = sqlx::query_as(
            "SELECT solved_prooved,json_extract(metadata,'$.solvedProoved')
             FROM resources JOIN resource_files ON resource_id=id WHERE id='q'",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        assert_eq!(typed, json);
        typed
    }

    #[tokio::test]
    async fn standalone_answers_survive_registration_and_stale_metadata_saves() {
        let (_dir, pool, source) = database().await;
        sqlx::query("DELETE FROM resources WHERE id='q'")
            .execute(&pool)
            .await
            .unwrap();
        let (one, two) = tokio::join!(
            change(&pool, &source, "a", create("solution", "first", true)),
            change(&pool, &source, "b", create("solution", "second", false)),
        );
        one.unwrap();
        two.unwrap();
        let items = list(&pool, &source).await.unwrap().items;
        assert_eq!((items[0].number, items[1].number), (1, 2));
        sqlx::query("INSERT INTO resources(id,path,type,collection) VALUES('q',?,'file','math')")
            .bind(&source)
            .execute(&pool)
            .await
            .unwrap();
        assert!(solved(&pool).await);
        let saved = crate::save_typed_metadata_in_pool(
            &pool,
            "q".into(),
            "file".into(),
            serde_json::json!({"solvedProoved":false, "difficulty":3}),
        )
        .await
        .unwrap();
        assert_eq!(saved["solvedProoved"], true);
        assert_eq!(saved["solutionManaged"], true);
        assert!(solved(&pool).await);
        let upgraded = list(&pool, &source).await.unwrap();
        assert!(upgraded
            .items
            .iter()
            .all(|item| item.resource_id.as_ref() == Some(&item.id)));
    }

    #[tokio::test]
    async fn v25_catalog_preserves_ids_paths_and_workflow_on_upgrade() {
        let (dir, pool, source) = database().await;
        sqlx::raw_sql(
            "DROP VIEW solution_catalog; DROP VIEW solution_resource_metadata;
            DROP TABLE solution_details; PRAGMA user_version=25;",
        )
        .execute(&pool)
        .await
        .unwrap();
        let path = dir.path().join("old.tex");
        fs::write(&path, "old content").unwrap();
        sqlx::query(
            "INSERT INTO solution_files(id,source_path,path,kind,number,title,finalized,archived)
            VALUES('old',?,?,'proof',7,'Original',1,1)",
        )
        .bind(&source)
        .bind(path.to_str())
        .execute(&pool)
        .await
        .unwrap();
        DatabaseManager::init_schema(&pool).await.unwrap();
        for _ in 0..2 {
            let items = list(&pool, &source).await.unwrap().items;
            assert_eq!(items.len(), 1);
            let item = &items[0];
            assert!(item.archived && item.finalized && !item.preferred);
            assert_eq!(item.number, 7);
            assert_eq!(item.title, "Original");
            assert_eq!(item.resource_id.as_deref(), Some("old"));
            assert_eq!(item.content.as_deref(), Some("old content"));
            assert_eq!(Path::new(&item.path), path);
        }
    }

    #[tokio::test]
    async fn registration_rolls_back_invalid_metadata_and_rejects_legacy_owners() {
        let (dir, pool, source) = database().await;
        let invalid = Action::Create {
            kind: "solution".into(),
            title: "Rejected".into(),
            content: "text".into(),
            finalized: true,
            metadata: Some(json!({"chapters":["unknown-chapter"]})),
        };
        assert!(change(&pool, &source, "bad", invalid).await.is_err());
        assert!(!destination(Path::new(&source), "solution", 1)
            .unwrap()
            .exists());
        let orphan: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM resources WHERE id='bad')")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(!orphan);
        let file = dir.path().join("legacy.tex");
        fs::write(&file, "Existing").unwrap();
        sqlx::query(
            "INSERT INTO resources(id,path,type,collection) VALUES('legacy',?,'file','math')",
        )
        .bind(file.to_str())
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO resource_files(resource_id,solution_id) VALUES('q','legacy')")
            .execute(&pool)
            .await
            .unwrap();
        let other = dir.path().join("other.tex");
        fs::write(&other, "Other").unwrap();
        let link = || Action::Link {
            path: file.to_string_lossy().into_owned(),
            kind: "solution".into(),
            title: "Legacy".into(),
        };
        assert_eq!(
            change(&pool, other.to_str().unwrap(), "a", link())
                .await
                .unwrap_err(),
            "SOLUTION_LINK_INVALID"
        );
        assert!(list(&pool, other.to_str().unwrap())
            .await
            .unwrap()
            .items
            .is_empty());
        change(&pool, &source, "a", link()).await.unwrap();
        change(&pool, &source, "a", Action::Unlink).await.unwrap();
        change(&pool, other.to_str().unwrap(), "b", link())
            .await
            .unwrap();
        assert_eq!(fs::read_to_string(file).unwrap(), "Existing");
    }

    #[tokio::test]
    async fn multiple_files_survive_restart_and_only_active_final_answers_count() {
        let (dir, pool, source) = database().await;
        sqlx::query("INSERT INTO resource_files(resource_id,file_type_id) VALUES('q','theorem')")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(list(&pool, &source).await.unwrap().default_kind, "proof");
        change(&pool, &source, "a", create("solution", "first", false))
            .await
            .unwrap();
        assert!(!solved(&pool).await);
        change(&pool, &source, "b", create("solution", "second", true))
            .await
            .unwrap();
        change(&pool, &source, "c", create("proof", "third", true))
            .await
            .unwrap();
        assert!(solved(&pool).await);
        change(&pool, &source, "b", Action::Archive).await.unwrap();
        assert!(solved(&pool).await);
        change(&pool, &source, "c", Action::Reopen).await.unwrap();
        assert!(!solved(&pool).await);
        change(&pool, &source, "b", Action::Restore).await.unwrap();
        change(
            &pool,
            &source,
            "a",
            Action::Save {
                expected: "first".into(),
                content: "revised".into(),
                finalized: false,
            },
        )
        .await
        .unwrap();
        change(
            &pool,
            &source,
            "a",
            Action::Rename {
                title: "  Direct  ".into(),
            },
        )
        .await
        .unwrap();
        pool.close().await;
        let db = DatabaseManager::new(dir.path().to_str().unwrap())
            .await
            .unwrap();
        let items = list(&db.pool, &source).await.unwrap().items;
        assert_eq!(items.len(), 3);
        assert_eq!(items[0].title, "Direct");
        assert_eq!(items[0].content.as_deref(), Some("revised"));
        assert!(Path::new(&items[1].path).ends_with("Solutions/ALG-001-solution-02.tex"));
        assert!(Path::new(&items[2].path).ends_with("Proofs/ALG-001-proof-01.tex"));
        assert_eq!(fs::read_to_string(source).unwrap(), "Question");
        assert!(solved(&db.pool).await);
    }

    #[tokio::test]
    async fn refuses_cross_source_writes_conflicts_and_empty_finalization() {
        let (dir, pool, source) = database().await;
        let other = dir.path().join("other.tex");
        fs::write(&other, "Other").unwrap();
        let existing = dir.path().join("Solutions/ALG-001-solution-01.tex");
        fs::create_dir(existing.parent().unwrap()).unwrap();
        fs::write(&existing, "Original").unwrap();
        change(&pool, &source, "a", create("solution", "A", false))
            .await
            .unwrap();
        let file = dir.path().join("Solutions/ALG-001-solution-02.tex");
        fs::write(&file, "External").unwrap();
        let update = || Action::Save {
            expected: "A".into(),
            content: "B".into(),
            finalized: true,
        };
        assert!(change(&pool, other.to_str().unwrap(), "a", update())
            .await
            .is_err());
        assert_eq!(
            change(&pool, &source, "a", update()).await.unwrap_err(),
            "SOLUTION_CONFLICT"
        );
        assert!(change(&pool, &source, "b", create("proof", " ", true))
            .await
            .is_err());
        assert_eq!(fs::read_to_string(file).unwrap(), "External");
        assert_eq!(fs::read_to_string(existing).unwrap(), "Original");
        assert!(!solved(&pool).await);
        assert_eq!(list(&pool, &source).await.unwrap().items.len(), 1);
    }

    #[tokio::test]
    async fn independent_metadata_copies_hierarchy_and_only_selected_tags() {
        let (_dir, pool, source) = database().await;
        sqlx::query(
            "INSERT INTO chapters(id,name,field_id,collection) VALUES('c','C','algebra','math')",
        )
        .execute(&pool)
        .await
        .unwrap();
        crate::save_typed_metadata_in_pool(
            &pool,
            "q".into(),
            "file".into(),
            json!({
                "fieldId":"algebra", "chapters":["c"], "fileTypeId":"theorem",
                "preambleId":"auto", "buildCommand":"xelatex", "customTags":["Α"],
                "fileDescription":"question only"
            }),
        )
        .await
        .unwrap();
        change(&pool, &source, "a", create("proof", "A", true))
            .await
            .unwrap();
        change(
            &pool,
            &source,
            "b",
            Action::Create {
                kind: "proof".into(),
                title: "Other".into(),
                content: "B".into(),
                finalized: false,
                metadata: Some(json!({"customTags":["Α"]})),
            },
        )
        .await
        .unwrap();
        let before = list(&pool, &source).await.unwrap();
        assert_eq!(before.defaults["customTags"], json!(["Α"]));
        let first = &before.items[0];
        assert_eq!(first.collection.as_deref(), Some("math"));
        assert_eq!(first.metadata["fieldId"], "algebra");
        assert_eq!(first.metadata["chapters"], json!(["c"]));
        assert_eq!(first.metadata["buildCommand"], "xelatex");
        assert_eq!(first.metadata["preambleId"], "auto");
        assert_eq!(first.metadata["fileTypeId"], "proof");
        assert_eq!(first.metadata["customTags"], json!([]));
        assert!(first.metadata["fileDescription"].is_null());
        let update = || Action::Details {
            title: "Direct".into(),
            expected: first.metadata.clone(),
            metadata: json!({"solutionMethod":"Επαγωγή","fileDescription":"Proof only","chapters":[],"date":"2026-01-01",
                "solutionGrade":"Β΄","solutionExtent":"2 σελίδες","estimatedMinutes":0,"requiredConcepts":["Όρια"," Όρια "],
                "customTags":["Β"],"buildCommand":"pdflatex","preambleId":null}),
        };
        change(&pool, &source, "a", update()).await.unwrap();
        assert_eq!(
            change(&pool, &source, "a", update()).await.unwrap_err(),
            "SOLUTION_METADATA_CONFLICT"
        );
        let after = list(&pool, &source).await.unwrap();
        assert_eq!(after.items[0].metadata["solutionMethod"], "Επαγωγή");
        assert_eq!(after.items[0].metadata["estimatedMinutes"], 0);
        assert_eq!(after.items[0].metadata["requiredConcepts"], json!(["Όρια"]));
        assert_eq!(after.items[0].metadata["solutionGrade"], "Β΄");
        assert_eq!(after.items[0].metadata["solutionExtent"], "2 σελίδες");
        let cleared = merge_details(
            after.items[0].metadata.clone(),
            &json!({"estimatedMinutes":null,"requiredConcepts":[]}),
        )
        .unwrap();
        assert!(cleared["estimatedMinutes"].is_null() && cleared["requiredConcepts"].is_null());
        assert!(merge_details(cleared, &json!({"estimatedMinutes":-1})).is_err());
        assert_eq!(after.items[0].metadata["date"], "2026-01-01");
        assert_eq!(after.items[0].metadata["customTags"], json!(["Β"]));
        assert!(after.items[0].metadata["preambleId"].is_null());
        assert_eq!(after.items[0].metadata["chapters"], json!([]));
        assert_eq!(after.items[1].metadata["customTags"], json!(["Α"]));
        assert_eq!(after.items[1].metadata["chapters"], json!(["c"]));
        assert_eq!(after.defaults, before.defaults);
        assert_eq!(fs::read_to_string(&first.path).unwrap(), "A");
        assert!(solved(&pool).await);
        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM resource_file_solutions WHERE file_id='q'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(count, 2);
    }

    #[tokio::test]
    async fn preferred_and_order_are_source_scoped_and_do_not_rename_files() {
        let (_dir, pool, source) = database().await;
        for id in ["a", "b", "c"] {
            change(&pool, &source, id, create("solution", id, id != "b"))
                .await
                .unwrap();
        }
        let prefer = || Action::Prefer { preferred: true };
        change(&pool, &source, "a", prefer()).await.unwrap();
        assert!(change(&pool, &source, "b", prefer()).await.is_err());
        change(&pool, &source, "c", prefer()).await.unwrap();
        change(&pool, &source, "c", Action::Move { up: true })
            .await
            .unwrap();
        let items = list(&pool, &source).await.unwrap().items;
        assert_eq!(
            items.iter().map(|s| s.number).collect::<Vec<_>>(),
            vec![3, 2, 1]
        );
        assert!(items[0].preferred && !items[2].preferred);
        assert!(items[0].path.ends_with("ALG-001-solution-03.tex"));
        change(&pool, &source, "c", Action::Reopen).await.unwrap();
        assert!(!list(&pool, &source)
            .await
            .unwrap()
            .items
            .iter()
            .any(|s| s.preferred));
    }

    #[tokio::test]
    async fn link_and_unlink_keep_existing_file_and_resource_intact() {
        let (dir, pool, source) = database().await;
        let file = dir.path().join("my-answer.tex");
        fs::write(&file, "Existing").unwrap();
        sqlx::query("INSERT INTO resources(id,path,type,collection,title) VALUES('answer',?,'file','math','Existing')")
            .bind(file.to_str().unwrap()).execute(&pool).await.unwrap();
        let link = |path: &Path| Action::Link {
            path: path.to_str().unwrap().into(),
            kind: "solution".into(),
            title: "Linked".into(),
        };
        assert!(change(&pool, &source, "self", link(Path::new(&source)))
            .await
            .is_err());
        change(&pool, &source, "s", link(&file)).await.unwrap();
        let other = dir.path().join("other.tex");
        fs::write(&other, "Other").unwrap();
        assert!(change(&pool, other.to_str().unwrap(), "t", link(&file))
            .await
            .is_err());
        let item = list(&pool, &source).await.unwrap().items.pop().unwrap();
        assert_eq!(item.resource_id.as_deref(), Some("answer"));
        assert!(item.linked && !item.finalized);
        let moved = dir.path().join("renamed.tex");
        let target = moved.to_str().unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let preview = plan(&mut conn, &source, target).await.unwrap();
        drop(conn);
        relocate(&pool, &source, target, &preview, true)
            .await
            .unwrap();
        change(&pool, target, "s", Action::Unlink).await.unwrap();
        assert!(list(&pool, target).await.unwrap().items.is_empty());
        let title: String = sqlx::query_scalar("SELECT title FROM resources WHERE id='answer'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(title, "Existing");
        assert_eq!(fs::read_to_string(&file).unwrap(), "Existing");
        assert!(!solved(&pool).await);
        change(&pool, other.to_str().unwrap(), "t", link(&file))
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn database_and_graph_share_ids_and_exclude_archived_edges() {
        use crate::graph_processor::{process_graph_data, GraphFilters};
        let (_dir, pool, source) = database().await;
        let manager = DatabaseManager {
            pool: pool.clone(),
            path: String::new(),
        };
        let filters = || GraphFilters {
            show_packages: false,
            show_bibliographies: false,
            show_images: false,
            show_classes: false,
            show_dtx: false,
            show_ins: false,
        };
        change(&pool, &source, "a", create("solution", "draft", false))
            .await
            .unwrap();
        change(&pool, &source, "b", create("proof", "proof", true))
            .await
            .unwrap();
        change(&pool, &source, "b", Action::Prefer { preferred: true })
            .await
            .unwrap();
        let rows = manager.get_resources_by_collection("math").await.unwrap();
        let owner = rows.iter().find(|row| row.id == "q").unwrap();
        assert_eq!(owner.solution_links.len(), 2);
        assert!(owner.solution_links[1].preferred);
        let proof = rows.iter().find(|row| row.id == "b").unwrap();
        assert_eq!(proof.solution_links[0].source_path, source);
        let graph = process_graph_data(&manager, vec!["math".into()], filters())
            .await
            .unwrap();
        assert_eq!(graph.links.len(), 2);
        let node = graph.nodes.iter().find(|n| n.id == "b").unwrap();
        assert_eq!(node.kind, "proof");
        assert!(node.solution.as_ref().unwrap().preferred);
        assert!(graph
            .links
            .iter()
            .any(|edge| edge.source == "q" && edge.target == "b" && edge.link_type == "proof"));
        change(&pool, &source, "b", Action::Archive).await.unwrap();
        let graph = process_graph_data(&manager, vec!["math".into()], filters())
            .await
            .unwrap();
        assert_eq!(graph.links.len(), 1);
        assert_eq!(graph.links[0].target, "a");
        assert!(!solved(&pool).await);
        change(&pool, &source, "a", Action::Unlink).await.unwrap();
        let graph = process_graph_data(&manager, vec!["math".into()], filters())
            .await
            .unwrap();
        assert!(graph.links.is_empty());
        assert!(graph
            .nodes
            .iter()
            .any(|node| node.id == "a" && node.solution.is_none()));
    }

    #[tokio::test]
    async fn solution_history_follows_moves_and_rolls_back_conflicting_writes() {
        use crate::history::{get_file_history, get_snapshot_content};
        let (dir, pool, source) = database().await;
        change(&pool, &source, "a", create("solution", "A", false))
            .await
            .unwrap();
        let item = list(&pool, &source).await.unwrap().items.pop().unwrap();
        let save = |expected: &str, content: &str, finalized| Action::Save {
            expected: expected.into(),
            content: content.into(),
            finalized,
        };
        change(&pool, &source, "a", save("A", "A", false))
            .await
            .unwrap();
        assert!(change(&pool, &source, "a", save("wrong", "lost", false))
            .await
            .is_err());
        change(&pool, &source, "a", save("A", "B", false))
            .await
            .unwrap();
        change(&pool, &source, "a", save("B", "B", true))
            .await
            .unwrap();
        change(&pool, &source, "a", Action::Reopen).await.unwrap();
        assert!(get_file_history(&pool, &source, None)
            .await
            .unwrap()
            .is_empty());
        let target = dir.path().join("moved.tex").to_string_lossy().into_owned();
        let mut conn = pool.acquire().await.unwrap();
        let expected = plan(&mut conn, &source, &target).await.unwrap();
        drop(conn);
        relocate(&pool, &source, &target, &expected, true)
            .await
            .unwrap();
        assert!(get_file_history(&pool, &item.path, None)
            .await
            .unwrap()
            .is_empty());
        let moved = list(&pool, &target).await.unwrap().items.pop().unwrap();
        let entries = get_file_history(&pool, &moved.path, None).await.unwrap();
        assert_eq!(entries.len(), 4);
        assert_eq!(
            entries[0].summary.as_deref(),
            Some("solution.history.reopened")
        );
        assert_eq!(
            entries[1].summary.as_deref(),
            Some("solution.history.finalized")
        );
        assert_eq!(
            get_snapshot_content(&pool, &entries[2].id).await.unwrap(),
            "B"
        );
        assert_eq!(
            get_snapshot_content(&pool, &entries[3].id).await.unwrap(),
            "A"
        );
    }

    #[tokio::test]
    async fn linked_moves_roll_back_collisions_and_can_keep_the_old_location() {
        let (dir, pool, source) = database().await;
        let target = dir.path().join("new.tex").to_string_lossy().into_owned();
        change(&pool, &source, "a", create("solution", "A", true))
            .await
            .unwrap();
        change(&pool, &source, "b", create("solution", "B", false))
            .await
            .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let expected = plan(&mut conn, &source, &target).await.unwrap();
        drop(conn);
        fs::write(&expected[1].to, "Unrelated").unwrap();
        assert!(relocate(&pool, &source, &target, &expected, true)
            .await
            .is_err());
        assert!(expected[0].from.exists());
        assert!(!expected[0].to.exists());
        assert_eq!(fs::read_to_string(&expected[1].to).unwrap(), "Unrelated");
        assert_eq!(list(&pool, &source).await.unwrap().items.len(), 2);
        relocate(&pool, &source, &target, &expected, false)
            .await
            .unwrap();
        assert!(expected[0].from.exists());
        assert_eq!(list(&pool, &target).await.unwrap().items.len(), 2);
        fs::remove_file(&expected[1].to).unwrap();
        let moved = dir
            .path()
            .join("new/again.tex")
            .to_string_lossy()
            .into_owned();
        let mut conn = pool.acquire().await.unwrap();
        let expected = plan(&mut conn, &target, &moved).await.unwrap();
        drop(conn);
        relocate(&pool, &target, &moved, &expected, true)
            .await
            .unwrap();
        assert_eq!(fs::read_to_string(&expected[1].to).unwrap(), "B");
        assert_eq!(list(&pool, &moved).await.unwrap().items.len(), 2);
    }
}
