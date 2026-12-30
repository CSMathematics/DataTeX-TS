//! Append-only document drafts in the active project database.
pub(crate) mod answers;
pub(crate) mod composition;
use crate::{history::hash_content, is_tex_path, AppState};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};
use tauri::State;
use tokio::io::AsyncReadExt;

const MAX_SNAPSHOT: u64 = 256 * 1024;
const MAX_COUNTER: i64 = 9_007_199_254_740_991;
const INVALID: &str = "invalid_draft";

async fn project(state: &AppState, scope: &str) -> Result<SqlitePool, String> {
    let guard = state.db_manager.lock().await;
    guard
        .as_ref()
        .filter(|db| db.path == scope)
        .map(|db| db.pool.clone())
        .ok_or_else(|| "draft_database_changed".into())
}

fn message(e: sqlx::Error) -> String {
    e.to_string()
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Summary {
    id: String,
    title: String,
    revision: i64,
    saved_at: i64,
}

async fn summaries(pool: &SqlitePool, id: Option<&str>) -> Result<Vec<Summary>, String> {
    let query = if let Some(id) = id {
        sqlx::query_as(
            "SELECT draft_id AS id, title, revision, saved_at FROM creator_revisions
             WHERE draft_id = ? ORDER BY revision DESC",
        )
        .bind(id)
    } else {
        sqlx::query_as(
            "SELECT draft_id AS id, title, revision, saved_at FROM creator_revisions r
             WHERE revision = (SELECT MAX(revision) FROM creator_revisions WHERE draft_id = r.draft_id)
             ORDER BY saved_at DESC, rowid DESC",
        )
    };
    query.fetch_all(pool).await.map_err(message)
}

#[tauri::command]
pub(crate) async fn list_drafts_cmd(
    state: State<'_, AppState>,
    scope: String,
    id: Option<String>,
) -> Result<Vec<Summary>, String> {
    summaries(&project(&state, &scope).await?, id.as_deref()).await
}

async fn load(pool: &SqlitePool, id: &str, revision: Option<i64>) -> Result<String, String> {
    sqlx::query_scalar(
        "SELECT payload FROM creator_revisions WHERE draft_id = ? AND (? IS NULL OR revision = ?)
         ORDER BY revision DESC LIMIT 1",
    )
    .bind(id)
    .bind(revision)
    .bind(revision)
    .fetch_one(pool)
    .await
    .map_err(message)
}

#[tauri::command]
pub(crate) async fn load_draft_cmd(
    state: State<'_, AppState>,
    scope: String,
    id: String,
    revision: Option<i64>,
) -> Result<String, String> {
    load(&project(&state, &scope).await?, &id, revision).await
}

#[derive(Serialize, sqlx::FromRow)]
pub(crate) struct Source {
    id: String,
    path: String,
    kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    metadata: Option<Value>,
}

fn is_figure_path(path: &str) -> bool {
    path.rsplit_once('.').is_some_and(|(_, ext)| {
        ["png", "jpg", "jpeg", "pdf"]
            .iter()
            .any(|e| ext.eq_ignore_ascii_case(e))
    })
}

// Never read a file path supplied in a draft. Resolve identities against SQLite,
// including collections that are currently hidden in the database view.
async fn sources(pool: &SqlitePool, ids: &HashSet<String>) -> Result<Vec<Source>, String> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let rows = sqlx::query_as::<_, Source>(
        "SELECT id, path, type AS kind, CASE WHEN type='file' AND json_valid(metadata) THEN metadata END AS metadata
         FROM resources WHERE id IN (SELECT value FROM json_each(?))",
    )
    .bind(json!(ids))
    .fetch_all(pool)
    .await
    .map_err(message)?;
    let mut available = Vec::new();
    for mut row in rows {
        if (is_tex_path(&row.path) || is_figure_path(&row.path))
            && tokio::fs::metadata(&row.path)
                .await
                .is_ok_and(|m| m.is_file())
        {
            row.metadata = row.metadata.as_ref().map(crate::exercise_profile::profile);
            available.push(row);
        }
    }
    Ok(available)
}

#[tauri::command]
pub(crate) async fn draft_sources_cmd(
    state: State<'_, AppState>,
    scope: String,
    ids: HashSet<String>,
) -> Result<Vec<Source>, String> {
    sources(&project(&state, &scope).await?, &ids).await
}

