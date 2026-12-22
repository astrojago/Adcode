use ignore::WalkBuilder;
use serde::Serialize;
use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

#[derive(Serialize)]
struct StorageStatus {
    primary_root: String,
    storage_base: String,
    has_primary_access: bool,
    error: String,
}

#[derive(Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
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

fn norm(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    let trimmed = s.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    }
}

fn test_writable(dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let probe = dir.join(".adcode_write_probe");
    fs::write(&probe, "ok").map_err(|e| e.to_string())?;
    let _ = fs::remove_file(&probe);
    Ok(())
}

#[tauri::command]
fn check_storage_status(app: tauri::AppHandle) -> Result<StorageStatus, String> {
    let storage_base = PathBuf::from("/storage/emulated/0");
    let primary_dir = if storage_base.exists() {
        storage_base.join("AdCode")
    } else {
        app.path()
            .app_data_dir()
            .map_err(|e| format!("Gagal akses app_data_dir: {e}"))?
            .join("AdCode")
    };

    let base_out = if storage_base.exists() {
        norm(&storage_base)
    } else {
        norm(primary_dir.parent().unwrap_or(&primary_dir))
    };

    match test_writable(&primary_dir) {
        Ok(_) => Ok(StorageStatus {
            primary_root: norm(&primary_dir),
            storage_base: base_out,
            has_primary_access: true,
            error: String::new(),
        }),
        Err(err) => Ok(StorageStatus {
            primary_root: norm(&primary_dir),
            storage_base: base_out,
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
        format!("Izin penyimpanan belum aktif untuk {base_dir}. Aktifkan Akses semua file dulu. ({e})")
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
            let _ = fs::write(
                target.join("Cargo.toml"),
                format!(
                    "[package]\nname = \"{}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
                    clean.to_lowercase().replace(' ', "-")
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

#[tauri::command]
fn list_files(root: String) -> Result<Vec<FileEntry>, String> {
    let root_path = Path::new(&root);
    if !root_path.exists() {
        return Err(format!("Folder tidak ditemukan: {root}"));
    }
    let mut entries = Vec::new();
    let walker = WalkBuilder::new(root_path)
        .hidden(false)
        .git_ignore(false)
        .max_depth(Some(8))
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            name != ".git"
                && name != "node_modules"
                && name != "target"
                && name != ".adcode_write_probe"
        })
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
        if entries.len() >= 2000 {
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
fn read_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Gagal membaca file: {e}"))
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
fn delete_entry(path: String) -> Result<(), String> {
    let clean = path.trim_end_matches('/');
    if clean.is_empty()
        || clean == "/"
        || clean == "/storage/emulated/0"
        || clean == "/storage/emulated/0/AdCode"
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

#[tauri::command]
fn search_in_workspace(
    root: String,
    scope_rel: String,
    query: String,
    mode: String,
) -> Result<Vec<SearchHit>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let root_path = Path::new(&root);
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
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            name != ".git"
                && name != "node_modules"
                && name != "target"
                && name != ".adcode_write_probe"
        })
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

        if want_name && (name.to_lowercase().contains(&q) || rel_path.to_lowercase().contains(&q)) {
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
            let Ok(content) = fs::read_to_string(path) else {
                continue;
            };
            for (idx, line) in content.lines().enumerate() {
                if line.to_lowercase().contains(&q) {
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            check_storage_status,
            list_directories,
            create_project_folder,
            list_files,
            read_file,
            write_file,
            create_file,
            create_dir,
            delete_entry,
            rename_entry,
            search_in_workspace
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
