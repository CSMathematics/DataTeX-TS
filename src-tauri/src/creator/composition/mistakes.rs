use super::{hash_content, message, project, questions, AppState, SqlitePool, State, INVALID};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashSet, fmt::Write};

const CONFLICT: &str = "mistake_conflict";

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Entry {
    id: String,
    origin: String,
    kind: String,
    wrong: String,
    correct: String,
    explanation: String,
    concept: String,
    criterion: String,
    reviewed: bool,
}

fn text(value: &str, max: usize) -> bool {
    !value.trim().is_empty() && value.chars().count() <= max
}

fn valid_entries(entries: &[Entry]) -> bool {
    let mut ids = HashSet::new();
    entries.len() <= 32
        && entries.iter().all(|e| {
            text(&e.id, 100)
                && ids.insert(&e.id)
                && matches!(e.origin.as_str(), "manual" | "library")
                && matches!(e.kind.as_str(), "conceptual" | "procedural" | "notation")
                && text(&e.concept, 500)
                && text(&e.criterion, 500)
                && text(&e.wrong, 2000)
                && text(&e.correct, 2000)
                && text(&e.explanation, 2000)
                && e.wrong.trim() != e.correct.trim()
        })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Activity {
    mode: String,
    language: String,
    part_id: Option<String>,
    ids: Vec<String>,
    answer: Option<String>,
    position: Option<usize>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Mistakes {
    fingerprint: String,
    #[serde(default)]
    review: bool,
    entries: Vec<Entry>,
    activity: Option<Activity>,
}

impl Mistakes {
    fn selected(&self) -> Option<Vec<&Entry>> {
        let activity = self.activity.as_ref()?;
        let mut seen = HashSet::new();
        if !(1..=self.entries.len()).contains(&activity.ids.len())
            || !matches!(activity.language.as_str(), "el" | "en")
        {
            return None;
        }
        let selected = activity
            .ids
            .iter()
            .map(|id| {
                self.entries
                    .iter()
                    .find(|e| e.id == *id && e.reviewed && seen.insert(id))
            })
            .collect::<Option<Vec<_>>>()?;
        match activity.mode.as_str() {
            "spot" | "revision" if activity.answer.is_none() && activity.position.is_none() => {}
            "choice" => {
                let answer = activity.answer.as_deref()?;
                let mut options = HashSet::from([answer.trim()]);
                if !text(answer, 2000)
                    || activity.position? > selected.len()
                    || !selected.iter().all(|e| options.insert(e.wrong.trim()))
                {
                    return None;
                }
            }
            _ => return None,
        }
        Some(selected)
    }
}

pub(crate) fn validate(node: &Value) -> Result<(), &'static str> {
    let data = Mistakes::deserialize(&node["mistakes"]).map_err(|_| INVALID)?;
    if node["kind"] != "exercise"
        || data.entries.is_empty()
        || !valid_entries(&data.entries)
        || data.fingerprint.len() != 64
        || !data
            .fingerprint
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err(INVALID);
    }
    if let Some(activity) = &data.activity {
        data.selected().ok_or(INVALID)?;
        if let Some(id) = &activity.part_id {
            if !node["questions"]["parts"].as_array().is_some_and(|parts| {
                parts
                    .iter()
                    .any(|p| p["partId"] == *id && p["included"] == true)
            }) {
                return Err(INVALID);
            }
        }
    }
    Ok(())
}

