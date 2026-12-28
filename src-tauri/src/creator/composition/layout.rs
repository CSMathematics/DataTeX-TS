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

pub(super) fn heading<'a>(node: &'a Value, numbers: &mut HashMap<&'a str, usize>) -> String {
    let kind = node["kind"].as_str().unwrap_or_default();
    let numbered = node["numbered"] == true;
    let title = node["title"].as_str().unwrap_or_default();
    match kind {
        "section" | "subsection" => {
            let star = if numbered { "" } else { "*" };
            return format!("\\{kind}{star}{{{}}}", plain_title(title));
        }
        "answerSpace" | "pageBreak" => return String::new(),
        _ => {}
    }
    let mut label = String::new();
    if numbered {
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
