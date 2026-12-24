use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::fs;
use std::io::{BufRead, BufReader, BufWriter, Read, Write};
use std::net::{TcpListener, TcpStream, ToSocketAddrs};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{
    atomic::{AtomicBool, Ordering as AtomicOrdering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::Manager;

const MAX_OUTPUT_BYTES: usize = 256 * 1024;
const MAX_EDIT_FILE_BYTES: u64 = 5 * 1024 * 1024; // 5 MB batas aman editor ringan
const MAX_ZIP_EXTRACT_BYTES: u64 = 150 * 1024 * 1024; // 150 MB proteksi zip-bomb
const CWD_MARKER: &str = "__ADCODE_CWD__";

#[derive(Default)]
struct ShellState {
    cancel_flag: Mutex<Option<Arc<AtomicBool>>>,
}

#[derive(Default)]
struct LiveServerState {
    handle: Mutex<Option<LiveServerHandle>>,
}

struct LiveServerHandle {
    port: u16,
    root: Arc<Mutex<PathBuf>>,
}

#[derive(Serialize)]
struct StorageStatus {
    primary_root: String,
    storage_base: String,
    downloads_dir: String,
    documents_dir: String,
    platform: String,
    has_primary_access: bool,
    error: String,
}

#[derive(Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
}

#[derive(Serialize)]
struct BrowseEntry {
    name: String,
    path: String,
    is_dir: bool,
}

#[derive(Serialize)]
struct FileEntry {
    name: String,
    path: String,
    rel_path: String,
    is_dir: bool,
}

#[derive(Serialize)]
struct SearchHit {
    path: String,
    rel_path: String,
    line: usize,
    preview: String,
    is_file_match: bool,
    is_dir: bool,
}

#[derive(Serialize, Deserialize)]
struct ShellResult {
    stdout: String,
    stderr: String,
    exit_code: i32,
    cwd: String,
    timed_out: bool,
    cancelled: bool,
}

#[derive(Serialize)]
struct BlobInfo {
    rel_path: String,
    sha: String,
    size: u64,
}

#[derive(Serialize)]
struct ZipExportResult {
    zip_path: String,
    file_count: usize,
    total_bytes: u64,
}

#[derive(Serialize)]
struct ZipImportResult {
    dest_dir: String,
    file_count: usize,
}

#[derive(Serialize)]
struct LocalGitInfo {
    has_git: bool,
    branch: String,
    repo_slug: String,
}

#[derive(Serialize)]
struct ReplaceResult {
    files_changed: usize,
    replacements: usize,
    changed_paths: Vec<String>,
}

fn norm(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    let trimmed = s.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    }
}

fn is_ignored_name(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | "node_modules"
            | "target"
            | "__pycache__"
            | ".venv"
            | ".gradle"
            | ".adcode_write_probe"
    )
}

fn is_binary_sample(sample: &[u8]) -> bool {
    sample.contains(&0)
}

fn contains_ignore_case(haystack: &str, needle_lower: &str) -> bool {
    if needle_lower.is_empty() {
        return true;
    }
    if haystack.is_ascii() && needle_lower.is_ascii() {
        let h = haystack.as_bytes();
        let n = needle_lower.as_bytes();
        if n.len() > h.len() {
            return false;
        }
        let first = n[0];
        for i in 0..=(h.len() - n.len()) {
            if h[i].to_ascii_lowercase() == first
                && h[i..i + n.len()]
                    .iter()
                    .zip(n.iter())
                    .all(|(a, b)| a.to_ascii_lowercase() == *b)
            {
                return true;
            }
        }
        false
    } else {
        haystack.to_lowercase().contains(needle_lower)
    }
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn test_writable(dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let probe = dir.join(".adcode_write_probe");
    fs::write(&probe, "ok").map_err(|e| e.to_string())?;
    let _ = fs::remove_file(&probe);
    Ok(())
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let val = |b: u8| -> Result<Option<u32>, String> {
        match b {
            b'A'..=b'Z' => Ok(Some((b - b'A') as u32)),
            b'a'..=b'z' => Ok(Some((b - b'a' + 26) as u32)),
            b'0'..=b'9' => Ok(Some((b - b'0' + 52) as u32)),
            b'+' => Ok(Some(62)),
            b'/' => Ok(Some(63)),
            b'=' => Ok(None),
            _ => Err(format!("Karakter base64 tidak valid: {b}")),
        }
    };
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !matches!(b, b'\r' | b'\n' | b' ' | b'\t'))
        .collect();
    if clean.len() % 4 != 0 {
        return Err("Panjang base64 tidak valid".into());
    }
    let mut out = Vec::with_capacity(clean.len() / 4 * 3);
    for chunk in clean.chunks(4) {
        let a = val(chunk[0])?.ok_or("Padding base64 tidak valid")?;
        let b = val(chunk[1])?.ok_or("Padding base64 tidak valid")?;
        let c = val(chunk[2])?;
        let d = val(chunk[3])?;
        if c.is_none() && d.is_some() {
            return Err("Padding base64 tidak valid".into());
        }
        let n = (a << 18) | (b << 12) | (c.unwrap_or(0) << 6) | d.unwrap_or(0);
        out.push(((n >> 16) & 0xFF) as u8);
        if c.is_some() {
            out.push(((n >> 8) & 0xFF) as u8);
        }
        if d.is_some() {
            out.push((n & 0xFF) as u8);
        }
    }
    Ok(out)
}

fn sha1_git_blob(data: &[u8]) -> String {
    let header = format!("blob {}\0", data.len());
    let mut msg = Vec::with_capacity(header.len() + data.len() + 72);
    msg.extend_from_slice(header.as_bytes());
    msg.extend_from_slice(data);
    let bit_len = (msg.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    let (mut h0, mut h1, mut h2, mut h3, mut h4) = (
        0x6745_2301u32,
        0xEFCD_AB89u32,
        0x98BA_DCFEu32,
        0x1032_5476u32,
        0xC3D2_E1F0u32,
    );

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for i in 0..80 {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A82_7999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDCu32),
                _ => (b ^ c ^ d, 0xCA62_C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(w[i]);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }
    format!("{h0:08x}{h1:08x}{h2:08x}{h3:08x}{h4:08x}")
}

fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320u32 & mask);
        }
    }
    !crc
}

fn read_capped<R: Read>(mut reader: R) -> Vec<u8> {
    let mut out = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if out.len() < MAX_OUTPUT_BYTES {
                    let take = n.min(MAX_OUTPUT_BYTES - out.len());
                    out.extend_from_slice(&buf[..take]);
                }
            }
            Err(_) => break,
        }
    }
    out
}

