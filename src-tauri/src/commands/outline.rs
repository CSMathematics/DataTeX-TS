use serde::Serialize;
use std::collections::HashMap;
use tauri::command;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OutlineNode {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub level: i32,
    pub starred: bool,
    pub line_number: usize,
    pub children: Vec<OutlineNode>,
}

const VERBATIM_ENVS: &[&str] = &["verbatim", "verbatim*", "lstlisting", "minted"];

fn command_level(kind: &str) -> Option<i32> {
    match kind {
        "part" => Some(0),
        "chapter" => Some(1),
        "section" => Some(2),
        "subsection" => Some(3),
        "subsubsection" => Some(4),
        "paragraph" => Some(5),
        "subparagraph" => Some(6),
        "label" => Some(7),
        _ => None,
    }
}

/// Strip an unescaped `%` comment from a single LaTeX line.
/// Preserves escaped sequences such as `\%` and `\\`.
fn strip_comment(line: &str) -> &str {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => {
                // Skip backslash + following char (UTF-8 safe: if ASCII, skip 1 byte;
                // if multibyte, advance past the full char).
                i += 1;
                if i < bytes.len() {
                    if let Some(ch) = line[i..].chars().next() {
                        i += ch.len_utf8();
                    }
                }
            }
            b'%' => return &line[..i],
            _ => i += 1,
        }
    }
    line
}

/// Parse a balanced delimited group starting at `start` (where `bytes[start] == open`).
/// Returns `(inner_content, byte_index_after_close)` if closed within `text`.
fn parse_balanced_group(text: &str, start: usize, open: u8, close: u8) -> Option<(&str, usize)> {
    let bytes = text.as_bytes();
    if start >= bytes.len() || bytes[start] != open {
        return None;
    }

    let mut depth = 0usize;
    let mut i = start;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => {
                i += 1;
                if i < bytes.len() {
                    if let Some(ch) = text[i..].chars().next() {
                        i += ch.len_utf8();
                    }
                }
            }
            b if b == open => {
                depth += 1;
                i += 1;
            }
            b if b == close => {
                depth -= 1;
                if depth == 0 {
                    return Some((&text[start + 1..i], i + 1));
                }
                i += 1;
            }
            _ => i += 1,
        }
    }
    None
}

/// Skip optional ASCII/Unicode whitespace starting at `pos`.
fn skip_ws(text: &str, mut pos: usize) -> usize {
    while let Some(ch) = text[pos..].chars().next() {
        if ch.is_whitespace() {
            pos += ch.len_utf8();
        } else {
            break;
        }
    }
    pos
}

/// Collapse runs of whitespace into single spaces and trim ends.
fn normalize_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Skip an inline `\verb` or `\verb*` span starting right after `\verb`.
fn skip_verb_span(text: &str, mut pos: usize) -> usize {
    let bytes = text.as_bytes();
    if pos < bytes.len() && bytes[pos] == b'*' {
        pos += 1;
    }
    let Some(delim) = text[pos..].chars().next() else {
        return text.len();
    };
    pos += delim.len_utf8();
    if let Some(rel_end) = text[pos..].find(delim) {
        pos + rel_end + delim.len_utf8()
    } else {
        text.len()
    }
}

