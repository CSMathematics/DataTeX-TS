use super::*;
use crate::creator::answers::{AnswerMaterial, MethodFile};
use crate::database::manager::DatabaseManager;

#[tokio::test]
async fn exercise_check_reads_registered_source_and_reports_missing_dependencies() {
    let (pool, _dir, path) = hints::tests::database().await;
    let check = || check_resource(&pool, "q", "xelatex", "builtin:article");
    let ok = check().await.unwrap();
    assert!(!ok.blocked);
    assert_eq!(ok.parts[0].body, "Q\nA");
    std::fs::write(&path, r"\input{absent}").unwrap();
    let issue = check().await.unwrap();
    assert!(issue.blocked);
    assert_eq!(issue.diagnostics[0].origin.node_id, "q");
    assert_eq!(std::fs::read_to_string(path).unwrap(), r"\input{absent}");
}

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
fn hints_require_review_and_never_emit_without_an_explicit_policy() {
    let text = "Λύσε την εξίσωση";
    let mut node = local("q", text);
    node["kind"] = json!("exercise");
    node["title"] = json!("Άσκηση");
    node["numbered"] = json!(true);
    node["hints"] = json!({"fingerprint":hash_content(text), "groups":[
        {"origin":"manual", "levels":["Σκέψου το θεώρημα", "Χρησιμοποίησε τον τύπο"]}
    ]});
    let plain = analyze(
        &draft(json!([node.clone()])),
        &HashMap::new(),
        "xelatex",
        "auto",
    )
    .unwrap();
    assert!(!plain.blocked && plain.diagnostics.is_empty());
    assert_eq!(plain.parts[0].body, text);

    let stale = json!({"fingerprint":"0".repeat(64), "groups":node["hints"]["groups"].clone()});
    node["hints"] = stale;
    let ignored = analyze(
        &draft(json!([node.clone()])),
        &HashMap::new(),
        "xelatex",
        "auto",
    )
    .unwrap();
    assert!(!ignored.blocked && ignored.diagnostics.is_empty());

    let exam = json!({"engine":"xelatex","preamble":"auto","revision":7,"type":"exam","template":"exam","root":[node]});
    assert!(hints::output(&exam).unwrap().is_none());
    assert!(analyze(&exam, &HashMap::new(), "xelatex", "auto")
        .unwrap()
        .diagnostics
        .is_empty());
    let invalid = json!({"engine":"xelatex","preamble":"auto","revision":7,"type":"exam","template":"exam",
        "hintOutput":{"mode":"guided","layout":"exam","language":"el"},"root":[]});
    assert!(hints::output(&invalid).is_err());
}