fn split_cwd_marker(raw_stdout: String, fallback_cwd: &str) -> (String, String) {
    let mut lines: Vec<&str> = raw_stdout.lines().collect();
    if let Some(pos) = lines.iter().rposition(|l| l.starts_with(CWD_MARKER)) {
        let new_cwd = lines[pos][CWD_MARKER.len()..].trim().to_string();
        lines.remove(pos);
        if pos > 0 && lines[pos - 1].is_empty() {
            lines.remove(pos - 1);
        }
        let cleaned = if lines.is_empty() {
            String::new()
        } else {
            lines.join("\n") + "\n"
        };
        let resolved = if new_cwd.is_empty() {
            fallback_cwd.to_string()
        } else {
            new_cwd
        };
        return (cleaned, resolved);
    }
    (raw_stdout, fallback_cwd.to_string())
}

fn bridge_http_request(
    base_url: &str,
    method: &str,
    path: &str,
    token: &str,
    body: Option<&str>,
    timeout_secs: u64,
) -> Result<(u16, String), String> {
    let stripped = base_url
        .trim()
        .trim_start_matches("http://")
        .trim_end_matches('/');
    let host_port = if stripped.contains(':') {
        stripped.to_string()
    } else {
        format!("{stripped}:7878")
    };
    let addr = host_port
        .to_socket_addrs()
        .map_err(|e| format!("Alamat bridge tidak valid ({host_port}): {e}"))?
        .next()
        .ok_or("Alamat bridge kosong")?;

    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(3))
        .map_err(|e| format!("Termux bridge tidak terhubung ({host_port}): {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(timeout_secs)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));

    let clean_token = token.replace(['\r', '\n'], "");
    let payload = body.unwrap_or("");
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: {host_port}\r\nConnection: close\r\nContent-Type: application/json\r\nX-AdCode-Token: {clean_token}\r\nContent-Length: {}\r\n\r\n{payload}",
        payload.len()
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|e| format!("Gagal kirim request ke Termux bridge: {e}"))?;

    let mut raw = Vec::new();
    stream
        .read_to_end(&mut raw)
        .map_err(|e| format!("Gagal baca respons Termux bridge: {e}"))?;
    let text = String::from_utf8_lossy(&raw).to_string();
    let (head, rest) = text
        .split_once("\r\n\r\n")
        .or_else(|| text.split_once("\n\n"))
        .ok_or("Respons HTTP bridge tidak valid")?;
    let status = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(0);
    Ok((status, rest.to_string()))
}

#[tauri::command]
fn check_storage_status(app: tauri::AppHandle) -> Result<StorageStatus, String> {
    let android_base = PathBuf::from("/storage/emulated/0");
    let (storage_base, primary_dir, downloads_dir, documents_dir, platform) =
        if cfg!(target_os = "android") {
            (
                android_base.clone(),
                android_base.join("AdCode"),
                android_base.join("Download"),
                android_base.join("Documents"),
                "android",
            )
        } else if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
            let plat = if cfg!(target_os = "linux") {
                "linux"
            } else {
                std::env::consts::OS
            };
            (
                home.clone(),
                home.join("AdCode"),
                home.join("Downloads"),
                home.join("Documents"),
                plat,
            )
        } else if android_base.exists() {
            (
                android_base.clone(),
                android_base.join("AdCode"),
                android_base.join("Download"),
                android_base.join("Documents"),
                "android",
            )
        } else {
            let fallback = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Gagal akses app_data_dir: {e}"))?;
            (
                fallback.clone(),
                fallback.join("AdCode"),
                fallback.join("Downloads"),
                fallback.join("Documents"),
                std::env::consts::OS,
            )
        };

    match test_writable(&primary_dir) {
        Ok(_) => Ok(StorageStatus {
            primary_root: norm(&primary_dir),
            storage_base: norm(&storage_base),
            downloads_dir: norm(&downloads_dir),
            documents_dir: norm(&documents_dir),
            platform: platform.to_string(),
            has_primary_access: true,
            error: String::new(),
        }),
        Err(err) => Ok(StorageStatus {
            primary_root: norm(&primary_dir),
            storage_base: norm(&storage_base),
            downloads_dir: norm(&downloads_dir),
            documents_dir: norm(&documents_dir),
            platform: platform.to_string(),
            has_primary_access: false,
            error: err,
        }),
    }
}

#[tauri::command]
fn list_directories(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let p = Path::new(&path);
    let mut dirs = Vec::new();
    let rd = fs::read_dir(p).map_err(|e| format!("Gagal membaca {}: {e}", path))?;
    for entry in rd.flatten() {
        let ep = entry.path();
        if ep.is_dir() {
            let name = ep
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            if !name.is_empty() {
                dirs.push(DirEntryInfo {
                    name,
                    path: norm(&ep),
                });
            }
        }
    }
    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(dirs)
}

#[tauri::command]
fn list_dir_and_zips(path: String) -> Result<Vec<BrowseEntry>, String> {
    let p = Path::new(&path);
    let mut out = Vec::new();
    let rd = fs::read_dir(p).map_err(|e| format!("Gagal membaca {}: {e}", path))?;
    for entry in rd.flatten() {
        let ep = entry.path();
        let name = ep
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        if ep.is_dir() {
            out.push(BrowseEntry {
                name,
                path: norm(&ep),
                is_dir: true,
            });
        } else if name.to_lowercase().ends_with(".zip") {
            out.push(BrowseEntry {
                name,
                path: norm(&ep),
                is_dir: false,
            });
        }
    }
    out.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    Ok(out)
}

#[tauri::command]
fn create_project_folder(
    base_dir: String,
    name: String,
    template: String,
) -> Result<String, String> {
    let clean = name.trim().trim_matches('/').replace('\\', "/");
    if clean.is_empty() || clean.contains("..") {
        return Err("Nama folder proyek tidak valid".into());
    }
    let base = Path::new(&base_dir);
    test_writable(base).map_err(|e| {
        format!("Izin penyimpanan belum aktif untuk {base_dir}. Aktifkan izin penyimpanan terlebih dahulu. ({e})")
    })?;
    let target = base.join(&clean);
    fs::create_dir_all(&target).map_err(|e| format!("Gagal membuat folder: {e}"))?;

    match template.as_str() {
        "web" => {
            let _ = fs::write(
                target.join("index.html"),
                "<!doctype html>\n<html lang=\"id\">\n<head>\n  <meta charset=\"UTF-8\" />\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />\n  <title>Proyek AdCode</title>\n  <link rel=\"stylesheet\" href=\"style.css\" />\n</head>\n<body>\n  <h1>Halo dari AdCode</h1>\n  <script src=\"app.js\"></script>\n</body>\n</html>\n",
            );
            let _ = fs::write(
                target.join("style.css"),
                "body {\n  font-family: sans-serif;\n  background: #1f1f1f;\n  color: #e2e8f0;\n  padding: 24px;\n}\n",
            );
            let _ = fs::write(
                target.join("app.js"),
                "console.log(\"Proyek Web AdCode siap\");\n",
            );
        }
        "python" => {
            let _ = fs::write(
                target.join("main.py"),
                "def main():\n    print(\"Halo dari AdCode Python\")\n\nif __name__ == \"__main__\":\n    main()\n",
            );
        }
        "rust" => {
            let src = target.join("src");
            let _ = fs::create_dir_all(&src);
            let pkg_name: String = clean
                .to_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() || c == '_' { c } else { '-' })
                .collect();
            let _ = fs::write(
                target.join("Cargo.toml"),
                format!(
                    "[package]\nname = \"{}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
                    pkg_name.trim_matches('-')
                ),
            );
            let _ = fs::write(
                src.join("main.rs"),
                "fn main() {\n    println!(\"Halo dari AdCode Rust\");\n}\n",
            );
        }
        "cpp" => {
            let _ = fs::write(
                target.join("main.cpp"),
                "#include <iostream>\n\nint main() {\n    std::cout << \"Halo dari AdCode C++\" << std::endl;\n    return 0;\n}\n",
            );
        }
        _ => {}
    }
    Ok(norm(&target))
}

