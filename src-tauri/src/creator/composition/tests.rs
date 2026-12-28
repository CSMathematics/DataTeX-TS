use super::*;
use crate::database::manager::DatabaseManager;

fn draft(nodes: Value) -> Value {
    json!({"schemaVersion":1,"revision":7,"engine":"auto","preamble":"auto","root":nodes})
}

fn local(id: &str, body: &str) -> Value {
    json!({"nodeId":id,"visible":true,"latex":body})
}

fn linked(id: &str, resource: &str) -> Value {
    json!({"nodeId":id,"visible":true,"resource":{"id":resource,"path":"/obsolete.tex"}})
}

fn resource(path: &Path) -> Resource {
    Resource {
        id: "q".into(),
        kind: "file".into(),
        path: path.display().to_string(),
        folder: None,
        preamble: None,
        engine: None,
        packages: json!([]),
        metadata: None,
    }
}

fn issues(plan: &Composition) -> Vec<(&str, &str, usize)> {
    plan.diagnostics
        .iter()
        .map(|d| (d.code, d.origin.node_id.as_str(), d.origin.line))
        .collect()
}

#[test]
fn layout_counts_only_included_numbered_occurrences_and_escapes_titles() {
    let d = draft(json!([
        {"nodeId":"s","kind":"section","title":"A & B_2","numbered":true,"visible":true,
         "newPage":true,"keepWithNext":true,"latex":"Intro","children":[
           {"nodeId":"a","kind":"exercise","visible":true,"latex":"A","numbered":true,
            "title":"a.tex","resource":{"id":"a"}},
           {"nodeId":"h","visible":false,"children":[{"nodeId":"x","kind":"exercise","numbered":true,"visible":true}]},
           {"nodeId":"b","kind":"exercise","visible":true,"latex":"B","numbered":false,"showTitle":false,"title":"B"},
           {"nodeId":"c","kind":"example","visible":true,"latex":"C","numbered":true,"title":"50%"},
           {"nodeId":"d","kind":"exercise","visible":true,"latex":"D","numbered":true,"keepWithNext":true,
            "title":"\\input{a} #1 $ ^ ~","showTitle":true}
        ]}
    ]));
    let plan = analyze(&d, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(issues(&plan).is_empty());
    assert_eq!(plan.parts.len(), 5);
    assert!(plan.required.contains_key("needspace"));
    assert_eq!(
        plan.parts[0].prefix,
        "\\clearpage\n\\Needspace{4\\baselineskip}\n\\section{A \\& B\\_2}\n"
    );
    assert_eq!(plan.parts[0].body, "Intro");
    assert!(plan.parts[1].prefix.contains(r"\textbf{1.}"));
    assert!(plan.parts[2].prefix.is_empty());
    assert!(plan.parts[3].prefix.contains(r"\textbf{1. 50\%}"));
    assert!(plan.parts[4].prefix.contains(r"\textbf{2. \textbackslash{}input\{a\} \#1 \$ \textasciicircum{} \textasciitilde{}}\par\nobreak"));
}

#[test]
fn local_edits_cannot_bypass_the_file_size_limit() {
    let d = draft(json!([local("q", &"x".repeat(Analyzer::MAX_FILE + 1))]));
    let plan = analyze(&d, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(plan.blocked);
    assert_eq!(issues(&plan), vec![("limit", "q", 1)]);
}

#[test]
fn answer_rows_are_breakable_and_preserve_explicit_page_breaks() {
    let d = draft(json!([
        {"nodeId":"p","visible":true,"kind":"pageBreak"},
        {"nodeId":"l","visible":true,"kind":"answerSpace"},
        {"nodeId":"g","visible":true,"kind":"answerSpace","answerStyle":"grid","answerRows":60},
        {"nodeId":"b","visible":true,"kind":"answerSpace","answerStyle":"blank","answerRows":1,"newPage":true}
    ]));
    let plan = analyze(&d, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(!plan.blocked);
    assert_eq!(plan.parts[0].body, r"\newpage");
    assert_eq!(plan.parts[1].body.matches(r"\vskip8mm").count(), 5);
    assert_eq!(plan.parts[2].body.matches(r"\leaders").count(), 60);
    assert_eq!(plan.parts[2].body.matches(r"\penalty0").count(), 60);
    assert_eq!(plan.parts[3].prefix, "\\clearpage\n");
    assert!(!plan.parts[3].body.contains(r"\hrule"));
}

#[test]
fn registered_figure_uses_the_library_path_without_reading_binary_as_tex() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("σχήμα 1.png");
    fs::write(&path, [0xff, 0x00]).unwrap();
    let rows = HashMap::from([("q".into(), resource(&path))]);
    let d = draft(
        json!([{"nodeId":"f","kind":"figure","visible":true,"resource":{"id":"q","path":"wrong.jpg"}}]),
    );
    let plan = analyze(&d, &rows, "xelatex", "auto").unwrap();
    assert!(issues(&plan).is_empty());
    assert!(plan.files.is_empty());
    assert_eq!(plan.dependencies[0].path, path.canonicalize().unwrap());
    assert!(plan.required.contains_key("graphicx"));
    fs::remove_file(path).unwrap();
    assert!(analyze(&d, &rows, "xelatex", "auto").unwrap().blocked);
}

#[test]
fn separates_greek_body_preserving_offsets_and_ignores_inactive_commands() {
    let pre = "\\documentclass{article}\r\n% \\begin{document}\r\n\\usepackage{fontspec}\r\n";
    let body = r"Τιμή 20\% \label{ε}
\verb|\input{missing}| \begin{verbatim}\end{document}\ref{bad}\end{verbatim}
\newcommand{\ask}[1]{\textbf{Άσκηση #1}\label{#1}}
% \input{missing}
\\ref{bad}\ref{ε}";
    let source = format!("{pre}\\begin {{document}}{body}\\end{{document}}\\ref{{bad}}");
    let d = draft(json!([local("α", &source)]));
    let plan = analyze(&d, &HashMap::new(), "pdflatex", "auto").unwrap();
    assert_eq!(issues(&plan), vec![]);
    assert_eq!(plan.engine, "xelatex");
    assert_eq!(plan.parts[0].body, body);
    assert_eq!(plan.parts[0].body_line, 4);
    assert_eq!(plan.preamble, pre);
    assert_eq!(plan.labels.len(), 1);
    assert_eq!(plan.references.len(), 1);
    assert!(plan.definitions["\\ask"].ends_with(r"\label{#1}}"));
}

#[test]
fn resolves_forward_references_in_order_and_reports_the_conflicting_occurrence() {
    let first = local(
        "a",
        r"\documentclass{article}
\usepackage[margin=1cm]{geometry}
\newcommand{\x}{1}
\begin{document}\label{old}\ref{later}\end{document}",
    );
    let second = local(
        "b",
        r"\documentclass{book}
\usepackage[margin=2cm]{geometry}
\newcommand{\x}{2}
\begin{document}
\label{later}\label{old}
\eqref{missing}
\end{document}",
    );
    let d = draft(
        json!([first,{"visible":false,"children":[local("hidden",r"\label{missing}")]},
        {"visible":true,"nodeId":"section","kind":"section","title":"Β","children":[second]}]),
    );
    let plan = analyze(&d, &HashMap::new(), "lualatex", "auto").unwrap();
    assert_eq!(
        issues(&plan),
        vec![
            ("class", "b", 1),
            ("packages", "b", 2),
            ("definition", "b", 3),
            ("label", "b", 5),
            ("reference", "b", 6)
        ]
    );
    assert_eq!(plan.parts[1].body, r"\section*{Β}");
    assert_eq!(plan.definitions["\\x"], r"\newcommand{\x}{1}");
}

#[tokio::test]
async fn reads_registered_files_assigned_preamble_images_and_bibliography_in_sqlite() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let db = DatabaseManager::new(root.to_str().unwrap()).await.unwrap();
    sqlx::query("INSERT INTO collections(name,type,path) VALUES('math','files',?)")
        .bind(root.to_str())
        .execute(&db.pool)
        .await
        .unwrap();
    for (id, kind, name, metadata, body) in [
        (
            "q",
            "file",
            "Άσκηση 5.tex",
            json!({"preambleId":"p","buildCommand":"lualatex","requiredPackages":["booktabs.sty"]}),
            r"\input{κεφάλαιο}\cite{algebra,unknown}",
        ),
        (
            "p",
            "preamble",
            "βάση.tex",
            json!({}),
            r"\documentclass{article}
\usepackage{fontspec,biblatex}\addbibresource{refs.bib}\graphicspath{{εικόνες/}}",
        ),
    ] {
        let path = root.join(name);
        fs::write(&path, body).unwrap();
        sqlx::query(
            "INSERT INTO resources(id,path,type,collection,metadata) VALUES(?,?,?,'math',?)",
        )
        .bind(id)
        .bind(path.to_str())
        .bind(kind)
        .bind(metadata)
        .execute(&db.pool)
        .await
        .unwrap();
    }
    fs::create_dir(root.join("εικόνες")).unwrap();
    fs::write(root.join("εικόνες/σχήμα.png"), []).unwrap();
    fs::write(
        root.join("κεφάλαιο.tex"),
        r"\includegraphics[width=3cm]{σχήμα}\label{fig}",
    )
    .unwrap();
    fs::write(root.join("refs.bib"), "@book{algebra,title={Άλγεβρα}}").unwrap();
    let d = draft(json!([linked("a", "q"), local("b", r"\ref{fig}")]));
    let plan = prepare(&db.pool, d, "pdflatex", "auto").await.unwrap();
    assert_eq!(issues(&plan), vec![("citation", "a", 1)]);
    assert_eq!(plan.diagnostics[0].detail, "unknown");
    assert_eq!(plan.engine, "lualatex");
    assert!(plan.preamble_path.unwrap().ends_with("βάση.tex"));
    assert!(plan.packages.contains_key("booktabs"));
    assert_eq!(
        plan.dependencies.iter().map(|d| d.kind).collect::<Vec<_>>(),
        ["preamble", "bibliography", "input", "image"]
    );
    assert!(plan.dependencies[3].path.ends_with("εικόνες/σχήμα.png"));
}

#[test]
fn detects_recursion_and_does_not_follow_dynamic_or_outside_paths() {
    let temp = tempfile::tempdir().unwrap();
    let folder = temp.path().join("math");
    fs::create_dir(&folder).unwrap();
    let path = folder.join("a.tex");
    fs::write(
        &path,
        r"\input b
\includegraphics{none}
\input{\path}
\input{../other}",
    )
    .unwrap();
    fs::write(folder.join("b.tex"), "Ερώτηση\n\\input{a}").unwrap();
    fs::write(temp.path().join("other.tex"), r"\label{private}").unwrap();
    let d = draft(json!([linked("one", "q"), linked("two", "missing")]));
    let plan = analyze(
        &d,
        &HashMap::from([("q".into(), resource(&path))]),
        "xelatex",
        "auto",
    )
    .unwrap();
    assert_eq!(
        issues(&plan),
        vec![
            ("cycle", "one", 2),
            ("missing", "one", 2),
            ("dynamic", "one", 3),
            ("outside", "one", 4),
            ("missing", "two", 1)
        ]
    );
    assert!(plan.diagnostics[0]
        .origin
        .path
        .as_ref()
        .unwrap()
        .ends_with("b.tex"));
    assert!(plan.labels.is_empty());
}

#[test]
fn explicit_settings_win_and_malformed_nodes_do_not_swallow_siblings() {
    let mut d = draft(json!([
        local("a", "Πριν\n\\begin{document}Χ"),
        local(
            "b",
            r"\documentclass{article}
\usepackage{fontspec}
\begin{document}β\end{document}"
        )
    ]));
    d["preamble"] = json!("builtin:book");
    d["engine"] = json!("pdflatex");
    let plan = analyze(&d, &HashMap::new(), "lualatex", "auto").unwrap();
    assert_eq!(plan.engine, "pdflatex");
    assert!(plan.preamble.contains("{book}"));
    assert_eq!(plan.parts.len(), 1);
    assert_eq!(plan.parts[0].body, "β");
    assert!(issues(&plan).contains(&("malformed", "a", 2)));
    assert!(issues(&plan).contains(&("engine", "b", 2)));
    assert!(issues(&plan).contains(&("class", "b", 1)));
}

#[test]
fn follows_main_file_paths_and_reports_duplicate_bibliography_keys_once() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    fs::create_dir(root.join("parts")).unwrap();
    let file = root.join("sheet.tex");
    fs::write(
        &file,
        r"% !TeX program = LuaLaTeX
\include{parts/one}
\bibliography{a,b,a}
\cite{key}",
    )
    .unwrap();
    fs::write(root.join("parts/one.tex"), r"\input{parts/two}").unwrap();
    fs::write(root.join("parts/two.tex"), r"\label{nested}").unwrap();
    fs::write(root.join("a.bib"), "@book{key,title={A}}").unwrap();
    fs::write(
        root.join("b.bib"),
        "@book{other,title={B}}\n@book{key,title={C}}",
    )
    .unwrap();
    let d = draft(json!([linked("a", "q"), local("b", r"\ref{nested}")]));
    let plan = analyze(
        &d,
        &HashMap::from([("q".into(), resource(&file))]),
        "pdflatex",
        "auto",
    )
    .unwrap();
    assert_eq!(plan.engine, "lualatex");
    assert_eq!(issues(&plan), vec![("bibKey", "a", 2)]);
}

#[cfg(unix)]
#[test]
fn rejects_symlink_escape_and_limits_repeated_expansion() {
    let temp = tempfile::tempdir().unwrap();
    let folder = temp.path().join("math");
    fs::create_dir(&folder).unwrap();
    let file = folder.join("sheet.tex");
    fs::write(
        &file,
        format!("\\input{{alias}}\n{}", r"\input{part}".repeat(4096)),
    )
    .unwrap();
    fs::write(folder.join("part.tex"), "text").unwrap();
    let outside = temp.path().join("outside.tex");
    fs::write(&outside, r"\label{private}").unwrap();
    std::os::unix::fs::symlink(outside, folder.join("alias.tex")).unwrap();
    let plan = analyze(
        &draft(json!([linked("a", "q")])),
        &HashMap::from([("q".into(), resource(&file))]),
        "xelatex",
        "auto",
    )
    .unwrap();
    assert!(plan.labels.is_empty());
    assert_eq!(issues(&plan), vec![("outside", "a", 1), ("limit", "a", 2)]);
}

#[test]
fn follows_local_classes_and_packages_and_preserves_definition_comments() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let file = root.join("sheet.tex");
    fs::write(
        &file,
        r"\documentclass{school}
\usepackage{./missing}
\begin{document}\ask\end{document}",
    )
    .unwrap();
    fs::write(root.join("school.cls"), r"\RequirePackage{questions}").unwrap();
    let code = "\\newcommand{\\ask}{% σημείωση\nΚείμενο}";
    fs::write(
        root.join("questions.sty"),
        format!("\\RequirePackage{{amsmath}}\n{code}"),
    )
    .unwrap();
    let plan = analyze(
        &draft(json!([linked("a", "q")])),
        &HashMap::from([("q".into(), resource(&file))]),
        "xelatex",
        "auto",
    )
    .unwrap();
    assert_eq!(issues(&plan), vec![("missing", "a", 2)]);
    assert_eq!(plan.definitions["\\ask"], code);
    assert_eq!(plan.dependencies.len(), 2);
    assert!(plan.packages.contains_key("amsmath"));
}

#[test]
fn repeated_inputs_are_occurrences_and_local_edits_override_disk() {
    let temp = tempfile::tempdir().unwrap();
    let file = temp.path().join("α.tex");
    fs::write(&file, r"\input{part}").unwrap();
    fs::write(temp.path().join("part.tex"), r"\label{x}").unwrap();
    let mut edited = linked("b", "q");
    edited["latex"] = json!(r"\ref{x}");
    let mut first = linked("a", "q");
    first["resource"]["snapshotId"] = json!(hash_content("old"));
    let d = draft(json!([first, edited, linked("c", "q")]));
    let plan = analyze(
        &d,
        &HashMap::from([("q".into(), resource(&file))]),
        "xelatex",
        "builtin:article",
    )
    .unwrap();
    assert_eq!(issues(&plan), vec![("changed", "a", 1), ("label", "c", 1)]);
    assert_eq!(plan.parts[1].body, r"\ref{x}");
    assert!(plan.parts[1].preamble.contains("{article}"));
}
