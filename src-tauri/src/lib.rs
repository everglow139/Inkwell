mod ai;
mod credentials;
mod session;
use serde::Serialize;
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Manager, State};
type Result<T> = std::result::Result<T, String>;

#[derive(Default)]
struct Files(Mutex<Vec<PathBuf>>);

impl Files {
    fn id(&self, p: &Path) -> usize {
        let mut paths = self.0.lock().unwrap();
        if let Some(i) = paths.iter().position(|v| v == p) {
            return i;
        }
        paths.push(p.to_owned());
        paths.len() - 1
    }
    fn get(&self, id: usize) -> Result<PathBuf> {
        self.0
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or("请重新打开文件".into())
    }
}
#[derive(Serialize)]
struct Entry {
    id: usize,
    path: PathBuf,
    name: String,
    folder: bool,
}
fn entry(files: &Files, path: PathBuf) -> Entry {
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    Entry {
        id: files.id(&path),
        name,
        folder: path.is_dir(),
        path,
    }
}
fn markdown(p: &Path) -> bool {
    matches!(
        p.extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase()
            .as_str(),
        "md" | "markdown" | "mdown"
    )
}
fn err(e: io::Error) -> String {
    e.to_string()
}

#[tauri::command]
async fn samples(app: tauri::AppHandle, files: State<'_, Files>) -> Result<Entry> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("示例文稿");
    fs::create_dir_all(&root).map_err(err)?;
    for (file, text) in [
        (
            "湖畔手记.md",
            include_str!("../../public/samples/湖畔手记.md"),
        ),
        (
            "写作指南.md",
            include_str!("../../public/samples/写作指南.md"),
        ),
        (
            "Markdown 速查.md",
            include_str!("../../public/samples/Markdown 速查.md"),
        ),
        ("lake.svg", include_str!("../../public/samples/lake.svg")),
    ] {
        let p = root.join(file);
        if !p.exists() {
            write_checked(&p, None, text).map_err(err)?;
        }
    }
    Ok(entry(&files, root))
}
#[tauri::command]
async fn pick(files: State<'_, Files>, folder: bool) -> Result<Option<Entry>> {
    let dialog = rfd::AsyncFileDialog::new();
    let file = if folder {
        dialog.pick_folder().await
    } else {
        dialog
            .add_filter("Markdown", &["md", "markdown", "mdown"])
            .pick_file()
            .await
    };
    Ok(file.map(|f| entry(&files, f.path().to_owned())))
}
#[tauri::command]
async fn children(files: State<'_, Files>, id: usize) -> Result<Vec<Entry>> {
    let mut out = vec![];
    for item in fs::read_dir(files.get(id)?).map_err(err)?.flatten() {
        let p = item.path();
        if item.file_name().to_string_lossy().starts_with('.') || p.is_symlink() {
            continue;
        }
        if p.is_dir() || p.is_file() && markdown(&p) {
            out.push(entry(&files, p));
        }
    }
    Ok(out)
}
#[tauri::command]
async fn read_doc(files: State<'_, Files>, id: usize) -> Result<String> {
    let path = files.get(id)?;
    let text = fs::read_to_string(path).map_err(|e| format!("无法读取 UTF-8 文档，{e}"))?;
    if text.contains('\0') {
        return Err("无法打开二进制文件".into());
    }
    Ok(text)
}

// Compare after staging the new contents to minimize the race with external writers.
fn write_checked(path: &Path, expected: Option<&str>, text: &str) -> io::Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    tmp.write_all(text.as_bytes())?;
    tmp.as_file().sync_all()?;
    if let Some(old) = expected {
        if fs::read(path)? != old.as_bytes() {
            return Err(io::Error::other("文件已在外部修改，请另存副本或重新打开"));
        }
        tmp.as_file()
            .set_permissions(fs::metadata(path)?.permissions())?;
        tmp.persist(path).map_err(|e| e.error)?;
    } else {
        tmp.persist_noclobber(path).map_err(|e| e.error)?;
    }
    Ok(())
}
#[tauri::command]
async fn save_doc(
    files: State<'_, Files>,
    id: Option<usize>,
    name: String,
    expected: String,
    text: String,
) -> Result<Option<Entry>> {
    let path = if let Some(i) = id {
        files.get(i)?
    } else {
        let Some(file) = rfd::AsyncFileDialog::new()
            .add_filter("Markdown", &["md", "markdown", "mdown"])
            .set_file_name(&name)
            .save_file()
            .await
        else {
            return Ok(None);
        };
        let mut p = file.path().to_owned();
        if p.extension().is_none() {
            p.set_extension("md");
        }
        p
    };
    if !markdown(&path) || path.is_symlink() {
        return Err("请选择普通 Markdown 文件".into());
    }
    let old = if id.is_some() {
        Some(expected)
    } else if path.exists() {
        let original = fs::read_to_string(&path).map_err(err)?;
        let answer = rfd::AsyncMessageDialog::new()
            .set_title("Inkwell")
            .set_description(format!("确定替换 {} 吗？", path.display()))
            .set_buttons(rfd::MessageButtons::YesNo)
            .show()
            .await;
        if answer != rfd::MessageDialogResult::Yes {
            return Ok(None);
        }
        Some(original)
    } else {
        None
    };
    write_checked(&path, old.as_deref(), &text).map_err(err)?;
    Ok(Some(entry(&files, path)))
}

