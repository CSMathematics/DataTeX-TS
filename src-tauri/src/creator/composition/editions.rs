use super::{layout, HashMap, Value};
use serde::{Deserialize, Serialize};
use std::fmt::Write;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Edition {
    #[default]
    Student,
    Teacher,
    Answers,
    AnswerSheet,
    ScoreSheet,
    Guide,
}

impl Edition {
    pub(super) fn greek(draft: &Value) -> bool {
        draft["assessment"]["profile"]["language"] != "en"
    }

    pub(super) fn label(self, greek: bool) -> &'static str {
        match (self, greek) {
            (Self::Student, true) => "Θέματα μαθητή",
            (Self::Student, false) => "Student paper",
            (Self::Teacher, true) => "Εκπαιδευτικός · επιλεγμένες λύσεις",
            (Self::Teacher, false) => "Teacher · selected solutions",
            (Self::Answers, true) => "Σύντομο απαντητικό",
            (Self::Answers, false) => "Short answer key",
            (Self::AnswerSheet, true) => "Φύλλο απαντήσεων",
            (Self::AnswerSheet, false) => "Answer sheet",
            (Self::ScoreSheet, true) => "Φύλλο καταχώρισης βαθμών",
            (Self::ScoreSheet, false) => "Grade recording sheet",
            (Self::Guide, true) => "Οδηγός διόρθωσης",
            (Self::Guide, false) => "Marking guide",
        }
    }
}

fn contains_exercise(nodes: &Value) -> bool {
    nodes.as_array().into_iter().flatten().any(|node| {
        node["kind"] == "exercise" || contains_exercise(&node["children"])
    })
}

// Mirrors gradeTree's leaf rule: a nested exercise keeps its parent's old
// points dormant, unless an explicit questions split turns it into a question.
pub(super) fn is_final_exercise(node: &Value) -> bool {
    node["kind"] == "exercise"
        && (node.get("questions").is_some() || !contains_exercise(&node["children"]))
}

pub(super) fn audience_label(edition: Edition, greek: bool, group: &str) -> String {
    let group = group.trim();
    let group = if group.is_empty() {
        if greek {
            "Γενική"
        } else {
            "General"
        }
    } else {
        group
    };
    if greek {
        format!("Έκδοση: {} · Ομάδα: {group}", edition.label(true))
    } else {
        format!("Edition: {} · Group: {group}", edition.label(false))
    }
}

fn part_label(
    part: &Value,
    index: usize,
    labels: &HashMap<&str, String>,
    greek: bool,
) -> String {
    labels
        .get(part["partId"].as_str().unwrap_or_default())
        .cloned()
        .or_else(|| {
            part["examLabel"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
        })
        .unwrap_or_else(|| {
            format!(
                "{}{}",
                if greek { "Μέρος " } else { "Part " },
                index + 1
            )
        })
}

// Methods follow print order: whole-exercise answers first, then each included
// subquestion. Answers attached to hidden parts never enter an edition.
pub(super) fn ordered_methods<'a>(
    node: &'a Value,
    labels: &HashMap<&str, String>,
    greek: bool,
) -> Vec<(Option<String>, &'a Value)> {
    let Some(methods) = node["answers"]["methods"].as_array() else {
        return vec![];
    };
    let mut result: Vec<_> = methods
        .iter()
        .filter(|m| m["partId"].is_null())
        .map(|m| (None, m))
        .collect();
    if let Some(parts) = node["questions"]["parts"].as_array() {
        for (index, part) in parts
            .iter()
            .filter(|p| p["included"] == true)
            .enumerate()
        {
            let id = part["partId"].as_str().unwrap_or_default();
            let label = part_label(part, index, labels, greek);
            result.extend(
                methods
                    .iter()
                    .filter(|m| m["partId"].as_str() == Some(id))
                    .map(|m| (Some(label.clone()), m)),
            );
        }
    }
    result
}

