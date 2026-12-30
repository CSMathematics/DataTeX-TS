use super::*;
use crate::database::manager::DatabaseManager;

#[tokio::test]
async fn basket_resolves_only_registered_tex_and_includes_typed_and_json_packages() {
    let temp = tempfile::tempdir().unwrap();
    let db = DatabaseManager::new(temp.path().to_str().unwrap())
        .await
        .unwrap();
    sqlx::raw_sql(
        r#"INSERT INTO collections(name,type) VALUES('math','files');
           INSERT INTO resources(id,path,type,collection,metadata) VALUES
            ('q','θέμα.tex','file','math','{"requiredPackages":["booktabs.sty"]}'),
            ('ref','refs.bib','bibliography','math','{}');
           INSERT INTO resource_files(resource_id) VALUES('q');
           INSERT OR IGNORE INTO texlive_packages(id) VALUES('amsmath');
           INSERT INTO resource_file_packages(resource_id,package_id) VALUES('q','amsmath');"#,
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let ids = HashSet::from(["q".into(), "ref".into(), "missing".into()]);
    let rows = basket_sources(&db.pool, &ids).await.unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows["q"].path, "θέμα.tex");
    assert_eq!(rows["q"].packages, ["amsmath", "booktabs"]);
}

pub(super) fn sheet(root: &Path) -> Composition {
    let main = root.join("Άσκηση 1.tex");
    fs::create_dir_all(root.join("διάγραμμα")).unwrap();
    fs::write(
        &main,
        r"\input{preamble}
\begin{document}
\ask{Λύσε}\input{inner}
\bibliography{refs}
\end{document}",
    )
    .unwrap();
    fs::write(
        root.join("preamble.tex"),
        r"\documentclass{article}
\usepackage{graphicx,fontspec}
\newcommand{\ask}[1]{\textbf{#1}}",
    )
    .unwrap();
    fs::write(
        root.join("inner.tex"),
        r"\includegraphics[width=2cm]{διάγραμμα/a b.png}",
    )
    .unwrap();
    fs::write(root.join("διάγραμμα/a b.png"), b"image").unwrap();
    fs::write(root.join("refs.bib"), "@book{key,title={Text}}").unwrap();
    let row = Resource {
        id: "q".into(),
        kind: "file".into(),
        path: main.display().to_string(),
        folder: None,
        preamble: None,
        engine: None,
        packages: json!([]),
        metadata: None,
    };
    let draft = json!({"engine":"auto","preamble":"auto","revision":0,"root":[
        {"nodeId":"a","visible":true,"resource":{"id":"q"}},
        {"nodeId":"b","visible":true,"latex":"Τέλος"}
    ]});
    let plan = analyze(
        &draft,
        &HashMap::from([("q".into(), row)]),
        "xelatex",
        "auto",
    )
    .unwrap();
    assert!(plan.diagnostics.is_empty());
    plan
}

fn files(plan: &Composition, destination: Destination) -> Files {
    let Product::Files(files) = render(plan, destination).unwrap() else {
        panic!()
    };
    files
}

pub(super) fn configured(layout: &str) -> Value {
    json!({
        "revision":1, "engine":"auto", "preamble":"auto", "type":layout, "template":layout,
        "title":"Α & Β_1", "settings":{
            "subject":"Άλγεβρα", "grade":"Γ", "group":"Γ2", "author":"Ελένη", "date":"17/03",
            "header":"Σχολείο", "footer":"Επιτυχία", "pageNumbers":true,
            "studentFields":"Όνομα\nΤμήμα", "instructions":"50% \\input{bad}\nΓράψτε καθαρά",
            "logoId":"", "paper":"A5", "margins":{"top":18,"bottom":19,"left":20,"right":21},
            "font":"DejaVu Serif", "fontSize":12
        },
        "root":[{"nodeId":"a","kind":"latex","visible":true,"latex":"Only selected body"}]
    })
}

pub(super) fn choice_exam() -> Value {
    let mut draft = configured("exam");
    draft["assessment"] = json!({"totalPoints":20,"step":0.25,"profile":{
        "kind":"hourly","language":"el","topic":"T07","minutes":45,"questionCount":6
    }});
    draft["gradingRules"] = json!({
        "groups":[{"take":3, "ids":["a","b","c","d","e"]}], "bonus":["extra"],
        "minutes":{"required":10,"a":12,"b":4,"c":8,"d":6,"e":10},
        "wrong":25,"help":50,"floor":0,"cap":2100
    });
    draft["root"] = Value::Array(
        ["required", "a", "b", "c", "d", "e", "extra"]
            .iter()
            .map(|id| {
                json!({
                    "nodeId":id, "kind":"exercise","visible":true,"numbered":true,"children":[],
                    "latex":"Solve.", "pointHundredths":if *id=="extra" {225} else {500}
                })
            })
            .collect(),
    );
    draft["root"][0]["pointsLocked"] = json!(true);
    draft["root"][1]["hints"] = json!({"fingerprint":hash_content("Solve."),
        "groups":[{"origin":"manual","levels":["PRIVATE"]}]});
    draft
}

#[test]
fn t07_choices_rechecked_at_composition_even_after_structure_or_scale_changes() {
    let draft = choice_exam();
    let compose = |d: &Value| analyze(d, &HashMap::new(), "xelatex", "builtin:article").unwrap();
    let plan = compose(&draft);
    assert!(!plan.blocked);
    let front = &plan.page.unwrap().front;
    for text in [
        "Απάντησε σε 3 από 5: Β, Γ, Δ, Ε, Ζ",
        "Βασική βαθμολογία: 20",
        "bonus: Η (+2,25)",
        "αφαίρεση 0,25",
        "αφαίρεση 0,5",
        "βαθμός: 0",
        "με bonus: 21",
    ] {
        assert!(front.contains(text), "{front}");
    }
    for (path, value, reason) in [
        ("/root/2/pointHundredths", json!(525), "unequal"),
        ("/root/1/visible", json!(false), "stale"),
        ("/root/1/numbered", json!(false), "labels"),
        ("/root/1/examLabel", json!("Γ"), "labels"),
        ("/root/6/pointHundredths", json!(0), "bonus"),
        ("/gradingRules/help", json!(20), "scores"),
        ("/gradingRules/cap", json!(2250), "cap"),
        ("/gradingRules/minutes", json!({}), "time"),
        ("/assessment/profile/minutes", json!(39), "duration"),
        ("/assessment/totalPoints", json!(25), "target"),
    ] {
        let mut edited = draft.clone();
        if path.ends_with("examLabel") {
            edited["root"][1]["examLabel"] = Value::Null;
        }
        *edited.pointer_mut(path).unwrap() = value;
        let invalid = compose(&edited);
        assert!(invalid.blocked, "{path}");
        assert!(
            invalid
                .diagnostics
                .iter()
                .any(|d| d.code == "gradingRules" && d.detail == reason),
            "{path}"
        );
    }
    let mut dormant = draft.clone();
    dormant["type"] = json!("worksheet");
    dormant["template"] = json!("worksheet");
    let plain = compose(&dormant);
    assert!(!plain.blocked && !plain.page.unwrap().front.contains("bonus"));
    let mut english = draft;
    english["assessment"]["profile"]["language"] = json!("en");
    english["root"][1]["examLabel"] = json!("B_1%");
    english.as_object_mut().unwrap().remove("settings");
    let no_page = compose(&english);
    assert!(!no_page.blocked);
    assert!(no_page.parts[0].prefix.contains(r"Answer 3 of 5: B\_1\%"));
    assert!(no_page.parts[0]
        .prefix
        .contains("Help used: deduct 0.5 once"));
}

#[test]
fn assessment_front_matter_is_public_only_in_the_active_layout() {
    let mut draft = configured("exam");
    draft["assessment"] = json!({"totalPoints":100,"step":0.25,"profile":{
        "kind":"assignment","topic":"Α & Β","language":"el","questionCount":4,"minutes":180,
        "assignment":{"deadline":"2027-01-15","deliverables":"PDF\n50% \\input{private}",
            "instructions":"Μόνο κείμενο","weights":[{"label":"PRIVATE","basisPoints":4000}]}
    }});
    let front = |d: &Value| {
        analyze(d, &HashMap::new(), "xelatex", "auto")
            .unwrap()
            .page
            .unwrap()
            .front
    };
    let text = front(&draft);
    for public in [
        "Θέμα: Α \\& Β",
        "Διάρκεια: 180",
        "2027-01-15",
        "Παραδοτέα: PDF",
        r"50\% \textbackslash{}input\{private\}",
        "Μόνο κείμενο",
        "Έκδοση: Θέματα μαθητή · Ομάδα: Γ2",
    ] {
        assert!(text.contains(public), "{text}");
    }
    assert!(!text.contains("PRIVATE"));
    let sheet = analyze_with_edition(
        &draft,
        &HashMap::new(),
        "xelatex",
        "auto",
        Edition::AnswerSheet,
        None,
    )
    .unwrap();
    let sheet_front = sheet.page.unwrap().front;
    assert!(sheet_front.contains("Έκδοση: Φύλλο απαντήσεων · Ομάδα: Γ2"));
    draft["assessment"]["profile"]["kind"] = json!("panhellenic");
    draft["assessment"]["profile"]["language"] = json!("en");
    let text = front(&draft);
    assert!(text.contains("Duration: 180 min"));
    assert!(!text.contains("2027-01-15") && !text.contains("Μόνο κείμενο"));
    for layout in ["worksheet", "notes"] {
        draft["type"] = json!(layout);
        draft["template"] = json!(layout);
        let mut plain = draft.clone();
        plain.as_object_mut().unwrap().remove("assessment");
        assert_eq!(front(&draft), front(&plain));
    }
}

#[test]
fn templates_insert_only_the_selected_content_and_escape_all_front_matter() {
    let temp = tempfile::tempdir().unwrap();
    for (layout, accent) in [
        ("worksheet", "0F766E"),
        ("notes", "3730A3"),
        ("exam", "1F4E79"),
    ] {
        let plan = analyze(&configured(layout), &HashMap::new(), "pdflatex", "auto").unwrap();
        assert_eq!(plan.engine, "xelatex");
        let out = files(
            &plan,
            Destination::Single {
                path: temp.path().join("sheet.tex"),
                collection: "math".into(),
            },
        );
        assert_eq!(out.parts, ["Only selected body"]);
        let doc = out.document;
        assert!(doc.contains(accent));
        assert!(doc.contains(r"\geometry{a5paper"));
        assert!(doc.contains("left=20mm,right=21mm"));
        assert!(doc.contains(r"\setmainfont{DejaVu Serif}"));
        assert!(doc.contains(r"Α \& Β\_1"));
        assert!(doc.contains(r"50\% \textbackslash{}input\{bad\}"));
        assert_eq!(doc.matches(r"\dotfill").count(), 2);
        assert_eq!(doc.matches("Only selected body").count(), 1);
        assert!(
            !doc.contains("<<")
                && !doc.contains(r"\begin{enumerate}")
                && !doc.contains(r"\chapter{")
        );
    }
}

#[test]
fn greek_body_with_english_front_matter_gets_a_compatible_default_font() {
    let temp = tempfile::tempdir().unwrap();
    let mut draft = configured("notes");
    draft["title"] = json!("Notes");
    for key in [
        "subject",
        "grade",
        "group",
        "author",
        "header",
        "footer",
        "instructions",
        "studentFields",
        "font",
    ] {
        draft["settings"][key] = json!("");
    }
    draft["root"][0]["latex"] = json!("Θεώρημα");
    for (engine, expected) in [
        ("pdflatex", r"\usepackage{alphabeta}"),
        ("xelatex", r"\IfFontExistsTF{DejaVu Serif}"),
    ] {
        let plan = analyze(&draft, &HashMap::new(), engine, "auto").unwrap();
        let doc = files(
            &plan,
            Destination::Single {
                path: temp.path().join("notes.tex"),
                collection: "math".into(),
            },
        )
        .document;
        assert!(doc.contains(expected));
        assert!(!doc.contains("babel-greek.ldf"));
    }
}

#[test]
fn editor_receives_front_matter_without_changing_the_target_page_style() {
    let temp = tempfile::tempdir().unwrap();
    let plan = analyze(&configured("notes"), &HashMap::new(), "xelatex", "auto").unwrap();
    let source = r"\documentclass{article}\begin{document}X\end{document}";
    let start = source.find('X').unwrap();
    let Product::Editor { body, setup } = render(
        &plan,
        Destination::Insert {
            path: temp.path().join("source.tex"),
            source: source.into(),
            start,
            end: start,
        },
    )
    .unwrap() else {
        panic!()
    };
    assert!(body.contains("Άλγεβρα") && body.ends_with("Only selected body\n"));
    let setup = setup.unwrap().replacement;
    assert!(setup.contains("xcolor"));
    for item in [
        "fancyhdr",
        "geometry",
        "fontspec",
        "setmainfont",
        "pagestyle",
    ] {
        assert!(!setup.contains(item) && !body.contains(item));
    }
}

#[test]
fn logo_must_be_registered_and_participates_in_the_fingerprint_and_asset_copy() {
    let temp = tempfile::tempdir().unwrap();
    let logo = temp.path().join("σήμα 1.png");
    fs::write(&logo, [0xff]).unwrap();
    let mut draft = configured("worksheet");
    draft["settings"]["logoId"] = json!("logo");
    let missing = analyze(&draft, &HashMap::new(), "xelatex", "auto").unwrap();
    assert!(missing.blocked && missing.diagnostics.iter().any(|d| d.code == "logo"));
    let rows = HashMap::from([(
        "logo".into(),
        Resource {
            id: "logo".into(),
            kind: "figure".into(),
            path: logo.display().to_string(),
            folder: None,
            preamble: None,
            engine: None,
            packages: json!([]),
            metadata: None,
        },
    )]);
    let plan = analyze(&draft, &rows, "xelatex", "auto").unwrap();
    let product = files(
        &plan,
        Destination::Multiple {
            folder: temp.path().join("out"),
            collection: "math".into(),
        },
    );
    assert_eq!(
        product.assets[&logo.canonicalize().unwrap()],
        "assets/001.png"
    );
    assert!(product.document.contains("{assets/001.png}"));
    assert!(!product.document.contains("σήμα"));
    fs::write(&logo, [0xff, 1]).unwrap();
    assert_ne!(
        plan.fingerprint,
        analyze(&draft, &rows, "xelatex", "auto")
            .unwrap()
            .fingerprint
    );
}

#[test]
fn invalid_layout_options_are_rejected_and_incompatible_fonts_block_output() {
    let mut draft = configured("exam");
    draft["engine"] = json!("pdflatex");
    assert!(
        analyze(&draft, &HashMap::new(), "pdflatex", "auto")
            .unwrap()
            .blocked
    );
    for (key, value) in [
        ("font", json!("bad}\\input{x}")),
        ("paper", json!("invalid")),
        ("fontSize", json!(0)),
        ("margins", json!({"top":2,"bottom":10,"left":11,"right":12})),
    ] {
        let mut bad = draft.clone();
        bad["settings"][key] = value;
        assert!(validate_settings(&bad).is_err());
    }
}

#[test]
fn layout_prefix_is_shared_by_all_destinations_without_changing_dependency_offsets() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let mut plan = sheet(root);
    plan.parts[0].prefix = "\\clearpage\n\\section{A}\n".into();
    let path = root.join("out.tex");
    let single = files(
        &plan,
        Destination::Single {
            path: path.clone(),
            collection: "math".into(),
        },
    );
    let multiple = files(
        &plan,
        Destination::Multiple {
            folder: root.join("multi"),
            collection: "math".into(),
        },
    );
    for output in [single, multiple] {
        assert!(output.parts[0].starts_with(&plan.parts[0].prefix));
        assert!(output.parts[0].contains(r"\includegraphics"));
    }
    let source = r"\documentclass{article}\begin{document}X\end{document}";
    let start = source.find('X').unwrap();
    let Product::Editor { body, .. } = render(
        &plan,
        Destination::Insert {
            path,
            source: source.into(),
            start,
            end: start,
        },
    )
    .unwrap() else {
        panic!()
    };
    assert!(body.starts_with(&plan.parts[0].prefix));
}

#[test]
fn single_rebases_nested_paths_and_extracts_only_bodies() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let plan = sheet(&root.join("τεστ"));
    fs::create_dir(root.join("output")).unwrap();
    let output = files(
        &plan,
        Destination::Single {
            path: root.join("output/sheet.tex"),
            collection: "math".into(),
        },
    );
    assert_eq!(output.document.matches("\\begin{document}").count(), 1);
    assert_eq!(output.document.matches("\\newcommand").count(), 1);
    assert!(output
        .document
        .contains(r"\includegraphics[width=2cm]{../τεστ/διάγραμμα/a b.png}"));
    assert!(output.document.contains(r"\bibliography{../τεστ/refs}"));
    assert!(!output.document.contains("\\input"));
    assert!(output.document.contains("Τέλος"));
}

