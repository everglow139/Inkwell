use super::{Entry, Files, Result, entry, err};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};
use tauri::{Manager, State};

#[derive(Deserialize, Serialize)]
struct Tab {
    key: String,
    name: String,
    anchor: usize,
    head: usize,
    scroll: f64,
    mode: String,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Session<T> {
    active: String,
    tabs: Vec<Tab>,
    // "root" for the workspace directory, tab UUIDs for opened files.
    paths: HashMap<String, T>,
}
impl<T> Session<T> {
    fn map<U>(self, mut convert: impl FnMut(&str, T) -> Result<U>) -> Result<Session<U>> {
        let paths = self
            .paths
            .into_iter()
            .map(|(key, value)| {
                let mapped = convert(&key, value)?;
                Ok((key, mapped))
            })
            .collect::<Result<_>>()?;
        Ok(Session {
            active: self.active,
            tabs: self.tabs,
            paths,
        })
    }
}

fn location(app: &tauri::AppHandle) -> Result<PathBuf> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join("session-v1.json"))
}

fn store(path: &Path, files: &Files, session: Session<usize>) -> Result<()> {
    let data = session.map(|_, id| files.get(id))?;
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap()).map_err(err)?;
    serde_json::to_writer(&mut tmp, &data).map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}
fn load(path: &Path, files: &Files) -> Result<Option<Session<Option<Entry>>>> {
    let raw = match fs::read(path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        result => result.map_err(err)?,
    };
    let data: Session<PathBuf> = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
    data.map(|key, p| {
        let valid = if key == "root" {
            p.is_dir()
        } else {
            p.is_file()
        };
        Ok((valid && !p.is_symlink()).then(|| entry(files, p)))
    })
    .map(Some)
}

#[tauri::command]
pub(crate) async fn save_session(
    app: tauri::AppHandle,
    files: State<'_, Files>,
    session: Session<usize>,
) -> Result<()> {
    store(&location(&app)?, &files, session)
}
#[tauri::command]
pub(crate) async fn load_session(
    app: tauri::AppHandle,
    files: State<'_, Files>,
) -> Result<Option<Session<Option<Entry>>>> {
    load(&location(&app)?, &files)
}

#[test]
fn restores_only_known_paths_and_skips_missing_files() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("session.json");
    let doc = dir.path().join("note.md");
    fs::write(&doc, "private content").unwrap();
    let files = Files::default();
    assert!(load(&path, &files).unwrap().is_none());
    let snapshot = |id| Session {
        active: "a".into(),
        tabs: vec![],
        paths: HashMap::from([("root".into(), files.id(dir.path())), ("a".into(), id)]),
    };
    store(&path, &files, snapshot(files.id(&doc))).unwrap();
    assert!(store(&path, &files, snapshot(999)).is_err());
    assert!(
        !fs::read_to_string(&path)
            .unwrap()
            .contains("private content")
    );
    let next = Files::default();
    let restored = load(&path, &next).unwrap().unwrap();
    assert_eq!(
        next.get(restored.paths["a"].as_ref().unwrap().id).unwrap(),
        doc
    );
    fs::remove_file(doc).unwrap();
    let restored = load(&path, &Files::default()).unwrap().unwrap();
    assert!(restored.paths["a"].is_none());
    assert!(restored.paths["root"].as_ref().unwrap().folder);
}
