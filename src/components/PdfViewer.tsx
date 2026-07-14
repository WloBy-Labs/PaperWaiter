import { useEffect, useRef, useState } from "react";
import { loadPdf, pdfjsLib } from "../lib/pdf";
import { streamTranslate } from "../lib/translate";
import type { ProviderConfig } from "../lib/settings";

export interface SelectionInfo {
  text: string;
  context: string;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Menu {
  x: number;
  y: number;
  text: string;
  context: string;
  pageEl: HTMLElement;
  rects: Rect[];
}

interface Props {
  data: ArrayBuffer;
  provider: ProviderConfig | null;
  targetLang: string;
  onExplain: (sel: SelectionInfo, x: number, y: number) => void;
  onNeedSettings: () => void;
}

const SCALE = 1.4;

function isConfigured(p: ProviderConfig | null): boolean {
  return !!p && (!!p.apiKey || p.baseUrl.includes("11434"));
}

function median(nums: number[]): number {
  if (!nums.length) return 12;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Sample the page canvas background color at a CSS-pixel point. */
function sampleBg(canvas: HTMLCanvasElement, cssX: number, cssY: number, dpr: number): string {
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return "#ffffff";
    const d = ctx.getImageData(Math.floor(cssX * dpr), Math.floor(cssY * dpr), 1, 1).data;
    return `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
  } catch {
    return "#ffffff";
  }
}

export default function PdfViewer({ data, provider, targetLang, onExplain, onNeedSettings }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dprRef = useRef(1);
  const [menu, setMenu] = useState<Menu | null>(null);

  useEffect(() => {
    let cancelled = false;
    const root = rootRef.current;
    if (!root) return;
    root.innerHTML = "";
    const dpr = window.devicePixelRatio || 1;
    dprRef.current = dpr;

    (async () => {
      const doc = await loadPdf(data);
      for (let n = 1; n <= doc.numPages; n++) {
        if (cancelled) break;
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: SCALE });

        const pageDiv = document.createElement("div");
        pageDiv.className = "pdf-page";
        pageDiv.style.width = `${viewport.width}px`;
        pageDiv.style.height = `${viewport.height}px`;
        pageDiv.style.setProperty("--scale-factor", String(SCALE));

        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const textLayerDiv = document.createElement("div");
        textLayerDiv.className = "textLayer";

        pageDiv.appendChild(canvas);
        pageDiv.appendChild(textLayerDiv);
        root.appendChild(pageDiv);

        const ctx = canvas.getContext("2d");
        if (!ctx) continue;

        await page.render({
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        } as Parameters<typeof page.render>[0]).promise;
        if (cancelled) break;

        const textContent = await page.getTextContent();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const TextLayerCtor = (pdfjsLib as any).TextLayer;
        const textLayer = new TextLayerCtor({
          textContentSource: textContent,
          container: textLayerDiv,
          viewport,
        });
        await textLayer.render();
      }
    })().catch((e) => {
      if (!cancelled) console.error("PaperWaiter: PDF render failed", e);
    });

    return () => {
      cancelled = true;
    };
  }, [data]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menu]);

  const handleContextMenu = (e: React.MouseEvent) => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? "";
    if (!text || !sel || !sel.rangeCount) return;
    e.preventDefault();

    const anchor = sel.anchorNode ?? null;
    const start: HTMLElement | null =
      anchor && anchor.nodeType === Node.TEXT_NODE
        ? anchor.parentElement
        : (anchor as HTMLElement | null);

    let pageEl: HTMLElement | null = start;
    while (pageEl && !pageEl.classList?.contains("pdf-page")) pageEl = pageEl.parentElement;
    let tl: HTMLElement | null = start;
    while (tl && !tl.classList?.contains("textLayer")) tl = tl.parentElement;
    if (!pageEl) return;

    const context = tl?.textContent ?? "";
    const pageRect = pageEl.getBoundingClientRect();
    const rects: Rect[] = Array.from(sel.getRangeAt(0).getClientRects())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({
        left: r.left - pageRect.left,
        top: r.top - pageRect.top,
        width: r.width,
        height: r.height,
      }));
    if (!rects.length) return;

    setMenu({ x: e.clientX, y: e.clientY, text, context, pageEl, rects });
  };

  const doReplace = (m: Menu) => {
    setMenu(null);
    if (!isConfigured(provider)) {
      onNeedSettings();
      return;
    }
    const prov = provider as ProviderConfig;

    const minLeft = Math.min(...m.rects.map((r) => r.left));
    const minTop = Math.min(...m.rects.map((r) => r.top));
    const maxRight = Math.max(...m.rects.map((r) => r.left + r.width));
    const maxBottom = Math.max(...m.rects.map((r) => r.top + r.height));
    const w = maxRight - minLeft;
    const h = maxBottom - minTop;
    const lineH = median(m.rects.map((r) => r.height));

    const canvas = m.pageEl.querySelector("canvas") as HTMLCanvasElement | null;
    const bg = canvas
      ? sampleBg(canvas, Math.max(0, minLeft - 3), minTop + h / 2, dprRef.current)
      : "#ffffff";

    const box = document.createElement("div");
    box.className = "repl-box";
    box.style.left = `${minLeft}px`;
    box.style.top = `${minTop}px`;
    box.style.width = `${Math.max(w, 12)}px`;
    box.style.minHeight = `${h}px`;
    box.style.background = bg;
    box.style.fontSize = `${Math.max(9, lineH * 0.8)}px`;
    box.style.lineHeight = `${lineH}px`;
    box.title = "点击还原原文";
    box.textContent = "…";

    const controller = new AbortController();
    box.addEventListener("click", () => {
      controller.abort();
      box.remove();
    });
    m.pageEl.appendChild(box);

    (async () => {
      let acc = "";
      try {
        for await (const chunk of streamTranslate(
          prov,
          { text: m.text, context: m.context, targetLang, mode: "translate" },
          controller.signal,
        )) {
          acc += chunk;
          box.textContent = acc;
        }
        if (!acc) box.textContent = "(空)";
      } catch (err) {
        if (!controller.signal.aborted) {
          box.classList.add("repl-error");
          box.textContent = err instanceof Error ? err.message : String(err);
        }
      }
    })();
  };

  return (
    <>
      <div ref={rootRef} style={{ display: "contents" }} onContextMenu={handleContextMenu} />
      {menu ? (
        <div
          className="selection-menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button onClick={() => doReplace(menu)}>翻译</button>
          <button
            onClick={() => {
              const mm = menu;
              setMenu(null);
              onExplain({ text: mm.text, context: mm.context }, mm.x, mm.y);
            }}
          >
            解释
          </button>
        </div>
      ) : null}
    </>
  );
}