#[test]
fn editor_requires_selection_in_body_and_keeps_class() {
    let temp = tempfile::tempdir().unwrap();
    let plan = sheet(temp.path());
    let source = "\\documentclass{book}\n\\begin{document}αβ\\end{document}";
    let insert = |start| {
        render(
            &plan,
            Destination::Insert {
                path: temp.path().join("sheet.tex"),
                source: source.into(),
                start,
                end: start + 2,
            },
        )
    };
    assert!(insert(0).is_err());
    assert!(insert(source.find('α').unwrap() + 1).is_err());
    let Product::Editor { body, setup } = insert(source.find('α').unwrap()).unwrap() else {
        panic!()
    };
    let next = apply_plan_to_source(source, &[setup.unwrap()]).unwrap();
    assert!(next.starts_with("\\documentclass{book}"));
    assert!(next.contains("\\newcommand{\\ask}"));
    assert!(next.contains("{graphicx}"));
    assert!(!body.contains("\\documentclass"));
    assert!(body.contains("διάγραμμα/a b.png"));
}

#[tokio::test]
async fn registers_only_main_and_never_replaces_files_or_old_revisions() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let db = DatabaseManager::new(root.to_str().unwrap()).await.unwrap();
    sqlx::query("INSERT INTO collections(name,type) VALUES('math','files')")
        .execute(&db.pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO creator_revisions(draft_id,revision,title,saved_at,payload) VALUES('d',0,'Test',1,'{}')").execute(&db.pool).await.unwrap();
    let plan = sheet(&root.join("input"));
    let folder = root.join("Φύλλο 1");
    let make = |collection: &str| {
        Staged::prepare(files(
            &plan,
            Destination::Multiple {
                folder: folder.clone(),
                collection: collection.into(),
            },
        ))
        .unwrap()
    };
    assert_eq!(
        publish(&db.pool, "d", 1, make("math")).await.unwrap_err(),
        "draft_conflict"
    );
    assert_eq!(
        publish(&db.pool, "d", 0, make("unknown"))
            .await
            .unwrap_err(),
        "draft_collection"
    );
    assert!(!folder.exists());
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("keep"), "keep").unwrap();
    assert_eq!(
        publish(&db.pool, "d", 0, make("math")).await.unwrap_err(),
        "RESOURCE_EXISTS"
    );
    assert_eq!(fs::read_to_string(folder.join("keep")).unwrap(), "keep");
    fs::rename(&folder, root.join("old")).unwrap();
    let main = publish(&db.pool, "d", 0, make("math")).await.unwrap();
    fs::rename(root.join("input"), root.join("hidden")).unwrap();
    let content = fs::read_to_string(main).unwrap();
    assert!(content.contains(r"\input{parts/001.tex}"));
    assert!(content.contains(r"\input{parts/002.tex}"));
    let body = fs::read_to_string(folder.join("parts/001.tex")).unwrap();
    assert!(!body.contains("document"));
    assert!(body.contains("assets/001.png") && body.contains("assets/002}"));
    assert_eq!(fs::read(folder.join("assets/001.png")).unwrap(), b"image");
    assert!(folder.join("assets/002.bib").exists());
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM resources WHERE type='document' AND collection='math'"
        )
        .fetch_one(&db.pool)
        .await
        .unwrap(),
        1
    );
}

