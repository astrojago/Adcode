import { useEffect, useMemo, useState } from "react";
import { ExternalLink, RefreshCw, X } from "lucide-react";
import { log, setState, useStore } from "../lib/store";
import { vfs } from "../lib/vfs";
import { editorApi } from "../lib/editor";
import { basename, dirname, resolve } from "../lib/path";

const BRIDGE = `<script>(function(){var P=function(t,a){try{parent.postMessage({__adcode:1,t:t,a:[].map.call(a,function(x){try{return typeof x==='string'?x:JSON.stringify(x)}catch(e){return String(x)}})},'*')}catch(e){}};['log','warn','error','info'].forEach(function(k){var o=console[k];console[k]=function(){P(k,arguments);o.apply(console,arguments)}});window.addEventListener('error',function(e){P('error',[e.message+' (baris '+(e.lineno||0)+')'])});window.addEventListener('unhandledrejection',function(e){P('error',['Promise ditolak: '+e.reason])})})();<\/script>`;

const textOf = (p: string) => editorApi.states.get(p)?.doc.toString() ?? vfs.read(p);

export function buildPreviewHtml(path: string): string {
  const dir = dirname(path);
  let html = textOf(path) ?? "";
  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel=["']?stylesheet/i.test(tag)) return tag;
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || /^(https?:)?\/\//.test(href)) return tag;
    const css = textOf(resolve(dir, href));
    return css === undefined ? tag : `<style data-href="${href}">\n${css}\n</style>`;
  });
  html = html.replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, a: string, src: string, b: string) => {
    if (/^(https?:)?\/\//.test(src)) return tag;
    const js = textOf(resolve(dir, src));
    return js === undefined ? tag : `<script${a}${b}>\n${js.replace(/<\/script/gi, "<\\/script")}\n<\/script>`;
  });
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + BRIDGE) : BRIDGE + html;
}

export function Preview() {
  const path = useStore((s) => s.previewPath);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    if (!path) return;
    let t = 0;
    const bump = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setRev((r) => r + 1), 600);
    };
    editorApi.ticks.add(bump);
    const off = vfs.subscribe(bump);
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { __adcode?: number; t: string; a: string[] };
      if (d && d.__adcode) log(`[preview] ${d.a.join(" ")}`, d.t === "error" ? "err" : d.t === "warn" ? "warn" : undefined);
    };
    window.addEventListener("message", onMsg);
    return () => {
      editorApi.ticks.delete(bump);
      off();
      window.removeEventListener("message", onMsg);
      window.clearTimeout(t);
    };
  }, [path]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const doc = useMemo(() => (path && vfs.isFile(path) ? buildPreviewHtml(path) : ""), [path, rev]);
  if (!path) return null;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-vs-editor md:static md:z-auto md:w-[45%] md:min-w-[280px] md:border-l md:border-vs-border">
      <div className="flex h-[35px] shrink-0 items-center gap-2 border-b border-vs-border bg-vs-sidebar px-3 text-[11px] tracking-wide uppercase">
        <span className="truncate">Preview: {basename(path)}</span>
        <span className="flex-1" />
        <button title="Muat ulang" className="rounded p-1 hover:bg-vs-hover" onClick={() => setRev((r) => r + 1)}>
          <RefreshCw size={14} />
        </button>
        <button
          title="Buka di tab browser"
          className="rounded p-1 hover:bg-vs-hover"
          onClick={() => window.open(URL.createObjectURL(new Blob([doc], { type: "text/html" })), "_blank")}
        >
          <ExternalLink size={14} />
        </button>
        <button title="Tutup" className="rounded p-1 hover:bg-vs-hover" onClick={() => setState({ previewPath: null })}>
          <X size={15} />
        </button>
      </div>
      <iframe title="preview" className="min-h-0 w-full flex-1 bg-white" sandbox="allow-scripts allow-forms allow-modals allow-popups" srcDoc={doc} />
    </div>
  );
}
