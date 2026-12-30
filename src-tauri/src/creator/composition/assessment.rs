use super::{layout::plain_title, Value, INVALID};
use chrono::NaiveDate;
use serde::Deserialize;
use std::fmt::Write;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Profile {
    kind: String,
    language: String,
    topic: String,
    minutes: Option<u16>,
    question_count: u16,
    assignment: Option<Assignment>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Assignment {
    deadline: String,
    deliverables: String,
    instructions: String,
    weights: Vec<Weight>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Weight {
    label: String,
    basis_points: u16,
}

impl Assignment {
    fn valid(&self) -> bool {
        let date = &self.deadline;
        (date.is_empty()
            || (date.len() == 10
                && !date.starts_with("0000")
                && NaiveDate::parse_from_str(date, "%Y-%m-%d")
                    .is_ok_and(|parsed| parsed.to_string() == *date)))
            && self.weights.len() <= 100
            && self
                .weights
                .iter()
                .all(|w| !w.label.trim().is_empty() && (1..=10_000).contains(&w.basis_points))
    }
}

// Validate dormant profiles too: a worksheet can become an exam again.
pub(super) fn profile(draft: &Value) -> Result<Option<Profile>, &'static str> {
    let Some(a) = draft.get("assessment") else {
        return Ok(None);
    };
    let points = a["totalPoints"].as_f64().ok_or(INVALID)?;
    let step = a["step"].as_f64().ok_or(INVALID)?;
    if points <= 0.0 || step <= 0.0 {
        return Err(INVALID);
    }
    let Some(value) = a.get("profile") else {
        return Ok(None); // Legacy scale only.
    };
    let p = Profile::deserialize(value).map_err(|_| INVALID)?;
    if !matches!(
        p.kind.as_str(),
        "quiz"
            | "hourly"
            | "review"
            | "panhellenic"
            | "university"
            | "diagnostic"
            | "assignment"
            | "project"
            | "custom"
    ) || !matches!(p.language.as_str(), "el" | "en")
        || !(1..=1000).contains(&p.question_count)
        || value.get("minutes").is_some_and(Value::is_null)
        || p.minutes.is_some_and(|n| !(1..=10080).contains(&n))
        || value.get("assignment").is_some_and(Value::is_null)
        || p.assignment.as_ref().is_some_and(|a| !a.valid())
        || [points, step]
            .iter()
            .any(|&value| value > 10_000.0 || (value * 100.0).round() / 100.0 != value)
    {
        return Err(INVALID);
    }
    Ok((draft["type"] == "exam").then_some(p))
}

impl Profile {
    // Targets and grading weights are for planning. Emit only student-facing text.
    pub(super) fn front(&self, details: &mut String, instructions: &mut String) {
        let greek = self.language == "el";
        let label = |el, en| if greek { el } else { en };
        let line = |out: &mut String, heading: &str, text: &str| {
            for (i, part) in text.lines().filter(|s| !s.trim().is_empty()).enumerate() {
                let prefix = if i == 0 { heading } else { "" };
                let _ = writeln!(
                    out,
                    "\\smallskip\\noindent {prefix}{}\\par",
                    plain_title(part)
                );
            }
        };
        line(details, label("Θέμα: ", "Topic: "), &self.topic);
        if let Some(minutes) = self.minutes {
            let duration = if greek {
                format!("Διάρκεια: {minutes} λεπτά")
            } else {
                format!("Duration: {minutes} min")
            };
            line(details, "", &duration);
        }
        if !matches!(self.kind.as_str(), "assignment" | "project") {
            return;
        }
        if let Some(a) = &self.assignment {
            line(details, label("Προθεσμία: ", "Due: "), &a.deadline);
            line(
                instructions,
                label("Παραδοτέα: ", "Deliverables: "),
                &a.deliverables,
            );
            line(
                instructions,
                label("Οδηγίες: ", "Instructions: "),
                &a.instructions,
            );
        }
    }
}
