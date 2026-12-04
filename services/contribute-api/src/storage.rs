use serde::{Deserialize, Serialize};
use std::fmt;
use std::fs;
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex;

pub const DEFAULT_MAX_UPLOAD_DISK_BYTES: u64 = 256 * 1024 * 1024;
const MAX_JOURNAL_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreError {
    QuotaExceeded,
    Io(String),
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::QuotaExceeded => write!(f, "Upload disk quota exceeded"),
            Self::Io(msg) => write!(f, "{msg}"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ContributionRecord {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub vietnamese: String,
    pub xodang: String,
    #[serde(rename = "readingContent")]
    pub reading_content: String,
    pub filename: String,
    #[serde(rename = "mimeType")]
    pub mime_type: String,
    pub size: usize,
    pub stored_path: String,
    pub sync_status: String,
    pub attempts: u32,
    pub last_error: Option<String>,
    pub created_at_ms: u128,
    pub updated_at_ms: u128,
}

pub struct LocalStore {
    base_dir: PathBuf,
    max_disk_bytes: u64,
    io_lock: Arc<Mutex<()>>,
    queued_count: Arc<AtomicUsize>,
    disk_used_bytes: Arc<AtomicU64>,
}

pub fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn is_queued_status(status: &str) -> bool {
    status == "queued" || status == "failed"
}

fn scan_initial_queued(journal: &Path) -> usize {
    let Ok(file) = fs::File::open(journal) else {
        return 0;
    };
    let mut queued = 0;
    for line in BufReader::new(file).lines().map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(rec) = serde_json::from_str::<ContributionRecord>(trimmed) {
            if is_queued_status(&rec.sync_status) {
                queued += 1;
            }
        }
    }
    queued
}

fn scan_initial_disk_usage(uploads_dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(uploads_dir) else {
        return 0;
    };
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

fn path_is_inside_dir(path: &Path, dir: &Path) -> bool {
    path.parent() == Some(dir) && path.file_name().is_some()
}

impl LocalStore {
    pub fn new(base_dir: PathBuf) -> Self {
        Self::with_quota(base_dir, DEFAULT_MAX_UPLOAD_DISK_BYTES)
    }

    pub fn with_quota(base_dir: PathBuf, max_disk_bytes: u64) -> Self {
        let uploads = base_dir.join("uploads");
        let journal = base_dir.join("contributions.jsonl");
        let initial_queued = scan_initial_queued(&journal);
        let initial_disk = scan_initial_disk_usage(&uploads);
        Self {
            base_dir,
            max_disk_bytes: max_disk_bytes.max(1),
            io_lock: Arc::new(Mutex::new(())),
            queued_count: Arc::new(AtomicUsize::new(initial_queued)),
            disk_used_bytes: Arc::new(AtomicU64::new(initial_disk)),
        }
    }

    pub fn uploads_dir(&self) -> PathBuf {
        self.base_dir.join("uploads")
    }

    pub fn journal_path(&self) -> PathBuf {
        self.base_dir.join("contributions.jsonl")
    }

    pub fn disk_used_bytes(&self) -> u64 {
        self.disk_used_bytes.load(Ordering::Acquire)
    }

    pub async fn save_upload(
        &self,
        record: &ContributionRecord,
        audio_bytes: &[u8],
    ) -> Result<(), StoreError> {
        let guard = self.io_lock.clone().lock_owned().await;
        let upload_len = audio_bytes.len() as u64;
        let current_used = self.disk_used_bytes.load(Ordering::Acquire);
        if current_used.saturating_add(upload_len) > self.max_disk_bytes {
            return Err(StoreError::QuotaExceeded);
        }

        let uploads = self.uploads_dir();
        let target_file = PathBuf::from(&record.stored_path);
        if !path_is_inside_dir(&target_file, &uploads) {
            return Err(StoreError::Io(String::from("Invalid target upload path")));
        }

        let journal = self.journal_path();
        let line = serde_json::to_string(record)
            .map_err(|err| StoreError::Io(format!("Failed to serialize metadata: {err}")))?;
        let data = audio_bytes.to_vec();
        let count_as_queued = is_queued_status(&record.sync_status);
        let disk_used = Arc::clone(&self.disk_used_bytes);
        let queued_count = Arc::clone(&self.queued_count);

        tokio::task::spawn_blocking(move || -> Result<(), StoreError> {
            let _guard = guard;
            let journal_len = fs::metadata(&journal).map_or(0, |meta| meta.len());
            if journal_len.saturating_add(line.len() as u64 + 1) > MAX_JOURNAL_BYTES {
                return Err(StoreError::QuotaExceeded);
            }
            fs::create_dir_all(&uploads)
                .map_err(|err| StoreError::Io(format!("Failed to create uploads dir: {err}")))?;
            let mut upload = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&target_file)
                .map_err(|err| StoreError::Io(format!("Failed to write upload backup: {err}")))?;
            let written = upload.write_all(&data);
            drop(upload);
            if let Err(err) = written {
                let _ = fs::remove_file(&target_file);
                return Err(StoreError::Io(format!(
                    "Failed to write upload backup: {err}"
                )));
            }
            let mut file = match fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&journal)
            {
                Ok(f) => f,
                Err(err) => {
                    let _ = fs::remove_file(&target_file);
                    return Err(StoreError::Io(format!(
                        "Failed to open metadata journal: {err}"
                    )));
                }
            };
            if let Err(err) = writeln!(file, "{line}") {
                let _ = file.set_len(journal_len);
                let _ = fs::remove_file(&target_file);
                return Err(StoreError::Io(format!(
                    "Failed to append metadata journal: {err}"
                )));
            }
            disk_used.fetch_add(upload_len, Ordering::AcqRel);
            if count_as_queued {
                queued_count.fetch_add(1, Ordering::AcqRel);
            }
            Ok(())
        })
        .await
        .map_err(|err| StoreError::Io(format!("Storage worker panicked: {err}")))?
    }

    pub async fn update_status(
        &self,
        id: &str,
        sync_status: &str,
        attempts: u32,
        last_error: Option<String>,
    ) -> Result<(), String> {
        let guard = self.io_lock.clone().lock_owned().await;
        let journal = self.journal_path();
        let tmp = self.base_dir.join(".contributions.jsonl.tmp");
        let uploads = self.uploads_dir();
        let target_id = id.to_string();
        let new_status = sync_status.to_string();
        let queued_count = Arc::clone(&self.queued_count);
        let disk_used = Arc::clone(&self.disk_used_bytes);

        tokio::task::spawn_blocking(move || -> Result<(), String> {
            let _guard = guard;
            if !journal.exists() {
                return Ok(());
            }
            let source = fs::File::open(&journal)
                .map_err(|err| format!("Failed to read metadata journal: {err}"))?;
            let mut out = BufWriter::new(
                fs::File::create(&tmp)
                    .map_err(|err| format!("Failed to create temp journal: {err}"))?,
            );
            let ts = now_millis();
            let mut delta: isize = 0;
            let mut file_to_cleanup: Option<PathBuf> = None;

            for line in BufReader::new(source).lines() {
                let line = line.map_err(|err| format!("Failed to read metadata journal: {err}"))?;
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(mut rec) = serde_json::from_str::<ContributionRecord>(trimmed) {
                    if rec.id == target_id {
                        let was_queued = is_queued_status(&rec.sync_status);
                        let now_queued = is_queued_status(&new_status);
                        if !was_queued && now_queued {
                            delta += 1;
                        } else if was_queued && !now_queued {
                            delta -= 1;
                        }
                        if new_status == "synced" {
                            file_to_cleanup = Some(PathBuf::from(&rec.stored_path));
                        }
                        rec.sync_status = new_status.clone();
                        rec.attempts = attempts;
                        rec.last_error = last_error
                            .as_ref()
                            .map(|err| err.chars().take(512).collect());
                        rec.updated_at_ms = ts;
                        let serialized =
                            serde_json::to_string(&rec).map_err(|err| err.to_string())?;
                        writeln!(out, "{serialized}").map_err(|err| err.to_string())?;
                        continue;
                    }
                }
                writeln!(out, "{line}").map_err(|err| err.to_string())?;
            }

            out.flush()
                .map_err(|err| format!("Failed to write temp journal: {err}"))?;
            drop(out);
            fs::rename(&tmp, &journal)
                .map_err(|err| format!("Failed to update metadata journal: {err}"))?;

            let mut reclaimed: u64 = 0;
            if let Some(path) = file_to_cleanup {
                if path_is_inside_dir(&path, &uploads) {
                    if let Ok(meta) = fs::metadata(&path) {
                        let len = meta.len();
                        if fs::remove_file(&path).is_ok() {
                            reclaimed = len;
                        }
                    }
                }
            }
            if delta > 0 {
                queued_count.fetch_add(delta as usize, Ordering::AcqRel);
            } else if delta < 0 {
                queued_count.fetch_sub(delta.unsigned_abs(), Ordering::AcqRel);
            }
            if reclaimed > 0 {
                let current = disk_used.load(Ordering::Acquire);
                disk_used.store(current.saturating_sub(reclaimed), Ordering::Release);
            }
            Ok(())
        })
        .await
        .map_err(|err| format!("Storage worker panicked: {err}"))?
    }

    pub async fn count_queued(&self) -> Result<usize, String> {
        Ok(self.queued_count.load(Ordering::Acquire))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn sample_record(dir: &Path, id: &str, status: &str, size: usize) -> ContributionRecord {
        let filename = format!("{id}.webm");
        let stored_path = dir
            .join("uploads")
            .join(&filename)
            .to_string_lossy()
            .to_string();
        let ts = now_millis();
        ContributionRecord {
            id: id.to_string(),
            kind: String::from("voice"),
            vietnamese: String::new(),
            xodang: String::new(),
            reading_content: String::from("test"),
            filename,
            mime_type: String::from("audio/webm"),
            size,
            stored_path,
            sync_status: status.to_string(),
            attempts: 0,
            last_error: None,
            created_at_ms: ts,
            updated_at_ms: ts,
        }
    }

    #[tokio::test]
    async fn tracks_queued_count_reclaims_disk_on_sync_and_hydrates_on_restart() {
        let dir = env::temp_dir().join(format!("capi_store_test_{}", now_millis()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let store = LocalStore::with_quota(dir.clone(), 12);
        let bytes = vec![0x1A, 0x45, 0xDF, 0xA3, 0x01, 0x02, 0x03, 0x04];
        let rec1 = sample_record(&dir, "r1", "queued", bytes.len());
        let rec2 = sample_record(&dir, "r2", "queued", bytes.len());

        store.save_upload(&rec1, &bytes).await.unwrap();
        assert_eq!(store.count_queued().await.unwrap(), 1);
        assert_eq!(store.disk_used_bytes(), 8);
        assert_eq!(
            store.save_upload(&rec2, &bytes).await,
            Err(StoreError::QuotaExceeded)
        );

        let reopened = LocalStore::with_quota(dir.clone(), 12);
        assert_eq!(reopened.count_queued().await.unwrap(), 1);
        assert_eq!(reopened.disk_used_bytes(), 8);

        reopened
            .update_status("r1", "synced", 1, None)
            .await
            .unwrap();
        assert_eq!(reopened.count_queued().await.unwrap(), 0);
        assert_eq!(reopened.disk_used_bytes(), 0);
        assert!(!PathBuf::from(&rec1.stored_path).exists());

        reopened.save_upload(&rec2, &bytes).await.unwrap();
        assert_eq!(reopened.count_queued().await.unwrap(), 1);

        let _ = fs::remove_dir_all(&dir);
    }
}