async fn snapshot(pool: &SqlitePool, hash: &str) -> Result<String, String> {
    let content: String =
        sqlx::query_scalar("SELECT content FROM creator_snapshots WHERE hash = ?")
            .bind(hash)
            .fetch_one(pool)
            .await
            .map_err(message)?;
    if hash_content(&content) != hash {
        return Err("invalid_snapshot".into());
    }
    Ok(content)
}

#[tauri::command]
pub(crate) async fn draft_snapshot_cmd(
    state: State<'_, AppState>,
    scope: String,
    hash: String,
) -> Result<String, String> {
    snapshot(&project(&state, &scope).await?, &hash).await
}

async fn read_small_source(path: &str) -> Option<String> {
    read_source(path, MAX_SNAPSHOT).await
}

async fn read_source(path: &str, limit: u64) -> Option<String> {
    let file = tokio::fs::File::open(path).await.ok()?;
    if !file.metadata().await.ok()?.is_file() {
        return None;
    }
    let mut text = String::new();
    let size = file.take(limit + 1).read_to_string(&mut text).await.ok()?;
    (size <= limit as usize).then_some(text)
}

fn identifier(value: &Value) -> Result<&str, &'static str> {
    value
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or(INVALID)
}

fn counter(value: &Value) -> Result<i64, &'static str> {
    value
        .as_i64()
        .filter(|n| (0..=MAX_COUNTER).contains(n))
        .ok_or(INVALID)
}

fn validate_nodes<'a>(
    nodes: &'a mut Value,
    scope: &str,
    seen: &mut HashSet<String>,
    uncaptured: &mut Vec<&'a mut Value>,
) -> Result<(), &'static str> {
    for node in nodes.as_array_mut().ok_or(INVALID)? {
        if !seen.insert(identifier(&node["nodeId"])?.to_owned())
            || !matches!(
                identifier(&node["kind"])?,
                "section"
                    | "subsection"
                    | "prompt"
                    | "exercise"
                    | "latex"
                    | "theory"
                    | "definition"
                    | "theorem"
                    | "proof"
                    | "example"
                    | "figure"
                    | "table"
                    | "pageBreak"
                    | "answerSpace"
            )
            || !node["title"].is_string()
            || !node["visible"].is_boolean()
            || !node["numbered"].is_boolean()
            || !composition::layout::valid_exam_fields(
                node,
                node["kind"].as_str().unwrap_or_default(),
            )
            || ["showTitle", "newPage", "keepWithNext"]
                .iter()
                .any(|field| node.get(*field).is_some_and(|v| !v.is_boolean()))
            || node.get("answerStyle").is_some_and(|v| {
                node["kind"] != "answerSpace"
                    || !matches!(v.as_str(), Some("lines" | "grid" | "blank"))
            })
            || node.get("answerRows").is_some_and(|v| {
                node["kind"] != "answerSpace" || !v.as_u64().is_some_and(|n| (1..=60).contains(&n))
            })
            || node.get("pointHundredths").is_some_and(|v| {
                node["kind"] != "exercise" || !v.as_u64().is_some_and(|n| n <= 1_000_000)
            })
            || node.get("estimatedMinutes").is_some_and(|v| {
                node["kind"] != "exercise" || !v.as_u64().is_some_and(|n| n <= 10080)
            })
            || node.get("pointsLocked").is_some_and(|v| {
                node["kind"] != "exercise"
                    || v.as_bool().is_none()
                    || (v == true
                        && node
                            .get("pointHundredths")
                            .and_then(Value::as_u64)
                            .is_none())
            })
            || node.get("targetHundredths").is_some_and(|v| {
                !matches!(node["kind"].as_str(), Some("section" | "subsection"))
                    || !v.as_u64().is_some_and(|n| n <= 1_000_000)
            })
            || !node["children"].is_array()
            || node.get("latex").is_some_and(|v| !v.is_string())
        {
            return Err(INVALID);
        }
        if node.get("hints").is_some() {
            composition::hints::validate(node)?;
        }
        if node.get("mistakes").is_some() {
            composition::mistakes::validate(node)?;
        }
        if node.get("answers").is_some() {
            answers::validate(node)?;
        }
        if let Some(questions) = node.get("questions") {
            if node["kind"] != "exercise" {
                return Err(INVALID);
            }
            composition::questions::validate(questions, seen)?;
        }
        let fields = node.as_object_mut().ok_or(INVALID)?;
        for (field, value) in fields {
            match field.as_str() {
                "children" => validate_nodes(value, scope, seen, uncaptured)?,
                "resource" => {
                    if identifier(&value["database"])? != scope
                        || value.get("fingerprint").is_some_and(|v| !v.is_string())
                    {
                        return Err(INVALID);
                    }
                    identifier(&value["id"])?;
                    identifier(&value["kind"])?;
                    identifier(&value["path"])?;
                    if let Some(hash) = value.get("snapshotId") {
                        identifier(hash)?;
                    } else {
                        uncaptured.push(value);
                    }
                }
                _ => {}
            }
        }
    }
    Ok(())
}

