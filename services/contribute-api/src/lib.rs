pub mod forwarder;
pub mod storage;
pub mod validation;

use crate::forwarder::{
    forward_to_apps_script, maybe_transcode_opus, DEFAULT_FFMPEG_MAX_CONCURRENCY,
};
use crate::storage::{
    now_millis, ContributionRecord, LocalStore, StoreError, DEFAULT_MAX_UPLOAD_DISK_BYTES,
};
use crate::validation::{
    detect_audio_format, max_chars_for_field, sanitize_filename, validate_contribution_fields,
    DEFAULT_MAX_UPLOAD_BYTES,
};
use axum::extract::multipart::Field;
use axum::extract::{ConnectInfo, DefaultBodyLimit, FromRequestParts, Multipart, Request, State};
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::convert::Infallible;
use std::env;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;
use tower_http::cors::{AllowOrigin, CorsLayer};

pub const DEFAULT_RATE_LIMIT_MAX_KEYS: usize = 10_000;
pub const DEFAULT_MAX_CONCURRENT_FORWARDS: usize = 16;
pub const DEFAULT_MAX_CONCURRENT_REQUESTS: usize = 64;
pub const DEFAULT_REQUEST_TIMEOUT_SECS: u64 = 30;
const MAX_IP_HEADER_TOKEN_LEN: usize = 64;
const MAX_RATE_LIMIT_KEY_LEN: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ForwardMode {
    Async,
    Sync,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrustedProxy {
    V4 { network: u32, mask: u32 },
    V6 { network: u128, mask: u128 },
}

fn canonical_ip(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V4(v4) => IpAddr::V4(v4),
        IpAddr::V6(v6) => {
            let s = v6.segments();
            if s[0] == 0 && s[1] == 0 && s[2] == 0 && s[3] == 0 && s[4] == 0 && s[5] == 0xffff {
                IpAddr::V4(Ipv4Addr::new(
                    (s[6] >> 8) as u8,
                    (s[6] & 0xff) as u8,
                    (s[7] >> 8) as u8,
                    (s[7] & 0xff) as u8,
                ))
            } else {
                IpAddr::V6(v6)
            }
        }
    }
}

impl TrustedProxy {
    pub fn parse(raw: &str) -> Option<Self> {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_IP_HEADER_TOKEN_LEN {
            return None;
        }
        if let Some((ip_part, prefix_part)) = trimmed.split_once('/') {
            let prefix = prefix_part.trim().parse::<u8>().ok()?;
            match ip_part.trim().parse::<IpAddr>().ok()? {
                IpAddr::V4(v4) => {
                    if prefix > 32 {
                        return None;
                    }
                    let mask = if prefix == 0 {
                        0
                    } else {
                        !0u32 << (32 - prefix)
                    };
                    Some(Self::V4 {
                        network: u32::from(v4) & mask,
                        mask,
                    })
                }
                IpAddr::V6(v6) => {
                    if prefix > 128 {
                        return None;
                    }
                    let mask = if prefix == 0 {
                        0
                    } else {
                        !0u128 << (128 - prefix)
                    };
                    Some(Self::V6 {
                        network: u128::from(v6) & mask,
                        mask,
                    })
                }
            }
        } else {
            let ip = canonical_ip(trimmed.parse::<IpAddr>().ok()?);
            match ip {
                IpAddr::V4(v4) => Some(Self::V4 {
                    network: u32::from(v4),
                    mask: !0u32,
                }),
                IpAddr::V6(v6) => Some(Self::V6 {
                    network: u128::from(v6),
                    mask: !0u128,
                }),
            }
        }
    }

    pub fn parse_list(raw: &str) -> Vec<Self> {
        raw.split(',').filter_map(Self::parse).collect()
    }

    pub fn matches(&self, ip: IpAddr) -> bool {
        match (*self, canonical_ip(ip)) {
            (Self::V4 { network, mask }, IpAddr::V4(v4)) => (u32::from(v4) & mask) == network,
            (Self::V6 { network, mask }, IpAddr::V6(v6)) => (u128::from(v6) & mask) == network,
            _ => false,
        }
    }
}

