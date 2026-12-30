use super::{editions, layout::plain_title, *};
use serde::Deserialize;
use std::fmt::Write;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Settings {
    #[serde(skip)]
    profile: Option<assessment::Profile>,
    subject: String,
    grade: String,
    group: String,
    date: String,
    author: String,
    instructions: String,
    student_fields: String,
    header: String,
    footer: String,
    logo_id: String,
    paper: String,
    margins: Margins,
    page_numbers: bool,
    font: String,
    font_size: u8,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Margins {
    top: u8,
    bottom: u8,
    left: u8,
    right: u8,
}

#[derive(Serialize)]
pub(super) struct Page {
    pub(super) setup: String,
    pub(super) front: String,
    pub(super) logo: Option<PathBuf>,
    pub(super) packages: Vec<&'static str>,
}

fn template(draft: &Value) -> Result<&'static str, &'static str> {
    match draft["template"].as_str() {
        Some("worksheet") => Ok(include_str!(
            "../../../../src/templates/latex/worksheet/creator.tex"
        )),
        Some("notes") => Ok(include_str!(
            "../../../../src/templates/latex/notes/creator.tex"
        )),
        Some("exam") => Ok(include_str!(
            "../../../../src/templates/latex/exam/creator.tex"
        )),
        _ => Err(INVALID),
    }
}

pub(super) fn settings(draft: &Value) -> Result<Option<Settings>, &'static str> {
    let profile = assessment::profile(draft)?;
    let Some(value) = draft.get("settings") else {
        return Ok(None);
    };
    template(draft)?;
    identifier(&draft["title"])?;
    let mut s = Settings::deserialize(value).map_err(|_| INVALID)?;
    s.profile = profile;
    let m = &s.margins;
    if draft["type"] != draft["template"]
        || !matches!(s.paper.as_str(), "A4" | "A5" | "Letter")
        || !matches!(s.font_size, 10 | 11 | 12 | 14)
        || ![m.top, m.bottom, m.left, m.right]
            .iter()
            .all(|n| (10..=50).contains(n))
        || s.font.chars().count() > 100
        || !s
            .font
            .chars()
            .all(|c| c.is_alphanumeric() || " .()+-".contains(c))
    {
        return Err(INVALID);
    }
    Ok(Some(s))
}

impl Settings {
    pub(super) fn uses_font(&self) -> bool {
        !self.font.trim().is_empty()
    }

