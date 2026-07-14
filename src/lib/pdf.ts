import * as pdfjsLib from "pdfjs-dist";
// Vite resolves this to a hashed asset URL; pdf.js runs its parser in this worker.
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
// Text-layer + annotation styling (needed for correct text selection alignment).
import "pdfjs-dist/web/pdf_viewer.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjsLib };
export type PDFDocumentProxy = pdfjsLib.PDFDocumentProxy;
export type PDFPageProxy = pdfjsLib.PDFPageProxy;

/** Load a PDF from raw bytes. Clones the buffer because pdf.js transfers/detaches it. */
export async function loadPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({ data: data.slice(0) });
  return task.promise;
}