// Keep private fields out of the public LaTeX, including comments and answer keys.
pub(super) fn render(node: &Value, original: &str, draft: &Value) -> Option<String> {
    let data = Mistakes::deserialize(&node["mistakes"]).ok()?;
    let activity = data.activity.as_ref()?;
    if activity.mode == "revision"
        && !(matches!(draft["type"].as_str(), Some("worksheet" | "notes"))
            && draft["type"] == draft["template"])
    {
        return Some(String::new());
    }
    if data.review || hash_content(&questions::normalize(original)) != data.fingerprint {
        return None;
    }
    let selected = data.selected()?;
    let [part, spot, revision, choose, wrong, correct, why] = if activity.language == "el" {
        [
            "Ερώτημα",
            "Βρες το λάθος",
            "Επανάληψη",
            "Επίλεξε τη σωστή απάντηση",
            "Λάθος",
            "Σωστό",
            "Γιατί",
        ]
    } else {
        [
            "Question",
            "Find the mistake",
            "Revision",
            "Choose the correct answer",
            "Incorrect",
            "Correct",
            "Why",
        ]
    };
    let mut out = String::from("\\par\\smallskip\\begingroup\n");
    if let Some(id) = &activity.part_id {
        let index = node["questions"]["parts"]
            .as_array()?
            .iter()
            .filter(|p| p["included"] == true)
            .position(|p| p["partId"] == *id)?;
        let _ = writeln!(out, "\\noindent\\textbf{{{part} {}}}\\par", index + 1);
    }
    let title = match activity.mode.as_str() {
        "revision" => revision,
        "choice" => choose,
        _ => spot,
    };
    let _ = writeln!(
        out,
        "\\noindent\\textbf{{{title}}}\\par\n\\begin{{enumerate}}"
    );
    if activity.mode == "choice" {
        let mut options: Vec<_> = selected.iter().map(|e| e.wrong.as_str()).collect();
        options.insert(activity.position?, activity.answer.as_deref()?);
        for option in options {
            let _ = writeln!(out, "\\item {{}}{}", option.trim());
        }
    } else {
        for entry in selected {
            if activity.mode == "revision" {
                let _ = writeln!(out, "\\item \\textit{{{wrong}:}} {}\n\\par\\textit{{{correct}:}} {}\n\\par\\textit{{{why}:}} {}",
                    entry.wrong.trim(), entry.correct.trim(), entry.explanation.trim());
            } else {
                let _ = writeln!(out, "\\item {{}}{}", entry.wrong.trim());
            }
        }
    }
    out.push_str("\\end{enumerate}\n\\endgroup\n");
    Some(out)
}

#[tauri::command]
pub(crate) async fn creator_mistake_reviews_cmd(
    state: State<'_, AppState>,
    scope: String,
    id: String,
    revision: i64,
) -> Result<Vec<String>, String> {
    let pool = project(&state, &scope).await?;
    let draft: Value = serde_json::from_str(&super::load(&pool, &id, Some(revision)).await?)
        .map_err(|_| INVALID)?;
    let stale = questions::reviews(&pool, &draft["root"], "mistakes").await?;
    project(&state, &scope).await?;
    Ok(stale)
}

#[tauri::command]
pub(crate) async fn mistake_source_cmd(
    state: State<'_, AppState>,
    scope: String,
    resource_id: Option<String>,
    latex: Option<String>,
) -> Result<Value, String> {
    let pool = project(&state, &scope).await?;
    let saved: Option<(i64, String, Value)> = sqlx::query_as(
        "SELECT revision,fingerprint,entries FROM exercise_mistakes WHERE resource_id=?",
    )
    .bind(resource_id.as_deref())
    .fetch_optional(&pool)
    .await
    .map_err(message)?;
    let mut source = super::question_source_cmd(state, scope, resource_id, latex).await?;
    if let Some((revision, fingerprint, entries)) = saved {
        let entries = Vec::<Entry>::deserialize(&entries).map_err(|_| INVALID)?;
        if !valid_entries(&entries) {
            return Err(INVALID.into());
        }
        source["library"] =
            json!({"revision":revision,"fingerprint":fingerprint,"entries":entries});
    }
    Ok(source)
}

