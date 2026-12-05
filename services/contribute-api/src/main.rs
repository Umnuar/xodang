use contribute_api::{build_router, AppConfig, AppState};
use std::env;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
}

fn run_healthcheck(path: &str) -> bool {
    let port = env::var("PORT")
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_secs(3)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
    let req_path = if path.starts_with('/') {
        path
    } else {
        "/health"
    };
    let request =
        format!("GET {req_path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 64];
    let Ok(n) = stream.read(&mut buf) else {
        return false;
    };
    let status_line = String::from_utf8_lossy(&buf[..n]);
    status_line.starts_with("HTTP/1.1 200") || status_line.starts_with("HTTP/1.0 200")
}

#[tokio::main]
async fn main() {
    let mut args = env::args().skip(1);
    if matches!(args.next().as_deref(), Some("--healthcheck")) {
        let path = args.next().unwrap_or_else(|| String::from("/health"));
        if run_healthcheck(&path) {
            std::process::exit(0);
        } else {
            std::process::exit(1);
        }
    }

    let config = AppConfig::from_env();
    let addr = SocketAddr::from(([0, 0, 0, 0], config.port));
    let state = Arc::new(AppState::new(config));
    let app = build_router(state);

    let listener = TcpListener::bind(addr)
        .await
        .expect("Failed to bind contribute-api TCP listener");
    println!("contribute-api listening on http://{addr}");

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    .expect("contribute-api server error");
}
