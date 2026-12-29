use crate::package_studio::parse_balanced_group;

pub(super) fn program(source: &str) -> Option<&'static str> {
    for line in source.lines().take(10) {
        let line = line.trim_start_matches('\u{feff}').trim();
        if line.is_empty() {
            continue;
        }
        let comment = line.strip_prefix('%')?.trim_start();
        if let Some((key, value)) = comment.split_once('=') {
            if key.trim().eq_ignore_ascii_case("!tex program") {
                return ["xelatex", "pdflatex", "lualatex"]
                    .into_iter()
                    .find(|name| value.trim().eq_ignore_ascii_case(name));
            }
        }
    }
    None
}

/// Keep byte offsets stable for the Package Studio parser and source locations.
pub(super) fn masked(source: &str) -> String {
    let mut bytes = source.as_bytes().to_vec();
    let mut i = 0;
    while i < bytes.len() {
        let start = i;
        match bytes[i] {
            b'%' => i += source[i..].find('\n').unwrap_or(bytes.len() - i),
            b'\\' => {
                let rest = &source[i..];
                if let Some(after) = rest
                    .strip_prefix("\\verb")
                    .filter(|s| !s.starts_with(char::is_alphabetic))
                {
                    let after = after.strip_prefix('*').unwrap_or(after);
                    let Some(delimiter) = after.chars().next() else {
                        break;
                    };
                    let body = &after[delimiter.len_utf8()..];
                    i = source.len() - body.len()
                        + body.find(['\n', delimiter]).map_or(body.len(), |at| {
                            at + if body[at..].starts_with('\n') {
                                0
                            } else {
                                delimiter.len_utf8()
                            }
                        });
                } else if let Some(env) = rest
                    .strip_prefix("\\begin")
                    .and_then(|s| s.trim_start().strip_prefix('{'))
                    .and_then(|s| s.split_once('}'))
                    .map(|(name, _)| name)
                    .filter(|s| {
                        matches!(
                            *s,
                            "verbatim"
                                | "verbatim*"
                                | "Verbatim"
                                | "lstlisting"
                                | "minted"
                                | "comment"
                        )
                    })
                {
                    let end = format!("\\end{{{env}}}");
                    i += rest.find(&end).map_or(rest.len(), |at| at + end.len());
                } else {
                    // Skip escaped markers including \%, \\ and doubled backslashes.
                    i += 1 + rest[1..].chars().next().map_or(0, char::len_utf8);
                    continue;
                }
            }
            _ => {
                i += 1;
                continue;
            }
        }
        for b in &mut bytes[start..i] {
            if *b != b'\n' && *b != b'\r' {
                *b = b' ';
            }
        }
    }
    String::from_utf8(bytes).unwrap_or_default()
}

pub(super) struct Command<'a> {
    pub start: usize,
    pub argument: usize,
    pub name: &'a str,
    pub value: String,
    pub code: &'a str,
    pub line: usize,
}

fn skip_space(s: &str, offset: usize) -> usize {
    s.len() - s[offset..].trim_start().len()
}

fn word_end(s: &str, start: usize) -> usize {
    start
        + s[start..]
            .bytes()
            .take_while(|b| b.is_ascii_alphabetic() || *b == b'@')
            .count()
}

fn options(s: &str, mut cursor: usize) -> usize {
    while let Some((_, end)) = parse_balanced_group(s, cursor, b'[', b']') {
        cursor = skip_space(s, end);
    }
    cursor
}

pub(super) fn definition(name: &str) -> bool {
    matches!(
        name,
        "newcommand"
            | "renewcommand"
            | "providecommand"
            | "DeclareMathOperator"
            | "DeclareRobustCommand"
            | "def"
            | "newenvironment"
            | "renewenvironment"
            | "definecolor"
            | "colorlet"
    )
}

/// Only literal arguments are resolved. Definition bodies are data until TeX
/// expands the command, so a label or input inside one isn't an active use.
pub(super) fn commands<'a>(s: &'a str, original: &'a str) -> impl Iterator<Item = Command<'a>> {
    let mut skip = 0;
    let mut last = 0;
    let mut line = 1;
    s.match_indices('\\').filter_map(move |(start, _)| {
        if start < skip {
            return None;
        }
        let end = word_end(s, start + 1);
        if end == start + 1 {
            skip = end + 1;
            return None;
        }
        let name = &s[start + 1..end];
        let is_def = definition(name);
        if !is_def
            && !matches!(
                name,
                "input"
                    | "include"
                    | "includegraphics"
                    | "graphicspath"
                    | "bibliography"
                    | "addbibresource"
                    | "bibitem"
                    | "label"
                    | "ref"
                    | "eqref"
                    | "pageref"
                    | "autoref"
                    | "cref"
                    | "Cref"
                    | "nameref"
                    | "cite"
                    | "citep"
                    | "citet"
                    | "parencite"
                    | "textcite"
                    | "autocite"
                    | "nocite"
                    | "setmainfont"
                    | "begin"
            )
        {
            return None;
        }
        let pos = options(
            s,
            skip_space(s, end + usize::from(s[end..].starts_with('*'))),
        );
        let (value, mut next) = if let Some(group) = parse_balanced_group(s, pos, b'{', b'}') {
            group
        } else if is_def && s[pos..].starts_with('\\') {
            let end = word_end(s, pos + 1);
            (s[pos..end].to_owned(), end)
        } else if name == "input" {
            let tail = &s[pos..];
            let len = if let Some(quoted) = tail.strip_prefix('"') {
                quoted.find('"').map_or(0, |at| at + 2)
            } else {
                tail.find(|c: char| c.is_whitespace() || c == '}')
                    .unwrap_or(tail.len())
            };
            (tail[..len].to_owned(), pos + len)
        } else {
            (String::new(), pos)
        };
        if is_def {
            next = options(s, skip_space(s, next));
            if name == "def" {
                next += s[next..]
                    .bytes()
                    .take_while(|b| *b == b'#' || b.is_ascii_digit())
                    .count();
            }
            let groups = if matches!(name, "newenvironment" | "renewenvironment" | "definecolor") {
                2
            } else {
                1
            };
            for _ in 0..groups {
                let Some((_, end)) = parse_balanced_group(s, skip_space(s, next), b'{', b'}')
                else {
                    break;
                };
                next = end;
            }
            skip = next;
        }
        line += s[last..start].bytes().filter(|b| *b == b'\n').count();
        last = start;
        Some(Command {
            start,
            argument: pos - start,
            name,
            value,
            code: &original[start..next],
            line,
        })
    })
}