async fn store(
    pool: &SqlitePool,
    id: &str,
    fingerprint: &str,
    entries: &[Entry],
    expected: i64,
) -> Result<(), String> {
    if expected < 0 || !valid_entries(entries) || entries.iter().any(|e| e.origin != "manual") {
        return Err(INVALID.into());
    }
    let path = super::checked_resource_path(pool, id, fingerprint, CONFLICT).await?;
    // Keep an empty list after deleting the last entry to prevent stale writes.
    let result = sqlx::query(
        "INSERT INTO exercise_mistakes(resource_id,revision,fingerprint,entries)
        SELECT ?1,?2+1,?3,?4 WHERE EXISTS(SELECT 1 FROM resources WHERE id=?1 AND path=?5)
        AND COALESCE((SELECT revision FROM exercise_mistakes WHERE resource_id=?1),0)=?2
        ON CONFLICT(resource_id) DO UPDATE SET revision=excluded.revision,
        fingerprint=excluded.fingerprint,entries=excluded.entries",
    )
    .bind(id)
    .bind(expected)
    .bind(fingerprint)
    .bind(json!(entries))
    .bind(path)
    .execute(pool)
    .await
    .map_err(message)?;
    if result.rows_affected() != 1 {
        return Err(CONFLICT.into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn save_exercise_mistakes_cmd(
    state: State<'_, AppState>,
    scope: String,
    resource_id: String,
    fingerprint: String,
    entries: Vec<Entry>,
    expected: i64,
) -> Result<(), String> {
    let pool = project(&state, &scope).await?;
    store(&pool, &resource_id, &fingerprint, &entries, expected).await?;
    project(&state, &scope).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::creator::composition::{analyze, hints};
    use std::collections::HashMap;

    fn entry() -> Value {
        json!({"id":"one","kind":"procedural","wrong":"$x=3$","correct":"$x=2-1$",
            "explanation":"Subtract on both sides","concept":"private concept",
            "criterion":"private rubric","origin":"manual","reviewed":true})
    }

    fn exercise() -> Value {
        json!({"nodeId":"q","kind":"exercise","visible":true,"latex":"Solve",
            "mistakes":{"fingerprint":hash_content("Solve"),"entries":[entry()],
            "activity":{"mode":"spot","language":"en","ids":["one"]}}})
    }

    #[tokio::test]
    async fn mistakes_detect_changed_nested_sources_and_respect_local_text() {
        let (pool, _dir, path) = hints::tests::database().await;
        let hash = hash_content("Q\nA");
        let root = json!([{"children":[
            {"nodeId":"q1","resource":{"id":"q"},"mistakes":{"fingerprint":hash}},
            {"nodeId":"q2","resource":{"id":"q"},"mistakes":{"fingerprint":hash}},
            {"nodeId":"q3","resource":{"id":"q"},"latex":"Q\nA","mistakes":{"fingerprint":hash}},
            {"nodeId":"q4","resource":{"id":"missing"},"mistakes":{"fingerprint":hash}},
            {"nodeId":"q5","hints":{"review":true}}
        ]}]);
        assert_eq!(
            questions::reviews(&pool, &root, "mistakes").await.unwrap(),
            ["q4"]
        );
        std::fs::write(path, "new").unwrap();
        assert_eq!(
            questions::reviews(&pool, &root, "mistakes").await.unwrap(),
            ["q1", "q2", "q4"]
        );
    }

    #[tokio::test]
    async fn mistakes_require_current_revision_and_source_even_after_deletion() {
        let (pool, _dir, path) = hints::tests::database().await;
        let hash = hash_content("Q\nA");
        let mut entries = [Entry::deserialize(&entry()).unwrap()];
        store(&pool, "q", &hash, &entries, 0).await.unwrap();
        let saved: Value =
            sqlx::query_scalar("SELECT entries FROM exercise_mistakes WHERE resource_id='q'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(saved, json!([entry()]));
        assert_eq!(
            store(&pool, "q", &hash, &[], 0).await.unwrap_err(),
            CONFLICT
        );
        entries[0].concept.clear();
        assert_eq!(
            store(&pool, "q", &hash, &entries, 1).await.unwrap_err(),
            INVALID
        );
        store(&pool, "q", &hash, &[], 1).await.unwrap();
        assert_eq!(
            store(&pool, "q", &hash, &[], 1).await.unwrap_err(),
            CONFLICT
        );
        std::fs::write(&path, "changed").unwrap();
        assert_eq!(
            store(&pool, "q", &hash, &[], 2).await.unwrap_err(),
            CONFLICT
        );
        assert_eq!(std::fs::read_to_string(path).unwrap(), "changed");
    }

    #[test]
    fn mistakes_reject_unreviewed_duplicates_and_inactive_targets() {
        let node = exercise();
        validate(&node).unwrap();
        for (key, value) in [
            ("kind", json!("unknown")),
            ("wrong", json!(" $x=2-1$ ")),
            ("criterion", json!(" ")),
            ("explanation", json!("x".repeat(2001))),
            ("reviewed", json!(false)),
        ] {
            let mut bad = node.clone();
            bad["mistakes"]["entries"][0][key] = value;
            assert!(validate(&bad).is_err(), "{key}");
        }
        for (key, value) in [
            ("ids", json!(["one", "one"])),
            ("ids", json!(["absent"])),
            ("language", json!("other")),
            ("partId", json!("absent")),
            ("mode", json!("choice")),
        ] {
            let mut bad = node.clone();
            bad["mistakes"]["activity"][key] = value;
            assert!(validate(&bad).is_err(), "{key}");
        }
        let mut bad = node;
        bad["mistakes"]["activity"] =
            json!({"mode":"choice","language":"el","ids":["one"],"answer":"$x=3$","position":0});
        assert!(validate(&bad).is_err());
        bad["mistakes"]["activity"]["answer"] = json!("$x=1$");
        bad["mistakes"]["activity"]["position"] = json!(2);
        assert!(validate(&bad).is_err());
    }

    #[test]
    fn mistakes_emit_only_selected_fields_and_block_stale_activities() {
        let mut node = exercise();
        let mut other = entry();
        other["id"] = json!("two");
        other["wrong"] = json!("unused");
        node["mistakes"]["entries"] = json!([entry(), other]);
        let compose = |node: &Value, layout: &str| {
            validate(node).unwrap();
            let draft = json!({"engine":"xelatex","preamble":"builtin:article","revision":1,
                "type":layout,"template":layout,"root":[node]});
            analyze(&draft, &HashMap::new(), "xelatex", "builtin:article").unwrap()
        };
        let spot = compose(&node, "worksheet");
        assert!(!spot.blocked);
        let body = &spot.parts[0].body;
        assert!(body.contains("Find the mistake") && body.contains("$x=3$"));
        assert!(
            !body.contains("unused")
                && !body.contains("private")
                && !body.contains("Subtract")
                && !body.contains("2-1")
        );
        node["mistakes"]["activity"]["mode"] = json!("revision");
        let sheet = compose(&node, "worksheet");
        assert!(sheet.parts[0].body.contains("Subtract") && sheet.parts[0].body.contains("2-1"));
        assert!(!sheet.parts[0].body.contains("private"));
        assert_eq!(compose(&node, "exam").parts[0].body, "Solve");
        node["mistakes"]["activity"] =
            json!({"mode":"choice","language":"el","ids":["one"],"answer":"$x=1$","position":1});
        let exam = compose(&node, "exam");
        let body = &exam.parts[0].body;
        assert!(body.find("$x=3$").unwrap() < body.find("$x=1$").unwrap());
        assert!(!body.contains("Subtract") && !body.contains("2-1") && !body.contains("private"));
        node["latex"] = json!("Changed");
        let stale = compose(&node, "worksheet");
        assert!(stale.blocked && stale.diagnostics[0].code == "mistakes");
        node["mistakes"].as_object_mut().unwrap().remove("activity");
        assert_eq!(compose(&node, "worksheet").parts[0].body, "Changed");
    }

    #[test]
    fn mistakes_use_only_included_question_numbers() {
        let mut node = exercise();
        node["questions"] =
            json!({"parts":[{"partId":"a","included":false},{"partId":"b","included":true}]});
        node["mistakes"]["activity"]["partId"] = json!("b");
        validate(&node).unwrap();
        assert!(render(&node, "Solve", &json!({}))
            .unwrap()
            .contains("Question 1"));
        node["mistakes"]["activity"]["partId"] = json!("a");
        assert!(validate(&node).is_err());
    }
}
