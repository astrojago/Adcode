import { useEffect, useRef } from "react";
import { editorApi } from "../lib/editor";
import { useStore } from "../lib/store";

const W = 76;

/** Minimap kanvas ringan: blok per kata, tanpa parsing sintaks. */
export function Minimap() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const theme = useStore((s) => s.settings.theme);
  const geo = useRef({ mapH: 0 });

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = 0;
      const view = editorApi.view;
      const cv = canvas.current;
      const box = wrap.current;
      if (!view || !cv || !box) return;
      const H = box.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (cv.width !== W * dpr || cv.height !== H * dpr) {
        cv.width = W * dpr;
        cv.height = H * dpr;
      }
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const doc = view.state.doc;
      const lines = doc.lines;
      const lh = Math.min(3, Math.max(0.5, H / lines));
      const step = lh < 1 ? Math.ceil(1 / lh) : 1;
      geo.current.mapH = Math.min(H, lines * lh);
      ctx.fillStyle = theme === "dark" ? "rgba(190,190,190,.38)" : "rgba(60,60,60,.35)";
      const tab = view.state.tabSize;
      const cw = 1.1;
      for (let i = 1; i <= lines; i += step) {
        const text = doc.line(i).text;
        if (!text) continue;
        const y = (i - 1) * lh;
        const re = /\S+/g;
        let m: RegExpExecArray | null;
        const lead = text.length - text.trimStart().length;
        const leadCols = text.slice(0, lead).replace(/\t/g, " ".repeat(tab)).length;
        const base = leadCols - lead; // koreksi lebar tab
        while ((m = re.exec(text))) {
          const x = (m.index + base) * cw + 2;
          if (x > W) break;
          ctx.fillRect(x, y, Math.min(m[0].length * cw, W - x), Math.max(1, lh * 0.7 * step));
        }
      }
      updateSlider();
    };
    const updateSlider = () => {
      const view = editorApi.view;
      const sl = slider.current;
      if (!view || !sl) return;
      const sd = view.scrollDOM;
      const mapH = geo.current.mapH;
      const ratio = sd.scrollHeight > 0 ? sd.clientHeight / sd.scrollHeight : 1;
      sl.style.height = Math.max(12, Math.min(mapH, mapH * ratio)) + "px";
      sl.style.transform = `translateY(${(sd.scrollTop / Math.max(1, sd.scrollHeight)) * mapH}px)`;
      sl.style.display = ratio >= 1 ? "none" : "block";
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    editorApi.ticks.add(schedule);
    const sd = editorApi.view?.scrollDOM;
    sd?.addEventListener("scroll", updateSlider, { passive: true });
    const ro = new ResizeObserver(schedule);
    if (wrap.current) ro.observe(wrap.current);
    schedule();
    return () => {
      editorApi.ticks.delete(schedule);
      sd?.removeEventListener("scroll", updateSlider);
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [theme]);

  const seek = (e: React.PointerEvent) => {
    const view = editorApi.view;
    const box = wrap.current;
    if (!view || !box) return;
    const rect = box.getBoundingClientRect();
    const frac = (e.clientY - rect.top) / Math.max(1, geo.current.mapH);
    const sd = view.scrollDOM;
    sd.scrollTop = frac * sd.scrollHeight - sd.clientHeight / 2;
  };

  return (
    <div
      ref={wrap}
      className="relative hidden shrink-0 cursor-pointer select-none md:block"
      style={{ width: W, background: "var(--vs-editor-bg)" }}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        seek(e);
      }}
      onPointerMove={(e) => e.buttons === 1 && seek(e)}
    >
      <canvas ref={canvas} style={{ width: W, height: "100%" }} />
      <div ref={slider} className="pointer-events-none absolute top-0 left-0 w-full bg-[#79797933]" />
    </div>
  );
}