#[test]
fn guided_and_booklet_hints_obey_policy_targets_and_deduction_rules() {
    let text = "Prompt\nA\nB\nC";
    let parts = json!({"fingerprint":hash_content(text), "parts":[
        {"partId":"a","start":7,"end":9,"included":true,"requires":[]},
        {"partId":"b","start":9,"end":11,"included":false,"requires":[]},
        {"partId":"c","start":11,"end":12,"included":true,"requires":[]}
    ]});
    let node = json!({"nodeId":"q","kind":"exercise","title":"Δίωνυμ","numbered":true,"visible":true,
    "latex":text, "questions":parts,
    "hints":{"fingerprint":hash_content(text),"groups":[
        {"origin":"manual","levels":["Ρίζα","Θεώρημα","Ας ξεκινήσουμε"]},
        {"partId":"c","origin":"library","levels":["Στο τρίτο","Εργαλείο"]}
    ]}});
    let guided = json!({"engine":"xelatex","preamble":"auto","revision":7,"type":"worksheet","template":"worksheet",
        "hintOutput":{"mode":"guided","layout":"worksheet","language":"el","deduction":250},"root":[node.clone()]});
    let plan = analyze(&guided, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(!plan.blocked, "{:?}", issues(&plan));
    assert!(plan.diagnostics.is_empty());
    assert!(plan.parts[0].prefix.contains("αφαιρούνται 2,50 μονάδες"));
    assert!(plan.parts[0].body.contains("Ρίζα"));
    assert!(plan.parts[0].body.contains("Στο τρίτο"));
    assert!(plan.parts[0].body.contains("Ερώτημα 2"));
    assert!(plan.parts[0].body.contains("Εργαλείο"));
    assert_eq!(plan.parts[0].body.matches("Στο τρίτο").count(), 1);

    let booklet = json!({"engine":"xelatex","preamble":"auto","revision":7,"type":"worksheet","template":"worksheet",
    "hintOutput":{"mode":"booklet","layout":"worksheet","language":"en"},"root":[
        node,
        {"nodeId":"plain","kind":"exercise","visible":true,"latex":"PRIVATE PROMPT"}
    ]});
    let plan = analyze(&booklet, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(!plan.blocked, "{:?}", issues(&plan));
    assert!(plan.diagnostics.is_empty());
    assert_eq!(plan.parts.len(), 1);
    assert!(plan.parts[0].prefix.contains("Hint booklet"));
    assert!(plan.parts[0].prefix.contains("1. Δίωνυμ"));
    assert!(!plan.parts[0].prefix.contains("deduct"));
    assert!(plan.parts[0].body.contains("Question 2"));
    assert!(!plan.parts[0].body.contains("PRIVATE PROMPT"));
    assert!(!plan.parts[0].body.contains("Prompt"));
    assert!(
        plan.parts[0].body.contains("First step") || plan.parts[0].body.contains("Ας ξεκινήσουμε")
    );

    let no_hints = json!({"engine":"xelatex","preamble":"auto","revision":7,"type":"worksheet","template":"worksheet",
    "hintOutput":{"mode":"booklet","layout":"worksheet","language":"en"},"root":[
        {"nodeId":"plain","kind":"exercise","visible":true,"latex":"No hints"}
    ]});
    let empty = analyze(&no_hints, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(empty.blocked);
    assert_eq!(empty.diagnostics[0].code, "noHints");

    let mut stale = guided.clone();
    stale["root"][0]["hints"]["fingerprint"] = json!("f".repeat(64));
    let blocked = analyze(&stale, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(blocked.blocked);
    assert_eq!(issues(&blocked), [("hints", "q", 1)]);
    stale["root"][0]["hints"]["fingerprint"] = json!(hash_content(text));
    stale["root"][0]["hints"]["review"] = json!(true);
    assert!(
        analyze(&stale, &HashMap::new(), "xelatex", "auto")
            .unwrap()
            .blocked
    );
}

#[test]
fn hint_validation_checks_targets_levels_and_kinds() {
    let node = json!({"nodeId":"q","kind":"exercise","title":"A","numbered":true,"visible":true,
    "latex":"AB", "questions":{"fingerprint":hash_content("AB"),"parts":[
        {"partId":"a","start":0,"end":1,"included":true,"requires":[]},
        {"partId":"b","start":1,"end":2,"included":true,"requires":[]}
    ]},
    "hints":{"fingerprint":hash_content("AB"),"groups":[
        {"origin":"manual","levels":["Ιδέα"]},
        {"partId":"a","origin":"library","levels":["Α","Β","Γ"]}
    ]}});
    assert!(hints::validate(&node).is_ok());
    for mutate in [
        json!({"kind":"theorem"}),
        json!({"hints":{"fingerprint":hash_content("AB"),"groups":[{"partId":"missing","origin":"manual","levels":["A"]}]}}),
        json!({"hints":{"fingerprint":hash_content("AB"),"groups":[{"origin":"manual","levels":["A"]},{"origin":"manual","levels":["B"]}]}}),
        json!({"hints":{"fingerprint":hash_content("AB"),"groups":[{"origin":"manual","levels":["A",""]}]}}),
        json!({"hints":{"fingerprint":hash_content("AB"),"groups":[{"origin":"ai","levels":["A"]}]}}),
        json!({"hints":{"fingerprint":hash_content("AB"),"groups":[]}}),
    ] {
        let mut bad = node.clone();
        for (key, value) in mutate.as_object().unwrap() {
            bad[key] = value.clone();
        }
        assert!(hints::validate(&bad).is_err(), "accepted {mutate}");
    }
}

#[test]
fn private_answers_never_enter_public_composition() {
    let mut node = local("question", "Public");
    node["kind"] = json!("exercise");
    node["answers"] = json!({"review":true,"methods":[
        {"kind":"short","text":"Private\\input{not-found}"},
        {"kind":"proof","id":"Private","solutionMethod":"Private"}
    ]});
    let plan = analyze(&draft(json!([node])), &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(!plan.blocked);
    assert_eq!(plan.parts[0].body, "Public");
    assert!(plan.dependencies.is_empty());
    assert!(!serde_json::to_string(&plan).unwrap().contains("Private"));
}

#[test]
fn question_parts_follow_body_offsets_and_guard_dependencies() {
    let text = "\\documentclass{article}\r\n\\begin{document}Λ😀\r\nΑ\nΒ\nΓ\nΩ\\end{document}";
    let source = questions::source(Some(text.into()), None).unwrap();
    assert_eq!(source["body"], "Λ😀\nΑ\nΒ\nΓ\nΩ");
    let mut q = json!({"fingerprint":source["fingerprint"], "parts":[
        {"partId":"a","start":4,"end":6,"included":true,"requires":[]},
        {"partId":"b","start":6,"end":8,"included":true,"requires":["a"]},
        {"partId":"c","start":8,"end":10,"included":true,"requires":[]}
    ]});
    let valid = |q: &Value| questions::validate(q, &mut HashSet::new()).is_ok();
    assert!(valid(&q));
    let body = "Λ😀\r\nΑ\nΒ\nΓ\nΩ";
    assert_eq!(questions::arrange(body, &q, &HashMap::new()).unwrap(), body);
    q["parts"][0]["included"] = json!(false);
    assert!(!valid(&q));
    q["parts"][0]["included"] = json!(true);
    q["parts"].as_array_mut().unwrap().swap(0, 1);
    assert!(!valid(&q));
    q["parts"].as_array_mut().unwrap().swap(0, 2);
    assert!(valid(&q));
    assert_eq!(
        questions::arrange(body, &q, &HashMap::new()).unwrap(),
        "Λ😀\nΓ\nΑ\nΒ\nΩ"
    );
    for (key, bad) in [
        ("partId", json!("a")),
        ("start", json!(7)),
        ("start", json!(9)),
        ("end", json!(8)),
        ("requires", json!(["missing"])),
    ] {
        let mut copy = q.clone();
        copy["parts"][0][key] = bad;
        assert!(!valid(&copy));
    }
    q["parts"][1]["start"] = json!(2);
    assert!(questions::arrange(body, &q, &HashMap::new()).is_none());
}

#[test]
fn question_parts_filter_before_analysis_and_block_stale_mappings() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("θέμα.tex");
    let text = "Κ\nΑ\n\\input{missing}\nΩ";
    fs::write(&path, text).unwrap();
    let source = questions::source(None, Some(path.display().to_string())).unwrap();
    let mut node = linked("n", "q");
    node["kind"] = json!("exercise");
    node["questions"] = json!({"fingerprint":source["fingerprint"],"parts":[
        {"partId":"a","start":2,"end":4,"included":true,"requires":[]},
        {"partId":"b","start":4,"end":20,"included":false,"requires":[]}
    ]});
    let library = HashMap::from([("q".into(), resource(&path))]);
    let compose = |n: &Value| {
        analyze(
            &draft(json!([n, local("ok", "OK")])),
            &library,
            "xelatex",
            "auto",
        )
        .unwrap()
    };
    let plan = compose(&node);
    assert!(!plan.blocked, "{:?}", issues(&plan));
    assert_eq!(plan.parts[0].body, "Κ\nΑ\nΩ");
    assert!(plan.dependencies.is_empty());
    fs::write(&path, text.replace('Α', "Β")).unwrap();
    let stale = compose(&node);
    assert!(stale.blocked);
    assert_eq!(issues(&stale), [("questions", "n", 1)]);
    assert_eq!(stale.parts.len(), 1);
    node["latex"] = json!(text);
    assert_eq!(compose(&node).parts[0].body, "Κ\nΑ\nΩ");
    node["latex"] = json!("changed");
    assert!(compose(&node).blocked);
    node["visible"] = json!(false);
    assert!(!compose(&node).blocked);
    assert_eq!(fs::read_to_string(path).unwrap(), text.replace('Α', "Β"));
}

#[test]
fn exam_labels_follow_print_order_across_shared_prompts_and_part_reordering() {
    let text = "Intro\nFirst\nSecond\nHidden\n";
    let mut d = draft(json!([
        {"nodeId":"s","kind":"section","title":"Όρια","numbered":true,"visible":true,"latex":"Shared","children":[
          {"nodeId":"hidden","kind":"exercise","visible":false,"numbered":true},
          {"nodeId":"prompt","kind":"prompt","visible":true,"latex":"Common","children":[
            {"nodeId":"q","kind":"exercise","numbered":true,"visible":true,"latex":text,"questions":{
              "numberParts":true,"fingerprint":hash_content(text),"parts":[
                {"partId":"second","start":12,"end":19,"included":true,"requires":[]},
                {"partId":"first","start":6,"end":12,"included":true,"requires":[],"examLabel":"B & 1"},
                {"partId":"last","start":19,"end":26,"included":false,"requires":[]}
              ]}}
          ]},
          {"nodeId":"manual","kind":"exercise","numbered":true,"visible":true,"examLabel":"50% \\input{bad}","latex":"Manual"},
          {"nodeId":"next","kind":"exercise","numbered":true,"visible":true,"latex":"Next"}
        ]},
        {"nodeId":"b","kind":"exercise","numbered":true,"visible":true,"latex":"Other"}
    ]));
    d["type"] = json!("exam");
    let plan = analyze(&d, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(!plan.blocked);
    let parts = &plan.parts;
    assert_eq!(parts.len(), 6);
    assert!(parts[0].prefix.contains(r"\section*{Α Όρια}"));
    assert_eq!(parts[1].body, "Common");
    assert!(parts[2].prefix.contains(r"\textbf{Α1}"));
    assert!(parts[2].body.contains(r"\textbf{α)}\enspace Second"));
    assert!(parts[2].body.contains(r"\textbf{B \& 1}\enspace First"));
    assert!(!parts[2].body.contains("Hidden"));
    assert!(parts[3]
        .prefix
        .contains(r"50\% \textbackslash{}input\{bad\}"));
    assert!(parts[4].prefix.contains(r"\textbf{Α3}"));
    assert!(parts[5].prefix.contains(r"\textbf{Β}"));
    d["type"] = json!("worksheet");
    let plain = analyze(&d, &HashMap::new(), "xelatex", "auto").unwrap();
    assert_eq!(plain.parts[2].body, "Intro\nSecond\nFirst\n");
    assert!(plain.parts[2].prefix.contains(r"\textbf{1.}"));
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
    assert_eq!(plan.first_error, Some(1));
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

pub(super) fn issues_for_test(plan: &Composition) -> Vec<(&str, &str, usize)> {
    plan.diagnostics
        .iter()
        .map(|d| (d.code, d.origin.node_id.as_str(), d.origin.line))
        .collect()
}

fn answer_exam() -> Value {
    json!({
        "schemaVersion":1,"revision":4,"engine":"xelatex","preamble":"builtin:article",
        "type":"exam","template":"exam","title":"Δοκιμαστικό",
        "assessment":{"totalPoints":20,"step":0.25,"profile":{
            "kind":"hourly","language":"el","topic":"Έλεγχος","questionCount":2,"minutes":45
        }},
        "root":[
            {"nodeId":"topic","kind":"section","title":"Θέμα Α","numbered":true,"visible":true,"children":[
                {"nodeId":"first","kind":"exercise","title":"Πρώτη","numbered":true,"visible":true,
                 "pointHundredths":875,"latex":"Question A",
                 "answers":{"sourceHash":hash_content("Question A"),"methods":[
                    {"id":"m1","kind":"short","partId":null,"solutionMethod":"","solutionGrade":"",
                     "solutionExtent":"","estimatedMinutes":0,"requiredConcepts":[],"text":"42"},
                    {"id":"proof","kind":"proof","ownerId":"first","hash":"a".repeat(64),
                     "solutionMethod":"Επαγωγή","solutionGrade":"","solutionExtent":"","requiredConcepts":[]}
                 ]}},
                {"nodeId":"second","kind":"exercise","title":"Δεύτερη","numbered":true,"visible":true,
                 "pointHundredths":1125,"latex":"Question B",
                 "answers":{"sourceHash":hash_content("Question B"),"methods":[
                    {"id":"m2","kind":"short","solutionMethod":"","solutionGrade":"",
                     "solutionExtent":"","estimatedMinutes":0,"requiredConcepts":[],"text":"B answer"}
                 ]}}
            ]}
        ]
    })
}

#[test]
fn editions_separate_public_questions_solutions_keys_and_blank_sheets() {
    let temp = tempfile::tempdir().unwrap();
    let solution = temp.path().join("solution.tex");
    fs::write(
        &solution,
        "\\documentclass{article}\n\\begin{document}\nSECRET SOLUTION\n\\end{document}",
    )
    .unwrap();
    let draft = answer_exam();
    let library = HashMap::new();
    let student = analyze(&draft, &library, "xelatex", "builtin:article").unwrap();
    assert!(!student.blocked && student.diagnostics.is_empty());
    assert_eq!(student.edition, Edition::Student);
    assert!(!student
        .parts
        .iter()
        .any(|p| p.body.contains("SECRET") || p.body.contains("B answer")));

    let proof = MethodFile {
        path: solution.clone(),
        content: fs::read_to_string(&solution).unwrap(),
    };
    let material = AnswerMaterial {
        files: HashMap::from([("proof".into(), proof)]),
        stale: HashSet::new(),
    };
    let teacher = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::Teacher,
        Some(material),
    )
    .unwrap();
    assert!(!teacher.blocked, "{:?}", issues_for_test(&teacher));
    assert_ne!(teacher.fingerprint, student.fingerprint);
    let text = teacher
        .parts
        .iter()
        .map(|p| format!("{}{}", p.prefix, p.body))
        .collect::<Vec<_>>()
        .join("\n");
    for expected in ["Question A", "SECRET SOLUTION", "42", "B answer", "Επαγωγή"] {
        assert!(text.contains(expected), "{expected}: {text}");
    }
    assert!(teacher.parts.iter().any(|p| p.path.as_ref() == Some(&solution)));

    let key = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::Answers,
        None,
    )
    .unwrap();
    assert!(!key.blocked, "{:?}", issues_for_test(&key));
    let key_text = key.parts.iter().map(|p| p.body.as_str()).collect::<String>();
    assert!(key_text.contains("42") && key_text.contains("B answer"));
    assert!(!key_text.contains("Question A") && !key_text.contains("SECRET"));

    let sheet = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::AnswerSheet,
        None,
    )
    .unwrap();
    assert!(!sheet.blocked, "{:?}", issues_for_test(&sheet));
    let sheet_text = sheet.parts.iter().map(|p| p.body.as_str()).collect::<String>();
    assert!(sheet_text.contains("\\vskip8mm") || sheet_text.contains("\\vbox"));
    assert!(!sheet_text.contains("Question A") && !sheet_text.contains("SECRET"));

    let grades = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::ScoreSheet,
        None,
    )
    .unwrap();
    assert!(!grades.blocked, "{:?}", issues_for_test(&grades));
    assert_eq!(grades.parts.len(), 1);
    let table = &grades.parts[0].body;
    assert!(table.contains("\\begin{longtable}") && table.contains("Άσκηση") == false);
    assert!(table.contains("Πρώτη") && table.contains("Δεύτερη"));
    assert!(table.contains("8,75") && table.contains("11,25") && table.contains("20"));
    assert!(!table.contains("SECRET") && !table.contains("42"));
    let guide = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::Guide,
        None,
    )
    .unwrap();
    assert!(guide.blocked);
    assert!(guide
        .diagnostics
        .iter()
        .any(|d| d.code == "rubric" && d.detail == "missing"));
}

#[test]
fn teacher_edition_blocks_stale_or_missing_answers_without_blocking_students() {
    let draft = answer_exam();
    let library = HashMap::new();
    let mut stale = HashSet::new();
    stale.insert("first".to_owned());
    let blocked = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::Teacher,
        Some(AnswerMaterial {
            files: HashMap::new(),
            stale,
        }),
    )
    .unwrap();
    assert!(blocked.blocked);
    assert!(blocked
        .diagnostics
        .iter()
        .any(|d| d.code == "answers" && d.detail == "stale" && d.origin.node_id == "first"));
    assert!(!blocked
        .parts
        .iter()
        .any(|p| p.prefix.contains("πρώτη") || p.body.contains("SECRET")));
    let student = analyze(&draft, &library, "xelatex", "builtin:article").unwrap();
    assert!(!student.blocked && !student.diagnostics.iter().any(|d| d.code == "answers"));

    let mut empty = answer_exam();
    empty["root"][0]["children"][0]
        .as_object_mut()
        .unwrap()
        .remove("answers");
    empty["root"][0]["children"][1]
        .as_object_mut()
        .unwrap()
        .remove("answers");
    let missing = analyze_with_edition(
        &empty,
        &library,
        "xelatex",
        "builtin:article",
        Edition::Teacher,
        Some(AnswerMaterial::default()),
    )
    .unwrap();
    assert!(missing.blocked);
    assert!(missing
        .diagnostics
        .iter()
        .any(|d| d.code == "answers" && d.detail == "missing"));
    let key = analyze_with_edition(
        &empty,
        &library,
        "xelatex",
        "builtin:article",
        Edition::Answers,
        None,
    )
    .unwrap();
    assert!(key.blocked);
    assert!(key
        .diagnostics
        .iter()
        .any(|d| d.code == "answers" && d.detail == "missing"));
    assert!(!analyze(&empty, &library, "xelatex", "builtin:article")
        .unwrap()
        .blocked);
}