#[test]
fn staged_export_rejects_truncation_and_destination_races() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let plan = sheet(&root.join("input"));
    let folder = root.join("bundle");
    let make = || {
        Staged::prepare(files(
            &plan,
            Destination::Multiple {
                folder: folder.clone(),
                collection: "math".into(),
            },
        ))
        .unwrap()
    };
    let truncated = make();
    assert!(!folder.exists());
    fs::write(truncated.dir.path().join("output/parts/001.tex"), "x").unwrap();
    assert!(matches!(truncated.install(),Err(e) if e=="draft_incomplete"));
    assert!(!folder.exists());
    let extra = make();
    fs::write(extra.dir.path().join("output/unexpected"), "x").unwrap();
    assert!(matches!(extra.install(), Err(e) if e == "draft_incomplete"));
    let installed = make().install().unwrap();
    let part = folder.join("parts/001.tex");
    let replacement = root.join("other");
    fs::write(
        &replacement,
        vec![b'x'; fs::metadata(&part).unwrap().len() as usize],
    )
    .unwrap();
    fs::rename(replacement, &part).unwrap();
    drop(installed);
    assert!(fs::read(&part).unwrap().iter().all(|b| *b == b'x'));
    assert!(!folder.join("main.tex").exists());
    fs::remove_dir_all(&folder).unwrap();
    let raced = make();
    fs::create_dir(&folder).unwrap();
    assert!(matches!(raced.install(),Err(e) if e=="RESOURCE_EXISTS"));
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 0);
    let path = root.join("new.tex");
    let single = Staged::prepare(files(
        &plan,
        Destination::Single {
            path: path.clone(),
            collection: "math".into(),
        },
    ))
    .unwrap();
    fs::write(&path, "keep").unwrap();
    assert!(matches!(single.install(),Err(e) if e=="RESOURCE_EXISTS"));
    assert_eq!(fs::read_to_string(path).unwrap(), "keep");
    assert!(!fs::read_dir(root).unwrap().any(|e| e
        .unwrap()
        .file_name()
        .to_string_lossy()
        .starts_with(".datatex-export-")));
}

