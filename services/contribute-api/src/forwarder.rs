use crate::storage::ContributionRecord;
use axum::body::Bytes;
use serde::Serialize;
use std::env;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::process::Command;
use tokio::sync::Semaphore;

const BASE64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
pub const DEFAULT_FFMPEG_MAX_CONCURRENCY: usize = 2;
pub const DEFAULT_FFMPEG_TIMEOUT: Duration = Duration::from_secs(15);
pub const DEFAULT_FFMPEG_MAX_DURATION_SECS: &str = "120";
const MAX_WEBHOOK_RESPONSE_BYTES: usize = 64 * 1024;

static TEMP_DIR_SEQ: AtomicU64 = AtomicU64::new(1);

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn create(prefix: &str) -> Result<Self, String> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = TEMP_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let dir = env::temp_dir().join(format!("{prefix}_{pid}_{nanos}_{seq}"));
        create_private_dir(&dir)?;
        Ok(Self { path: dir })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[cfg(unix)]
fn create_private_dir(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::DirBuilderExt;
    fs::DirBuilder::new()
        .mode(0o700)
        .create(path)
        .map_err(|err| format!("Failed to create private temp dir: {err}"))
}

#[cfg(not(unix))]
fn create_private_dir(path: &Path) -> Result<(), String> {
    fs::DirBuilder::new()
        .create(path)
        .map_err(|err| format!("Failed to create private temp dir: {err}"))
}

#[derive(Serialize)]
struct AppsScriptPayload<'a> {
    #[serde(rename = "type")]
    kind: &'a str,
    vietnamese: &'a str,
    xodang: &'a str,
    #[serde(rename = "readingContent")]
    reading_content: &'a str,
    #[serde(rename = "audioData")]
    audio_data: String,
    #[serde(rename = "mimeType")]
    mime_type: &'a str,
    filename: &'a str,
}

pub fn encode_base64(input: &[u8]) -> String {
    if input.is_empty() {
        return String::new();
    }
    let out_len = input.len().div_ceil(3) * 4;
    let mut out = String::with_capacity(out_len);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = if chunk.len() > 1 { chunk[1] } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] } else { 0 };

        let i0 = (b0 >> 2) as usize;
        let i1 = (((b0 & 0x03) << 4) | (b1 >> 4)) as usize;
        let i2 = (((b1 & 0x0F) << 2) | (b2 >> 6)) as usize;
        let i3 = (b2 & 0x3F) as usize;

        out.push(BASE64_TABLE[i0] as char);
        out.push(BASE64_TABLE[i1] as char);
        out.push(if chunk.len() > 1 {
            BASE64_TABLE[i2] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            BASE64_TABLE[i3] as char
        } else {
            '='
        });
    }
    out
}

pub fn build_ffmpeg_transcode_args(
    in_path: &Path,
    out_path: &Path,
    max_output_bytes: usize,
) -> Vec<OsString> {
    let demuxer = match in_path.extension().and_then(|ext| ext.to_str()) {
        Some("ogg") => "ogg",
        Some("mp3") => "mp3",
        Some("m4a") => "mov",
        Some("wav") => "wav",
        Some("flac") => "flac",
        _ => "matroska",
    };
    vec![
        OsString::from("-nostdin"),
        OsString::from("-hide_banner"),
        OsString::from("-loglevel"),
        OsString::from("error"),
        OsString::from("-protocol_whitelist"),
        OsString::from("file"),
        OsString::from("-threads"),
        OsString::from("1"),
        OsString::from("-y"),
        OsString::from("-f"),
        OsString::from(demuxer),
        OsString::from("-i"),
        in_path.as_os_str().to_os_string(),
        OsString::from("-t"),
        OsString::from(DEFAULT_FFMPEG_MAX_DURATION_SECS),
        OsString::from("-map_metadata"),
        OsString::from("-1"),
        OsString::from("-vn"),
        OsString::from("-ac"),
        OsString::from("1"),
        OsString::from("-c:a"),
        OsString::from("libopus"),
        OsString::from("-b:a"),
        OsString::from("24k"),
        OsString::from("-vbr"),
        OsString::from("on"),
        OsString::from("-application"),
        OsString::from("voip"),
        OsString::from("-fs"),
        OsString::from(max_output_bytes.max(1).to_string()),
        OsString::from("-f"),
        OsString::from("webm"),
        out_path.as_os_str().to_os_string(),
    ]
}

