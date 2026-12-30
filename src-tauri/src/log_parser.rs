use regex::Regex;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LogEntry {
    pub r#type: String, // "error" | "warning" | "info"
    pub message: String,
    pub line: i32,
    pub file: Option<String>,
}

fn looks_like_file_path(token: &str) -> bool {
    if token.is_empty() {
        return false;
    }
    if token.starts_with('/')
        || token.starts_with("./")
        || token.starts_with("../")
        || token.starts_with(".\\")
        || token.starts_with("..\\")
        || (token.len() >= 3
            && token.as_bytes()[0].is_ascii_alphabetic()
            && token.as_bytes()[1] == b':'
            && matches!(token.as_bytes()[2], b'/' | b'\\'))
    {
        return true;
    }
    let lower = token.to_ascii_lowercase();
    [
        ".tex", ".sty", ".cls", ".ltx", ".bib", ".aux", ".def", ".cfg", ".fd", ".bbl", ".toc",
        ".out", ".dtx", ".ins", ".dtex", ".tikz", ".pgf",
    ]
    .iter()
    .any(|ext| lower.ends_with(ext))
}

fn current_file(stack: &[Option<String>]) -> Option<String> {
    stack.iter().rev().find_map(|entry| entry.clone())
}

/// Tracks TeX's `(.../file.tex ... )` log parenthesis stack so errors and
/// warnings point to the active input file when `-file-line-error` is off.
fn update_file_stack(line: &str, stack: &mut Vec<Option<String>>) {
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    let mut idx = 0;
    while idx < chars.len() {
        let (_, ch) = chars[idx];
        if ch == '(' {
            let next_idx = idx + 1;
            if next_idx < chars.len() {
                if chars[next_idx].1 == '"' {
                    let start = chars[next_idx].0 + 1;
                    let mut end_idx = next_idx + 1;
                    while end_idx < chars.len() && chars[end_idx].1 != '"' {
                        end_idx += 1;
                    }
                    if end_idx < chars.len() {
                        let candidate = line[start..chars[end_idx].0].trim();
                        if looks_like_file_path(candidate) {
                            stack.push(Some(candidate.to_string()));
                            idx = end_idx + 1;
                            continue;
                        }
                    }
                } else {
                    let start = chars[next_idx].0;
                    let mut end_idx = next_idx;
                    while end_idx < chars.len()
                        && !chars[end_idx].1.is_whitespace()
                        && chars[end_idx].1 != '('
                        && chars[end_idx].1 != ')'
                    {
                        end_idx += 1;
                    }
                    let end = if end_idx < chars.len() {
                        chars[end_idx].0
                    } else {
                        line.len()
                    };
                    let candidate = line[start..end].trim_end_matches([',', ';']);
                    if looks_like_file_path(candidate) {
                        stack.push(Some(candidate.to_string()));
                        idx = end_idx;
                        continue;
                    }
                }
            }
            stack.push(None);
        } else if ch == ')' && !stack.is_empty() {
            stack.pop();
        }
        idx += 1;
    }
}