async fn save(
    pool: &SqlitePool,
    scope: &str,
    payload: &str,
    expected: Option<i64>,
) -> Result<String, String> {
    let mut draft: Value = serde_json::from_str(payload).map_err(|_| INVALID)?;
    let revision = counter(&draft["revision"])?;
    let saved_at = counter(&draft["savedAt"])?;
    let id = identifier(&draft["id"])?.to_owned();
    identifier(&draft["template"])?;
    identifier(&draft["preamble"])?;
    composition::validate_settings(&draft)?;
    if draft["schemaVersion"] != 1
        || !draft["title"].is_string()
        || !matches!(identifier(&draft["type"])?, "worksheet" | "notes" | "exam")
        || !matches!(
            identifier(&draft["engine"])?,
            "auto" | "pdflatex" | "xelatex" | "lualatex"
        )
        || expected.is_some_and(|previous| previous < 0 || revision <= previous)
    {
        return Err(INVALID.into());
    }
    let mut refs = Vec::new();
    validate_nodes(&mut draft["root"], scope, &mut HashSet::new(), &mut refs)?;
    let ids = refs
        .iter()
        .filter_map(|r| r["id"].as_str().map(str::to_owned))
        .collect();
    let mut captured = HashMap::new();
    let mut contents = HashMap::new();
    for source in sources(pool, &ids).await? {
        if !is_tex_path(&source.path) {
            continue;
        }
        if let Some(text) = read_small_source(&source.path).await {
            let hash = hash_content(&text);
            contents.entry(hash.clone()).or_insert(text);
            captured.insert(source.id, (source.path, hash));
        }
    }
    for resource in refs {
        if let Some((path, hash)) = captured.get(identifier(&resource["id"])?) {
            resource["path"] = json!(path);
            resource["snapshotId"] = json!(hash);
        }
    }
    answers::inspect(pool, &draft["root"], Some(&mut contents)).await?;
    let encoded = draft.to_string();
    let mut tx = pool.begin().await.map_err(message)?;
    // The first statement takes the write lock and checks the head atomically.
    // NULL matches only a new document, including when revision zero exists.
    let inserted = sqlx::query(
        "INSERT INTO creator_revisions(draft_id,revision,title,saved_at,payload)
         SELECT ?,?,?,?,? WHERE (SELECT MAX(revision) FROM creator_revisions WHERE draft_id = ?) IS ?",
    )
    .bind(&id).bind(revision).bind(draft["title"].as_str()).bind(saved_at)
    .bind(&encoded).bind(&id).bind(expected)
    .execute(&mut *tx).await.map_err(message)?;
    if inserted.rows_affected() != 1 {
        return Err("draft_conflict".into());
    }
    for (hash, text) in contents {
        sqlx::query(
            "INSERT INTO creator_snapshots(hash,content) VALUES (?,?) ON CONFLICT(hash) DO NOTHING",
        )
        .bind(hash)
        .bind(text)
        .execute(&mut *tx)
        .await
        .map_err(message)?;
    }
    tx.commit().await.map_err(message)?;
    Ok(encoded)
}