fn is_trusted_proxy(ip: IpAddr, trusted_proxies: &[TrustedProxy]) -> bool {
    trusted_proxies.iter().any(|entry| entry.matches(ip))
}

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub port: u16,
    pub allowed_origins: Vec<String>,
    pub trusted_proxies: Vec<TrustedProxy>,
    pub data_dir: PathBuf,
    pub max_upload_bytes: usize,
    pub max_upload_disk_bytes: u64,
    pub apps_script_webhook_url: Option<String>,
    pub forward_mode: ForwardMode,
    pub transcode_before_forward: bool,
    pub rate_limit_per_min: usize,
    pub rate_limit_max_keys: usize,
    pub forward_max_attempts: u32,
    pub forward_retry_base_ms: u64,
    pub max_concurrent_forwards: usize,
    pub max_concurrent_requests: usize,
    pub request_timeout_secs: u64,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let port = env::var("PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(8080);

        let allowed_origins = env::var("ALLOWED_ORIGINS")
            .unwrap_or_default()
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty() && s != "*")
            .collect();

        let trusted_proxies = env::var("TRUSTED_PROXIES")
            .ok()
            .map(|v| TrustedProxy::parse_list(&v))
            .unwrap_or_default();

        let data_dir = env::var("DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("./data"));

        let max_upload_bytes = env::var("MAX_UPLOAD_BYTES")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(DEFAULT_MAX_UPLOAD_BYTES);

        let max_upload_disk_bytes = env::var("MAX_UPLOAD_DISK_BYTES")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(DEFAULT_MAX_UPLOAD_DISK_BYTES);

        let apps_script_webhook_url = env::var("APPS_SCRIPT_WEBHOOK_URL")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());

        let forward_mode = match env::var("FORWARD_MODE").as_deref() {
            Ok("sync") | Ok("SYNC") => ForwardMode::Sync,
            _ => ForwardMode::Async,
        };

        let transcode_before_forward = matches!(
            env::var("TRANSCODE_BEFORE_FORWARD").as_deref(),
            Ok("true") | Ok("1") | Ok("TRUE")
        );

        let rate_limit_per_min = env::var("RATE_LIMIT_PER_MIN")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(60);

        let rate_limit_max_keys = env::var("RATE_LIMIT_MAX_KEYS")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(DEFAULT_RATE_LIMIT_MAX_KEYS);

        let forward_max_attempts = env::var("FORWARD_MAX_ATTEMPTS")
            .ok()
            .and_then(|v| v.parse::<u32>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(3);

        let forward_retry_base_ms = env::var("FORWARD_RETRY_BASE_MS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(500);

        let max_concurrent_forwards = env::var("MAX_CONCURRENT_FORWARDS")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(DEFAULT_MAX_CONCURRENT_FORWARDS);

        let max_concurrent_requests = env::var("MAX_CONCURRENT_REQUESTS")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(DEFAULT_MAX_CONCURRENT_REQUESTS);

        let request_timeout_secs = env::var("REQUEST_TIMEOUT_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(DEFAULT_REQUEST_TIMEOUT_SECS);

        Self {
            port,
            allowed_origins,
            trusted_proxies,
            data_dir,
            max_upload_bytes,
            max_upload_disk_bytes,
            apps_script_webhook_url,
            forward_mode,
            transcode_before_forward,
            rate_limit_per_min,
            rate_limit_max_keys,
            forward_max_attempts,
            forward_retry_base_ms,
            max_concurrent_forwards,
            max_concurrent_requests,
            request_timeout_secs,
        }
    }
}

pub struct RateLimiter {
    limit_per_min: usize,
    max_keys: usize,
    buckets: Mutex<HashMap<String, VecDeque<Instant>>>,
}

impl RateLimiter {
    pub fn new(limit_per_min: usize) -> Self {
        Self::with_max_keys(limit_per_min, DEFAULT_RATE_LIMIT_MAX_KEYS)
    }

    pub fn with_max_keys(limit_per_min: usize, max_keys: usize) -> Self {
        Self {
            limit_per_min,
            max_keys: max_keys.max(1),
            buckets: Mutex::new(HashMap::new()),
        }
    }

    pub fn allow(&self, key: &str) -> bool {
        self.allow_at(key, Instant::now())
    }

    pub fn allow_at(&self, key: &str, now: Instant) -> bool {
        if self.limit_per_min == 0 {
            return true;
        }
        if key.is_empty() || key.len() > MAX_RATE_LIMIT_KEY_LEN {
            return false;
        }
        let window = Duration::from_secs(60);
        let mut guard = match self.buckets.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };

        if !guard.contains_key(key) && guard.len() >= self.max_keys {
            guard.retain(|_, entries| {
                while let Some(&front) = entries.front() {
                    if now.saturating_duration_since(front) > window {
                        entries.pop_front();
                    } else {
                        break;
                    }
                }
                !entries.is_empty()
            });
            if guard.len() >= self.max_keys {
                return false;
            }
        }

        let entries = guard.entry(key.to_string()).or_default();
        while let Some(&front) = entries.front() {
            if now.saturating_duration_since(front) > window {
                entries.pop_front();
            } else {
                break;
            }
        }
        if entries.len() >= self.limit_per_min {
            return false;
        }
        entries.push_back(now);
        true
    }

    pub fn bucket_count(&self) -> usize {
        let guard = match self.buckets.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard.len()
    }
}

pub struct AppState {
    pub config: AppConfig,
    pub store: LocalStore,
    pub http_client: reqwest::Client,
    pub limiter: RateLimiter,
    pub id_counter: AtomicU64,
    pub forward_semaphore: Arc<Semaphore>,
    pub ffmpeg_semaphore: Arc<Semaphore>,
    pub request_semaphore: Arc<Semaphore>,
}

impl AppState {
    pub fn new(config: AppConfig) -> Self {
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self::with_http_client(config, http_client)
    }

    pub fn with_http_client(config: AppConfig, http_client: reqwest::Client) -> Self {
        let store = LocalStore::with_quota(config.data_dir.clone(), config.max_upload_disk_bytes);
        let limiter =
            RateLimiter::with_max_keys(config.rate_limit_per_min, config.rate_limit_max_keys);
        let forward_semaphore = Arc::new(Semaphore::new(config.max_concurrent_forwards.max(1)));
        let ffmpeg_semaphore = Arc::new(Semaphore::new(DEFAULT_FFMPEG_MAX_CONCURRENCY));
        let request_semaphore = Arc::new(Semaphore::new(config.max_concurrent_requests.max(1)));
        Self {
            config,
            store,
            http_client,
            limiter,
            id_counter: AtomicU64::new(1),
            forward_semaphore,
            ffmpeg_semaphore,
            request_semaphore,
        }
    }

    fn next_id(&self) -> String {
        let seq = self.id_counter.fetch_add(1, Ordering::Relaxed);
        format!("{}_{}", now_millis(), seq)
    }
}

