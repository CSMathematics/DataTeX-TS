use super::{
    document_bounds, hash_content, identifier, message, tex, Analyzer, Origin, SqlitePool, INVALID,
};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Part<'a> {
    part_id: &'a str,
    start: usize,
    end: usize,
    included: bool,
    #[serde(borrow)]
    requires: Vec<&'a str>,
}

#[derive(Deserialize)]
struct Questions<'a> {
    fingerprint: &'a str,
    #[serde(borrow)]
    parts: Vec<Part<'a>>,
}

// Array order is print order. In source order, the ranges must tile the
// exercise between the shared prompt and any trailing environment closures.
pub(crate) fn validate(value: &Value, seen: &mut HashSet<String>) -> Result<(), &'static str> {
    let questions = Questions::deserialize(value).map_err(|_| INVALID)?;
    if value.get("numberParts").is_some_and(|v| !v.is_boolean())
        || value["parts"].as_array().into_iter().flatten().any(|p| {
            !super::layout::valid_exam_fields(p, "exercise")
                || p.get("pointHundredths")
                    .is_some_and(|v| !v.as_u64().is_some_and(|n| n <= 1_000_000))
                || p.get("pointsLocked").is_some_and(|v| {
                    v.as_bool().is_none()
                        || (v == true && p.get("pointHundredths").and_then(Value::as_u64).is_none())
                })
                || p.get("targetHundredths").is_some()
        })
    {
        return Err(INVALID);
    }
    if questions.fingerprint.len() != 64
        || !questions
            .fingerprint
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        || !(1..=200).contains(&questions.parts.len())
    {
        return Err(INVALID);
    }
    let mut previous = HashMap::new();
    for part in &questions.parts {
        let mut unique = HashSet::new();
        if part.part_id.trim().is_empty()
            || !seen.insert(part.part_id.to_owned())
            || part.start >= part.end
            || part.end > Analyzer::MAX_FILE
            || part.requires.iter().any(|id| {
                !unique.insert(id)
                    || !previous
                        .get(id)
                        .is_some_and(|included| !part.included || *included)
            })
        {
            return Err(INVALID);
        }
        previous.insert(part.part_id, part.included);
    }
    let mut parts = questions.parts;
    parts.sort_unstable_by_key(|p| p.start);
    if !parts.iter().any(|p| p.included) || parts.windows(2).any(|p| p[0].end != p[1].start) {
        return Err(INVALID);
    }
    Ok(())
}

// HTML textarea selectionStart/End count UTF-16 units with LF line endings.
pub(super) fn normalize(body: &str) -> String {
    body.replace("\r\n", "\n").replace('\r', "\n")
}

pub(super) fn arrange(body: &str, value: &Value, labels: &HashMap<&str, String>) -> Option<String> {
    let questions = Questions::deserialize(value).ok()?;
    let normalized = normalize(body);
    if hash_content(&normalized) != questions.fingerprint {
        return None;
    }
    let parts = questions.parts;
    let start = parts.iter().map(|p| p.start).min()?;
    let end = parts.iter().map(|p| p.end).max()?;
    let units: Vec<_> = normalized.encode_utf16().collect();
    let mut result = String::from_utf16(units.get(..start)?).ok()?;
    let mut last = start;
    for part in parts {
        let snippet = String::from_utf16(units.get(part.start..part.end)?).ok()?;
        if snippet.trim().is_empty() {
            return None;
        }
        if part.included {
            if last != part.start && !result.is_empty() && !result.ends_with('\n') {
                result.push('\n');
            }
            if let Some(label) = labels.get(part.part_id) {
                let label = super::layout::plain_title(label);
                let text = snippet.trim_start();
                if !result.is_empty() && !result.ends_with('\n') {
                    result.push('\n');
                }
                if let Some(rest) = text
                    .strip_prefix("\\item")
                    .filter(|s| s.starts_with(char::is_whitespace) || s.starts_with('{'))
                {
                    result.push_str(&format!("\\item[{{\\textbf{{{label}}}}}]{rest}"));
                } else {
                    result.push_str(&format!(
                        "\\par\\noindent\\textbf{{{label}}}\\enspace {text}"
                    ));
                }
            } else {
                result.push_str(&snippet);
            }
            last = part.end;
        }
    }
    if last != end && end < units.len() && !result.ends_with('\n') {
        result.push('\n');
    }
    result.push_str(&String::from_utf16(units.get(end..)?).ok()?);
    Some(if result == normalized {
        body.to_owned()
    } else {
        result
    })
}

pub(super) fn source(local: Option<String>, path: Option<String>) -> Result<Value, String> {
    let text = if let Some(local) = local.filter(|s| s.len() <= Analyzer::MAX_FILE) {
        local.into()
    } else {
        let path = path.filter(|p| crate::is_tex_path(p)).ok_or(INVALID)?;
        Analyzer::default()
            .read(
                &Origin {
                    node_id: String::new(),
                    path: None,
                    line: 1,
                },
                path.as_ref(),
            )
            .ok_or("missing")?
    };
    let bounds = document_bounds(&tex::masked(&text))?;
    let body = normalize(bounds.map_or(&text, |[_, from, to]| &text[from..to]));
    if body.trim().is_empty() {
        return Err("empty".into());
    }
    Ok(serde_json::json!({"fingerprint": hash_content(&body), "body": body}))
}

// Missing or changed prompts warn on open, without preventing draft recovery.
pub(super) async fn reviews(
    pool: &SqlitePool,
    root: &Value,
    field: &str,
) -> Result<Vec<String>, String> {
    let mut pending: Vec<_> = root.as_array().into_iter().flatten().rev().collect();
    let mut stale = vec![];
    let mut hashes = HashMap::<&str, Option<Value>>::new();
    while let Some(node) = pending.pop() {
        pending.extend(node["children"].as_array().into_iter().flatten().rev());
        let Some(material) = node.get(field) else {
            continue;
        };
        let id = identifier(&node["nodeId"])?;
        if material["review"] == true {
            stale.push(id.to_owned());
            continue;
        }
        let local = node["latex"].as_str().map(str::to_owned);
        let resource = node["resource"]["id"].as_str().filter(|_| local.is_none());
        let hash = if let Some(cached) = resource.and_then(|key| hashes.get(key)) {
            cached.clone()
        } else {
            let path = if let Some(key) = resource {
                sqlx::query_scalar("SELECT path FROM resources WHERE id=? AND type='file'")
                    .bind(key)
                    .fetch_optional(pool)
                    .await
                    .map_err(message)?
            } else {
                None
            };
            let result = tokio::task::spawn_blocking(move || source(local, path))
                .await
                .map_err(|e| e.to_string())?;
            let hash = result.ok().map(|mut s| s["fingerprint"].take());
            if let Some(key) = resource {
                hashes.insert(key, hash.clone());
            }
            hash
        };
        if hash.as_ref() != Some(&material["fingerprint"]) {
            stale.push(id.to_owned());
        }
    }
    Ok(stale)
}
