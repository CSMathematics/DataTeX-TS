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

fn sheet(root: &Path) -> Composition {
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
        files(
            &plan,
            Destination::Multiple {
                folder: folder.clone(),
                collection: collection.into(),
            },
        )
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
