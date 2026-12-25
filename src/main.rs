use std::{
    env, fs,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::Path,
    thread,
};

const HOST: &str = "127.0.0.1";
const PORT: u16 = 8787;

fn main() {
    let listener = TcpListener::bind((HOST, PORT)).expect("unable to bind Marjin local server");
    println!("Marjin backend listening at http://{HOST}:{PORT}");
    println!("Gemini configured: {}", env::var("GEMINI_API_KEY").is_ok());

    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                thread::spawn(|| handle_connection(stream));
            }
            Err(error) => eprintln!("connection error: {error}"),
        }
    }
}

fn handle_connection(mut stream: TcpStream) {
    let mut buffer = [0_u8; 16 * 1024];
    let Ok(bytes_read) = stream.read(&mut buffer) else {
        return;
    };
    if bytes_read == 0 {
        return;
    }

    let request = String::from_utf8_lossy(&buffer[..bytes_read]);
    let mut lines = request.lines();
    let Some(request_line) = lines.next() else {
        return;
    };
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let target = parts.next().unwrap_or("/");
    let path = target.split('?').next().unwrap_or("/");

    let (status, content_type, body) = match (method, path) {
        ("GET", "/api/health") => (
            "200 OK",
            "application/json",
            format!(
                r#"{{"name":"Marjin","status":"ready","provider":"gemini","gemini_configured":{}}}"#,
                env::var("GEMINI_API_KEY").is_ok()
            )
            .into_bytes(),
        ),
        ("GET", "/api/settings") => (
            "200 OK",
            "application/json",
            r#"{"live_mode":false,"shortcut":"Ctrl + Space","theme":"dark","accent":"orange","automatic_dictation":true}"#
                .as_bytes()
                .to_vec(),
        ),
        ("POST", "/api/chat") => {
            let message = request
                .split("\r\n\r\n")
                .nth(1)
                .unwrap_or("")
                .replace(['\\', '"'], "");
            let response = if env::var("GEMINI_API_KEY").is_ok() {
                "Gemini provider is configured. The planner integration is the next backend milestone."
            } else {
                "Gemini is not configured yet. Add GEMINI_API_KEY to the local environment."
            };
            (
                "200 OK",
                "application/json",
                format!(r#"{{"message":"{}","received":"{}"}}"#, response, message).into_bytes(),
            )
        }
        ("GET", "/") => serve_file("src/frontend/index.html"),
        ("GET", "/app.js") => serve_file("src/frontend/app.js"),
        ("GET", "/styles.css") => serve_file("src/frontend/styles.css"),
        ("GET", "/GUI-References/Official%20Icon.png") => {
            serve_bytes("GUI-References/Official Icon.png", "image/png")
        }
        _ => (
            "404 Not Found",
            "text/plain; charset=utf-8",
            b"Not found".to_vec(),
        ),
    };

    let headers = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(headers.as_bytes());
    let _ = stream.write_all(&body);
}

fn serve_file(path: &str) -> (&'static str, &'static str, Vec<u8>) {
    match fs::read_to_string(path) {
        Ok(body) => ("200 OK", content_type(path), body.into_bytes()),
        Err(_) => (
            "500 Internal Server Error",
            "text/plain; charset=utf-8",
            format!("Missing asset: {path}").into_bytes(),
        ),
    }
}

fn serve_bytes(path: &str, content_type: &'static str) -> (&'static str, &'static str, Vec<u8>) {
    match fs::read(path) {
        Ok(bytes) => ("200 OK", content_type, bytes),
        Err(_) => (
            "404 Not Found",
            "text/plain; charset=utf-8",
            format!("Missing asset: {path}").into_bytes(),
        ),
    }
}

fn content_type(path: &str) -> &'static str {
    match Path::new(path)
        .extension()
        .and_then(|extension| extension.to_str())
    {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        _ => "text/plain; charset=utf-8",
    }
}
