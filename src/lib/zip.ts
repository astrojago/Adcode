// ZIP minimal (export + import) memakai CompressionStream bawaan browser — nol dependensi.
import { vfs } from "./vfs";
import { relative } from "./path";

const enc = new TextEncoder();
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pipe(data: Uint8Array, stream: { writable: WritableStream; readable: ReadableStream }) {
  const w = stream.writable.getWriter();
  w.write(data as BufferSource);
  w.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function exportZip(root: string): Promise<{ blob: Blob; count: number }> {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const canDeflate = typeof CompressionStream !== "undefined";
  const files = vfs.walkFiles(root);
  const dirs = vfs.walkDirs(root).filter((d) => !files.some((f) => f.startsWith(d + "/")));
  const entries = [
    ...files.map((f) => ({ name: relative(root, f), data: enc.encode(vfs.read(f) ?? "") })),
    ...dirs.map((d) => ({ name: relative(root, d) + "/", data: new Uint8Array() })),
  ];
  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    let body = e.data;
    let method = 0;
    if (canDeflate && e.data.length > 64) {
      const d = await pipe(e.data, new CompressionStream("deflate-raw"));
      if (d.length < e.data.length) {
        body = d;
        method = 8;
      }
    }
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, method, true);
    lh.setUint16(10, 0, true);
    lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, body.length, true);
    lh.setUint32(22, e.data.length, true);
    lh.setUint16(26, name.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, method, true);
    ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, body.length, true);
    ch.setUint32(24, e.data.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(38, e.name.endsWith("/") ? 0x10 : 0, true);
    ch.setUint32(42, offset, true);
    chunks.push(new Uint8Array(lh.buffer), name, body);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const parts = [...chunks, ...central, new Uint8Array(end.buffer)];
  return { blob: new Blob(parts as BlobPart[], { type: "application/zip" }), count: entries.length };
}

export async function importZip(buf: ArrayBuffer): Promise<{ files: Record<string, string>; dirs: string[]; skipped: number }> {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Bukan file ZIP yang valid");
  const total = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files: Record<string, string> = {};
  const dirs: string[] = [];
  let skipped = 0;
  const dec = new TextDecoder("utf-8", { fatal: true });
  for (let i = 0; i < total; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.includes("..") || name.startsWith("/")) {
      skipped++;
      continue;
    }
    if (name.endsWith("/")) {
      dirs.push(name.replace(/\/$/, ""));
      continue;
    }
    const lnlen = dv.getUint16(lho + 26, true);
    const lxlen = dv.getUint16(lho + 28, true);
    const start = lho + 30 + lnlen + lxlen;
    let data = u8.subarray(start, start + csize);
    try {
      if (method === 8) data = await pipe(data, new DecompressionStream("deflate-raw"));
      else if (method !== 0) throw new Error("metode tidak didukung");
      if (data.length > 1_500_000) throw new Error("terlalu besar");
      files[name] = dec.decode(data);
    } catch {
      skipped++; // biner / terlalu besar / tidak didukung
    }
  }
  return { files, dirs, skipped };
}

export function download(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