pub struct OptionalPeerIp(pub Option<IpAddr>);

impl<S> FromRequestParts<S> for OptionalPeerIp
where
    S: Send + Sync,
{
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let ip = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .map(|info| info.0.ip());
        Ok(Self(ip))
    }
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    queued: usize,
}

#[derive(Serialize)]
struct ErrorResponse {
    success: bool,
    code: &'static str,
    message: &'static str,
}

#[derive(Serialize)]
struct ContributionResponse {
    success: bool,
    id: String,
    filename: String,
    size: usize,
    #[serde(rename = "syncStatus")]
    sync_status: String,
    message: String,
}

fn json_error(
    status: StatusCode,
    code: &'static str,
    public_message: &'static str,
    internal_detail: Option<&str>,
) -> Response {
    if let Some(detail) = internal_detail {
        eprintln!("[contribute-api] {status} {code}: {detail}");
    }
    (
        status,
        Json(ErrorResponse {
            success: false,
            code,
            message: public_message,
        }),
    )
        .into_response()
}

pub fn extract_client_key(
    peer_ip: Option<IpAddr>,
    headers: &HeaderMap,
    trusted_proxies: &[TrustedProxy],
) -> String {
    let Some(raw_peer) = peer_ip else {
        return String::from("unknown");
    };
    let peer = canonical_ip(raw_peer);
    if !is_trusted_proxy(peer, trusted_proxies) {
        return peer.to_string();
    }

    for value in headers.get_all("x-forwarded-for").iter().rev() {
        let Ok(xff) = value.to_str() else {
            return peer.to_string();
        };
        for part in xff.rsplit(',') {
            let token = part.trim();
            if token.is_empty() || token.len() > MAX_IP_HEADER_TOKEN_LEN {
                return peer.to_string();
            }
            let Ok(parsed) = token.parse::<IpAddr>() else {
                return peer.to_string();
            };
            let ip = canonical_ip(parsed);
            if !is_trusted_proxy(ip, trusted_proxies) {
                return ip.to_string();
            }
        }
    }

    peer.to_string()
}

enum TextFieldError {
    TooLong,
    Invalid(String),
}