    fn front(
        &self,
        draft: &Value,
        rules: &str,
        edition: Edition,
    ) -> Result<String, &'static str> {
        let title = plain_title(identifier(&draft["title"])?);
        let mut details = String::new();
        if draft["type"] == "exam" {
            let audience = editions::audience_label(edition, Edition::greek(draft), &self.group);
            let _ = writeln!(details, "\\smallskip\\noindent{{\\small {}}}\\par", plain_title(&audience));
        }
        for line in [
            &[&self.subject, &self.grade, &self.group][..],
            &[&self.author, &self.date][..],
        ] {
            let fields: Vec<_> = line
                .iter()
                .map(|s| plain_title(s))
                .filter(|s| !s.is_empty())
                .collect();
            if !fields.is_empty() {
                let _ = writeln!(
                    details,
                    "\\smallskip\\noindent {}\\par",
                    fields.join(r" \quad\textbullet\quad ")
                );
            }
        }
        let mut student = String::new();
        for field in self.student_fields.lines().filter(|s| !s.trim().is_empty()) {
            let _ = writeln!(
                student,
                "\\medskip\\noindent {}: \\dotfill\\par",
                plain_title(field)
            );
        }
        let mut instructions = String::new();
        if let Some(profile) = &self.profile {
            profile.front(&mut details, &mut instructions);
        }
        for line in self.instructions.lines().filter(|s| !s.trim().is_empty()) {
            let _ = writeln!(
                instructions,
                "\\smallskip\\noindent {}\\par",
                plain_title(line)
            );
        }
        instructions.push_str(rules);
        // Fill trusted slots once. User strings cannot become template tokens.
        let mut out = String::from("\\par\n");
        for line in template(draft)?.lines() {
            match line {
                "<<CONTENT>>" => {
                    out.push_str("\\medskip\\par\n");
                    return Ok(out);
                }
                "<<DETAILS>>" => out.push_str(&details),
                "<<STUDENT>>" => out.push_str(&student),
                "<<INSTRUCTIONS>>" => out.push_str(&instructions),
                _ => {
                    let _ = writeln!(out, "{}", line.replace("<<TITLE>>", &title));
                }
            }
        }
        Err(INVALID)
    }

    pub(super) fn apply(
        &self,
        draft: &Value,
        a: &mut Analyzer,
        library: &HashMap<String, Resource>,
        origin: &Origin,
        rules: &str,
        edition: Edition,
    ) -> Result<(), String> {
        let mut logo = None;
        if !self.logo_id.is_empty() {
            let path = library.get(&self.logo_id).and_then(|row| {
                let path = Path::new(&row.path).canonicalize().ok()?;
                (path.is_file()
                    && path.starts_with(allowed_root(row)?)
                    && super::super::is_figure_path(&row.path)
                    && super::super::is_figure_path(path.to_str()?))
                .then_some(path)
            });
            if let Some(path) = path {
                a.plan.dependencies.push(Dependency {
                    origin: origin.clone(),
                    kind: "image",
                    argument: self.logo_id.clone(),
                    path: path.clone(),
                });
                logo = Some(path);
            } else {
                a.issue(origin, "logo", &self.logo_id);
            }
        }
        let front = self.front(draft, rules, edition)?;
        let m = &self.margins;
        let mut setup = format!(
            "\\geometry{{{}paper,includeheadfoot,headheight=18pt,top={}mm,bottom={}mm,left={}mm,right={}mm}}\n",
            self.paper.to_ascii_lowercase(), m.top, m.bottom, m.left, m.right
        );
        setup.push_str("\\pagestyle{fancy}\n\\fancyhf{}\n");
        if self.header.trim().is_empty() {
            setup.push_str("\\renewcommand{\\headrulewidth}{0pt}\n");
        } else {
            let _ = writeln!(
                setup,
                "\\fancyhead[L]{{\\small {}}}",
                plain_title(&self.header)
            );
        }
        let _ = writeln!(
            setup,
            "\\fancyfoot[L]{{\\small {}}}",
            plain_title(&self.footer)
        );
        if self.page_numbers {
            setup.push_str("\\fancyfoot[R]{\\small\\thepage}\n");
        }
        let mut packages = vec!["geometry", "fancyhdr"];
        let has_greek = |text: &str| {
            text.chars()
                .any(|c| matches!(c, '\u{0370}'..='\u{03ff}' | '\u{1f00}'..='\u{1fff}'))
        };
        let greek = has_greek(&front)
            || has_greek(&setup)
            || a.plan
                .parts
                .iter()
                .any(|p| has_greek(&p.prefix) || has_greek(&p.body))
            || a.plan.files.values().any(|text| has_greek(text));
        if self.uses_font() {
            packages.push("fontspec");
            let _ = writeln!(setup, "\\setmainfont{{{}}}", self.font.trim());
        } else if greek && a.plan.engine == "pdflatex" {
            packages.push("alphabeta");
        } else if greek && !a.plan.definitions.contains_key("setmainfont") {
            packages.push("fontspec");
            setup.push_str("\\IfFontExistsTF{DejaVu Serif}{\\setmainfont{DejaVu Serif}}{\\IfFontExistsTF{Times New Roman}{\\setmainfont{Times New Roman}}{}}\n");
        }
        let _ = writeln!(
            setup,
            "\\AtBeginDocument{{\\let\\DataTeXNormalSize\\normalsize\\renewcommand{{\\normalsize}}{{\\DataTeXNormalSize\\fontsize{{{}}}{{{}}}\\selectfont}}\\normalsize}}",
            self.font_size,
            self.font_size + 3
        );
        for name in &packages {
            a.package(origin, name, &[]);
        }
        a.plan.page = Some(Page {
            setup,
            front,
            logo,
            packages,
        });
        Ok(())
    }
}