fn list_files_sync(root: &str) -> Result<Vec<FileEntry>, String> {
    let root_path = Path::new(root);
    if !root_path.exists() {
        return Err(format!("Folder tidak ditemukan: {root}"));
    }
    let mut entries = Vec::new();
    let walker = WalkBuilder::new(root_path)
        .hidden(false)
        .git_ignore(false)
        .max_depth(Some(8))
        .filter_entry(|e| !is_ignored_name(&e.file_name().to_string_lossy()))
        .build();

    for result in walker.flatten() {
        if result.depth() == 0 {
            continue;
        }
        let path = result.path();
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let rel_path = path
            .strip_prefix(root_path)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        entries.push(FileEntry {
            name,
            path: norm(path),
            rel_path,
            is_dir: path.is_dir(),
        });
        if entries.len() >= 2500 {
            break;
        }
    }
    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        _ => a.rel_path.to_lowercase().cmp(&b.rel_path.to_lowercase()),
    });
    Ok(entries)
}

#[tauri::command]
async fn list_files(root: String) -> Result<Vec<FileEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || list_files_sync(&root))
        .await
        .map_err(|e| format!("Task list_files gagal: {e}"))?
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    let meta = fs::metadata(&path).map_err(|e| format!("Gagal membaca file: {e}"))?;
    if meta.len() > MAX_EDIT_FILE_BYTES {
        return Err(format!(
            "Ukuran file terlalu besar ({:.1} MB, batas aman editor 5 MB)",
            meta.len() as f64 / (1024.0 * 1024.0)
        ));
    }
    let mut file = fs::File::open(&path).map_err(|e| format!("Gagal membuka file: {e}"))?;
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.read_to_end(&mut bytes)
        .map_err(|e| format!("Gagal membaca file: {e}"))?;
    let sample_len = bytes.len().min(8192);
    if is_binary_sample(&bytes[..sample_len]) {
        return Err("File terdeteksi sebagai file biner dan tidak bisa dibuka di editor teks".into());
    }
    String::from_utf8(bytes)
        .map_err(|_| "File bukan teks UTF-8 yang valid (kemungkinan file biner)".into())
}

#[tauri::command]
fn write_file(path: String, content: String) -> Result<(), String> {
    let p = Path::new(&path);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Gagal membuat folder induk: {e}"))?;
    }
    fs::write(p, content).map_err(|e| format!("Gagal menyimpan file: {e}"))
}

#[tauri::command]
fn read_file_base64(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("Gagal membaca file: {e}"))?;
    Ok(base64_encode(&bytes))
}

#[tauri::command]
fn write_file_base64(path: String, content_b64: String) -> Result<(), String> {
    let bytes = base64_decode(&content_b64)?;
    let p = Path::new(&path);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Gagal membuat folder induk: {e}"))?;
    }
    fs::write(p, bytes).map_err(|e| format!("Gagal menyimpan file: {e}"))
}

#[tauri::command]
fn create_file(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    if p.exists() {
        return Err(format!("File sudah ada: {}", norm(p)));
    }
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Gagal membuat folder induk: {e}"))?;
    }
    fs::write(p, "").map_err(|e| format!("Gagal membuat file: {e}"))?;
    Ok(norm(p))
}

#[tauri::command]
fn create_dir(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    fs::create_dir_all(p).map_err(|e| format!("Gagal membuat folder: {e}"))?;
    Ok(norm(p))
}

#[tauri::command]
fn duplicate_entry(path: String) -> Result<String, String> {
    let src = Path::new(&path);
    if !src.exists() {
        return Err("File sumber tidak ditemukan".into());
    }
    if src.is_dir() {
        return Err("Duplikasi langsung hanya mendukung file".into());
    }
    let parent = src.parent().ok_or("Folder induk tidak valid")?;
    let stem = src
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let ext = src
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();

    let mut candidate = parent.join(format!("{stem}_copy{ext}"));
    let mut idx = 2usize;
    while candidate.exists() {
        candidate = parent.join(format!("{stem}_copy_{idx}{ext}"));
        idx += 1;
    }
    fs::copy(src, &candidate).map_err(|e| format!("Gagal menduplikasi file: {e}"))?;
    Ok(norm(&candidate))
}

#[tauri::command]
fn delete_entry(path: String) -> Result<(), String> {
    let clean = path.trim_end_matches('/');
    let home_str = std::env::var("HOME").unwrap_or_default();
    let home_clean = home_str.trim_end_matches('/');
    let home_adcode = if !home_clean.is_empty() {
        format!("{home_clean}/AdCode")
    } else {
        String::new()
    };
    if matches!(
        clean,
        "" | "/" | "/storage/emulated/0" | "/storage/emulated/0/AdCode"
    ) || (!home_clean.is_empty() && (clean == home_clean || clean == home_adcode))
    {
        return Err("Folder sistem utama tidak boleh dihapus".into());
    }
    let p = Path::new(clean);
    if !p.exists() {
        return Err("File atau folder tidak ditemukan".into());
    }
    if p.is_dir() {
        fs::remove_dir_all(p).map_err(|e| format!("Gagal hapus folder: {e}"))
    } else {
        fs::remove_file(p).map_err(|e| format!("Gagal hapus file: {e}"))
    }
}

#[tauri::command]
fn rename_entry(old_path: String, new_path: String) -> Result<String, String> {
    let new_p = Path::new(&new_path);
    if new_p.exists() {
        return Err("Nama tujuan sudah dipakai".into());
    }
    if let Some(parent) = new_p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(&old_path, new_p).map_err(|e| format!("Gagal mengganti nama: {e}"))?;
    Ok(norm(new_p))
}

