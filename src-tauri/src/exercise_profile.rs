//! Optional teaching suggestions live in the file's existing JSON snapshot.
//! Difficulty and taxonomy keep their existing typed rows.
use serde_json::{Map, Value};
use sqlx::SqlitePool;

const KEYS: [&str; 7] = [
    "estimatedMinutes",
    "suggestedPoints",
    "cognitiveLevel",
    "learningObjectives",
    "requiredConcepts",
    "questionType",
    "assessmentSuitable",
];

pub(crate) fn fields(metadata: &Value) -> Map<String, Value> {
    let mut fields = Map::new();
    for key in KEYS {
        let value = metadata.get(key).filter(|v| !v.is_null()).or_else(|| {
            if key == "learningObjectives" {
                metadata.get("goals")
            } else {
                None
            }
        });
        if let Some(value) = value.filter(|v| !v.is_null()) {
            fields.insert(key.into(), value.clone());
        }
    }
    fields
}

pub(crate) fn profile(metadata: &Value) -> Value {
    let mut result = fields(metadata);
    if !metadata["difficulty"].is_null() && metadata["difficulty"] != 0 {
        result.insert("difficulty".into(), metadata["difficulty"].clone());
    }
    Value::Object(result)
}

pub(crate) async fn save_checked(
    pool: &SqlitePool,
    resource_id: String,
    metadata: Value,
    expected: Value,
) -> Result<Value, String> {
    let mut conn = pool.acquire().await.map_err(|e| e.to_string())?;
    crate::save_metadata_snapshot(
        &mut conn,
        resource_id,
        "file".into(),
        metadata,
        Some(expected),
    )
    .await
}

// Partial/older callers omit these fields. Only an explicit null or empty list
// clears one, including the legacy `goals` fallback.
pub(crate) fn normalize(
    incoming: &Map<String, Value>,
    persisted: &mut Map<String, Value>,
    existing: Option<&Value>,
) -> Result<(), String> {
    for key in KEYS {
        let Some(value) = incoming.get(key) else {
            continue;
        };
        // Keep imported values from other versions intact on unrelated edits.
        if !value.is_null()
            && !value.as_array().is_some_and(Vec::is_empty)
            && existing.and_then(|m| m.get(key)) == Some(value)
        {
            continue;
        }
        if key == "learningObjectives" {
            persisted.remove("goals");
        }
        if value.is_null() {
            persisted.remove(key);
            continue;
        }
        let valid = match key {
            "estimatedMinutes" => value.as_u64().is_some_and(|n| n <= 9_007_199_254_740_991),
            "suggestedPoints" => value
                .as_f64()
                .is_some_and(|n| (0.0..=9_007_199_254_740_991.0).contains(&n)),
            "assessmentSuitable" => value.is_boolean(),
            "cognitiveLevel" => matches!(
                value.as_str(),
                Some("remember" | "understand" | "apply" | "analyze" | "evaluate" | "create")
            ),
            "questionType" => matches!(
                value.as_str(),
                Some(
                    "extended"
                        | "short"
                        | "trueFalse"
                        | "multipleChoice"
                        | "matching"
                        | "assignment"
                        | "other"
                )
            ),
            "learningObjectives" | "requiredConcepts" => {
                let mut unique = Vec::new();
                let values = match value {
                    Value::Array(values) => values.as_slice(),
                    Value::String(_) => std::slice::from_ref(value),
                    _ => return Err(format!("Invalid {key}")),
                };
                for item in values {
                    let text = item
                        .as_str()
                        .ok_or_else(|| format!("Invalid {key}"))?
                        .trim();
                    if text.chars().count() > 500 {
                        return Err(format!("Invalid {key}"));
                    }
                    if !text.is_empty() && !unique.contains(&text) {
                        unique.push(text);
                        if unique.len() > 100 {
                            return Err(format!("Invalid {key}"));
                        }
                    }
                }
                if unique.is_empty() {
                    persisted.remove(key);
                } else {
                    persisted.insert(key.into(), serde_json::json!(unique));
                }
                true
            }
            _ => false,
        };
        if !valid {
            return Err(format!("Invalid {key}"));
        }
    }
    Ok(())
}