async fn read_bounded_text(
    field: &mut Field<'_>,
    max_chars: usize,
) -> Result<String, TextFieldError> {
    let max_bytes = max_chars.saturating_mul(4);
    let mut buf = Vec::new();
    loop {
        match field.chunk().await {
            Ok(Some(chunk)) => {
                if buf.len().saturating_add(chunk.len()) > max_bytes {
                    return Err(TextFieldError::TooLong);
                }
                buf.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(err) => return Err(TextFieldError::Invalid(err.to_string())),
        }
    }
    let text = String::from_utf8(buf).map_err(|err| TextFieldError::Invalid(err.to_string()))?;
    if text.chars().count() > max_chars {
        return Err(TextFieldError::TooLong);
    }
    Ok(text)
}

async fn health_handler(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let queued = state.store.count_queued().await.unwrap_or(0);
    (
        StatusCode::OK,
        Json(HealthResponse {
            status: "ok",
            queued,
        }),
    )
}

async fn create_contribution_handler(
    State(state): State<Arc<AppState>>,
    OptionalPeerIp(peer_ip): OptionalPeerIp,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Response {
    let client_key = extract_client_key(peer_ip, &headers, &state.config.trusted_proxies);
    if !state.limiter.allow(&client_key) {
        return json_error(
            StatusCode::TOO_MANY_REQUESTS,
            "RATE_LIMITED",
            "Quá nhiều yêu cầu từ địa chỉ này. Vui lòng thử lại sau ít phút.",
            None,
        );
    }

    let mut kind = String::from("vocab");
    let mut vietnamese = String::new();
    let mut xodang = String::new();
    let mut reading_content = String::new();
    let mut raw_filename = String::new();
    let mut audio_bytes: Option<Vec<u8>> = None;

    loop {
        let next_field = match multipart.next_field().await {
            Ok(opt) => opt,
            Err(err) => {
                let msg = err.to_string();
                let (status, code, public_msg) = if msg.to_ascii_lowercase().contains("limit") {
                    (
                        StatusCode::PAYLOAD_TOO_LARGE,
                        "PAYLOAD_TOO_LARGE",
                        "Dữ liệu tải lên vượt quá giới hạn cho phép.",
                    )
                } else {
                    (
                        StatusCode::BAD_REQUEST,
                        "INVALID_MULTIPART",
                        "Dữ liệu tải lên không hợp lệ.",
                    )
                };
                return json_error(status, code, public_msg, Some(&msg));
            }
        };

        let Some(mut field) = next_field else {
            break;
        };

        let field_name = field.name().unwrap_or("").to_string();
        if field_name == "audio" {
            if raw_filename.is_empty() {
                if let Some(name) = field.file_name() {
                    if let Some(limit) = max_chars_for_field("filename") {
                        raw_filename = name.chars().take(limit).collect();
                    }
                }
            }
            let mut buf = Vec::new();
            loop {
                match field.chunk().await {
                    Ok(Some(chunk)) => {
                        if buf.len().saturating_add(chunk.len()) > state.config.max_upload_bytes {
                            return json_error(
                                StatusCode::PAYLOAD_TOO_LARGE,
                                "AUDIO_TOO_LARGE",
                                "File âm thanh vượt quá giới hạn cho phép.",
                                None,
                            );
                        }
                        buf.extend_from_slice(&chunk);
                    }
                    Ok(None) => break,
                    Err(err) => {
                        let msg = err.to_string();
                        let (status, code, public_msg) =
                            if msg.to_ascii_lowercase().contains("limit") {
                                (
                                    StatusCode::PAYLOAD_TOO_LARGE,
                                    "AUDIO_TOO_LARGE",
                                    "File âm thanh vượt quá giới hạn cho phép.",
                                )
                            } else {
                                (
                                    StatusCode::BAD_REQUEST,
                                    "AUDIO_READ_FAILED",
                                    "Không thể đọc dữ liệu âm thanh.",
                                )
                            };
                        return json_error(status, code, public_msg, Some(&msg));
                    }
                }
            }
            audio_bytes = Some(buf);
        } else if let Some(limit) = max_chars_for_field(&field_name) {
            let text = match read_bounded_text(&mut field, limit).await {
                Ok(t) => t,
                Err(TextFieldError::TooLong) => {
                    return json_error(
                        StatusCode::BAD_REQUEST,
                        "FIELD_TOO_LONG",
                        "Trường văn bản vượt quá độ dài cho phép.",
                        Some(&field_name),
                    );
                }
                Err(TextFieldError::Invalid(detail)) => {
                    return json_error(
                        StatusCode::BAD_REQUEST,
                        "INVALID_FIELD",
                        "Không thể đọc trường dữ liệu gửi lên.",
                        Some(&format!("{field_name}: {detail}")),
                    );
                }
            };
            match field_name.as_str() {
                "type" => kind = text,
                "vietnamese" => vietnamese = text,
                "xodang" => xodang = text,
                "readingContent" => reading_content = text,
                "filename" => raw_filename = text,
                _ => {}
            }
        }
    }

    if let Err(err) = validate_contribution_fields(&kind, &vietnamese, &xodang) {
        return json_error(
            StatusCode::BAD_REQUEST,
            "VALIDATION_FAILED",
            "Dữ liệu đóng góp không hợp lệ hoặc thiếu trường bắt buộc.",
            Some(err),
        );
    }

    let Some(raw_bytes) = audio_bytes else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "MISSING_AUDIO",
            "Thiếu file âm thanh trong yêu cầu.",
            None,
        );
    };

    if raw_bytes.is_empty() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "EMPTY_AUDIO",
            "File âm thanh rỗng.",
            None,
        );
    }

    let Some(detected) = detect_audio_format(&raw_bytes) else {
        return json_error(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "UNSUPPORTED_AUDIO_FORMAT",
            "Định dạng file âm thanh không hợp lệ hoặc sai magic bytes.",
            None,
        );
    };

    let forward_permit = if state.config.apps_script_webhook_url.is_some() {
        match state.forward_semaphore.clone().try_acquire_owned() {
            Ok(permit) => Some(permit),
            Err(_) => {
                return json_error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "FORWARD_QUEUE_FULL",
                    "Hệ thống đang bận xử lý đóng góp khác. Vui lòng thử lại sau.",
                    Some("Forward semaphore saturated"),
                );
            }
        }
    } else {
        None
    };

    let (final_bytes, final_ext, final_mime) = match maybe_transcode_opus(
        raw_bytes,
        detected.extension,
        detected.mime_type,
        state.config.transcode_before_forward,
        state.config.max_upload_bytes,
        &state.ffmpeg_semaphore,
    )
    .await
    {
        Ok(result) => result,
        Err(err) => {
            return json_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "AUDIO_PROCESSING_FAILED",
                "Không thể xử lý tệp âm thanh gửi lên.",
                Some(&err),
            );
        }
    };

    let id = state.next_id();
    let fallback_name = if !vietnamese.trim().is_empty() {
        vietnamese.as_str()
    } else if !reading_content.trim().is_empty() {
        reading_content.as_str()
    } else {
        "audio"
    };
    let name_source = if raw_filename.trim().is_empty() {
        fallback_name
    } else {
        raw_filename.as_str()
    };
    let safe_stem = sanitize_filename(name_source);
    let final_filename = format!("{safe_stem}_{id}.{final_ext}");
    let stored_path = state
        .store
        .uploads_dir()
        .join(&final_filename)
        .to_string_lossy()
        .to_string();

    let ts = now_millis();
    let initial_status = if state.config.apps_script_webhook_url.is_some() {
        "queued"
    } else {
        "stored"
    };

    let record = ContributionRecord {
        id: id.clone(),
        kind: kind.trim().to_string(),
        vietnamese: vietnamese.trim().to_string(),
        xodang: xodang.trim().to_string(),
        reading_content: reading_content.trim().to_string(),
        filename: final_filename.clone(),
        mime_type: final_mime.to_string(),
        size: final_bytes.len(),
        stored_path,
        sync_status: initial_status.to_string(),
        attempts: 0,
        last_error: None,
        created_at_ms: ts,
        updated_at_ms: ts,
    };

    if let Err(err) = state.store.save_upload(&record, &final_bytes).await {
        return match err {
            StoreError::QuotaExceeded => json_error(
                StatusCode::INSUFFICIENT_STORAGE,
                "STORAGE_QUOTA_EXCEEDED",
                "Bộ nhớ lưu trữ tạm đã đầy. Vui lòng thử lại sau.",
                Some("Upload disk quota exceeded"),
            ),
            StoreError::Io(detail) => json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "STORAGE_ERROR",
                "Không thể lưu trữ đóng góp lúc này.",
                Some(&detail),
            ),
        };
    }

    let Some(webhook_url) = state.config.apps_script_webhook_url.clone() else {
        return (
            StatusCode::OK,
            Json(ContributionResponse {
                success: true,
                id,
                filename: final_filename,
                size: final_bytes.len(),
                sync_status: String::from("stored"),
                message: String::from("Đã lưu đóng góp thành công."),
            }),
        )
            .into_response();
    };

    match state.config.forward_mode {
        ForwardMode::Sync => {
            let (res, attempts) = forward_to_apps_script(
                &state.http_client,
                &webhook_url,
                &record,
                &final_bytes,
                state.config.forward_max_attempts,
                state.config.forward_retry_base_ms,
            )
            .await;

            match res {
                Ok(()) => {
                    let _ = state
                        .store
                        .update_status(&id, "synced", attempts, None)
                        .await;
                    (
                        StatusCode::OK,
                        Json(ContributionResponse {
                            success: true,
                            id,
                            filename: final_filename,
                            size: final_bytes.len(),
                            sync_status: String::from("synced"),
                            message: String::from("Đã nhận và đồng bộ đóng góp lên Google Sheet."),
                        }),
                    )
                        .into_response()
                }
                Err(err) => {
                    let _ = state
                        .store
                        .update_status(&id, "failed", attempts, Some(err.clone()))
                        .await;
                    json_error(
                        StatusCode::BAD_GATEWAY,
                        "UPSTREAM_SYNC_FAILED",
                        "Đã lưu dự phòng nhưng không thể đồng bộ lên máy chủ đích.",
                        Some(&err),
                    )
                }
            }
        }
        ForwardMode::Async => {
            let bg_state = Arc::clone(&state);
            let bg_record = record.clone();
            let bg_id = id.clone();
            tokio::spawn(async move {
                let _permit = forward_permit;
                let (res, attempts) = forward_to_apps_script(
                    &bg_state.http_client,
                    &webhook_url,
                    &bg_record,
                    &final_bytes,
                    bg_state.config.forward_max_attempts,
                    bg_state.config.forward_retry_base_ms,
                )
                .await;
                match res {
                    Ok(()) => {
                        let _ = bg_state
                            .store
                            .update_status(&bg_id, "synced", attempts, None)
                            .await;
                    }
                    Err(err) => {
                        let _ = bg_state
                            .store
                            .update_status(&bg_id, "failed", attempts, Some(err))
                            .await;
                    }
                }
            });

            (
                StatusCode::ACCEPTED,
                Json(ContributionResponse {
                    success: true,
                    id,
                    filename: final_filename,
                    size: record.size,
                    sync_status: String::from("queued"),
                    message: String::from("Đã nhận đóng góp và đang đồng bộ sang Google Sheet."),
                }),
            )
                .into_response()
        }
    }
}

