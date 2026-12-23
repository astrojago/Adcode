import { useEffect, useRef, useState, type ReactNode } from "react";

/* ------------------------------------------------------------------ */
/* in-view: wipes the hairline rule + lifts the clause body            */
/* ------------------------------------------------------------------ */
export function useInView<T extends HTMLElement>(threshold = 0.16) {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            setSeen(true);
            io.disconnect();
          }
        });
      },
      { threshold, rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);

  return { ref, seen };
}

/* ------------------------------------------------------------------ */
/* clause: numbered section of the change notice                       */
/* ------------------------------------------------------------------ */
export function Clause({
  n,
  id,
  kicker,
  title,
  children,
}: {
  n: string;
  id: string;
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  const { ref, seen } = useInView<HTMLElement>();

  return (
    <section
      id={id}
      ref={ref}
      className={`relative scroll-mt-24 pt-14 pb-2 ${seen ? "is-in" : ""}`}
    >
      <div className="flex items-baseline gap-4">
        <span className="font-mono text-[11px] font-semibold tracking-[0.2em] text-stamp tabnum">
          {n}
        </span>
        <span className="label">{kicker}</span>
      </div>

      <div className="rule mt-3 h-px w-full bg-ink/45" />

      <h2 className="reveal display mt-5 text-[clamp(26px,4.6vw,44px)] text-ink">
        {title}
      </h2>

      <div className="clause-body reveal mt-5 space-y-5 text-[15.5px] leading-[1.62] text-ink-soft">
        {children}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* copy button — flips to a stamped TERSALIN                           */
/* ------------------------------------------------------------------ */
export function Copy({
  text,
  compact = false,
}: {
  text: string;
  compact?: boolean;
}) {
  const [done, setDone] = useState(false);

  const run = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        /* clipboard unavailable — the text stays selectable on screen */
      }
      document.body.removeChild(ta);
    }
    setDone(true);
    window.setTimeout(() => setDone(false), 1600);
  };

  return (
    <button
      type="button"
      onClick={run}
      aria-label="Salin ke papan klip"
      className={`font-mono text-[10px] font-medium uppercase tracking-[0.18em] transition-colors ${
        done
          ? "border border-stamp bg-stamp text-paper"
          : "border border-neutral-w/60 bg-paper text-neutral-w hover:border-ink hover:text-ink"
      } ${compact ? "px-2 py-1" : "px-3 py-1.5"}`}
    >
      {done ? "Tersalin" : "Salin"}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* code block with hairline gutter numbering                           */
/* ------------------------------------------------------------------ */
export function Code({
  lines,
  caption,
  file,
  tone = "plain",
}: {
  lines: string[];
  caption?: string;
  file?: string;
  tone?: "plain" | "diff";
}) {
  const text = lines.join("\n");

  return (
    <figure className="my-6 border border-ink/25 bg-[#fbf8f1]">
      <figcaption className="flex items-center justify-between gap-3 border-b border-ink/20 bg-paper-2 px-3 py-2">
        <span className="label truncate">{file ?? caption ?? "blok"}</span>
        <Copy text={text} compact />
      </figcaption>

      <div className="code-scroll overflow-x-auto">
        <pre className="min-w-full px-3 py-3 font-mono text-[12.5px] leading-[1.7]">
          <code>
            {lines.map((l, i) => {
              const cls =
                tone === "diff"
                  ? l.startsWith("+")
                    ? "diff-add"
                    : l.startsWith("-")
                      ? "diff-del"
                      : ""
                  : "";
              return (
                <div key={i} className={`flex ${cls}`}>
                  <span className="w-8 shrink-0 select-none pr-3 text-right text-neutral-w/70 tabnum">
                    {i + 1}
                  </span>
                  <span className="whitespace-pre text-ink">{l || " "}</span>
                </div>
              );
            })}
          </code>
        </pre>
      </div>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* continuous-feed printout — the evidence strip                       */
/* ------------------------------------------------------------------ */
export function Printout({
  lines,
  head,
}: {
  lines: { t: string; tone?: "err" | "ok" | "dim" }[];
  head: string;
}) {
  return (
    <div className="printout my-7 py-5 pl-9 pr-9">
      <div className="mb-3 flex items-center justify-between gap-4">
        <span className="label">{head}</span>
        <span className="h-px flex-1 bg-neutral-w/40" />
      </div>
      <div className="space-y-1.5 font-mono text-[12.5px] leading-[1.6]">
        {lines.map((l, i) => (
          <div
            key={i}
            className={
              l.tone === "err"
                ? "text-stamp-dark"
                : l.tone === "ok"
                  ? "text-verify"
                  : "text-neutral-w"
            }
          >
            <span className="mr-2 select-none text-neutral-w/60 tabnum">
              {String(i + 1).padStart(2, "0")}
            </span>
            <span className="whitespace-pre-wrap break-words">{l.t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* hand-drawn mark: build stamp roundel                                */
/* ------------------------------------------------------------------ */
export function Mark({ size = 44 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label="Cap uji AdCode"
      className="shrink-0"
    >
      <circle cx="24" cy="24" r="22" fill="none" stroke="#C0301C" strokeWidth="2.4" />
      <circle
        cx="24"
        cy="24"
        r="17.5"
        fill="none"
        stroke="#C0301C"
        strokeWidth="1"
        strokeDasharray="2 3"
      />
      <path
        d="M13.5 34.5 L24 13 L34.5 34.5"
        fill="none"
        stroke="#C0301C"
        strokeWidth="3.2"
        strokeLinecap="square"
      />
      <path d="M18.4 27.2 H29.6" stroke="#C0301C" strokeWidth="3.2" />
      <path d="M8 40 L40 8" stroke="#C0301C" strokeWidth="1.6" opacity="0.55" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* status chip                                                          */
/* ------------------------------------------------------------------ */
export function Chip({
  ok,
  children,
}: {
  ok: boolean | null;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-block border px-2 py-[3px] font-mono text-[10px] font-medium uppercase tracking-[0.16em] ${
        ok === null
          ? "border-neutral-w/60 bg-paper-2 text-neutral-w"
          : ok
            ? "border-verify/70 bg-verify/10 text-verify"
            : "border-stamp/70 bg-stamp-light text-stamp-dark"
      }`}
    >
      {children}
    </span>
  );
}