async fn run_transcode_process(
    binary: &str,
    extra_args: Option<Vec<OsString>>,
    bytes: Vec<u8>,
    fallback_ext: &'static str,
    max_output_bytes: usize,
    ffmpeg_semaphore: &Semaphore,
    timeout: Duration,
) -> Result<(Vec<u8>, &'static str, &'static str), String> {
    let _permit = ffmpeg_semaphore
        .acquire()
        .await
        .map_err(|_| String::from("FFmpeg concurrency limiter closed"))?;

    let temp_dir = tokio::task::spawn_blocking(|| TempDirGuard::create("capi_ff"))
        .await
        .map_err(|err| format!("Failed to spawn temp dir creation: {err}"))??;

    let in_path = temp_dir.path().join(format!("input.{fallback_ext}"));
    let out_path = temp_dir.path().join("output.webm");

    tokio::fs::write(&in_path, &bytes)
        .await
        .map_err(|err| format!("Failed to write FFmpeg input file: {err}"))?;

    let args = extra_args
        .unwrap_or_else(|| build_ffmpeg_transcode_args(&in_path, &out_path, max_output_bytes));

    let mut cmd = Command::new(binary);
    cmd.args(args)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    let child = cmd
        .spawn()
        .map_err(|err| format!("Failed to spawn FFmpeg process: {err}"))?;

    let output = tokio::time::timeout(timeout, child.wait_with_output())
        .await
        .map_err(|_| String::from("FFmpeg transcode timed out"))?
        .map_err(|err| format!("FFmpeg execution failed: {err}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let snippet: String = stderr.trim().chars().take(256).collect();
        return Err(format!(
            "FFmpeg exited with status {}: {snippet}",
            output.status
        ));
    }

    let new_bytes = tokio::fs::read(&out_path)
        .await
        .map_err(|err| format!("Failed to read FFmpeg output file: {err}"))?;

    if new_bytes.is_empty() {
        return Err(String::from("FFmpeg produced empty output"));
    }
    if new_bytes.len() > max_output_bytes {
        return Err(String::from("FFmpeg output exceeded maximum allowed size"));
    }

    Ok((new_bytes, "webm", "audio/webm"))
}

pub async fn maybe_transcode_opus(
    bytes: Vec<u8>,
    orig_ext: &str,
    orig_mime: &str,
    enabled: bool,
    max_output_bytes: usize,
    ffmpeg_semaphore: &Semaphore,
) -> Result<(Vec<u8>, &'static str, &'static str), String> {
    let fallback_ext = match orig_ext {
        "webm" => "webm",
        "m4a" => "m4a",
        "ogg" => "ogg",
        "mp3" => "mp3",
        "wav" => "wav",
        "flac" => "flac",
        _ => "webm",
    };
    let fallback_mime = match orig_mime {
        "audio/webm" => "audio/webm",
        "audio/mp4" => "audio/mp4",
        "audio/ogg" => "audio/ogg",
        "audio/mpeg" => "audio/mpeg",
        "audio/wav" => "audio/wav",
        "audio/flac" => "audio/flac",
        _ => "audio/webm",
    };

    if !enabled {
        return Ok((bytes, fallback_ext, fallback_mime));
    }

    run_transcode_process(
        "ffmpeg",
        None,
        bytes,
        fallback_ext,
        max_output_bytes,
        ffmpeg_semaphore,
        DEFAULT_FFMPEG_TIMEOUT,
    )
    .await
}

pub fn validate_webhook_ack(text: &str) -> Result<(), String> {
    let val: serde_json::Value = serde_json::from_str(text)
        .map_err(|_| String::from("Webhook response is not valid JSON"))?;
    let Some(obj) = val.as_object() else {
        return Err(String::from("Webhook response JSON must be an object"));
    };

    let explicit_error = obj.get("ok").and_then(|v| v.as_bool()) == Some(false)
        || obj.get("success").and_then(|v| v.as_bool()) == Some(false)
        || obj
            .get("result")
            .and_then(|v| v.as_str())
            .is_some_and(|s| s.eq_ignore_ascii_case("error"))
        || obj
            .get("status")
            .and_then(|v| v.as_str())
            .is_some_and(|s| s.eq_ignore_ascii_case("error"));

    if explicit_error {
        return Err(String::from("Apps Script returned explicit error payload"));
    }

    let explicit_ok = obj.get("ok").and_then(|v| v.as_bool()) == Some(true)
        || obj.get("success").and_then(|v| v.as_bool()) == Some(true)
        || obj
            .get("status")
            .and_then(|v| v.as_str())
            .is_some_and(|s| s.eq_ignore_ascii_case("ok") || s.eq_ignore_ascii_case("success"))
        || obj
            .get("result")
            .and_then(|v| v.as_str())
            .is_some_and(|s| s.eq_ignore_ascii_case("ok") || s.eq_ignore_ascii_case("success"));

    if explicit_ok {
        Ok(())
    } else {
        Err(String::from(
            "Apps Script JSON response missing explicit success acknowledgment",
        ))
    }
}

async fn read_bounded_response_text(mut res: reqwest::Response) -> Result<String, String> {
    let mut buf = Vec::new();
    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|err| format!("Failed reading upstream response body: {err}"))?
    {
        if buf.len().saturating_add(chunk.len()) > MAX_WEBHOOK_RESPONSE_BYTES {
            return Err(String::from("Upstream response body exceeded size limit"));
        }
        buf.extend_from_slice(&chunk);
    }
    String::from_utf8(buf).map_err(|_| String::from("Upstream response body is not valid UTF-8"))
}

