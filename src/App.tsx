import { useEffect } from "react";
import { useStore, getState } from "./lib/store";
import { init } from "./lib/actions";
import { COMMANDS, matches } from "./lib/commands";
import { TitleBar } from "./components/TitleBar";
import { ActivityBar } from "./components/ActivityBar";
import { Sidebar } from "./components/Sidebar";
import { EditorArea } from "./components/EditorArea";
import { Panel } from "./components/Panel";
import { StatusBar } from "./components/StatusBar";
import { Palette } from "./components/Palette";
import { ContextMenu, DialogHost, Toasts } from "./components/Overlays";
import { DiffView } from "./components/DiffView";
import { AccessoryBar } from "./components/AccessoryBar";

init();

// Edit-command sudah ditangani keymap CodeMirror; jangan ditimpa handler global.
const GLOBAL = COMMANDS.filter((c) => c.shortcut && !c.shortcut.includes(" ") && (!c.id.startsWith("edit.") || c.id === "edit.format"));

export default function App() {
  const theme = useStore((s) => s.settings.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#1e1e1e" : "#ffffff");
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "F1") {
        e.preventDefault();
        return COMMANDS.find((c) => c.id === "view.commands")!.run();
      }
      for (const c of GLOBAL) {
        if (matches(e, c.shortcut!)) {
          if (c.when && !c.when()) continue;
          e.preventDefault();
          c.run();
          return;
        }
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (Object.keys(getState().dirty).length) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  return (
    <div className="flex h-full flex-col bg-vs-bg text-vs-fg">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <ActivityBar />
        <Sidebar />
        <main className="flex min-w-0 flex-1 flex-col">
          <EditorArea />
          <Panel />
        </main>
      </div>
      <AccessoryBar />
      <StatusBar />
      <Palette />
      <DialogHost />
      <ContextMenu />
      <DiffView />
      <Toasts />
    </div>
  );
}