fn search_in_workspace_sync(
    root: &str,
    scope_rel: &str,
    query: &str,
    mode: &str,
) -> Result<Vec<SearchHit>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let root_path = Path::new(root);
    let search_root = if scope_rel.trim().is_empty() {
        root_path.to_path_buf()
    } else {
        root_path.join(scope_rel.trim().trim_start_matches('/'))
    };
    if !search_root.exists() {
        return Err("Folder cakupan pencarian tidak ditemukan".into());
    }
    let want_name = mode == "filename" || mode == "both";
    let want_content = mode == "content" || mode == "both";
    let mut hits = Vec::new();
    let walker = WalkBuilder::new(&search_root)
        .hidden(false)
        .git_ignore(false)
        .max_depth(Some(8))
        .filter_entry(|e| !is_ignored_name(&e.file_name().to_string_lossy()))
        .build();

    'outer: for result in walker.flatten() {
        if result.depth() == 0 {
            continue;
        }
        let path = result.path();
        let rel_path = path
            .strip_prefix(root_path)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();

        if want_name && (contains_ignore_case(&name, &q) || contains_ignore_case(&rel_path, &q)) {
            hits.push(SearchHit {
                path: norm(path),
                rel_path: rel_path.clone(),
                line: 1,
                preview: if path.is_dir() { "Folder" } else { "File" }.into(),
                is_file_match: true,
                is_dir: path.is_dir(),
            });
            if hits.len() >= 200 {
                break 'outer;
            }
        }
        if want_content && path.is_file() {
            if path.metadata().map(|m| m.len() > 2_000_000).unwrap_or(true) {
                continue;
            }
            let Ok(bytes) = fs::read(path) else {
                continue;
            };
            let check_len = bytes.len().min(4096);
            if is_binary_sample(&bytes[..check_len]) {
                continue;
            }
            let Ok(content) = String::from_utf8(bytes) else {
                continue;
            };
            for (idx, line) in content.lines().enumerate() {
                if contains_ignore_case(line, &q) {
                    hits.push(SearchHit {
                        path: norm(path),
                        rel_path: rel_path.clone(),
                        line: idx + 1,
                        preview: line.trim().chars().take(120).collect(),
                        is_file_match: false,
                        is_dir: false,
                    });
                    if hits.len() >= 200 {
                        break 'outer;
                    }
                }
            }
        }
    }
    Ok(hits)
}

#[tauri::command]
async fn search_in_workspace(
    root: String,
    scope_rel: String,
    query: String,
    mode: String,
) -> Result<Vec<SearchHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_in_workspace_sync(&root, &scope_rel, &query, &mode)
    })
    .await
    .map_err(|e| format!("Task pencarian gagal: {e}"))?
}

