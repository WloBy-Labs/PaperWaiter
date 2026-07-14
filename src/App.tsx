import { useCallback, useEffect, useRef, useState } from "react";
import PdfViewer, { type SelectionInfo } from "./components/PdfViewer";
import SettingsPanel from "./components/SettingsPanel";
import { streamTranslate } from "./lib/translate";
import { getSettings, saveSettings, type Settings } from "./lib/settings";

const POPUP_W = 360;

export default function App() {
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null);
  const [docName, setDocName] = useState<string>("");

  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Explain popup (translate is rendered in-place by PdfViewer).
  const [popup, setPopup] = useState<{ x: number; y: number } | null>(null);
  const [sourceText, setSourceText] = useState("");
  const [result, setResult] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    getSettings().then(setSettings);
  }, []);

  const closePopup = useCallback(() => {
    abortRef.current?.abort();
    setPopup(null);
  }, []);

  useEffect(() => {
    if (!popup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePopup();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popup, closePopup]);

  const openFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    setPdfData(buf);
    setDocName(file.name);
    e.target.value = "";
  };

  const onExplain = useCallback(
    (sel: SelectionInfo, x: number, y: number) => {
      if (!settings || (!settings.provider.apiKey && !settings.provider.baseUrl.includes("11434"))) {
        setSettingsOpen(true);
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setSourceText(sel.text);
      setResult("");
      setError(null);
      setLoading(true);
      setPopup({ x, y });

      (async () => {
        try {
          let acc = "";
          for await (const chunk of streamTranslate(
            settings.provider,
            { text: sel.text, context: sel.context, targetLang: settings.targetLang, mode: "explain" },
            controller.signal,
          )) {
            acc += chunk;
            setResult(acc);
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            setError(err instanceof Error ? err.message : String(err));
          }
        } finally {
          if (abortRef.current === controller) {
            setLoading(false);
            abortRef.current = null;
          }
        }
      })();
    },
    [settings],
  );

  const onSaveSettings = async (s: Settings) => {
    setSettings(s);
    setSettingsOpen(false);
    await saveSettings(s);
  };

  const px = popup ? Math.max(8, Math.min(popup.x, window.innerWidth - POPUP_W - 8)) : 0;
  const py = popup ? Math.max(8, Math.min(popup.y, window.innerHeight - 80)) : 0;

  return (
    <div className="app">
      <header className="topbar">
        <span className="title">PaperWaiter</span>
        <label className="file-label" role="button">
          打开 PDF
          <input type="file" accept="application/pdf,.pdf" onChange={openFile} />
        </label>
        {docName ? <span className="doc-name">{docName}</span> : null}
        <span className="spacer" />
        <button onClick={() => setSettingsOpen(true)}>设置</button>
      </header>

      <div className="main">
        <div className="viewer">
          {pdfData ? (
            <PdfViewer
              data={pdfData}
              provider={settings?.provider ?? null}
              targetLang={settings?.targetLang ?? "简体中文"}
              onExplain={onExplain}
              onNeedSettings={() => setSettingsOpen(true)}
            />
          ) : (
            <div className="empty">
              <h2>打开一篇论文开始</h2>
              <p>选中单词 / 短语 / 句子 → 右键 → 翻译（原地替换）或解释</p>
            </div>
          )}
        </div>
      </div>

      {popup ? (
        <div
          className="trans-popup"
          style={{ left: px, top: py, width: POPUP_W }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="trans-popup-head">
            <span className="tag">解释</span>
            <span className="src" title={sourceText}>
              {sourceText}
            </span>
            <button className="close" onClick={closePopup} title="关闭 (Esc)">
              ✕
            </button>
          </div>
          <div className="trans-popup-body">
            {error ? (
              <div className="error">{error}</div>
            ) : result ? (
              <div className="result">
                {result}
                {loading ? <span className="caret">▍</span> : null}
              </div>
            ) : (
              <div className="status">正在生成…</div>
            )}
          </div>
        </div>
      ) : null}

      {settingsOpen && settings ? (
        <SettingsPanel
          initial={settings}
          onSave={onSaveSettings}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </div>
  );
}