async fn security_headers_middleware(req: Request, next: Next) -> Response {
    let mut res = next.run(req).await;
    let headers = res.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

async fn request_guard_middleware(
    State(state): State<Arc<AppState>>,
    req: Request,
    next: Next,
) -> Response {
    let Ok(_permit) = state.request_semaphore.clone().try_acquire_owned() else {
        return json_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "SERVER_BUSY",
            "Hệ thống đang quá tải. Vui lòng thử lại sau.",
            Some("Request concurrency limit reached"),
        );
    };
    let timeout = Duration::from_secs(state.config.request_timeout_secs.max(1));
    match tokio::time::timeout(timeout, next.run(req)).await {
        Ok(res) => res,
        Err(_) => json_error(
            StatusCode::REQUEST_TIMEOUT,
            "REQUEST_TIMEOUT",
            "Yêu cầu xử lý quá thời gian cho phép.",
            Some("Request timed out"),
        ),
    }
}

fn build_cors_layer(allowed_origins: &[String]) -> CorsLayer {
    let parsed: Vec<HeaderValue> = allowed_origins
        .iter()
        .map(|origin| origin.trim())
        .filter(|origin| {
            !origin.is_empty()
                && *origin != "*"
                && (origin.starts_with("https://") || origin.starts_with("http://"))
        })
        .filter_map(|origin| origin.parse::<HeaderValue>().ok())
        .collect();

    CorsLayer::new()
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT])
        .allow_origin(AllowOrigin::list(parsed))
}