fn kill_child_tree(child: &mut std::process::Child) {
    #[cfg(unix)]
    {
        extern "C" {
            fn kill(pid: i32, sig: i32) -> i32;
        }
        let pid = child.id() as i32;
        if pid > 0 {
            unsafe {
                let _ = kill(-pid, 9);
            }
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[tauri::command]
async fn run_local_shell(
    cmd: String,
    cwd: String,
    state: tauri::State<'_, ShellState>,
) -> Result<ShellResult, String> {
    let flag = Arc::new(AtomicBool::new(false));
    {
        let mut guard = state.cancel_flag.lock().map_err(|e| e.to_string())?;
        if let Some(prev) = guard.take() {
            prev.store(true, AtomicOrdering::Relaxed);
        }
        *guard = Some(flag.clone());
    }

    let flag_task = flag.clone();
    let res = tauri::async_runtime::spawn_blocking(move || -> Result<ShellResult, String> {
        let shell_bin = if cfg!(target_os = "android") && Path::new("/system/bin/sh").exists() {
            "/system/bin/sh"
        } else if Path::new("/bin/bash").exists() {
            "/bin/bash"
        } else if Path::new("/system/bin/sh").exists() {
            "/system/bin/sh"
        } else {
            "/bin/sh"
        };
        let home_adcode = std::env::var_os("HOME").map(|h| PathBuf::from(h).join("AdCode"));
        let start_cwd = if Path::new(&cwd).is_dir() {
            cwd.clone()
        } else if cfg!(target_os = "android") && Path::new("/storage/emulated/0/AdCode").is_dir() {
            "/storage/emulated/0/AdCode".to_string()
        } else if let Some(ref p) = home_adcode {
            if p.is_dir() {
                norm(p)
            } else if let Some(h) = p.parent() {
                norm(h)
            } else {
                "/".to_string()
            }
        } else {
            "/".to_string()
        };

        let script = format!(
            "cd \"$ADCODE_START\" 2>/dev/null || true\neval \"$ADCODE_CMD\"\n__adcode_rc=$?\necho \"\"\necho \"{CWD_MARKER}$(pwd)\"\nexit $__adcode_rc"
        );
        let mut command = Command::new(shell_bin);
        command
            .arg("-c")
            .arg(script)
            .env("ADCODE_CMD", &cmd)
            .env("ADCODE_START", &start_cwd)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }

        let mut child = command
            .spawn()
            .map_err(|e| format!("Gagal menjalankan shell: {e}"))?;

        let stdout_pipe = child.stdout.take();
        let stderr_pipe = child.stderr.take();
        let out_thread =
            std::thread::spawn(move || stdout_pipe.map(read_capped).unwrap_or_default());
        let err_thread =
            std::thread::spawn(move || stderr_pipe.map(read_capped).unwrap_or_default());

        let began = Instant::now();
        let mut timed_out = false;
        let mut cancelled = false;
        let exit_code = loop {
            if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
                break st.code().unwrap_or(-1);
            }
            if flag_task.load(AtomicOrdering::Relaxed) {
                kill_child_tree(&mut child);
                cancelled = true;
                break -1;
            }
            if began.elapsed() > Duration::from_secs(60) {
                kill_child_tree(&mut child);
                timed_out = true;
                break -1;
            }
            std::thread::sleep(Duration::from_millis(40));
        };

        let raw_out = String::from_utf8_lossy(&out_thread.join().unwrap_or_default()).to_string();
        let stderr = String::from_utf8_lossy(&err_thread.join().unwrap_or_default()).to_string();
        let (stdout, next_cwd) = split_cwd_marker(raw_out, &start_cwd);
        Ok(ShellResult {
            stdout,
            stderr,
            exit_code,
            cwd: next_cwd,
            timed_out,
            cancelled,
        })
    })
    .await
    .map_err(|e| format!("Task shell gagal: {e}"))??;

    if let Ok(mut guard) = state.cancel_flag.lock() {
        if guard.as_ref().map(|f| Arc::ptr_eq(f, &flag)).unwrap_or(false) {
            *guard = None;
        }
    }
    Ok(res)
}

#[tauri::command]
fn stop_shell_command(state: tauri::State<'_, ShellState>) -> Result<(), String> {
    if let Ok(guard) = state.cancel_flag.lock() {
        if let Some(flag) = guard.as_ref() {
            flag.store(true, AtomicOrdering::Relaxed);
        }
    }
    Ok(())
}

#[tauri::command]
async fn check_termux_bridge(url: String, token: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (status, body) = bridge_http_request(&url, "GET", "/ping", &token, None, 5)?;
        if status == 200 {
            Ok(body)
        } else {
            Err(format!("Bridge merespons HTTP {status}: {body}"))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn run_termux_bridge(
    url: String,
    token: String,
    cmd: String,
    cwd: String,
) -> Result<ShellResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let payload = serde_json::json!({ "cmd": cmd, "cwd": cwd }).to_string();
        let (status, body) =
            bridge_http_request(&url, "POST", "/exec", &token, Some(&payload), 65)?;
        if status != 200 {
            return Err(format!("Bridge HTTP {status}: {body}"));
        }
        serde_json::from_str::<ShellResult>(&body)
            .map_err(|e| format!("Format respons bridge tidak valid: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn stop_termux_bridge(url: String, token: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (status, body) = bridge_http_request(&url, "POST", "/stop", &token, Some("{}"), 5)?;
        if status == 200 {
            Ok(())
        } else {
            Err(format!("Bridge HTTP {status}: {body}"))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn save_termux_bridge_script(dest_dir: String) -> Result<String, String> {
    let dir = Path::new(&dest_dir);
    fs::create_dir_all(dir).map_err(|e| format!("Gagal buat folder: {e}"))?;
    let target = dir.join("adcode_bridge.py");
    let script = r##"#!/usr/bin/env python3
import http.server, json, os, signal, subprocess, sys, threading

PORT = int(os.environ.get("ADCODE_PORT", "7878"))
TOKEN = os.environ.get("ADCODE_TOKEN", "")
DEFAULT_CWD = "/storage/emulated/0/AdCode" if os.path.isdir("/storage/emulated/0/AdCode") else os.path.expanduser("~")
MARKER = "__ADCODE_CWD__"
ACTIVE_LOCK = threading.Lock()
ACTIVE_PROC = None

def kill_active():
    global ACTIVE_PROC
    with ACTIVE_LOCK:
        proc = ACTIVE_PROC
    if proc is not None and proc.poll() is None:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        return True
    return False

class Handler(http.server.BaseHTTPRequestHandler):
    def _send(self, code, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Connection", "close")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _auth(self):
        if not TOKEN:
            return True
        return self.headers.get("X-AdCode-Token", "") == TOKEN

    def do_GET(self):
        if self.path == "/ping":
            if not self._auth():
                return self._send(401, {"error": "Token salah"})
            return self._send(200, {"ok": True, "cwd": DEFAULT_CWD, "python": sys.version.split()[0]})
        return self._send(404, {"error": "Not found"})

    def do_POST(self):
        global ACTIVE_PROC
        if not self._auth():
            return self._send(401, {"error": "Token salah"})
        if self.path == "/stop":
            stopped = kill_active()
            return self._send(200, {"ok": True, "stopped": stopped})
        if self.path != "/exec":
            return self._send(404, {"error": "Not found"})
        ln = int(self.headers.get("Content-Length", "0"))
        req = json.loads(self.rfile.read(ln).decode("utf-8") or "{}")
        cmd = req.get("cmd", "")
        cwd = req.get("cwd") or DEFAULT_CWD
        if not os.path.isdir(cwd):
            cwd = DEFAULT_CWD
        env = os.environ.copy()
        env["ADCODE_CMD"] = cmd
        wrapped = f'eval "$ADCODE_CMD"\n__rc=$?\necho ""\necho "{MARKER}$(pwd)"\nexit $__rc'
        kill_active()
        proc = subprocess.Popen(
            ["bash", "-c", wrapped],
            cwd=cwd,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=True,
        )
        with ACTIVE_LOCK:
            ACTIVE_PROC = proc
        try:
            stdout_raw, stderr_raw = proc.communicate(timeout=60)
            cancelled = proc.returncode == -9
            lines = stdout_raw.splitlines()
            next_cwd = cwd
            for i in range(len(lines) - 1, -1, -1):
                if lines[i].startswith(MARKER):
                    next_cwd = lines[i][len(MARKER):].strip() or cwd
                    lines.pop(i)
                    if i > 0 and lines[i - 1] == "":
                        lines.pop(i - 1)
                    break
            out = ("\n".join(lines) + "\n") if lines else ""
            return self._send(200, {"stdout": out, "stderr": stderr_raw, "exit_code": proc.returncode, "cwd": next_cwd, "timed_out": False, "cancelled": cancelled})
        except subprocess.TimeoutExpired:
            kill_active()
            return self._send(200, {"stdout": "", "stderr": "Timeout 60 detik\n", "exit_code": -1, "cwd": cwd, "timed_out": True, "cancelled": False})
        finally:
            with ACTIVE_LOCK:
                if ACTIVE_PROC is proc:
                    ACTIVE_PROC = None

    def log_message(self, fmt, *args):
        print("[AdCode]", fmt % args)

if __name__ == "__main__":
    print(f"AdCode Termux Bridge aktif di http://127.0.0.1:{PORT}")
    if TOKEN:
        print("Proteksi token aktif")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
"##;
    fs::write(&target, script).map_err(|e| format!("Gagal tulis skrip bridge: {e}"))?;
    Ok(norm(&target))
}

fn compute_git_blobs_sync(root: &str) -> Result<Vec<BlobInfo>, String> {
    let root_path = Path::new(root);
    if !root_path.exists() {
        return Err("Folder proyek tidak ditemukan".into());
    }
    let mut blobs = Vec::new();
    let walker = WalkBuilder::new(root_path)
        .hidden(false)
        .git_ignore(false)
        .max_depth(Some(8))
        .filter_entry(|e| !is_ignored_name(&e.file_name().to_string_lossy()))
        .build();

    for result in walker.flatten() {
        let p = result.path();
        if !p.is_file() {
            continue;
        }
        let Ok(meta) = p.metadata() else { continue };
        if meta.len() > 5_000_000 {
            continue;
        }
        let Ok(bytes) = fs::read(p) else { continue };
        let rel_path = p
            .strip_prefix(root_path)
            .unwrap_or(p)
            .to_string_lossy()
            .replace('\\', "/");
        blobs.push(BlobInfo {
            rel_path,
            sha: sha1_git_blob(&bytes),
            size: meta.len(),
        });
        if blobs.len() >= 1500 {
            break;
        }
    }
    Ok(blobs)
}

#[tauri::command]
async fn compute_git_blobs(root: String) -> Result<Vec<BlobInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || compute_git_blobs_sync(&root))
        .await
        .map_err(|e| format!("Task git scan gagal: {e}"))?
}

fn export_project_zip_sync(root: &str, dest_zip: &str) -> Result<ZipExportResult, String> {
    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return Err("Folder proyek tidak ditemukan".into());
    }
    let dest_path = Path::new(dest_zip);
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Gagal membuat folder tujuan ZIP: {e}"))?;
    }
    let dest_norm = norm(dest_path);

    let file = fs::File::create(dest_path).map_err(|e| format!("Gagal membuat ZIP: {e}"))?;
    let mut out = BufWriter::new(file);
    let mut central = Vec::new();
    let mut offset: u32 = 0;
    let mut file_count: usize = 0;
    let mut total_bytes: u64 = 0;

    let walker = WalkBuilder::new(root_path)
        .hidden(false)
        .git_ignore(false)
        .max_depth(Some(10))
        .filter_entry(|e| !is_ignored_name(&e.file_name().to_string_lossy()))
        .build();

    for result in walker.flatten() {
        if file_count >= u16::MAX as usize {
            break;
        }
        let p = result.path();
        if !p.is_file() || norm(p) == dest_norm {
            continue;
        }
        let rel = p
            .strip_prefix(root_path)
            .unwrap_or(p)
            .to_string_lossy()
            .replace('\\', "/");
        let name_bytes = rel.as_bytes();
        if name_bytes.len() > u16::MAX as usize {
            continue;
        }
        let data = fs::read(p).map_err(|e| format!("Gagal membaca {rel}: {e}"))?;
        let crc = crc32_ieee(&data);
        let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&data).map_err(|e| e.to_string())?;
        let compressed = enc.finish().map_err(|e| e.to_string())?;
        let uncomp_sz = data.len() as u32;
        let comp_sz = compressed.len() as u32;
        let name_len = name_bytes.len() as u16;

        // Local file header
        out.write_all(&0x0403_4B50u32.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&20u16.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&0x0800u16.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&8u16.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&0u16.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&0x5421u16.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&crc.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&comp_sz.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&uncomp_sz.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&name_len.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(&0u16.to_le_bytes()).map_err(|e| e.to_string())?;
        out.write_all(name_bytes).map_err(|e| e.to_string())?;
        out.write_all(&compressed).map_err(|e| e.to_string())?;

        // Central directory header
        central.extend_from_slice(&0x0201_4B50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&0x0800u16.to_le_bytes());
        central.extend_from_slice(&8u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0x5421u16.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&comp_sz.to_le_bytes());
        central.extend_from_slice(&uncomp_sz.to_le_bytes());
        central.extend_from_slice(&name_len.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(name_bytes);

        offset = offset.wrapping_add(30 + name_len as u32 + comp_sz);
        total_bytes += data.len() as u64;
        file_count += 1;
    }

    let cd_size = central.len() as u32;
    let cd_offset = offset;
    out.write_all(&central).map_err(|e| e.to_string())?;
    out.write_all(&0x0605_4B50u32.to_le_bytes()).map_err(|e| e.to_string())?;
    out.write_all(&0u16.to_le_bytes()).map_err(|e| e.to_string())?;
    out.write_all(&0u16.to_le_bytes()).map_err(|e| e.to_string())?;
    out.write_all(&(file_count as u16).to_le_bytes()).map_err(|e| e.to_string())?;
    out.write_all(&(file_count as u16).to_le_bytes()).map_err(|e| e.to_string())?;
    out.write_all(&cd_size.to_le_bytes()).map_err(|e| e.to_string())?;
    out.write_all(&cd_offset.to_le_bytes()).map_err(|e| e.to_string())?;
    out.write_all(&0u16.to_le_bytes()).map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())?;

    Ok(ZipExportResult {
        zip_path: dest_norm,
        file_count,
        total_bytes,
    })
}

#[tauri::command]
async fn export_project_zip(root: String, dest_zip: String) -> Result<ZipExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || export_project_zip_sync(&root, &dest_zip))
        .await
        .map_err(|e| format!("Task export ZIP gagal: {e}"))?
}

fn rd_u16(buf: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([buf[off], buf[off + 1]])
}
fn rd_u32(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

fn import_project_zip_sync(zip_path: &str, dest_dir: &str) -> Result<ZipImportResult, String> {
    let data = fs::read(zip_path).map_err(|e| format!("Gagal membaca ZIP: {e}"))?;
    if data.len() < 22 {
        return Err("File ZIP rusak atau kosong".into());
    }
    let min_pos = data.len().saturating_sub(65557);
    let mut eocd_pos = None;
    for i in (min_pos..=data.len() - 22).rev() {
        if rd_u32(&data, i) == 0x0605_4B50 {
            eocd_pos = Some(i);
            break;
        }
    }
    let eocd = eocd_pos.ok_or("Signature EOCD ZIP tidak ditemukan")?;
    let total_entries = rd_u16(&data, eocd + 10) as usize;
    let cd_offset = rd_u32(&data, eocd + 16) as usize;

    let base = Path::new(dest_dir);
    fs::create_dir_all(base).map_err(|e| format!("Gagal buat folder tujuan: {e}"))?;

    let mut pos = cd_offset;
    let mut file_count = 0usize;
    let mut extracted_bytes: u64 = 0;

    for _ in 0..total_entries {
        if pos + 46 > data.len() || rd_u32(&data, pos) != 0x0201_4B50 {
            break;
        }
        let method = rd_u16(&data, pos + 10);
        let comp_sz = rd_u32(&data, pos + 20) as usize;
        let name_len = rd_u16(&data, pos + 28) as usize;
        let extra_len = rd_u16(&data, pos + 30) as usize;
        let comment_len = rd_u16(&data, pos + 32) as usize;
        let local_off = rd_u32(&data, pos + 42) as usize;

        if pos + 46 + name_len > data.len() {
            return Err("Header nama file ZIP rusak".into());
        }
        let raw_name =
            String::from_utf8_lossy(&data[pos + 46..pos + 46 + name_len]).replace('\\', "/");
        pos += 46 + name_len + extra_len + comment_len;

        let mut safe_rel = PathBuf::new();
        let mut unsafe_path = false;
        for c in Path::new(&raw_name).components() {
            match c {
                Component::Normal(seg) => safe_rel.push(seg),
                Component::CurDir => {}
                _ => {
                    unsafe_path = true;
                    break;
                }
            }
        }
        if unsafe_path || safe_rel.as_os_str().is_empty() {
            continue;
        }

        let target = base.join(&safe_rel);
        if raw_name.ends_with('/') {
            let _ = fs::create_dir_all(&target);
            continue;
        }
        if local_off + 30 > data.len() || rd_u32(&data, local_off) != 0x0403_4B50 {
            continue;
        }
        let l_name_len = rd_u16(&data, local_off + 26) as usize;
        let l_extra_len = rd_u16(&data, local_off + 28) as usize;
        let payload_start = local_off + 30 + l_name_len + l_extra_len;
        let payload_end = payload_start.saturating_add(comp_sz);
        if payload_end > data.len() {
            return Err(format!("Data ZIP terpotong pada {raw_name}"));
        }
        let payload = &data[payload_start..payload_end];
        let remain_cap = MAX_ZIP_EXTRACT_BYTES.saturating_sub(extracted_bytes);
        let content = match method {
            0 => {
                if (payload.len() as u64) > remain_cap {
                    return Err("Ukuran ekstraksi ZIP melebihi batas aman (150 MB)".into());
                }
                payload.to_vec()
            }
            8 => {
                let dec = DeflateDecoder::new(payload);
                let mut out = Vec::new();
                dec.take(remain_cap + 1)
                    .read_to_end(&mut out)
                    .map_err(|e| format!("Gagal ekstrak {raw_name}: {e}"))?;
                if (out.len() as u64) > remain_cap {
                    return Err("Ukuran ekstraksi ZIP melebihi batas aman (150 MB)".into());
                }
                out
            }
            _ => continue,
        };
        extracted_bytes += content.len() as u64;
        if let Some(parent) = target.parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(&target, content).map_err(|e| format!("Gagal tulis {raw_name}: {e}"))?;
        file_count += 1;
    }

    Ok(ZipImportResult {
        dest_dir: norm(base),
        file_count,
    })
}

#[tauri::command]
async fn import_project_zip(zip_path: String, dest_dir: String) -> Result<ZipImportResult, String> {
    tauri::async_runtime::spawn_blocking(move || import_project_zip_sync(&zip_path, &dest_dir))
        .await
        .map_err(|e| format!("Task import ZIP gagal: {e}"))?
}

fn mime_for_ext(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "xml" => "application/xml; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "mp4" => "video/mp4",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain; charset=utf-8",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
fn start_live_server(
    root: String,
    state: tauri::State<'_, LiveServerState>,
) -> Result<String, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err("Folder workspace tidak valid.".into());
    }
    let root_canon = root_path.canonicalize().map_err(|e| e.to_string())?;

    let mut guard = state.handle.lock().map_err(|e| e.to_string())?;
    if let Some(ref existing) = *guard {
        if let Ok(mut r) = existing.root.lock() {
            *r = root_canon;
        }
        return Ok(format!("http://127.0.0.1:{}", existing.port));
    }

    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let root_arc = Arc::new(Mutex::new(root_canon));
    let worker_root = root_arc.clone();

    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut stream = stream;
            let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
            let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
            let mut reader = BufReader::new(match stream.try_clone() {
                Ok(s) => s,
                Err(_) => continue,
            });
            let mut req_line = String::new();
            if reader.read_line(&mut req_line).is_err() {
                continue;
            }
            let raw_path = req_line.split_whitespace().nth(1).unwrap_or("/");
            let no_query = raw_path
                .split('?')
                .next()
                .unwrap_or("/")
                .split('#')
                .next()
                .unwrap_or("/");
            let decoded = percent_decode(no_query);
            let clean_path = decoded.trim_start_matches('/');
            let rel = if clean_path.is_empty() {
                "index.html"
            } else {
                clean_path
            };
            if rel.contains("..") {
                let _ = stream.write_all(
                    b"HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nConnection: close\r\n\r\nForbidden",
                );
                continue;
            }

            let base_canon = match worker_root.lock() {
                Ok(g) => g.clone(),
                Err(_) => continue,
            };
            let target = base_canon.join(rel);
            let resolved = if target.is_dir() {
                target.join("index.html")
            } else {
                target
            };
            match resolved.canonicalize() {
                Ok(c) if c.starts_with(&base_canon) && c.is_file() => match fs::read(&c) {
                    Ok(body) => {
                        let mime = mime_for_ext(&c);
                        let header = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                            mime,
                            body.len()
                        );
                        let _ = stream.write_all(header.as_bytes());
                        let _ = stream.write_all(&body);
                    }
                    Err(_) => {
                        let _ = stream.write_all(
                            b"HTTP/1.1 500 Internal Server Error\r\nContent-Type: text/plain\r\nContent-Length: 5\r\nConnection: close\r\n\r\nError",
                        );
                    }
                },
                _ => {
                    let _ = stream.write_all(
                        b"HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found",
                    );
                }
            }
        }
    });

    *guard = Some(LiveServerHandle {
        port,
        root: root_arc,
    });
    Ok(format!("http://127.0.0.1:{port}"))
}