#[tauri::command]
pub(crate) async fn save_draft_cmd(
    state: State<'_, AppState>,
    scope: String,
    payload: String,
    expected: Option<i64>,
) -> Result<String, String> {
    save(&project(&state, &scope).await?, &scope, &payload, expected).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::manager::DatabaseManager;

    fn sample(scope: &str, rev: i64) -> Value {
        json!({
            "schemaVersion": 1, "id": "sheet", "revision": rev, "savedAt": 100 + rev,
            "template":"worksheet", "engine":"auto", "preamble":"auto", "title":"Άλγεβρα",
            "type":"worksheet", "root":[{"nodeId":"first","kind":"exercise","title":"Εξίσωση",
                "numbered":true,"visible":true,"children":[],
                "resource":{"database":scope,"id":"q","kind":"file","path":"old.tex"}}]
        })
    }

    async fn database() -> SqlitePool {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        DatabaseManager::init_schema(&pool).await.unwrap();
        pool
    }

    #[tokio::test]
    async fn grading_rules_reject_overlaps_and_invalid_penalties_before_save() {
        let pool = database().await;
        let mut draft = sample("db", 0);
        draft["gradingRules"] = json!({"groups":[{"take":1,"ids":["first","second"]}],
            "bonus":[],"minutes":{"first":5,"second":10},"wrong":25,"help":50,"floor":-100,"cap":2000});
        let saved = save(&pool, "db", &draft.to_string(), None).await.unwrap();
        draft["revision"] = json!(1);
        for (path, bad) in [
            ("/groups/0/take", json!(0)),
            ("/groups/0/take", json!(2)),
            ("/bonus", json!(["first"])),
            ("/minutes/first", json!(0)),
            ("/wrong", json!(-1)),
            ("/help", json!(null)),
            ("/floor", json!(100)),
            ("/cap", json!(1.5)),
        ] {
            let mut attempted = draft.clone();
            *attempted["gradingRules"].pointer_mut(path).unwrap() = bad;
            assert_eq!(
                save(&pool, "db", &attempted.to_string(), Some(0))
                    .await
                    .unwrap_err(),
                INVALID
            );
        }
        assert_eq!(load(&pool, "sheet", None).await.unwrap(), saved);
    }

    #[tokio::test]
    async fn topic_target_is_separate_from_exercise_points() {
        let pool = database().await;
        let mut draft = sample("db", 0);
        draft["root"][0]["pointHundredths"] = json!(725);
        let children = draft["root"].take();
        draft["root"] = json!([{"nodeId":"topic","kind":"section","title":"A","visible":true,
            "numbered":true, "targetHundredths":2500, "children":children}]);
        let saved = save(&pool, "db", &draft.to_string(), None).await.unwrap();
        draft["revision"] = json!(1);
        for (path, bad) in [
            ("/targetHundredths", json!(1.25)),
            ("/targetHundredths", json!(-1)),
            ("/targetHundredths", json!(1000001)),
            ("/kind", json!("exercise")),
        ] {
            let mut attempted = draft.clone();
            *attempted["root"][0].pointer_mut(path).unwrap() = bad;
            assert_eq!(
                save(&pool, "db", &attempted.to_string(), Some(0))
                    .await
                    .unwrap_err(),
                INVALID
            );
        }
        assert_eq!(load(&pool, "sheet", None).await.unwrap(), saved);
    }

    #[tokio::test]
    async fn assessment_profiles_round_trip_and_reject_invalid_updates() {
        let pool = database().await;
        let mut draft = sample("db", 0);
        draft["assessment"] = json!({"totalPoints":20, "step":0.25});
        save(&pool, "db", &draft.to_string(), None).await.unwrap();
        draft["revision"] = json!(1);
        draft["type"] = json!("exam");
        draft["template"] = json!("exam");
        draft["assessment"] = json!({"totalPoints":20.01, "step":0.25, "profile":{
            "kind":"project","language":"el","topic":"Όρια","questionCount":2,
            "assignment":{"deadline":"2028-02-29","deliverables":"PDF","instructions":"Κείμενο",
                "weights":[{"label":"A","basisPoints":4050},{"label":"B","basisPoints":5950}]}
        }});
        for (path, bad) in [
            ("/totalPoints", json!(1.001)),
            ("/step", json!(0)),
            ("/step", json!(0.001)),
            ("/step", json!(10001)),
            ("/profile/kind", json!("official")),
            ("/profile/questionCount", json!(0)),
            ("/profile/assignment/deadline", json!("2027-02-29")),
            ("/profile/assignment/weights/0/label", json!("  ")),
            ("/profile/assignment/weights/1/basisPoints", json!(10001)),
        ] {
            let mut invalid = draft.clone();
            *invalid["assessment"].pointer_mut(path).unwrap() = bad;
            assert!(save(&pool, "db", &invalid.to_string(), Some(0))
                .await
                .is_err());
        }
        save(&pool, "db", &draft.to_string(), Some(0))
            .await
            .unwrap();
        draft["revision"] = json!(2);
        draft["type"] = json!("worksheet");
        draft["template"] = json!("worksheet");
        save(&pool, "db", &draft.to_string(), Some(1))
            .await
            .unwrap();
        for rev in [1, 2] {
            let payload = load(&pool, "sheet", Some(rev)).await.unwrap();
            let saved: Value = serde_json::from_str(&payload).unwrap();
            assert_eq!(saved["assessment"], draft["assessment"]);
        }
    }

    #[test]
    fn validates_optional_layout_fields_before_saving() {
        let mut nodes = sample("db", 0)["root"].take();
        let valid = |nodes: &mut Value| {
            validate_nodes(nodes, "db", &mut HashSet::new(), &mut vec![]).is_ok()
        };
        for invalid in [json!(-1), json!(10081), json!(1.5), json!("5")] {
            nodes[0]["estimatedMinutes"] = invalid;
            assert!(!valid(&mut nodes));
        }
        nodes[0]["estimatedMinutes"] = json!(0);
        assert!(valid(&mut nodes));
        nodes[0].as_object_mut().unwrap().remove("estimatedMinutes");
        for invalid in [json!(-1), json!(1_000_001), json!(1.5), json!("5")] {
            nodes[0]["pointHundredths"] = invalid;
            assert!(!valid(&mut nodes));
        }
        nodes[0]["pointHundredths"] = json!(0);
        assert!(valid(&mut nodes));
        nodes[0]["pointsLocked"] = json!(true);
        assert!(valid(&mut nodes));
        nodes[0].as_object_mut().unwrap().remove("pointHundredths");
        assert!(!valid(&mut nodes));
        nodes[0]["pointHundredths"] = json!(0);
        nodes[0]["pointsLocked"] = json!("true");
        assert!(!valid(&mut nodes));
        nodes[0]["pointsLocked"] = json!(false);
        nodes[0]["kind"] = json!("answerSpace");
        assert!(!valid(&mut nodes));
        nodes[0].as_object_mut().unwrap().remove("pointsLocked");
        nodes[0].as_object_mut().unwrap().remove("pointHundredths");
        nodes[0]["kind"] = json!("exercise");
        nodes[0]["answerRows"] = json!(5);
        assert!(!valid(&mut nodes));
        nodes[0]["kind"] = json!("answerSpace");
        nodes[0]["answerStyle"] = json!("grid");
        assert!(valid(&mut nodes));
        for invalid in [json!(0), json!(61), json!(1.5), json!("5")] {
            nodes[0]["answerRows"] = invalid;
            assert!(!valid(&mut nodes));
        }
        nodes[0]["answerRows"] = json!(60);
        nodes[0]["answerStyle"] = json!("unknown");
        assert!(!valid(&mut nodes));
        nodes[0]["answerStyle"] = json!("blank");
        nodes[0]["newPage"] = json!("false");
        assert!(!valid(&mut nodes));
    }

    #[tokio::test]
    async fn private_answers_track_both_files_and_survive_relocation_and_archival() {
        let pool = database().await;
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("α.tex");
        let answer = temp.path().join("β.tex");
        std::fs::write(&source, "Question").unwrap();
        std::fs::write(&answer, "Private").unwrap();
        sqlx::query("INSERT INTO collections(name,type) VALUES('math','files')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO resources(id,path,type,collection) VALUES('q',?,'file','math')")
            .bind(source.to_str())
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO solution_files(id,source_path,path,kind,number,finalized) VALUES('a',?,?,'proof',1,1)")
            .bind(source.to_str()).bind(answer.to_str()).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO solution_details(solution_id,position,preferred) VALUES('a',1,1)")
            .execute(&pool)
            .await
            .unwrap();
        let mut draft = sample("db", 0);
        draft["root"][0]["pointHundredths"] = json!(325);
        let method = json!({"id":"a","kind":"proof","ownerId":"q","hash":hash_content("Private"),
            "solutionMethod":"Επαγωγή","solutionExtent":"","solutionGrade":"Β","estimatedMinutes":0,"requiredConcepts":[]});
        draft["root"][0]["answers"] =
            json!({"sourceHash":hash_content("Question"), "methods":[method]});
        for (field, invalid) in [
            ("partId", json!("unknown")),
            ("hash", json!("bad")),
            ("estimatedMinutes", json!(-1)),
        ] {
            let mut bad = draft.clone();
            bad["root"][0]["answers"]["methods"][0][field] = invalid;
            assert_eq!(
                save(&pool, "db", &bad.to_string(), None).await.unwrap_err(),
                INVALID
            );
        }
        let saved = save(&pool, "db", &draft.to_string(), None).await.unwrap();
        assert!(!saved.contains("Private"));
        let mut other = sample("db", 0);
        other["id"] = json!("other");
        other["root"][0]["pointHundredths"] = json!(500);
        other["root"][0]["answers"] = json!({"sourceHash":hash_content("Question"), "methods":[
            {"id":"short","kind":"short","text":"42","solutionMethod":"","solutionExtent":"",
            "solutionGrade":"","requiredConcepts":[]}
        ]});
        save(&pool, "db", &other.to_string(), None).await.unwrap();
        for (id, points, kind) in [("sheet", 325, "proof"), ("other", 500, "short")] {
            let stored: Value =
                serde_json::from_str(&load(&pool, id, Some(0)).await.unwrap()).unwrap();
            assert_eq!(stored["root"][0]["pointHundredths"], points);
            assert_eq!(stored["root"][0]["answers"]["methods"][0]["kind"], kind);
        }
        assert_eq!(load(&pool, "sheet", None).await.unwrap(), saved);
        assert_eq!(std::fs::read_to_string(&source).unwrap(), "Question");
        assert_eq!(std::fs::read_to_string(&answer).unwrap(), "Private");
        let root = &draft["root"];
        assert!(answers::inspect(&pool, root, None)
            .await
            .unwrap()
            .is_empty());
        let material = answers::teacher_material(&pool, root).await.unwrap();
        assert!(material.stale.is_empty());
        assert_eq!(
            material.files.get("a").map(|f| f.content.as_str()),
            Some("Private")
        );
        let moved = temp.path().join("moved.tex");
        std::fs::rename(&answer, &moved).unwrap();
        sqlx::query("UPDATE solution_files SET path=? WHERE id='a'")
            .bind(moved.to_str())
            .execute(&pool)
            .await
            .unwrap();
        assert!(answers::inspect(&pool, root, None)
            .await
            .unwrap()
            .is_empty());
        let moved_material = answers::teacher_material(&pool, root).await.unwrap();
        assert!(moved_material.stale.is_empty());
        assert_eq!(
            moved_material.files.get("a").map(|f| f.path.as_path()),
            Some(moved.as_path())
        );
        std::fs::write(&source, "Changed").unwrap();
        assert_eq!(
            answers::inspect(&pool, &other["root"], None).await.unwrap(),
            ["first"]
        );
        assert_eq!(
            answers::inspect(&pool, root, None).await.unwrap(),
            ["first"]
        );
        assert!(answers::teacher_material(&pool, root)
            .await
            .unwrap()
            .stale
            .contains("first"));
        std::fs::write(&source, "Question").unwrap();
        std::fs::write(&moved, "Revised").unwrap();
        assert_eq!(
            answers::inspect(&pool, root, None).await.unwrap(),
            ["first"]
        );
        std::fs::write(&moved, "Private").unwrap();
        sqlx::query("UPDATE solution_files SET archived=1 WHERE id='a'")
            .execute(&pool)
            .await
            .unwrap();
        assert!(answers::inspect(&pool, &other["root"], None)
            .await
            .unwrap()
            .is_empty());
        assert_eq!(
            answers::inspect(&pool, root, None).await.unwrap(),
            ["first"]
        );
        draft["revision"] = json!(1);
        save(&pool, "db", &draft.to_string(), Some(0))
            .await
            .unwrap();
        assert_eq!(load(&pool, "sheet", Some(0)).await.unwrap(), saved);
        assert_eq!(
            snapshot(&pool, &hash_content("Private")).await.unwrap(),
            "Private"
        );
    }

    #[tokio::test]
    async fn hints_round_trip_and_exams_reject_hint_output_before_commit() {
        let pool = database().await;
        let mut draft = sample("db", 0);
        draft["root"][0]["latex"] = json!("ΑΒ");
        draft["root"][0]["hints"] = json!({"fingerprint":hash_content("ΑΒ"),"groups":[
            {"origin":"manual","levels":["Ιδέα","Εργαλείο","Πρώτο βήμα"]}
        ]});
        draft["hintOutput"] =
            json!({"mode":"guided","layout":"worksheet","language":"el","deduction":150});
        let saved = save(&pool, "db", &draft.to_string(), None).await.unwrap();
        assert!(saved.contains("hintOutput") && saved.contains("Πρώτο βήμα"));
        draft["revision"] = json!(1);
        let mut bad = draft.clone();
        bad["root"][0]["hints"]["groups"][0]["levels"] = json!(["Ιδέα", ""]);
        assert_eq!(
            save(&pool, "db", &bad.to_string(), Some(0))
                .await
                .unwrap_err(),
            INVALID
        );
        let mut exam = draft.clone();
        exam["type"] = json!("exam");
        exam["template"] = json!("exam");
        exam["hintOutput"]["layout"] = json!("exam");
        assert_eq!(
            save(&pool, "db", &exam.to_string(), Some(0))
                .await
                .unwrap_err(),
            INVALID
        );
        exam.as_object_mut().unwrap().remove("hintOutput");
        save(&pool, "db", &exam.to_string(), Some(0)).await.unwrap();
        assert_eq!(load(&pool, "sheet", Some(0)).await.unwrap(), saved);
    }

    #[tokio::test]
    async fn question_parts_round_trip_and_reject_invalid_dependencies_before_commit() {
        let pool = database().await;
        let mut draft = sample("db", 0);
        draft["root"][0]["latex"] = json!("ΚΑΒ");
        draft["root"][0]["questionType"] = json!("matching");
        draft["root"][0]["examLabel"] = json!("Α1");
        draft["root"][0]["questions"] = json!({
            "fingerprint":hash_content("ΚΑΒ"),"numberParts":true,"parts":[
                {"partId":"a","start":1,"end":2,"included":true,"requires":[],"questionType":"short","examLabel":"α)","pointHundredths":325,"pointsLocked":true},
                {"partId":"b","start":2,"end":3,"included":true,"requires":["a"]}
            ]
        });
        let saved = save(&pool, "db", &draft.to_string(), None).await.unwrap();
        assert_eq!(load(&pool, "sheet", None).await.unwrap(), saved);
        draft["revision"] = json!(1);
        for (field, invalid) in [
            ("examLabel", json!("A\nB")),
            ("examLabel", json!("Α".repeat(41))),
            ("questionType", json!("unknown")),
            ("pointHundredths", json!(1.5)),
            ("pointHundredths", json!(-1)),
            ("pointHundredths", json!(1_000_001)),
            ("pointsLocked", json!("yes")),
            ("pointsLocked", json!(true)),
            ("requires", json!(["a", "a"])),
            ("requires", json!(["b"])),
            ("partId", json!("first")),
            ("end", json!(2)),
        ] {
            let mut attempted = draft.clone();
            attempted["root"][0]["questions"]["parts"][1][field] = invalid;
            assert_eq!(
                save(&pool, "db", &attempted.to_string(), Some(0))
                    .await
                    .unwrap_err(),
                INVALID
            );
        }
        draft["root"][0]["kind"] = json!("latex");
        assert_eq!(
            save(&pool, "db", &draft.to_string(), Some(0))
                .await
                .unwrap_err(),
            INVALID
        );
        assert_eq!(load(&pool, "sheet", None).await.unwrap(), saved);
    }

    #[tokio::test]
    async fn simultaneous_writers_cannot_overwrite_a_committed_revision() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().to_str().unwrap();
        let db = DatabaseManager::new(dir).await.unwrap();
        let other = DatabaseManager::new(dir).await.unwrap();
        let scope = &db.path;
        let original = sample(scope, 0).to_string();
        save(&db.pool, scope, &original, None).await.unwrap();
        assert_eq!(
            save(&db.pool, scope, &original, None).await.unwrap_err(),
            "draft_conflict"
        );
        let a = sample(scope, 1).to_string();
        let b = sample(scope, 2).to_string();
        let (one, two) = tokio::join!(
            save(&db.pool, scope, &a, Some(0)),
            save(&other.pool, scope, &b, Some(0))
        );
        let head = match (one, two) {
            (Ok(head), Err(e)) | (Err(e), Ok(head)) if e == "draft_conflict" => head,
            results => panic!("expected exactly one commit: {results:?}"),
        };
        db.pool.close().await;
        other.pool.close().await;
        let reopened = DatabaseManager::new(dir).await.unwrap();
        assert_eq!(load(&reopened.pool, "sheet", None).await.unwrap(), head);
        assert_eq!(
            load(&reopened.pool, "sheet", Some(0)).await.unwrap(),
            original
        );
        assert_eq!(
            summaries(&reopened.pool, Some("sheet"))
                .await
                .unwrap()
                .len(),
            2
        );
        assert_eq!(summaries(&reopened.pool, None).await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn draft_sources_share_suggestions_without_copying_private_metadata_into_drafts() {
        let pool = database().await;
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("Άσκηση.tex");
        std::fs::write(&path, "Πηγή").unwrap();
        sqlx::query("INSERT INTO collections(name,type) VALUES('math','files')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO resources(id,path,type,collection,metadata) VALUES('q',?,'file','math',?)",
        )
        .bind(path.to_str())
        .bind(json!({"goals":["Απόδειξη"],"suggestedPoints":2.5,"private":"secret"}))
        .execute(&pool)
        .await
        .unwrap();
        let saved = save(&pool, "db", &sample("db", 0).to_string(), None)
            .await
            .unwrap();
        assert!(!saved.contains("suggestedPoints") && !saved.contains("secret"));
        let rows = sources(&pool, &HashSet::from(["q".to_owned()]))
            .await
            .unwrap();
        assert_eq!(
            rows[0].metadata,
            Some(json!({"learningObjectives":["Απόδειξη"],"suggestedPoints":2.5}))
        );
        assert_eq!(std::fs::read_to_string(path).unwrap(), "Πηγή");
    }

    #[tokio::test]
    async fn a_failed_snapshot_rolls_back_the_draft_and_recovery_survives_resource_deletion() {
        let pool = database().await;
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("νέα θέση.tex");
        std::fs::write(&path, "Λύσε την εξίσωση").unwrap();
        let initial = sample("db", 0).to_string();
        save(&pool, "db", &initial, None).await.unwrap();
        sqlx::query("INSERT INTO collections(name,type) VALUES('math','files')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO resources(id,path,type,collection) VALUES('q',?,'file','math')")
            .bind(path.to_str())
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("CREATE TRIGGER interrupt BEFORE INSERT ON creator_snapshots BEGIN SELECT RAISE(ABORT,'aborted'); END")
            .execute(&pool).await.unwrap();
        let next = sample("db", 1).to_string();
        assert!(save(&pool, "db", &next, Some(0))
            .await
            .unwrap_err()
            .contains("aborted"));
        assert_eq!(load(&pool, "sheet", None).await.unwrap(), initial);
        sqlx::query("DROP TRIGGER interrupt")
            .execute(&pool)
            .await
            .unwrap();
        let result: Value =
            serde_json::from_str(&save(&pool, "db", &next, Some(0)).await.unwrap()).unwrap();
        assert_eq!(result["root"][0]["resource"]["path"], json!(path));
        let hash = result["root"][0]["resource"]["snapshotId"]
            .as_str()
            .unwrap();
        sqlx::query("DELETE FROM resources")
            .execute(&pool)
            .await
            .unwrap();
        std::fs::remove_file(path).unwrap();
        assert_eq!(snapshot(&pool, hash).await.unwrap(), "Λύσε την εξίσωση");
        assert!(sources(&pool, &HashSet::from(["q".to_owned()]))
            .await
            .unwrap()
            .is_empty());
    }

    #[tokio::test]
    async fn sqlite_full_leaves_the_previous_payload_readable() {
        let pool = database().await;
        let first = sample("db", 0).to_string();
        save(&pool, "db", &first, None).await.unwrap();
        sqlx::query("PRAGMA max_page_count=1")
            .execute(&pool)
            .await
            .unwrap();
        let mut next = sample("db", 1);
        next["root"][0]["latex"] = json!("x".repeat(2_000_000));
        let error = save(&pool, "db", &next.to_string(), Some(0))
            .await
            .unwrap_err();
        assert!(error.contains("full"), "{error}");
        assert_eq!(load(&pool, "sheet", None).await.unwrap(), first);
    }

    #[tokio::test]
    async fn invalid_payloads_and_cross_project_refs_never_reach_history() {
        let pool = database().await;
        let mut draft = sample("db", 0);
        let duplicate = draft["root"][0].clone();
        draft["root"][0]["children"] = json!([duplicate]);
        for value in [
            draft,
            sample("wrong", 0),
            sample("db", -1),
            json!({"schemaVersion":2}),
        ] {
            assert_eq!(
                save(&pool, "db", &value.to_string(), None)
                    .await
                    .unwrap_err(),
                INVALID
            );
        }
        assert!(summaries(&pool, None).await.unwrap().is_empty());
    }
}
