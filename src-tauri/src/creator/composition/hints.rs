use super::{hash_content, message, project, questions, AppState, SqlitePool, State, INVALID};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashSet, fmt::Write};

fn valid_levels(levels: &[String]) -> bool {
    (1..=3).contains(&levels.len())
        && levels
            .iter()
            .all(|s| !s.trim().is_empty() && s.chars().count() <= 2000)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Group {
    part_id: Option<String>,
    origin: String,
    levels: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Hints {
    fingerprint: String,
    #[serde(default)]
    review: bool,
    groups: Vec<Group>,
}

pub(crate) fn validate(node: &Value) -> Result<(), &'static str> {
    let hints = Hints::deserialize(&node["hints"]).map_err(|_| INVALID)?;
    let mut targets = HashSet::new();
    if node["kind"] != "exercise"
        || hints.fingerprint.len() != 64
        || !hints
            .fingerprint
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        || !(1..=201).contains(&hints.groups.len())
    {
        return Err(INVALID);
    }
    for group in hints.groups {
        if !valid_levels(&group.levels)
            || !matches!(group.origin.as_str(), "manual" | "library")
            || group.part_id.as_ref().is_some_and(|id| {
                id.trim().is_empty()
                    || !node["questions"]["parts"]
                        .as_array()
                        .is_some_and(|parts| parts.iter().any(|p| p["partId"] == *id))
            })
            || !targets.insert(group.part_id)
        {
            return Err(INVALID);
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Output {
    mode: String,
    layout: String,
    language: String,
    deduction: Option<u32>,
}

pub(super) fn output(draft: &Value) -> Result<Option<Output>, &'static str> {
    let Some(value) = draft.get("hintOutput") else {
        return Ok(None);
    };
    let policy = Output::deserialize(value).map_err(|_| INVALID)?;
    // Applying a worksheet template must never opt an exam into hints.
    if draft["type"] != policy.layout
        || draft["template"] != policy.layout
        || !matches!(policy.layout.as_str(), "worksheet" | "notes")
        || !matches!(policy.mode.as_str(), "guided" | "booklet")
        || !matches!(policy.language.as_str(), "el" | "en")
        || policy
            .deduction
            .is_some_and(|n| !(1..=1_000_000).contains(&n))
    {
        return Err(INVALID);
    }
    Ok(Some(policy))
}

impl Output {
    pub(super) fn booklet(&self) -> bool {
        self.mode == "booklet"
    }

    pub(super) fn exercise_title(&self) -> &'static str {
        if self.language == "el" {
            "Άσκηση"
        } else {
            "Exercise"
        }
    }

    pub(super) fn instructions(&self) -> String {
        let greek = self.language == "el";
        let mut text = String::new();
        if self.booklet() {
            let title = if greek {
                "Τεύχος υποδείξεων"
            } else {
                "Hint booklet"
            };
            let _ = writeln!(text, "\\section*{{{title}}}");
        }
        if let Some(amount) = self.deduction {
            let points = format!("{}.{:02}", amount / 100, amount % 100);
            let rule = if greek {
                format!("Χρήση υποδείξεων: αφαιρούνται {} μονάδες μία φορά ανά άσκηση στην οποία χρησιμοποιήθηκε βοήθεια.", points.replace('.', ","))
            } else {
                format!("Hint use: deduct {points} points once per exercise where help was used.")
            };
            let _ = writeln!(text, "\\noindent\\textbf{{{rule}}}\\par\\medskip");
        }
        text
    }

    // Number only included subquestions, in print order. Never splice hints
    // inside an arbitrary LaTeX environment in the source.
    pub(super) fn render(&self, node: &Value, body: &str) -> Option<String> {
        let hints = Hints::deserialize(&node["hints"]).ok()?;
        if hints.review || hash_content(&questions::normalize(body)) != hints.fingerprint {
            return None;
        }
        let (part, names) = if self.language == "el" {
            ("Ερώτημα", ["Ιδέα", "Εργαλείο", "Πρώτο βήμα"])
        } else {
            ("Question", ["Idea", "Tool", "First step"])
        };
        let mut result = String::new();
        let mut append = |target: Option<&str>, number: usize| {
            let Some(group) = hints.groups.iter().find(|g| g.part_id.as_deref() == target) else {
                return;
            };
            result.push_str("\\par\\smallskip\\begingroup\\small\n");
            if target.is_some() {
                let _ = writeln!(result, "\\noindent\\textbf{{{part} {number}}}\\par");
            }
            for (name, level) in names.iter().zip(&group.levels) {
                let _ = writeln!(
                    result,
                    "\\noindent\\textit{{{name}:}} {}\n\\par",
                    level.trim()
                );
            }
            result.push_str("\\endgroup\n");
        };
        append(None, 0);
        for (i, p) in node["questions"]["parts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|p| p["included"] == true)
            .enumerate()
        {
            append(p["partId"].as_str(), i + 1);
        }
        Some(result)
    }
}

#[tauri::command]
pub(crate) async fn hint_source_cmd(
    state: State<'_, AppState>,
    scope: String,
    resource_id: Option<String>,
    latex: Option<String>,
) -> Result<Value, String> {
    let pool = project(&state, &scope).await?;
    let saved: Option<(i64, String, Value)> = sqlx::query_as(
        "SELECT revision,fingerprint,levels FROM exercise_hints WHERE resource_id=?",
    )
    .bind(resource_id.as_deref())
    .fetch_optional(&pool)
    .await
    .map_err(message)?;
    let mut source = super::question_source_cmd(state, scope, resource_id, latex).await?;
    if let Some((revision, fingerprint, levels)) = saved {
        source["library"] = json!({"revision":revision,"fingerprint":fingerprint,"levels":levels});
    }
    Ok(source)
}

async fn store(
    pool: &SqlitePool,
    id: &str,
    fingerprint: &str,
    levels: &[String],
    expected: i64,
) -> Result<(), String> {
    if expected < 0 || (!levels.is_empty() && !valid_levels(levels)) {
        return Err(INVALID.into());
    }
    let path = super::checked_resource_path(pool, id, fingerprint, "hint_conflict").await?;
    // Empty levels keep the revision so a stale writer cannot undo a deletion.
    let result = sqlx::query(
        "INSERT INTO exercise_hints(resource_id,revision,fingerprint,levels)
        SELECT ?1,?2+1,?3,?4 WHERE EXISTS(SELECT 1 FROM resources WHERE id=?1 AND path=?5)
        AND COALESCE((SELECT revision FROM exercise_hints WHERE resource_id=?1),0)=?2
        ON CONFLICT(resource_id) DO UPDATE SET revision=excluded.revision,
        fingerprint=excluded.fingerprint,levels=excluded.levels",
    )
    .bind(id)
    .bind(expected)
    .bind(fingerprint)
    .bind(json!(levels))
    .bind(path)
    .execute(pool)
    .await
    .map_err(message)?;
    if result.rows_affected() != 1 {
        return Err("hint_conflict".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn save_exercise_hints_cmd(
    state: State<'_, AppState>,
    scope: String,
    resource_id: String,
    fingerprint: String,
    levels: Vec<String>,
    expected: i64,
) -> Result<(), String> {
    let pool = project(&state, &scope).await?;
    store(&pool, &resource_id, &fingerprint, &levels, expected).await?;
    project(&state, &scope).await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn creator_hint_reviews_cmd(
    state: State<'_, AppState>,
    scope: String,
    id: String,
    revision: i64,
) -> Result<Vec<String>, String> {
    let pool = project(&state, &scope).await?;
    let draft: Value = serde_json::from_str(&super::load(&pool, &id, Some(revision)).await?)
        .map_err(|_| INVALID)?;
    let stale = questions::reviews(&pool, &draft["root"], "hints").await?;
    project(&state, &scope).await?;
    Ok(stale)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::database::manager::DatabaseManager;

    pub(in crate::creator::composition) async fn database(
    ) -> (SqlitePool, tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        DatabaseManager::init_schema(&pool).await.unwrap();
        let path = dir.path().join("θέμα.tex");
        std::fs::write(&path, "Q\nA").unwrap();
        sqlx::query("INSERT INTO collections(name,type) VALUES('math','files')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO resources(id,path,type,collection) VALUES('q',?,'file','math')")
            .bind(path.to_str())
            .execute(&pool)
            .await
            .unwrap();
        (pool, dir, path.to_string_lossy().into_owned())
    }

    #[tokio::test]
    async fn library_hints_check_source_hash_and_revision_and_clear_with_tombstone() {
        let (pool, _dir, path) = database().await;
        let source = questions::source(None, Some(path.clone())).unwrap();
        let fp = source["fingerprint"].as_str().unwrap().to_owned();
        store(&pool, "q", &fp, &["Ιδέα".into()], 0).await.unwrap();
        assert_eq!(
            store(&pool, "q", &fp, &["Άλλη".into()], 0)
                .await
                .unwrap_err(),
            "hint_conflict"
        );
        assert_eq!(
            store(&pool, "q", &fp, &["".into(), "Εργαλείο".into()], 1)
                .await
                .unwrap_err(),
            INVALID
        );
        assert_eq!(
            store(&pool, "q", &"0".repeat(64), &["Ιδέα".into()], 1)
                .await
                .unwrap_err(),
            "hint_conflict"
        );
        store(&pool, "q", &fp, &["Ιδέα".into(), "Εργαλείο".into()], 1)
            .await
            .unwrap();
        let (rev, stored): (i64, Value) =
            sqlx::query_as("SELECT revision,levels FROM exercise_hints WHERE resource_id='q'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!((rev, stored), (2, json!(["Ιδέα", "Εργαλείο"])));
        store(&pool, "q", &fp, &[], 2).await.unwrap();
        let (rev, stored): (i64, Value) =
            sqlx::query_as("SELECT revision,levels FROM exercise_hints WHERE resource_id='q'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!((rev, stored), (3, json!([])));
        assert_eq!(
            store(&pool, "q", &fp, &["Ιδέα".into()], 2)
                .await
                .unwrap_err(),
            "hint_conflict"
        );

        std::fs::write(&path, "Q\nB").unwrap();
        let changed = questions::source(None, Some(path)).unwrap()["fingerprint"]
            .as_str()
            .unwrap()
            .to_owned();
        store(&pool, "q", &changed, &["Νέα".into()], 3)
            .await
            .unwrap();
        let (rev, stored): (i64, Value) =
            sqlx::query_as("SELECT revision,levels FROM exercise_hints WHERE resource_id='q'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!((rev, stored), (4, json!(["Νέα"])));
    }

    #[tokio::test]
    async fn hint_reviews_detect_changed_files_without_touching_them() {
        let (pool, _dir, path) = database().await;
        let source = questions::source(None, Some(path.clone())).unwrap();
        let fp = source["fingerprint"].as_str().unwrap().to_owned();
        let root = json!([{"nodeId":"n","resource":{"id":"q"},"hints":{"fingerprint":fp,"groups":[
            {"origin":"manual","levels":["Ιδέα"]}
        ]}}]);
        assert!(questions::reviews(&pool, &root, "hints")
            .await
            .unwrap()
            .is_empty());
        std::fs::write(&path, "Q\nA\nάλλο").unwrap();
        assert_eq!(
            questions::reviews(&pool, &root, "hints").await.unwrap(),
            ["n"]
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "Q\nA\nάλλο");
    }
}