fn parse_github_slug_from_git_config(cfg_text: &str) -> String {
    for raw_line in cfg_text.lines() {
        let line = raw_line.trim();
        let Some(rest) = line.strip_prefix("url") else {
            continue;
        };
        let rest = rest.trim_start();
        let Some(url) = rest.strip_prefix('=').map(str::trim) else {
            continue;
        };
        let after_gh = if let Some(idx) = url.find("github.com/") {
            &url[idx + "github.com/".len()..]
        } else if let Some(idx) = url.find("github.com:") {
            &url[idx + "github.com:".len()..]
        } else {
            continue;
        };
        let clean = after_gh
            .trim_matches('/')
            .strip_suffix(".git")
            .unwrap_or(after_gh.trim_matches('/'));
        if clean.split('/').count() == 2 && !clean.contains(' ') {
            return clean.to_string();
        }
    }
    String::new()
}

fn detect_local_git_info_sync(root: &str) -> LocalGitInfo {
    let git_dir = Path::new(root).join(".git");
    let head_path = git_dir.join("HEAD");
    let Ok(head_raw) = fs::read_to_string(&head_path) else {
        return LocalGitInfo {
            has_git: false,
            branch: String::new(),
            repo_slug: String::new(),
        };
    };
    let head = head_raw.trim();
    let branch = if let Some(b) = head.strip_prefix("ref: refs/heads/") {
        b.trim().to_string()
    } else {
        head.chars().take(7).collect()
    };
    let repo_slug = fs::read_to_string(git_dir.join("config"))
        .map(|c| parse_github_slug_from_git_config(&c))
        .unwrap_or_default();

    LocalGitInfo {
        has_git: true,
        branch,
        repo_slug,
    }
}