/// Parse a braced `{...}` argument starting at `brace_start`, allowing continuation
/// across up to 8 subsequent lines when the brace stays open past end-of-line.
fn parse_braced_arg_multiline(
    lines: &[&str],
    line_idx: &mut usize,
    current_slice: &str,
    brace_start: usize,
) -> Option<(String, usize)> {
    if let Some((inner, end_pos)) = parse_balanced_group(current_slice, brace_start, b'{', b'}') {
        return Some((normalize_whitespace(inner), end_pos));
    }

    let mut buffer = String::from(&current_slice[brace_start..]);
    let start_idx = *line_idx;
    let max_idx = (start_idx + 8).min(lines.len().saturating_sub(1));

    let mut next_idx = start_idx;
    while next_idx < max_idx {
        next_idx += 1;
        let cont = strip_comment(lines[next_idx]);
        buffer.push(' ');
        buffer.push_str(cont);
        if let Some((inner, end_pos)) = parse_balanced_group(&buffer, 0, b'{', b'}') {
            // Compute how far inside the final continuation line the closing brace sits.
            let line_start_in_buf = buffer.len() - cont.len();
            let pos_in_final_line = end_pos.saturating_sub(line_start_in_buf);
            *line_idx = next_idx;
            return Some((normalize_whitespace(inner), pos_in_final_line));
        }
    }

    None
}

/// Build a nested tree from flat outline nodes using heading levels.
fn nest_outline_nodes(flat_nodes: Vec<OutlineNode>) -> Vec<OutlineNode> {
    let mut roots: Vec<OutlineNode> = Vec::new();
    let mut stack: Vec<OutlineNode> = Vec::new();

    for node in flat_nodes {
        while let Some(top) = stack.last() {
            if top.level >= node.level {
                let finished = stack.pop().expect("checked non-empty");
                if let Some(parent) = stack.last_mut() {
                    parent.children.push(finished);
                } else {
                    roots.push(finished);
                }
            } else {
                break;
            }
        }
        stack.push(node);
    }

    while let Some(finished) = stack.pop() {
        if let Some(parent) = stack.last_mut() {
            parent.children.push(finished);
        } else {
            roots.push(finished);
        }
    }

    roots
}

