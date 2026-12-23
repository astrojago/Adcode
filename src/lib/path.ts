// Utilitas path POSIX super ringan (tanpa dependensi)

export function normalize(p: string): string {
  const parts: string[] = [];
  for (const seg of p.replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return "/" + parts.join("/");
}

export function join(...segs: string[]): string {
  return normalize(segs.join("/"));
}

export function resolve(cwd: string, p: string): string {
  if (!p) return cwd;
  if (p.startsWith("~")) return normalize("/" + p.slice(1));
  return p.startsWith("/") ? normalize(p) : normalize(cwd + "/" + p);
}

export function dirname(p: string): string {
  const n = normalize(p);
  const i = n.lastIndexOf("/");
  return i <= 0 ? "/" : n.slice(0, i);
}

export function basename(p: string): string {
  const n = normalize(p);
  return n === "/" ? "/" : n.slice(n.lastIndexOf("/") + 1);
}

export function extname(p: string): string {
  const b = basename(p);
  const i = b.lastIndexOf(".");
  return i <= 0 ? "" : b.slice(i + 1).toLowerCase();
}

export function relative(root: string, p: string): string {
  const r = normalize(root);
  const n = normalize(p);
  if (n === r) return "";
  if (r === "/") return n.slice(1);
  return n.startsWith(r + "/") ? n.slice(r.length + 1) : n;
}

export function isInside(root: string, p: string): boolean {
  const r = normalize(root);
  const n = normalize(p);
  return r === "/" || n === r || n.startsWith(r + "/");
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