#[tauri::command]
fn detect_local_git_info(root: String) -> Result<LocalGitInfo, String> {
    Ok(detect_local_git_info_sync(&root))
}

fn replace_in_workspace_sync(
    root: &str,
    scope_rel: &str,
    query: &str,
    replacement: &str,
) -> Result<ReplaceResult, String> {
    if query.is_empty() {
        return Err("Kata kunci pencarian tidak boleh kosong".into());
    }
    let root_path = Path::new(root);
    let search_root = if scope_rel.trim().is_empty() {
        root_path.to_path_buf()
    } else {
        root_path.join(scope_rel.trim().trim_start_matches('/'))
    };
    if !search_root.exists() {
        return Err("Folder cakupan tidak ditemukan".into());
    }

    let walker = WalkBuilder::new(&search_root)
        .hidden(false)
        .git_ignore(false)
        .max_depth(Some(8))
        .filter_entry(|e| !is_ignored_name(&e.file_name().to_string_lossy()))
        .build();

    let mut files_changed = 0usize;
    let mut replacements = 0usize;
    let mut changed_paths = Vec::new();

    for result in walker.flatten() {
        let path = result.path();
        if !path.is_file() {
            continue;
        }
        if path.metadata().map(|m| m.len() > 2_000_000).unwrap_or(true) {
            continue;
        }
        let Ok(bytes) = fs::read(path) else {
            continue;
        };
        let check_len = bytes.len().min(4096);
        if is_binary_sample(&bytes[..check_len]) {
            continue;
        }
        let Ok(content) = String::from_utf8(bytes) else {
            continue;
        };
        let count = content.matches(query).count();
        if count == 0 {
            continue;
        }
        let updated = content.replace(query, replacement);
        fs::write(path, updated)
            .map_err(|e| format!("Gagal menulis {}: {e}", norm(path)))?;
        files_changed += 1;
        replacements += count;
        changed_paths.push(norm(path));
    }

    Ok(ReplaceResult {
        files_changed,
        replacements,
        changed_paths,
    })
}

