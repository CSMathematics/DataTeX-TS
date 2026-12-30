use serde_json::Value;
use std::collections::HashMap;

// Titles can come from filenames and metadata. Only the body is TeX input.
pub(super) fn plain_title(title: &str) -> String {
    let mut out = String::new();
    for ch in title.trim().chars() {
        match ch {
            '\\' => out.push_str(r"\textbackslash{}"),
            '^' => out.push_str(r"\textasciicircum{}"),
            '~' => out.push_str(r"\textasciitilde{}"),
            '#' | '$' | '%' | '&' | '_' | '{' | '}' => {
                out.push('\\');
                out.push(ch);
            }
            c if c.is_control() => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

pub(crate) fn valid_exam_fields(value: &Value, kind: &str) -> bool {
    value.get("examLabel").is_none_or(|v| {
        matches!(kind, "section" | "subsection" | "exercise")
            && v.as_str().is_some_and(|s| {
                !s.trim().is_empty() && s.chars().count() <= 40 && !s.chars().any(char::is_control)
            })
    }) && value.get("questionType").is_none_or(|v| {
        kind == "exercise"
            && matches!(
                v.as_str(),
                Some(
                    "extended"
                        | "short"
                        | "trueFalse"
                        | "multipleChoice"
                        | "matching"
                        | "assignment"
                )
            )
    })
}

// Same traversal as examStructure.ts, with stable IDs for both nodes and parts.
struct ExamLabels<'a> {
    letters: Vec<char>,
    labels: HashMap<&'a str, String>,
}

impl<'a> ExamLabels<'a> {
    fn next(&self, value: &Value, parent: &str, depth: usize, mut index: usize) -> String {
        if let Some(label) = value["examLabel"].as_str() {
            return label.trim().to_owned();
        }
        if depth == 1 {
            return format!("{parent}{index}");
        }
        let mut text = String::new();
        while index > 0 {
            index -= 1;
            text.insert(0, self.letters[index % self.letters.len()]);
            index /= self.letters.len();
        }
        if depth == 0 {
            text
        } else {
            format!("{})", text.to_lowercase())
        }
    }

    fn visit(&mut self, nodes: &'a Value, parent: &str, depth: usize, mut counter: usize) -> usize {
        for node in nodes
            .as_array()
            .into_iter()
            .flatten()
            .filter(|n| n["visible"] == true)
        {
            let numbered = node["numbered"] == true
                && matches!(
                    node["kind"].as_str(),
                    Some("section" | "subsection" | "exercise")
                );
            let label = if numbered {
                counter += 1;
                let label = self.next(node, parent, depth, counter);
                if let Some(id) = node["nodeId"].as_str() {
                    self.labels.insert(id, label.clone());
                }
                label
            } else {
                parent.to_owned()
            };
            let level = depth + usize::from(numbered);
            let mut child = 0;
            let q = &node["questions"];
            if q["numberParts"] == true {
                for part in q["parts"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|p| p["included"] == true)
                {
                    child += 1;
                    if let Some(id) = part["partId"].as_str() {
                        let text = self.next(part, &label, if numbered { level } else { 2 }, child);
                        self.labels.insert(id, text);
                    }
                }
            }
            let end = self.visit(
                &node["children"],
                &label,
                level,
                if numbered { child } else { counter },
            );
            if !numbered {
                counter = end;
            }
        }
        counter
    }
}

pub(super) fn exam_labels(draft: &Value) -> HashMap<&str, String> {
    if draft["type"] != "exam" {
        return HashMap::new();
    }
    let alphabet = if draft["assessment"]["profile"]["language"] == "en" {
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    } else {
        "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ"
    };
    let mut result = ExamLabels {
        letters: alphabet.chars().collect(),
        labels: HashMap::new(),
    };
    result.visit(&draft["root"], "", 0, 0);
    result.labels
}

pub(super) fn heading<'a>(
    node: &'a Value,
    numbers: &mut HashMap<&'a str, usize>,
    exam: Option<&String>,
) -> String {
    let kind = node["kind"].as_str().unwrap_or_default();
    let numbered = node["numbered"] == true;
    let title = node["title"].as_str().unwrap_or_default();
    match kind {
        "section" | "subsection" => {
            if let Some(code) = exam {
                return format!("\\{kind}*{{{} {}}}", plain_title(code), plain_title(title));
            }
            let star = if numbered { "" } else { "*" };
            return format!("\\{kind}{star}{{{}}}", plain_title(title));
        }
        "answerSpace" | "pageBreak" => return String::new(),
        _ => {}
    }
    let mut label = String::new();
    if let Some(code) = exam {
        label = plain_title(code);
    } else if numbered {
        let next = numbers.entry(kind).or_default();
        *next += 1;
        label = format!("{next}.");
    }
    if node["showTitle"]
        .as_bool()
        .unwrap_or(!node["resource"].is_object())
        && !title.trim().is_empty()
    {
        if numbered {
            label.push(' ');
        }
        label.push_str(&plain_title(title));
    }
    if label.is_empty() {
        return label;
    }
    let keep = if node["keepWithNext"] == true {
        "\\nobreak"
    } else {
        ""
    };
    format!("\\par\\noindent\\textbf{{{label}}}\\par{keep}")
}

pub(super) fn answer_space(node: &Value) -> String {
    let rows = node["answerRows"].as_u64().unwrap_or(5).clamp(1, 60);
    // Separate boxes allow page breaks between rows. No drawing package required.
    let row = match node["answerStyle"].as_str() {
        Some("blank") => r"\hbox{\vrule width0pt height8mm}",
        Some("grid") => {
            r"\vbox{\hrule height.2pt\hbox to\linewidth{\leaders\hbox to5mm{\vrule width.2pt height5mm\hfil}\hfill\vrule width.2pt}\hrule height.2pt}"
        }
        _ => r"\vbox{\vskip8mm\hrule width\linewidth height.3pt}",
    };
    let mut out = String::from("\\par\\begingroup\\offinterlineskip\n");
    for _ in 0..rows {
        out.push_str(row);
        out.push_str("\\penalty0\n");
    }
    out.push_str("\\endgroup\\par");
    out
}