pub(super) fn short_key_body(
    node: &Value,
    labels: &HashMap<&str, String>,
    greek: bool,
) -> Option<String> {
    let mut result = String::new();
    for (label, method) in ordered_methods(node, labels, greek) {
        if method["kind"] != "short" {
            continue;
        }
        let Some(text) = method["text"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        if let Some(label) = label {
            let _ = writeln!(
                result,
                "\\par\\smallskip\\noindent\\textbf{{{}}}\\enspace {text}\\par",
                layout::plain_title(&label)
            );
        } else {
            let _ = writeln!(result, "\\par\\noindent {text}\\par");
        }
    }
    (!result.trim().is_empty()).then_some(result)
}

pub(super) fn teacher_heading(
    label: Option<&str>,
    method: &Value,
    greek: bool,
) -> String {
    let kind = match (method["kind"].as_str(), greek) {
        (Some("short"), true) => "Σύντομη απάντηση",
        (Some("short"), false) => "Short answer",
        (Some("proof"), true) => "Απόδειξη",
        (Some("proof"), false) => "Proof",
        (_, true) => "Λύση",
        (_, false) => "Solution",
    };
    let mut heading = match label {
        Some(label) => format!("{} · {kind}", layout::plain_title(label)),
        None => kind.to_owned(),
    };
    if let Some(name) = method["solutionMethod"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let _ = write!(heading, " ({})", layout::plain_title(name));
    }
    heading
}

fn rows_for(kind: Option<&str>, leaf: bool) -> u64 {
    match kind.unwrap_or("extended") {
        "assignment" => {
            if leaf {
                14
            } else {
                10
            }
        }
        "extended" => {
            if leaf {
                12
            } else {
                8
            }
        }
        "short" => {
            if leaf {
                5
            } else {
                4
            }
        }
        "multipleChoice" | "trueFalse" => 2,
        "matching" => {
            if leaf {
                5
            } else {
                4
            }
        }
        _ => {
            if leaf {
                8
            } else {
                5
            }
        }
    }
}

pub(super) fn answer_sheet_body(
    node: &Value,
    labels: &HashMap<&str, String>,
    greek: bool,
) -> Option<String> {
    let kind = node["kind"].as_str()?;
    if kind != "exercise" {
        return None;
    }
    let mut result = String::new();
    if let Some(parts) = node["questions"]["parts"].as_array() {
        for (index, part) in parts
            .iter()
            .filter(|p| p["included"] == true)
            .enumerate()
        {
            let label = part_label(part, index, labels, greek);
            let question_type = part["questionType"]
                .as_str()
                .or_else(|| node["questionType"].as_str());
            let rows = rows_for(question_type, false);
            let space = layout::answer_space(&serde_json::json!({
                "answerStyle": "lines", "answerRows": rows
            }));
            let _ = writeln!(
                result,
                "\\par\\medskip\\noindent\\textbf{{{}}}\\par\n{space}\n",
                layout::plain_title(&label)
            );
        }
        if result.trim().is_empty() {
            let rows = rows_for(node["questionType"].as_str(), true);
            result = layout::answer_space(&serde_json::json!({
                "answerStyle": "lines", "answerRows": rows
            }));
        }
    } else {
        let rows = rows_for(node["questionType"].as_str(), true);
        result = layout::answer_space(&serde_json::json!({
            "answerStyle": "lines", "answerRows": rows
        }));
    }
    Some(result)
}

fn amount(value: i64, greek: bool) -> String {
    let text = format!(
        "{}{}.{:02}",
        if value < 0 { "-" } else { "" },
        value.abs() / 100,
        value.abs() % 100
    );
    let text = text.trim_end_matches('0').trim_end_matches('.');
    if greek {
        text.replace('.', ",")
    } else {
        text.to_owned()
    }
}

fn hundredths(value: &Value) -> Option<i64> {
    let n = value.as_f64()?;
    let scaled = (n * 100.0).round();
    ((1.0..=1_000_000.0).contains(&scaled) && scaled / 100.0 == n).then_some(scaled as i64)
}

fn points_text(value: Option<i64>, greek: bool) -> String {
    value.map_or_else(|| "--".to_owned(), |n| amount(n, greek))
}

fn node_points(node: &Value) -> Option<i64> {
    if let Some(parts) = node["questions"]["parts"].as_array() {
        let mut total = 0_i64;
        let mut found = false;
        for part in parts.iter().filter(|p| p["included"] == true) {
            let value = part["pointHundredths"].as_i64()?;
            total += value;
            found = true;
        }
        found.then_some(total)
    } else {
        node["pointHundredths"].as_i64().or(Some(0))
    }
}

// A blank teacher grid: labels and maxima only, never prompts or answers.
pub(super) fn score_sheet_table(
    draft: &Value,
    visible: &[&Value],
    labels: &HashMap<&str, String>,
    greek: bool,
) -> String {
    let mut out = String::new();
    out.push_str("\\begingroup\n\\setlength{\\tabcolsep}{4pt}\\renewcommand{\\arraystretch}{1.6}\n");
    out.push_str("\\begin{longtable}{p{0.33\\linewidth}p{0.10\\linewidth}p{0.15\\linewidth}p{0.18\\linewidth}}\n\\hline\n");
    let [question, points, score, notes] = if greek {
        ["Ερώτηση", "Μονάδες", "Βαθμολογία", "Σχόλια"]
    } else {
        ["Question", "Points", "Score", "Notes"]
    };
    let _ = writeln!(
        out,
        "\\textbf{{{question}}} & \\textbf{{{points}}} & \\textbf{{{score}}} & \\textbf{{{notes}}} \\\\"
    );
    out.push_str("\\hline\n\\endhead\n");
    let bonus: Vec<&str> = draft["gradingRules"]["bonus"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    let mut bonus_total = 0_i64;
    for node in visible {
        let kind = node["kind"].as_str().unwrap_or_default();
        let id = node["nodeId"].as_str().unwrap_or_default();
        if matches!(kind, "section" | "subsection") {
            let label = labels.get(id).map(String::as_str).unwrap_or_default();
            let title = node["title"].as_str().unwrap_or_default().trim();
            let heading = [label, title]
                .into_iter()
                .filter(|s| !s.trim().is_empty())
                .map(layout::plain_title)
                .collect::<Vec<_>>()
                .join(" ");
            if !heading.is_empty() {
                let _ = writeln!(
                    out,
                    "\\multicolumn{{4}}{{l}}{{\\textbf{{{heading}}}}} \\\\"
                );
            }
            continue;
        }
        if kind != "exercise" || !is_final_exercise(node) {
            continue;
        }
        let is_bonus = bonus.contains(&id);
        if is_bonus {
            bonus_total += node_points(node).unwrap_or(0);
        }
        let suffix = if is_bonus { " (Bonus)" } else { "" };
        let title = node["title"].as_str().unwrap_or_default().trim();
        if let Some(parts) = node["questions"]["parts"].as_array() {
            for (index, part) in parts
                .iter()
                .filter(|p| p["included"] == true)
                .enumerate()
            {
                let label = part_label(part, index, labels, greek);
                let text = if title.is_empty() {
                    format!("{}{suffix}", layout::plain_title(&label))
                } else {
                    format!(
                        "{} · {}{suffix}",
                        layout::plain_title(&label),
                        layout::plain_title(title)
                    )
                };
                let points = part["pointHundredths"].as_i64();
                let _ = writeln!(
                    out,
                    "{text} & {} & & \\\\",
                    points_text(points, greek)
                );
            }
        } else {
            let label = labels.get(id).cloned().unwrap_or_else(|| {
                node["examLabel"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
                    .unwrap_or_default()
            });
            let title = layout::plain_title(title);
            let text = match (label.is_empty(), title.is_empty()) {
                (true, true) => String::new(),
                (false, true) => layout::plain_title(&label),
                (true, false) => title,
                (false, false) => format!("{} · {title}", layout::plain_title(&label)),
            };
            let text = format!("{text}{suffix}");
            let points = node["pointHundredths"].as_i64();
            let _ = writeln!(
                out,
                "{text} & {} & & \\\\",
                points_text(points, greek)
            );
        }
    }
    let target = hundredths(&draft["assessment"]["totalPoints"]);
    let total = if greek { "Σύνολο" } else { "Total" };
    let _ = writeln!(
        out,
        "\\hline\\multicolumn{{2}}{{r}}{{\\textbf{{{total}}}}} & {} & \\\\",
        points_text(target, greek)
    );
    if bonus_total > 0 {
        let _ = writeln!(
            out,
            "\\multicolumn{{2}}{{r}}{{\\textbf{{Bonus}}}} & +{} & \\\\",
            amount(bonus_total, greek)
        );
    }
    out.push_str("\\hline\n\\end{longtable}\n\\endgroup\n");
    out
}
