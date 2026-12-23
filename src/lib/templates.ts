import { vfs } from "./vfs";

export interface Template {
  id: string;
  label: string;
  desc: string;
  files: (name: string) => Record<string, string>;
}

const webIndex = (name: string) => `<!DOCTYPE html>
<html lang="id">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <main class="card">
      <h1>Halo dari ${name} 👋</h1>
      <p>Edit file ini lalu tekan <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> untuk preview.</p>
      <button id="btn">Klik saya</button>
      <p id="out"></p>
    </main>
    <script src="script.js"></script>
  </body>
</html>
`;

const webCss = `:root { color-scheme: dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, sans-serif;
  background: radial-gradient(circle at top, #1f2a44, #0b1020);
  color: #e6edf7;
}
.card {
  padding: 2rem 2.5rem;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  text-align: center;
}
button {
  padding: 0.6rem 1.2rem;
  border: 0;
  border-radius: 8px;
  background: #3b82f6;
  color: white;
  font-size: 1rem;
  cursor: pointer;
}
button:hover { background: #2563eb; }
kbd { background: #0006; padding: 2px 6px; border-radius: 4px; }
`;

const webJs = `let count = 0;
const btn = document.getElementById("btn");
const out = document.getElementById("out");

btn.addEventListener("click", () => {
  count++;
  out.textContent = \`Diklik \${count} kali\`;
  console.log("klik ke-" + count);
});
`;

export const TEMPLATES: Template[] = [
  {
    id: "web",
    label: "Web (HTML + CSS + JS)",
    desc: "Halaman statis dengan preview langsung",
    files: (n) => ({
      "index.html": webIndex(n),
      "style.css": webCss,
      "script.js": webJs,
      "README.md": `# ${n}\n\nProject web statis. Buka \`index.html\` lalu jalankan **Preview HTML**.\n`,
    }),
  },
  {
    id: "node",
    label: "JavaScript (Node-style)",
    desc: "Skrip JS yang bisa dijalankan langsung di editor",
    files: (n) => ({
      "main.js": `// ${n}\nconst fib = (n) => (n < 2 ? n : fib(n - 1) + fib(n - 2));\n\nfor (let i = 0; i < 10; i++) {\n  console.log(\`fib(\${i}) = \${fib(i)}\`);\n}\n`,
      "package.json": JSON.stringify({ name: n, version: "1.0.0", main: "main.js" }, null, 2) + "\n",
      "README.md": `# ${n}\n\nJalankan dengan tombol ▶ atau \`node main.js\` di terminal.\n`,
    }),
  },
  {
    id: "python",
    label: "Python",
    desc: "Skrip Python (dijalankan via shell native)",
    files: (n) => ({
      "main.py": `def greet(name: str) -> str:\n    return f"Halo, {name}!"\n\n\nif __name__ == "__main__":\n    print(greet("${n}"))\n`,
      "README.md": `# ${n}\n\nProject Python.\n`,
    }),
  },
  {
    id: "rust",
    label: "Rust (Cargo)",
    desc: "Crate biner dengan Cargo.toml",
    files: (n) => ({
      "Cargo.toml": `[package]\nname = "${n.replace(/[^a-zA-Z0-9_-]/g, "_")}"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n`,
      "src/main.rs": `fn main() {\n    let nama = "${n}";\n    println!("Halo dari {nama}!");\n\n    let kuadrat: Vec<u32> = (1..=5).map(|x| x * x).collect();\n    println!("{:?}", kuadrat);\n}\n`,
      ".gitignore": "target/\n",
      "README.md": `# ${n}\n\nJalankan: \`cargo run\`\n`,
    }),
  },
  {
    id: "empty",
    label: "Folder kosong",
    desc: "Mulai dari nol",
    files: (n) => ({ "README.md": `# ${n}\n` }),
  },
];

export function createProject(templateId: string, name: string): string {
  const tpl = TEMPLATES.find((t) => t.id === templateId) ?? TEMPLATES[0];
  const safe = name.trim().replace(/[\\/]/g, "-") || "project";
  const dir = "/" + vfs.uniqueName("/", safe);
  vfs.mkdir(dir);
  for (const [rel, content] of Object.entries(tpl.files(safe))) vfs.write(`${dir}/${rel}`, content);
  return dir;
}

/** Data awal saat pertama kali dibuka. */
export function seedIfEmpty() {
  if (vfs.load() && vfs.walkFiles("/").length) return;
  createProject("web", "hello-web");
  createProject("rust", "hello-rust");
  vfs.mkdir("/playground");
  vfs.write(
    "/playground/demo.js",
    `// Tekan F5 / tombol ▶ untuk menjalankan\nconst data = [5, 3, 8, 1, 9, 2];\nconsole.log("asli  :", data);\nconsole.log("urut  :", [...data].sort((a, b) => a - b));\nconsole.log("jumlah:", data.reduce((a, b) => a + b, 0));\n\nconst tunda = (ms) => new Promise((r) => setTimeout(r, ms));\nawait tunda(300);\nconsole.warn("selesai setelah 300ms");\n`,
  );
  vfs.write("/playground/data.json", JSON.stringify({ nama: "AdCode", ringan: true, fitur: ["editor", "terminal", "git"] }, null, 2) + "\n");
  vfs.write("/playground/notes.md", "# Catatan\n\n- [x] Buka AdCode\n- [ ] Coba `Ctrl+P` untuk cari file\n- [ ] Coba `Ctrl+Shift+P` untuk command palette\n\n```js\nconsole.log('halo');\n```\n");
  vfs.persist();
}