pub fn build_router(state: Arc<AppState>) -> Router {
    let body_limit = state.config.max_upload_bytes.saturating_add(512 * 1024);
    let cors = build_cors_layer(&state.config.allowed_origins);
    Router::new()
        .route("/health", get(health_handler))
        .route("/api/contributions", post(create_contribution_handler))
        .layer(DefaultBodyLimit::max(body_limit))
        .layer(middleware::from_fn_with_state(
            Arc::clone(&state),
            request_guard_middleware,
        ))
        .layer(cors)
        .layer(middleware::from_fn(security_headers_middleware))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv6Addr;
    use std::sync::atomic::AtomicUsize;
    use tokio::net::TcpListener;

    fn test_temp_dir(label: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!("capi_test_{}_{}", label, now_millis()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn test_client() -> reqwest::Client {
        reqwest::Client::builder().no_proxy().build().unwrap()
    }

    async fn spawn_test_server(
        config: AppConfig,
    ) -> (String, Arc<AppState>, tokio::task::JoinHandle<()>) {
        let state = Arc::new(AppState::with_http_client(config, test_client()));
        let app = build_router(Arc::clone(&state));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = tokio::spawn(async move {
            let _ = axum::serve(
                listener,
                app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await;
        });
        (format!("http://{addr}"), state, handle)
    }

    async fn spawn_mock_webhook(
        fail_until: usize,
        permanent_fail: bool,
    ) -> (
        String,
        Arc<Mutex<Vec<serde_json::Value>>>,
        tokio::task::JoinHandle<()>,
    ) {
        let received = Arc::new(Mutex::new(Vec::new()));
        let attempts = Arc::new(AtomicUsize::new(0));
        let recv_clone = Arc::clone(&received);
        let att_clone = Arc::clone(&attempts);

        let app = Router::new().route(
            "/exec",
            post(move |body: String| {
                let recv_inner = Arc::clone(&recv_clone);
                let att_inner = Arc::clone(&att_clone);
                async move {
                    let count = att_inner.fetch_add(1, Ordering::SeqCst) + 1;
                    if permanent_fail || count <= fail_until {
                        return (
                            StatusCode::SERVICE_UNAVAILABLE,
                            "temporary secret upstream error trace",
                        )
                            .into_response();
                    }
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&body) {
                        recv_inner.lock().unwrap().push(val);
                    }
                    (StatusCode::OK, r#"{"result":"success"}"#).into_response()
                }
            }),
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        (format!("http://{addr}/exec"), received, handle)
    }

    async fn spawn_custom_webhook(
        status: StatusCode,
        response_body: &'static str,
    ) -> (String, tokio::task::JoinHandle<()>) {
        let app = Router::new().route(
            "/exec",
            post(move || async move { (status, response_body).into_response() }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        (format!("http://{addr}/exec"), handle)
    }

    fn base_config(dir: PathBuf, webhook: Option<String>) -> AppConfig {
        AppConfig {
            port: 0,
            allowed_origins: vec![String::from("https://umnuar.github.io")],
            trusted_proxies: Vec::new(),
            data_dir: dir,
            max_upload_bytes: 2048,
            max_upload_disk_bytes: DEFAULT_MAX_UPLOAD_DISK_BYTES,
            apps_script_webhook_url: webhook,
            forward_mode: ForwardMode::Sync,
            transcode_before_forward: false,
            rate_limit_per_min: 60,
            rate_limit_max_keys: DEFAULT_RATE_LIMIT_MAX_KEYS,
            forward_max_attempts: 3,
            forward_retry_base_ms: 10,
            max_concurrent_forwards: DEFAULT_MAX_CONCURRENT_FORWARDS,
            max_concurrent_requests: DEFAULT_MAX_CONCURRENT_REQUESTS,
            request_timeout_secs: DEFAULT_REQUEST_TIMEOUT_SECS,
        }
    }

    #[tokio::test]
    async fn health_security_headers_and_cors_preflight_work() {
        let dir = test_temp_dir("health_cors");
        let (base_url, _state, handle) = spawn_test_server(base_config(dir.clone(), None)).await;
        let client = test_client();

        let health = client
            .get(format!("{base_url}/health"))
            .send()
            .await
            .unwrap();
        assert_eq!(health.status(), 200);
        assert_eq!(
            health
                .headers()
                .get(header::X_CONTENT_TYPE_OPTIONS)
                .and_then(|v| v.to_str().ok()),
            Some("nosniff")
        );
        assert_eq!(
            health
                .headers()
                .get(header::CACHE_CONTROL)
                .and_then(|v| v.to_str().ok()),
            Some("no-store")
        );
        let body: serde_json::Value = health.json().await.unwrap();
        assert_eq!(body["status"], "ok");
        assert_eq!(body["queued"], 0);

        let preflight = client
            .request(Method::OPTIONS, format!("{base_url}/api/contributions"))
            .header("Origin", "https://umnuar.github.io")
            .header("Access-Control-Request-Method", "POST")
            .send()
            .await
            .unwrap();
        assert_eq!(preflight.status(), 200);
        assert_eq!(
            preflight
                .headers()
                .get("access-control-allow-origin")
                .and_then(|v| v.to_str().ok()),
            Some("https://umnuar.github.io")
        );

        handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn cors_denies_cross_origin_by_default_when_allowed_origins_empty() {
        let dir = test_temp_dir("cors_closed");
        let mut cfg = base_config(dir.clone(), None);
        cfg.allowed_origins = Vec::new();
        let (base_url, _state, handle) = spawn_test_server(cfg).await;
        let client = test_client();

        let preflight = client
            .request(Method::OPTIONS, format!("{base_url}/api/contributions"))
            .header("Origin", "https://evil.example")
            .header("Access-Control-Request-Method", "POST")
            .send()
            .await
            .unwrap();
        assert!(preflight
            .headers()
            .get("access-control-allow-origin")
            .is_none());

        handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn build_multipart_body(
        fields: &[(&str, &str)],
        file_name: &str,
        mime: &str,
        audio: &[u8],
    ) -> (String, Vec<u8>) {
        let boundary = "----tudienTestBoundary7357";
        let mut body = Vec::new();
        for (k, v) in fields {
            body.extend_from_slice(
                format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n"
                )
                .as_bytes(),
            );
        }
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"{file_name}\"\r\nContent-Type: {mime}\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(audio);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        (format!("multipart/form-data; boundary={boundary}"), body)
    }

    #[tokio::test]
    async fn uploads_valid_webm_forwards_with_retry_and_cleans_up_synced_file() {
        let dir = test_temp_dir("valid_sync");
        let (webhook_url, received, wh_handle) = spawn_mock_webhook(1, false).await;
        let (base_url, state, srv_handle) =
            spawn_test_server(base_config(dir.clone(), Some(webhook_url))).await;

        let webm_bytes = vec![0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x86, 0x81];
        let (ct, body) = build_multipart_body(
            &[
                ("type", "vocab"),
                ("vietnamese", "Nhà"),
                ("xodang", "Hnam"),
                ("filename", "../../Nhà"),
            ],
            "../../evil.webm",
            "audio/webm",
            &webm_bytes,
        );

        let client = test_client();
        let res = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct)
            .body(body)
            .send()
            .await
            .unwrap();

        assert_eq!(res.status(), 200);
        let payload: serde_json::Value = res.json().await.unwrap();
        assert_eq!(payload["success"], true);
        assert_eq!(payload["syncStatus"], "synced");
        let stored_name = payload["filename"].as_str().unwrap();
        assert!(stored_name.starts_with("nha_"));
        assert!(!stored_name.contains(".."));
        assert!(!state.store.uploads_dir().join(stored_name).exists());
        assert_eq!(state.store.disk_used_bytes(), 0);
        assert_eq!(state.store.count_queued().await.unwrap(), 0);

        let forwarded = received.lock().unwrap();
        assert_eq!(forwarded.len(), 1);
        assert_eq!(forwarded[0]["vietnamese"], "Nhà");
        assert_eq!(forwarded[0]["xodang"], "Hnam");
        assert_eq!(
            forwarded[0]["audioData"],
            crate::forwarder::encode_base64(&webm_bytes)
        );

        srv_handle.abort();
        wh_handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn rejects_spoofed_magic_bytes_oversized_overlong_and_missing_fields() {
        let dir = test_temp_dir("validation");
        let (base_url, _state, srv_handle) =
            spawn_test_server(base_config(dir.clone(), None)).await;
        let client = test_client();

        let (ct_spoof, body_spoof) = build_multipart_body(
            &[("type", "voice"), ("readingContent", "Bơ rơ ha")],
            "fake.webm",
            "audio/webm",
            b"<script>alert(1)</script>",
        );
        let spoof_res = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct_spoof)
            .body(body_spoof)
            .send()
            .await
            .unwrap();
        assert_eq!(spoof_res.status(), 415);

        let huge_bytes = vec![0x1Au8; 3000];
        let (ct_huge, body_huge) =
            build_multipart_body(&[("type", "voice")], "huge.webm", "audio/webm", &huge_bytes);
        let huge_res = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct_huge)
            .body(body_huge)
            .send()
            .await
            .unwrap();
        assert_eq!(huge_res.status(), 413);

        let (ct_missing, body_missing) = build_multipart_body(
            &[("type", "vocab"), ("vietnamese", "Nhà"), ("xodang", "")],
            "ok.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let missing_res = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct_missing)
            .body(body_missing)
            .send()
            .await
            .unwrap();
        assert_eq!(missing_res.status(), 400);

        let overlong_vi = "a".repeat(241);
        let (ct_long, body_long) = build_multipart_body(
            &[
                ("type", "vocab"),
                ("vietnamese", &overlong_vi),
                ("xodang", "Hnam"),
            ],
            "ok.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let long_res = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct_long)
            .body(body_long)
            .send()
            .await
            .unwrap();
        assert_eq!(long_res.status(), 400);
        let long_json: serde_json::Value = long_res.json().await.unwrap();
        assert_eq!(long_json["code"], "FIELD_TOO_LONG");

        let overlong_name = "x".repeat(121);
        let (ct_contrib, body_contrib) = build_multipart_body(
            &[("type", "voice"), ("contributorName", &overlong_name)],
            "ok.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let contrib_res = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct_contrib)
            .body(body_contrib)
            .send()
            .await
            .unwrap();
        assert_eq!(contrib_res.status(), 400);

        srv_handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn enforces_rate_limit_hides_internal_errors_and_blocks_xff_spoofing() {
        let dir = test_temp_dir("rate_and_fail");
        let (webhook_url, _received, wh_handle) = spawn_mock_webhook(0, true).await;
        let mut cfg = base_config(dir.clone(), Some(webhook_url));
        cfg.rate_limit_per_min = 1;
        let (base_url, state, srv_handle) = spawn_test_server(cfg).await;
        let client = test_client();

        let (ct1, body1) = build_multipart_body(
            &[("type", "voice"), ("readingContent", "Đak")],
            "ok.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let res1 = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct1)
            .header("X-Forwarded-For", "198.51.100.1")
            .body(body1)
            .send()
            .await
            .unwrap();
        assert_eq!(res1.status(), 502);
        let err_json: serde_json::Value = res1.json().await.unwrap();
        assert_eq!(err_json["code"], "UPSTREAM_SYNC_FAILED");
        let err_msg = err_json["message"].as_str().unwrap();
        assert!(!err_msg.contains("503"));
        assert!(!err_msg.contains("secret"));
        assert_eq!(state.store.count_queued().await.unwrap(), 1);

        let (ct2, body2) = build_multipart_body(
            &[("type", "voice")],
            "ok2.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let res2 = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct2)
            .header("X-Forwarded-For", "203.0.113.99")
            .body(body2)
            .send()
            .await
            .unwrap();
        assert_eq!(res2.status(), 429);

        srv_handle.abort();
        wh_handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn honors_xff_only_for_trusted_proxies_from_right_to_left() {
        let dir = test_temp_dir("trusted_proxy");
        let mut cfg = base_config(dir.clone(), None);
        cfg.rate_limit_per_min = 1;
        cfg.trusted_proxies = TrustedProxy::parse_list("127.0.0.1/32,10.0.0.0/8");
        let (base_url, _state, srv_handle) = spawn_test_server(cfg).await;
        let client = test_client();

        let (ct1, body1) = build_multipart_body(
            &[("type", "voice")],
            "a.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let res1 = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct1)
            .header("X-Forwarded-For", "1.1.1.1, 198.51.100.10, 10.1.2.3")
            .body(body1)
            .send()
            .await
            .unwrap();
        assert_eq!(res1.status(), 200);

        let (ct2, body2) = build_multipart_body(
            &[("type", "voice")],
            "b.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let res2 = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct2)
            .header("X-Forwarded-For", "8.8.8.8, 198.51.100.10, 10.9.9.9")
            .body(body2)
            .send()
            .await
            .unwrap();
        assert_eq!(res2.status(), 429);

        let (ct3, body3) = build_multipart_body(
            &[("type", "voice")],
            "c.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let res3 = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct3)
            .header("X-Forwarded-For", "198.51.100.20, 10.1.2.3")
            .body(body3)
            .send()
            .await
            .unwrap();
        assert_eq!(res3.status(), 200);

        srv_handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn extract_client_key_validates_proxies_ipv6_and_headers() {
        let proxies = TrustedProxy::parse_list("127.0.0.1,10.0.0.0/8,::1");
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("spoofed, 203.0.113.5, 10.2.3.4"),
        );

        assert_eq!(
            extract_client_key(
                Some(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1))),
                &headers,
                &proxies
            ),
            "203.0.113.5"
        );
        assert_eq!(
            extract_client_key(
                Some(IpAddr::V4(Ipv4Addr::new(198, 51, 100, 7))),
                &headers,
                &proxies
            ),
            "198.51.100.7"
        );
        assert_eq!(
            extract_client_key(Some(IpAddr::V6(Ipv6Addr::LOCALHOST)), &headers, &proxies),
            "203.0.113.5"
        );
        assert_eq!(extract_client_key(None, &headers, &proxies), "unknown");
    }

    #[test]
    fn rate_limiter_enforces_max_keys_and_prunes_expired_buckets() {
        let limiter = RateLimiter::with_max_keys(2, 2);
        let start = Instant::now();

        assert!(limiter.allow_at("198.51.100.1", start));
        assert!(limiter.allow_at("198.51.100.2", start));
        assert!(!limiter.allow_at("198.51.100.3", start));
        assert_eq!(limiter.bucket_count(), 2);

        let after_window = start + Duration::from_secs(61);
        assert!(limiter.allow_at("198.51.100.3", after_window));
        assert_eq!(limiter.bucket_count(), 1);
    }

    #[tokio::test]
    async fn rejects_webhook_200_html_non_json_response() {
        let dir = test_temp_dir("html_ack");
        let (webhook_url, wh_handle) = spawn_custom_webhook(
            StatusCode::OK,
            "<!DOCTYPE html><html><body>Google Sign-In</body></html>",
        )
        .await;
        let mut cfg = base_config(dir.clone(), Some(webhook_url));
        cfg.forward_max_attempts = 1;
        let (base_url, state, srv_handle) = spawn_test_server(cfg).await;
        let client = test_client();

        let (ct, body) = build_multipart_body(
            &[("type", "voice")],
            "a.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let res = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct)
            .body(body)
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), 502);
        assert_eq!(state.store.count_queued().await.unwrap(), 1);

        srv_handle.abort();
        wh_handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn enforces_disk_quota_and_returns_507_without_leaking_paths() {
        let dir = test_temp_dir("disk_quota");
        let mut cfg = base_config(dir.clone(), None);
        cfg.max_upload_disk_bytes = 10;
        let (base_url, _state, srv_handle) = spawn_test_server(cfg).await;
        let client = test_client();

        let (ct1, body1) = build_multipart_body(
            &[("type", "voice")],
            "a.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01, 0x02],
        );
        let res1 = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct1)
            .body(body1)
            .send()
            .await
            .unwrap();
        assert_eq!(res1.status(), 200);

        let (ct2, body2) = build_multipart_body(
            &[("type", "voice")],
            "b.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01, 0x02],
        );
        let res2 = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct2)
            .body(body2)
            .send()
            .await
            .unwrap();
        assert_eq!(res2.status(), 507);
        let body_json: serde_json::Value = res2.json().await.unwrap();
        assert_eq!(body_json["code"], "STORAGE_QUOTA_EXCEEDED");

        srv_handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn returns_503_when_async_forward_queue_is_saturated() {
        let dir = test_temp_dir("async_sat");
        let (webhook_url, wh_handle) = spawn_custom_webhook(StatusCode::OK, r#"{"ok":true}"#).await;
        let mut cfg = base_config(dir.clone(), Some(webhook_url));
        cfg.forward_mode = ForwardMode::Async;
        cfg.max_concurrent_forwards = 1;
        let (base_url, state, srv_handle) = spawn_test_server(cfg).await;
        let _held_permit = state
            .forward_semaphore
            .clone()
            .acquire_owned()
            .await
            .unwrap();
        let client = test_client();

        let (ct, body) = build_multipart_body(
            &[("type", "voice")],
            "a.webm",
            "audio/webm",
            &[0x1A, 0x45, 0xDF, 0xA3, 0x01],
        );
        let res = client
            .post(format!("{base_url}/api/contributions"))
            .header("Content-Type", ct)
            .body(body)
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), 503);
        let body_json: serde_json::Value = res.json().await.unwrap();
        assert_eq!(body_json["code"], "FORWARD_QUEUE_FULL");

        srv_handle.abort();
        wh_handle.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