#[tokio::test]
async fn deferred_registration_failure_rolls_back_published_files() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let db = DatabaseManager::new(root.to_str().unwrap()).await.unwrap();
    // The trigger succeeds on INSERT but the missing reference rejects COMMIT
    // after the final move, exercising both filesystem and SQLite rollback.
    sqlx::raw_sql(
        "INSERT INTO collections(name,type) VALUES('math','files');
         INSERT INTO creator_revisions(draft_id,revision,title,saved_at,payload) VALUES('d',0,'Test',1,'{}');
         CREATE TABLE fail_publication (missing TEXT REFERENCES resources(id) DEFERRABLE INITIALLY DEFERRED);
         CREATE TRIGGER reject_document AFTER INSERT ON resources BEGIN
           INSERT INTO fail_publication VALUES('absent');
         END;"
    ).execute(&db.pool).await.unwrap();
    let plan = sheet(&root.join("input"));
    for destination in [
        Destination::Multiple {
            folder: root.join("package"),
            collection: "math".into(),
        },
        Destination::Single {
            path: root.join("single.tex"),
            collection: "math".into(),
        },
    ] {
        let staged = Staged::prepare(files(&plan, destination)).unwrap();
        let err = publish(&db.pool, "d", 0, staged).await.unwrap_err();
        assert!(err.contains("FOREIGN KEY"), "{err}");
        assert!(!root.join("package").exists() && !root.join("single.tex").exists());
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT count(*) FROM resources WHERE collection='math'")
                .fetch_one(&db.pool)
                .await
                .unwrap(),
            0
        );
    }
    assert_eq!(
        fs::read(root.join("input/διάγραμμα/a b.png")).unwrap(),
        b"image"
    );
}

