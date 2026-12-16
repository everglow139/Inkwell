use crate::ai::endpoint;
use reqwest::Url;
use std::sync::Mutex;

#[derive(Default)]
pub struct Keys(Mutex<Option<(Url, String)>>);

#[cfg(windows)]
mod vault {
    use keyring::{Entry, Error};
    use reqwest::Url;
    use sha2::{Digest, Sha256};

    fn failure(_: Error) -> String {
        "无法访问 Windows 凭据管理器，请检查系统设置后重试。".into()
    }
    fn entry(url: &Url) -> Result<Entry, String> {
        // Windows 凭据名称不区分大小写，路径却可能区分大小写。
        let digest: String = Sha256::digest(url.as_str().as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let target = format!(
            "Inkwell/API/{}/{digest}",
            url.host_str().unwrap_or_default()
        );
        Entry::new_with_target(&target, "Inkwell", "API").map_err(failure)
    }
    pub fn read(url: &Url) -> Result<Option<String>, String> {
        match entry(url)?.get_password() {
            Ok(key) => Ok(Some(key)),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(failure(e)),
        }
    }
    pub fn save(url: &Url, key: &str) -> Result<(), String> {
        entry(url)?
            .set_password(key)
            .map_err(|_| "系统未能保存密钥，请检查长度或取消勾选记住密钥。".to_string())
    }
    pub fn remove(url: &Url) -> Result<(), String> {
        match entry(url)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(failure(e)),
        }
    }
}
#[cfg(not(windows))]
mod vault {
    use reqwest::Url;
    pub fn read(_: &Url) -> Result<Option<String>, String> {
        Ok(None)
    }
    pub fn save(_: &Url, _: &str) -> Result<(), String> {
        Err("此系统暂不支持保存密钥，请取消勾选记住密钥。".into())
    }
    pub fn remove(_: &Url) -> Result<(), String> {
        Ok(())
    }
}

impl Keys {
    pub fn for_request(&self, url: &Url) -> Result<Option<String>, String> {
        let session = self.0.lock().unwrap();
        if let Some((base, key)) = &*session {
            if base == url {
                return Ok(Some(key.clone()));
            }
        }
        vault::read(url)
    }
    fn change(&self, url: Url, key: &str, remember: bool) -> Result<(), String> {
        let mut session = self.0.lock().unwrap();
        let cached = session.as_ref().filter(|(base, _)| base == &url);
        let value = if !key.trim().is_empty() {
            Some(key.trim().to_owned())
        } else if let Some((_, existing)) = cached {
            Some(existing.clone())
        } else {
            vault::read(&url)?
        };
        if let Some(value) = value {
            if remember {
                vault::save(&url, &value)?;
                *session = None;
            } else {
                vault::remove(&url)?;
                *session = Some((url, value));
            }
        } else {
            *session = None;
        }
        Ok(())
    }
    fn forget(&self, url: &Url) -> Result<(), String> {
        let mut session = self.0.lock().unwrap();
        vault::remove(url)?;
        if session.as_ref().is_some_and(|(base, _)| base == url) {
            *session = None
        }
        Ok(())
    }
}
#[tauri::command]
pub fn ai_key_status(base: String, keys: tauri::State<'_, Keys>) -> Result<&'static str, String> {
    let url = endpoint(&base)?;
    if keys
        .0
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|(base, _)| *base == url)
    {
        return Ok("session");
    }
    Ok(if vault::read(&url)?.is_some() {
        "saved"
    } else {
        "empty"
    })
}
#[tauri::command]
pub fn configure_ai_key(
    base: String,
    key: String,
    remember: bool,
    keys: tauri::State<'_, Keys>,
) -> Result<(), String> {
    keys.change(endpoint(&base)?, &key, remember)
}
#[tauri::command]
pub fn forget_ai_key(base: String, keys: tauri::State<'_, Keys>) -> Result<(), String> {
    keys.forget(&endpoint(&base)?)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn persists_after_writer_exits() {
        const RUN_ID: &str = "INKWELL_TEST_WRITER_ID";
        let writer = std::env::var(RUN_ID)
            .ok()
            .map(|id| id.parse::<u128>().unwrap());
        let nonce = writer.unwrap_or_else(|| {
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        });
        let url = endpoint(&format!("https://test.invalid/restart/{nonce}")).unwrap();
        let keys = Keys::default();
        if writer.is_some() {
            keys.change(url, "synthetic-test-value", true).unwrap();
            return;
        }
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "credentials::tests::persists_after_writer_exits"])
            .env(RUN_ID, nonce.to_string())
            .status()
            .unwrap();
        let restored = keys.for_request(&url);
        keys.forget(&url).unwrap();
        assert!(status.success());
        assert!(restored.unwrap().as_deref() == Some("synthetic-test-value"));
    }

    #[test]
    fn remember_replace_isolate_and_forget() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let url = endpoint(&format!("https://test.invalid/{nonce}/API")).unwrap();
        let other = endpoint(&format!("https://test.invalid/{nonce}/api")).unwrap();
        let keys = Keys::default();
        keys.change(url.clone(), "test-only", true).unwrap();
        let restarted = Keys::default();
        assert!(restarted.for_request(&url).unwrap().as_deref() == Some("test-only"));
        assert!(restarted.for_request(&other).unwrap().is_none());
        restarted.change(url.clone(), "replacement", true).unwrap();
        restarted.change(url.clone(), "", false).unwrap();
        assert!(restarted.for_request(&url).unwrap().as_deref() == Some("replacement"));
        assert!(keys.for_request(&url).unwrap().is_none());
        restarted.change(url.clone(), "", true).unwrap();
        restarted.forget(&url).unwrap();
        assert!(keys.for_request(&url).unwrap().is_none());
    }
}
