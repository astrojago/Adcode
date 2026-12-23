import { useStore, defaultSettings, type Settings } from "../lib/store";
import { updateSettings, askConfirm } from "../lib/actions";
import { vfs, useVfs } from "../lib/vfs";
import { formatBytes } from "../lib/path";

function Row({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-vs-border/50 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-[var(--vs-editor-fg)]">{title}</div>
        {desc && <div className="mt-0.5 text-[12px] text-vs-dim">{desc}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ k, s }: { k: keyof Settings; s: Settings }) {
  const on = !!s[k];
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => updateSettings({ [k]: !on })}
      className={`relative h-5 w-9 rounded-full transition-colors ${on ? "bg-[#0e639c]" : "bg-vs-btn2 border border-vs-border"}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

export function SettingsView() {
  const s = useStore((st) => st.settings);
  useVfs();

  return (
    <div className="h-full overflow-auto bg-vs-editor">
      <div className="mx-auto max-w-[760px] px-6 py-8">
        <h1 className="mb-1 text-[22px] font-light text-[var(--vs-editor-fg)]">Settings</h1>
        <p className="mb-4 text-vs-dim">Tersimpan otomatis di perangkat ini.</p>

        <Row title="Tema" desc="Dark+ atau Light+">
          <select className="vs-input !w-auto" value={s.theme} onChange={(e) => updateSettings({ theme: e.target.value as Settings["theme"] })}>
            <option value="dark">Dark+</option>
            <option value="light">Light+</option>
          </select>
        </Row>
        <Row title="Ukuran Font" desc="Piksel (9–28)">
          <input type="number" min={9} max={28} className="vs-input !w-20" value={s.fontSize} onChange={(e) => updateSettings({ fontSize: Math.max(9, Math.min(28, +e.target.value || 14)) })} />
        </Row>
        <Row title="Ukuran Tab" desc="Jumlah spasi per indent">
          <select className="vs-input !w-auto" value={s.tabSize} onChange={(e) => updateSettings({ tabSize: +e.target.value })}>
            {[2, 3, 4, 8].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Row>
        <Row title="Word Wrap" desc="Bungkus baris panjang">
          <Toggle k="wordWrap" s={s} />
        </Row>
        <Row title="Nomor Baris">
          <Toggle k="lineNumbers" s={s} />
        </Row>
        <Row title="Minimap" desc="Peta kode di sisi kanan (desktop)">
          <Toggle k="minimap" s={s} />
        </Row>
        <Row title="Auto Save" desc="Simpan otomatis 1 detik setelah berhenti mengetik">
          <Toggle k="autoSave" s={s} />
        </Row>
        <Row title="Format Saat Simpan" desc="Hapus spasi di akhir baris & pastikan newline akhir">
          <Toggle k="formatOnSave" s={s} />
        </Row>
        <Row title="Lint (Problems)" desc="Deteksi kesalahan sintaks, garis bergelombang & panel Problems">
          <Toggle k="lint" s={s} />
        </Row>
        <Row title="Tampilkan Whitespace">
          <Toggle k="renderWhitespace" s={s} />
        </Row>

        <h2 className="mt-8 mb-2 text-[16px] text-[var(--vs-editor-fg)]">Data</h2>
        <Row title="Penyimpanan" desc={`${vfs.walkFiles("/").length} file · ${formatBytes(vfs.usedBytes())} di localStorage`}>
          <button className="vs-btn secondary" onClick={() => updateSettings(defaultSettings)}>
            Reset Settings
          </button>
        </Row>
        <Row title="Hapus semua data" desc="Menghapus seluruh project & riwayat commit di browser ini">
          <button
            className="vs-btn danger"
            onClick={async () => {
              if ((await askConfirm({ title: "Hapus semua data?", message: "Semua project akan hilang permanen.", okLabel: "Hapus Semua", danger: true })) === "ok") {
                vfs.locked = true;
                Object.keys(localStorage)
                  .filter((k) => k.startsWith("adcode."))
                  .forEach((k) => localStorage.removeItem(k));
                location.reload();
              }
            }}
          >
            Hapus
          </button>
        </Row>
      </div>
    </div>
  );
}