#[test]
fn answer_key_and_teacher_preserve_subquestion_order_and_labels() {
    let body = "Fragment\n\\begin{enumerate}\n\\item ONE\n\\item TWO\n\\end{enumerate}";
    let one = body.find("\\item ONE").unwrap();
    let two = body.find("\\item TWO").unwrap();
    let end = body.find("\\end{enumerate}").unwrap();
    let draft = json!({
        "schemaVersion":1,"revision":0,"engine":"xelatex","preamble":"builtin:article",
        "type":"exam","template":"exam","title":"Parts",
        "assessment":{"totalPoints":10,"step":0.25,"profile":{
            "kind":"hourly","language":"el","topic":"Parts","questionCount":2,"minutes":45
        }},
        "root":[{"nodeId":"topic","kind":"section","title":"Topic","numbered":true,"visible":true,
            "children":[{"nodeId":"q","kind":"exercise","title":"Split","numbered":true,"visible":true,
            "pointHundredths":1000,"latex":body,
            "questions":{"fingerprint":hash_content(body),"numberParts":true,"parts":[
                {"partId":"p1","start":one,"end":two,"included":true,"requires":["p2"],
                 "pointHundredths":400,"questionType":"short"},
                {"partId":"p2","start":two,"end":end,"included":true,"requires":[],
                 "pointHundredths":600,"questionType":"extended"}
            ]},
            "answers":{"sourceHash":hash_content(body),"methods":[
                {"id":"a2","kind":"short","partId":"p2","solutionMethod":"","solutionGrade":"",
                 "solutionExtent":"","requiredConcepts":[],"text":"Second answer"},
                {"id":"a1","kind":"short","partId":"p1","solutionMethod":"","solutionGrade":"",
                 "solutionExtent":"","requiredConcepts":[],"text":"First answer"}
            ]}}]}
        ]
    });
    let library = HashMap::new();
    let key = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::Answers,
        None,
    )
    .unwrap();
    assert!(!key.blocked, "{:?}", issues_for_test(&key));
    let text = key
        .parts
        .iter()
        .map(|p| p.body.as_str())
        .collect::<String>();
    assert!(text.find("First answer").unwrap() < text.find("Second answer").unwrap());
    assert!(text.contains("α)") && text.contains("β)"));
    let sheet = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::AnswerSheet,
        None,
    )
    .unwrap();
    assert!(!sheet.blocked, "{:?}", issues_for_test(&sheet));
    let sheet_text = sheet.parts.iter().map(|p| p.body.as_str()).collect::<String>();
    assert!(sheet_text.contains("α)") && sheet_text.contains("β)"));
    assert!(!sheet_text.contains("First answer"));
    let grades = analyze_with_edition(
        &draft,
        &library,
        "xelatex",
        "builtin:article",
        Edition::ScoreSheet,
        None,
    )
    .unwrap();
    assert!(grades.parts[0].body.contains("α)") && grades.parts[0].body.contains("β)"));
    assert!(!grades.parts[0].body.contains("First answer"));
}