pub fn parse_log(log_content: &str) -> Vec<LogEntry> {
    let mut entries: Vec<LogEntry> = Vec::new();
    let lines: Vec<&str> = log_content.split('\n').collect();

    // Compile regexes once
    let error_start_regex = Regex::new(r"^!\s+(.*)$").unwrap();
    let file_line_error_regex =
        Regex::new(r"^((?:[A-Za-z]:[/\\]|\.{0,2}/)?[^:\r\n]+\.(?:tex|sty|cls|ltx|bib|dtx|ins|dtex|tikz|pgf)):(\d+):\s+(.*)$")
            .unwrap();
    let line_regex = Regex::new(r"^l\.(\d+)").unwrap();

    let warning_regex = Regex::new(r"^LaTeX Warning:\s+(.*)\son input line\s+(\d+)\.$").unwrap();
    let package_warning_regex =
        Regex::new(r"^(?:Package|Class)\s+(\w+)\s+Warning:\s+(.*)$").unwrap();
    let input_line_regex = Regex::new(r"on input line (\d+)\.$").unwrap();

    let mut file_stack: Vec<Option<String>> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let raw_line = lines[i];
        let line = raw_line.trim();

        // 1. Check for standard TeX Errors (starts with !)
        if let Some(caps) = error_start_regex.captures(line) {
            let message = caps.get(1).map_or("", |m| m.as_str()).to_string();
            let mut found_line = 0;

            // Look ahead for line number
            let limit = std::cmp::min(i + 10, lines.len());
            for next_line in lines.iter().take(limit).skip(i + 1) {
                let next_line = next_line.trim();
                if let Some(line_caps) = line_regex.captures(next_line) {
                    if let Some(m) = line_caps.get(1) {
                        if let Ok(n) = m.as_str().parse::<i32>() {
                            found_line = n;
                        }
                    }
                    break;
                }
            }

            entries.push(LogEntry {
                r#type: "error".to_string(),
                message,
                line: found_line,
                file: current_file(&file_stack),
            });
            i += 1;
            continue;
        }

        // 1b. Check for -file-line-error entries (path:line: message)
        if let Some(caps) = file_line_error_regex.captures(line) {
            let file_path = caps.get(1).map(|m| m.as_str().trim().to_string());
            let line_num = caps
                .get(2)
                .and_then(|m| m.as_str().parse::<i32>().ok())
                .unwrap_or(0);
            let message = caps.get(3).map_or("", |m| m.as_str()).to_string();

            entries.push(LogEntry {
                r#type: "error".to_string(),
                message,
                line: line_num,
                file: file_path.or_else(|| current_file(&file_stack)),
            });
            i += 1;
            continue;
        }

        // 2. Check for Standard Warnings
        if let Some(caps) = warning_regex.captures(line) {
            let message = caps.get(1).map_or("", |m| m.as_str()).to_string();
            let line_num = caps
                .get(2)
                .and_then(|m| m.as_str().parse::<i32>().ok())
                .unwrap_or(0);

            entries.push(LogEntry {
                r#type: "warning".to_string(),
                message,
                line: line_num,
                file: current_file(&file_stack),
            });
            update_file_stack(raw_line, &mut file_stack);
            i += 1;
            continue;
        }

        // 3. Check for Package Warnings
        if let Some(caps) = package_warning_regex.captures(line) {
            let pkg_name = caps.get(1).map_or("", |m| m.as_str());
            let mut message_part = caps.get(2).map_or("", |m| m.as_str()).to_string();
            let mut found_line = 0;

            // Look ahead for "on input line X"
            let limit = std::cmp::min(i + 5, lines.len());
            for (j, next_line) in lines.iter().enumerate().take(limit).skip(i) {
                let next_line = next_line.trim();
                if j != i {
                    message_part.push(' ');
                    message_part.push_str(next_line);
                }

                if let Some(ln_caps) = input_line_regex.captures(next_line) {
                    if let Some(m) = ln_caps.get(1) {
                        if let Ok(n) = m.as_str().parse::<i32>() {
                            found_line = n;
                        }
                    }
                    break;
                }
            }

            entries.push(LogEntry {
                r#type: "warning".to_string(),
                message: format!("{}: {}", pkg_name, message_part),
                line: found_line,
                file: current_file(&file_stack),
            });
            update_file_stack(raw_line, &mut file_stack);
            i += 1;
            continue;
        }

        update_file_stack(raw_line, &mut file_stack);
        i += 1;
    }

    entries
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracks_file_stack_and_file_line_errors() {
        let log = r#"
(./main.tex (see note)
(./chapters/intro.tex
! Undefined control sequence.
l.42 \badmacro
LaTeX Warning: Reference `eq:a' undefined on input line 12.
)
Package amsmath Warning: Foreign command on input line 7.
./chapters/sub.tex:15: Missing $ inserted.
)
"#;
        let entries = parse_log(log);
        assert_eq!(entries.len(), 4);
        assert_eq!(
            entries[0],
            LogEntry {
                r#type: "error".into(),
                message: "Undefined control sequence.".into(),
                line: 42,
                file: Some("./chapters/intro.tex".into()),
            }
        );
        assert_eq!(entries[1].file.as_deref(), Some("./chapters/intro.tex"));
        assert_eq!(entries[1].line, 12);
        assert_eq!(entries[2].file.as_deref(), Some("./main.tex"));
        assert_eq!(entries[2].line, 7);
        assert_eq!(entries[3].file.as_deref(), Some("./chapters/sub.tex"));
        assert_eq!(entries[3].line, 15);
        assert_eq!(entries[3].message, "Missing $ inserted.");
    }
}