#[test]
fn missing_asset_rolls_back_new_directory_and_parts() {
    let temp = tempfile::tempdir().unwrap();
    let plan = sheet(temp.path());
    let folder = temp.path().join("package");
    let output = files(
        &plan,
        Destination::Multiple {
            folder: folder.clone(),
            collection: "math".into(),
        },
    );
    fs::remove_file(temp.path().join("refs.bib")).unwrap();
    assert!(write_files(output).is_err());
    assert!(!folder.exists());
}

#[test]
fn live_links_are_relative_to_the_actual_target_and_only_accept_fragments() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join("Ερωτήσεις Α");
    fs::create_dir(&dir).unwrap();
    let file = dir.join("Ερώτηση 1.tex");
    fs::write(&file, "α").unwrap();
    let link =
        |text: &str| basket_input_cmd(text.into(), file.clone(), temp.path().join("sheet.tex"));
    assert_eq!(
        link("% \\begin{document}\nα").unwrap(),
        r#"\input{"Ερωτήσεις Α/Ερώτηση 1.tex"}"#
    );
    for source in [
        r"\begin{document}x\end{document}",
        r"\documentclass{article}",
        r"\usepackage{foo}",
        r"\end{document}",
    ] {
        assert_eq!(link(source).unwrap_err(), "inputDocument");
    }
    assert_eq!(link(r"\input{local}").unwrap_err(), "draft_path");
}