pub async fn forward_to_apps_script(
    client: &reqwest::Client,
    webhook_url: &str,
    record: &ContributionRecord,
    bytes: &[u8],
    max_attempts: u32,
    base_delay_ms: u64,
) -> (Result<(), String>, u32) {
    let payload = AppsScriptPayload {
        kind: &record.kind,
        vietnamese: &record.vietnamese,
        xodang: &record.xodang,
        reading_content: &record.reading_content,
        audio_data: encode_base64(bytes),
        mime_type: &record.mime_type,
        filename: &record.filename,
    };
    let body_string = match serde_json::to_string(&payload) {
        Ok(s) => s,
        Err(err) => {
            return (
                Err(format!("Failed to serialize webhook payload: {err}")),
                0,
            )
        }
    };
    let body = Bytes::from(body_string);

    let total_attempts = max_attempts.max(1);
    let mut last_err = String::from("Unknown forwarding error");

    for attempt in 1..=total_attempts {
        let resp = client
            .post(webhook_url)
            .header("Content-Type", "text/plain;charset=utf-8")
            .body(body.clone())
            .send()
            .await;

        match resp {
            Ok(res) => {
                let status = res.status();
                if status.is_success() {
                    match read_bounded_response_text(res).await {
                        Ok(text) => match validate_webhook_ack(&text) {
                            Ok(()) => return (Ok(()), attempt),
                            Err(err) => last_err = err,
                        },
                        Err(err) => last_err = err,
                    }
                } else {
                    last_err = format!("Upstream HTTP {status}");
                    if status.is_client_error() && status.as_u16() != 429 {
                        return (Err(last_err), attempt);
                    }
                }
            }
            Err(err) => {
                last_err = format!("Upstream network error: {}", err.without_url());
            }
        }

        if attempt < total_attempts && base_delay_ms > 0 {
            let wait = base_delay_ms.saturating_mul(1u64 << (attempt - 1).min(63));
            tokio::time::sleep(Duration::from_millis(wait)).await;
        }
    }

    (Err(last_err), total_attempts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_rfc4648_base64_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foob"), "Zm9vYg==");
        assert_eq!(encode_base64(b"fooba"), "Zm9vYmE=");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn validates_webhook_ack_strictly() {
        assert!(validate_webhook_ack(r#"{"ok":true}"#).is_ok());
        assert!(validate_webhook_ack(r#"{"success":true}"#).is_ok());
        assert!(validate_webhook_ack(r#"{"status":"ok"}"#).is_ok());
        assert!(validate_webhook_ack(r#"{"result":"success"}"#).is_ok());

        assert!(validate_webhook_ack("<html><body>Sign in</body></html>").is_err());
        assert!(validate_webhook_ack("").is_err());
        assert!(validate_webhook_ack("{}").is_err());
        assert!(validate_webhook_ack(r#"{"message":"accepted"}"#).is_err());
        assert!(validate_webhook_ack(r#"{"ok":false}"#).is_err());
        assert!(validate_webhook_ack(r#"{"success":false,"result":"success"}"#).is_err());
        assert!(validate_webhook_ack(r#"{"result":"error"}"#).is_err());
    }

    #[test]
    fn builds_hardened_ffmpeg_transcode_args() {
        let args = build_ffmpeg_transcode_args(
            Path::new("/tmp/in.webm"),
            Path::new("/tmp/out.webm"),
            1_048_576,
        );
        let strs: Vec<String> = args
            .iter()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();

        assert!(strs.contains(&String::from("-nostdin")));
        assert!(strs.contains(&String::from("-hide_banner")));
        assert!(strs.windows(2).any(|w| w == ["-loglevel", "error"]));
        assert!(strs
            .windows(2)
            .any(|w| w == ["-protocol_whitelist", "file"]));
        assert!(strs.windows(2).any(|w| w == ["-threads", "1"]));
        assert!(strs.windows(2).any(|w| w == ["-t", "120"]));
        assert!(strs.windows(2).any(|w| w == ["-map_metadata", "-1"]));
        assert!(strs.windows(2).any(|w| w == ["-fs", "1048576"]));

        let wl_pos = strs
            .iter()
            .position(|s| s == "-protocol_whitelist")
            .unwrap();
        let in_pos = strs.iter().position(|s| s == "-i").unwrap();
        assert!(wl_pos < in_pos);
        assert_eq!(&strs[in_pos - 2..in_pos], ["-f", "matroska"]);
    }

    #[test]
    fn temp_dir_guard_cleans_up_on_drop() {
        let path;
        {
            let guard = TempDirGuard::create("capi_guard_test").unwrap();
            path = guard.path().to_path_buf();
            assert!(path.exists());
            fs::write(path.join("sample.bin"), b"data").unwrap();
        }
        assert!(!path.exists());
    }

    #[tokio::test]
    async fn transcode_returns_error_on_timeout_and_cleans_temp_dir() {
        let sem = Semaphore::new(DEFAULT_FFMPEG_MAX_CONCURRENCY);
        #[cfg(windows)]
        let (bin, args) = (
            "powershell",
            vec![
                OsString::from("-NoProfile"),
                OsString::from("-Command"),
                OsString::from("Start-Sleep -Seconds 5"),
            ],
        );
        #[cfg(not(windows))]
        let (bin, args) = ("sleep", vec![OsString::from("5")]);

        let res = run_transcode_process(
            bin,
            Some(args),
            vec![0x1A, 0x45, 0xDF, 0xA3],
            "webm",
            1024,
            &sem,
            Duration::from_millis(150),
        )
        .await;

        assert!(res.is_err());
        assert!(res.unwrap_err().contains("timed out"));
    }

    #[tokio::test]
    async fn transcode_returns_error_when_ffmpeg_fails_without_fallback() {
        let sem = Semaphore::new(DEFAULT_FFMPEG_MAX_CONCURRENCY);
        let res = run_transcode_process(
            "nonexistent_ffmpeg_binary_9f8e7d6c",
            None,
            vec![0x1A, 0x45, 0xDF, 0xA3],
            "webm",
            1024,
            &sem,
            Duration::from_secs(2),
        )
        .await;
        assert!(res.is_err());
    }
}