#[tauri::command]
async fn replace_in_workspace(
    root: String,
    scope_rel: String,
    query: String,
    replacement: String,
) -> Result<ReplaceResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        replace_in_workspace_sync(&root, &scope_rel, &query, &replacement)
    })
    .await
    .map_err(|e| format!("Task replace gagal: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ShellState::default())
        .manage(LiveServerState::default())
        .invoke_handler(tauri::generate_handler![
            check_storage_status,
            list_directories,
            list_dir_and_zips,
            create_project_folder,
            list_files,
            read_file,
            write_file,
            read_file_base64,
            write_file_base64,
            create_file,
            create_dir,
            duplicate_entry,
            delete_entry,
            rename_entry,
            search_in_workspace,
            run_local_shell,
            stop_shell_command,
            check_termux_bridge,
            run_termux_bridge,
            stop_termux_bridge,
            save_termux_bridge_script,
            compute_git_blobs,
            export_project_zip,
            import_project_zip,
            start_live_server,
            detect_local_git_info,
            replace_in_workspace,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_base64_roundtrip() {
        for sample in [
            b"".as_slice(),
            b"a".as_slice(),
            b"ab".as_slice(),
            b"abc".as_slice(),
            b"AdCode Lightweight VS Code on Android & Linux!".as_slice(),
            &[0u8, 127, 128, 255, 1, 2, 3],
        ] {
            let enc = base64_encode(sample);
            let dec = base64_decode(&enc).expect("base64 decode ok");
            assert_eq!(dec, sample);
        }
    }

    #[test]
    fn test_sha1_git_blob_known_vector() {
        // `printf "hello world\n" | git hash-object --stdin` == 3b18e512dba79e4c8300dd08aeb37f8e728b8dad
        assert_eq!(
            sha1_git_blob(b"hello world\n"),
            "3b18e512dba79e4c8300dd08aeb37f8e728b8dad"
        );
        // Empty git blob == e69de29bb2d1d6434b8b29ae775ad8c2e48c5391
        assert_eq!(
            sha1_git_blob(b""),
            "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"
        );
    }

    #[test]
    fn test_crc32_known_vector() {
        assert_eq!(crc32_ieee(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn test_contains_ignore_case_ascii_and_unicode() {
        assert!(contains_ignore_case("fn Main_Loop() {}", "main_loop"));
        assert!(!contains_ignore_case("short", "longer_needle"));
        assert!(contains_ignore_case("Halo Dunia AdCode", "dunia"));
        assert!(contains_ignore_case("Café编辑器", "café"));
    }

    #[test]
    fn test_percent_decode() {
        assert_eq!(percent_decode("/folder%20ku/index.html"), "/folder ku/index.html");
        assert_eq!(percent_decode("/plain/path.js"), "/plain/path.js");
    }

    #[test]
    fn test_split_cwd_marker() {
        let raw = "file1.rs\n\n__ADCODE_CWD__/root/Adcode\n".to_string();
        let (out, cwd) = split_cwd_marker(raw, "/fallback");
        assert_eq!(out, "file1.rs\n");
        assert_eq!(cwd, "/root/Adcode");
    }

    #[test]
    fn test_zip_export_and_import_roundtrip() {
        let tmp = std::env::temp_dir().join(format!("adcode_test_{}", std::process::id()));
        let src = tmp.join("src_proj");
        let dst = tmp.join("dst_proj");
        let zip_file = tmp.join("proj.zip");
        let _ = fs::remove_dir_all(&tmp);

        fs::create_dir_all(src.join("sub")).unwrap();
        fs::write(src.join("index.html"), "<h1>AdCode</h1>").unwrap();
        fs::write(src.join("sub/app.rs"), "fn main() {}\n").unwrap();

        let exp = export_project_zip_sync(&norm(&src), &norm(&zip_file)).unwrap();
        assert_eq!(exp.file_count, 2);

        let imp = import_project_zip_sync(&norm(&zip_file), &norm(&dst)).unwrap();
        assert_eq!(imp.file_count, 2);
        assert_eq!(fs::read_to_string(dst.join("index.html")).unwrap(), "<h1>AdCode</h1>");
        assert_eq!(
            fs::read_to_string(dst.join("sub/app.rs")).unwrap(),
            "fn main() {}\n"
        );

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_git_info_and_workspace_replace() {
        let tmp = std::env::temp_dir().join(format!("adcode_git_rep_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join(".git")).unwrap();
        fs::write(tmp.join(".git/HEAD"), "ref: refs/heads/fix/perbaikan\n").unwrap();
        fs::write(
            tmp.join(".git/config"),
            "[remote \"origin\"]\n\turl = https://github.com/astrojago/Adcode.git\n",
        )
        .unwrap();
        fs::write(tmp.join("hello.rs"), "let msg = \"old_val\";\nlet b = \"old_val\";\n").unwrap();

        let info = detect_local_git_info_sync(&norm(&tmp));
        assert!(info.has_git);
        assert_eq!(info.branch, "fix/perbaikan");
        assert_eq!(info.repo_slug, "astrojago/Adcode");

        let rep = replace_in_workspace_sync(&norm(&tmp), "", "old_val", "new_val").unwrap();
        assert_eq!(rep.files_changed, 1);
        assert_eq!(rep.replacements, 2);
        assert!(fs::read_to_string(tmp.join("hello.rs"))
            .unwrap()
            .contains("new_val"));

        let _ = fs::remove_dir_all(&tmp);
    }
}