#[test]
fn portable_export_disambiguates_equal_filenames_and_reuses_identical_paths() {
    let temp = tempfile::tempdir().unwrap();
    let mut rows = HashMap::new();
    for name in ["one", "two"] {
        let root = temp.path().join(name);
        fs::create_dir(&root).unwrap();
        let path = root.join("question.tex");
        fs::write(
            &path,
            r"\documentclass{article}\begin{document}\includegraphics{plot}\end{document}",
        )
        .unwrap();
        fs::write(root.join("plot.png"), name).unwrap();
        rows.insert(
            name.to_owned(),
            Resource {
                id: name.into(),
                kind: "file".into(),
                path: path.display().to_string(),
                folder: None,
                preamble: None,
                engine: None,
                packages: json!([]),
                metadata: None,
            },
        );
    }
    let draft = json!({"engine":"auto","preamble":"auto","revision":0,"root":[
        {"nodeId":"a","visible":true,"resource":{"id":"one"}},
        {"nodeId":"b","visible":true,"resource":{"id":"two"}},
        {"nodeId":"c","visible":true,"resource":{"id":"one"}}
    ]});
    let plan = analyze(&draft, &rows, "xelatex", "auto").unwrap();
    let output = files(
        &plan,
        Destination::Multiple {
            folder: temp.path().join("out"),
            collection: "math".into(),
        },
    );
    assert_eq!(output.assets.len(), 2);
    assert_eq!(output.parts[0], output.parts[2]);
    assert_ne!(output.parts[0], output.parts[1]);
    fs::write(temp.path().join("two/plot.png"), "changed").unwrap();
    assert_ne!(
        plan.fingerprint,
        analyze(&draft, &rows, "xelatex", "auto")
            .unwrap()
            .fingerprint
    );
}