/// Parse a LaTeX document string into a hierarchical outline tree.
#[command]
pub fn get_outline(content: String) -> Result<Vec<OutlineNode>, String> {
    let lines: Vec<&str> = content.lines().collect();
    let mut flat_nodes: Vec<OutlineNode> = Vec::new();
    let mut occurrences: HashMap<(String, String), usize> = HashMap::new();
    let mut active_verbatim: Option<String> = None;

    let mut line_idx = 0usize;
    while line_idx < lines.len() {
        let mut active_line = strip_comment(lines[line_idx]);
        let mut pos = 0usize;

        while pos < active_line.len() {
            let bytes = active_line.as_bytes();
            if bytes[pos] != b'\\' {
                pos += active_line[pos..].chars().next().map_or(1, char::len_utf8);
                continue;
            }

            // Read ASCII command name after `\`.
            let name_start = pos + 1;
            let mut name_end = name_start;
            while name_end < bytes.len() && bytes[name_end].is_ascii_alphabetic() {
                name_end += 1;
            }

            if name_end == name_start {
                // Escaped single symbol like `\\`, `\{`, `\%`, etc.
                pos = name_start;
                if pos < bytes.len() {
                    pos += active_line[pos..].chars().next().map_or(1, char::len_utf8);
                }
                continue;
            }

            let cmd = &active_line[name_start..name_end];

            // Inside a verbatim environment, ignore everything except the matching `\end{env}`.
            if let Some(ref verb_env) = active_verbatim {
                if cmd == "end" {
                    let arg_start = skip_ws(active_line, name_end);
                    if let Some((env_name, after_env)) =
                        parse_balanced_group(active_line, arg_start, b'{', b'}')
                    {
                        if env_name.trim() == verb_env {
                            active_verbatim = None;
                            pos = after_env;
                            continue;
                        }
                    }
                }
                pos = name_end;
                continue;
            }

            if cmd == "begin" {
                let arg_start = skip_ws(active_line, name_end);
                if let Some((env_name, after_env)) =
                    parse_balanced_group(active_line, arg_start, b'{', b'}')
                {
                    let trimmed = env_name.trim();
                    if VERBATIM_ENVS.contains(&trimmed) {
                        active_verbatim = Some(trimmed.to_string());
                        pos = after_env;
                        continue;
                    }
                }
                pos = name_end;
                continue;
            }

            if cmd == "verb" {
                pos = skip_verb_span(active_line, name_end);
                continue;
            }

            let Some(level) = command_level(cmd) else {
                pos = name_end;
                continue;
            };

            let start_line_number = line_idx + 1;
            let mut cursor = skip_ws(active_line, name_end);
            let mut starred = false;

            if cmd != "label" && cursor < bytes.len() && bytes[cursor] == b'*' {
                starred = true;
                cursor = skip_ws(active_line, cursor + 1);
            }

            // Skip optional short title `[...]` on sectioning commands.
            if cmd != "label" && cursor < bytes.len() && bytes[cursor] == b'[' {
                if let Some((_, after_opt)) = parse_balanced_group(active_line, cursor, b'[', b']')
                {
                    cursor = skip_ws(active_line, after_opt);
                } else {
                    pos = name_end;
                    continue;
                }
            }

            if cursor >= bytes.len() || bytes[cursor] != b'{' {
                pos = name_end;
                continue;
            }

            let prev_line_idx = line_idx;
            let Some((title, end_pos)) =
                parse_braced_arg_multiline(&lines, &mut line_idx, active_line, cursor)
            else {
                pos = name_end;
                continue;
            };

            if line_idx != prev_line_idx {
                active_line = strip_comment(lines[line_idx]);
            }
            pos = end_pos;

            if title.is_empty() {
                continue;
            }

            let key = (cmd.to_string(), title.clone());
            let occurrence = occurrences.entry(key).or_insert(0);
            let id = format!("{}:{}:{}", cmd, title, *occurrence);
            *occurrence += 1;

            flat_nodes.push(OutlineNode {
                id,
                kind: cmd.to_string(),
                title,
                level,
                starred,
                line_number: start_line_number,
                children: Vec::new(),
            });
        }

        line_idx += 1;
    }

    Ok(nest_outline_nodes(flat_nodes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_outline_hierarchy_and_camel_case_json() {
        let content = r#"
\documentclass{book}
\begin{document}
\chapter{Introduction}
Some text here.
\section{Background}
More text.
\label{sec:bg}
\subsection{Details}
\label{sub:details}
\end{document}
"#;
        let outline = get_outline(content.to_string()).unwrap();
        assert_eq!(outline.len(), 1);
        assert_eq!(outline[0].kind, "chapter");
        assert_eq!(outline[0].title, "Introduction");
        assert_eq!(outline[0].level, 1);
        assert_eq!(outline[0].line_number, 4);
        assert!(!outline[0].starred);

        assert_eq!(outline[0].children.len(), 1);
        let section = &outline[0].children[0];
        assert_eq!(section.kind, "section");
        assert_eq!(section.title, "Background");
        assert_eq!(section.line_number, 6);

        assert_eq!(section.children.len(), 2);
        assert_eq!(section.children[0].kind, "label");
        assert_eq!(section.children[0].title, "sec:bg");
        assert_eq!(section.children[0].level, 7);

        let subsection = &section.children[1];
        assert_eq!(subsection.kind, "subsection");
        assert_eq!(subsection.title, "Details");
        assert_eq!(subsection.children.len(), 1);
        assert_eq!(subsection.children[0].title, "sub:details");

        let json = serde_json::to_value(&outline[0]).unwrap();
        assert_eq!(json["lineNumber"], 4);
        assert!(json.get("line_number").is_none());
    }

    #[test]
    fn test_skips_comments_verbatim_and_inline_verb() {
        let content = r#"
% \section{Commented Out}
\section{Real \% Section}
\begin{verbatim}
\section{Inside Verbatim}
\end{verbatim}
\begin{lstlisting}
\subsection{Inside Listing}
\end{lstlisting}
Text with \verb|\section{Inside Verb}| here.
\subsection{After Verbatim}
"#;
        let outline = get_outline(content.to_string()).unwrap();
        assert_eq!(outline.len(), 1);
        assert_eq!(outline[0].title, r"Real \% Section");
        assert_eq!(outline[0].children.len(), 1);
        assert_eq!(outline[0].children[0].title, "After Verbatim");
    }

    #[test]
    fn test_handles_nested_braces_optional_titles_greek_and_same_line_label() {
        let content = r#"
\part{Μέρος Πρώτο}
\section*{Πρόλογος}
\section[Σύντομος]{Ορισμός του $f(x) = \frac{1}{x}$ και \textbf{Ιδιότητες}}\label{sec:def}
\subsection{Περίπτωση $x > 0$}
\paragraph{Σημείωση}
\sectiontitle{Not a section}
"#;
        let outline = get_outline(content.to_string()).unwrap();
        assert_eq!(outline.len(), 1);
        let part = &outline[0];
        assert_eq!(part.kind, "part");
        assert_eq!(part.title, "Μέρος Πρώτο");
        assert_eq!(part.children.len(), 2);

        let preface = &part.children[0];
        assert_eq!(preface.kind, "section");
        assert!(preface.starred);
        assert_eq!(preface.title, "Πρόλογος");

        let main = &part.children[1];
        assert_eq!(main.kind, "section");
        assert!(!main.starred);
        assert_eq!(
            main.title,
            r"Ορισμός του $f(x) = \frac{1}{x}$ και \textbf{Ιδιότητες}"
        );
        assert_eq!(main.children.len(), 2);
        assert_eq!(main.children[0].kind, "label");
        assert_eq!(main.children[0].title, "sec:def");
        assert_eq!(main.children[1].kind, "subsection");
        assert_eq!(main.children[1].children.len(), 1);
        assert_eq!(main.children[1].children[0].kind, "paragraph");
    }

    #[test]
    fn test_handles_multiline_titles_and_stable_ids() {
        let short = "\\section{Εισαγωγή}\n\\section{Εισαγωγή}\n";
        let shifted = "\n\n\n\\section{Εισαγωγή}\n\\section{Εισαγωγή}\n";
        let out_short = get_outline(short.to_string()).unwrap();
        let out_shifted = get_outline(shifted.to_string()).unwrap();
        assert_eq!(out_short[0].id, out_shifted[0].id);
        assert_eq!(out_short[1].id, out_shifted[1].id);
        assert_ne!(out_short[0].id, out_short[1].id);
        assert_eq!(out_shifted[0].line_number, 4);

        let multiline = "\\section{\n  Πολυγραμμικός\n  Τίτλος\n}\n\\subsection{Επόμενο}\n";
        let out_multi = get_outline(multiline.to_string()).unwrap();
        assert_eq!(out_multi.len(), 1);
        assert_eq!(out_multi[0].title, "Πολυγραμμικός Τίτλος");
        assert_eq!(out_multi[0].line_number, 1);
        assert_eq!(out_multi[0].children[0].title, "Επόμενο");
    }

    #[test]
    fn test_skipped_levels_reparent_cleanly() {
        let content = "\\chapter{Ch}\n\\subsubsection{Deep}\n\\subsection{Mid}\n\\section{Top}\n";
        let outline = get_outline(content.to_string()).unwrap();
        assert_eq!(outline.len(), 1);
        let ch = &outline[0];
        assert_eq!(ch.children.len(), 3);
        assert_eq!(ch.children[0].title, "Deep");
        assert_eq!(ch.children[1].title, "Mid");
        assert_eq!(ch.children[2].title, "Top");
    }

    #[test]
    fn test_empty_and_escaped_backslash_before_comment() {
        let content = "Text \\\\ % \\section{Hidden}\n\\section{   }\n\\section{Visible}\n";
        let outline = get_outline(content.to_string()).unwrap();
        assert_eq!(outline.len(), 1);
        assert_eq!(outline[0].title, "Visible");
        assert_eq!(outline[0].line_number, 3);
    }
}