fn image(files: &Files, uri: &str) -> Option<(&'static str, Vec<u8>)> {
    let url = tauri::Url::parse(uri).ok()?;
    let mut q = url.query_pairs();
    let path = files.get(q.next()?.1.parse().ok()?).ok()?;
    read_image(&path, &q.next()?.1, u64::MAX)
}

#[tauri::command]
async fn ai_image(files: State<'_, Files>, id: usize, relative: String) -> Result<String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let path = files.get(id)?;
    let (mime, data) = read_image(&path, &relative, 8 * 1024 * 1024)
        .ok_or("图片不可读、超出文档目录或大于 8 MiB")?;
    if mime == "image/svg+xml" {
        return Err("请将 SVG 转为 PNG 后发送".into());
    }
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(data)))
}

fn read_image(path: &Path, relative: &str, limit: u64) -> Option<(&'static str, Vec<u8>)> {
    let root = path.parent()?.canonicalize().ok()?;
    let img = root.join(relative).canonicalize().ok()?;
    if !img.starts_with(root) || !img.is_file() || img.metadata().ok()?.len() > limit {
        return None;
    }
    let mime = match img.extension()?.to_str()?.to_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => return None,
    };
    Some((mime, fs::read(img).ok()?))
}

pub fn run() {
    tauri::Builder::default()
        .manage(Files::default())
        .manage(ai::Pending::default())
        .manage(credentials::Keys::default())
        .register_asynchronous_uri_scheme_protocol("inkimg", |ctx, req, responder| {
            let app = ctx.app_handle().clone();
            std::thread::spawn(move || {
                let result = image(&app.state::<Files>(), &req.uri().to_string());
                let (mime, data) = result.unwrap_or(("text/plain", vec![]));
                responder.respond(
                    tauri::http::Response::builder()
                        .header("Content-Type", mime)
                        .header("Content-Security-Policy", "default-src 'none'; sandbox")
                        .body(data)
                        .unwrap(),
                );
            });
        })
        .invoke_handler(tauri::generate_handler![
            session::load_session,
            session::save_session,
            samples,
            pick,
            children,
            read_doc,
            save_doc,
            credentials::ai_key_status,
            credentials::configure_ai_key,
            credentials::forget_ai_key,
            ai_image,
            ai::ask_ai,
            ai::stop_ai
        ])
        .run(tauri::generate_context!())
        .expect("启动 Inkwell 失败");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserve_and_conflict() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("笔记.md");
        let old = "\u{feff}# 标题\r\n";
        write_checked(&file, None, old).unwrap();
        assert!(write_checked(&file, None, "覆盖").is_err());
        write_checked(&file, Some(old), "外部内容").unwrap();
        assert!(write_checked(&file, Some(old), "本地内容").is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "外部内容");
        fs::remove_file(&file).unwrap();
        assert!(write_checked(&file, Some("外部内容"), "本地内容").is_err());
    }
    #[test]
    fn relative_images() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("book");
        fs::create_dir(&folder).unwrap();
        let files = Files::default();
        files.id(&folder.join("a.md"));
        fs::write(folder.join("a.png"), [1]).unwrap();
        fs::write(dir.path().join("b.png"), [2]).unwrap();
        assert!(image(&files, "inkimg://localhost/?id=0&src=a.png").is_some());
        assert!(image(&files, "inkimg://localhost/?id=0&src=../b.png").is_none());
    }
}
