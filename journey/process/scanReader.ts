// Reads scanned PDF pages on this device (plan-scanned-pages-13-dec.md, choice B; kept open for the owner). pdf.js draws
// each page as a picture, and Tesseract (tesseract.js, WebAssembly in a worker) recognises its words, here in the
// browser: nothing of the page is sent anywhere to be read. The engine, its worker and the English data are files of
// this site (vite.config.ts, `ocrFiles`), fetched the first time a scan is read and kept by the browser after that.
// The rules (which pages, how sure, what is said) are domain/ingest/scan.ts. The browser tests stand in for the
// recognising (window.__avalaScanStandIn, test build only), so no test depends on the engine's own reading.
import type { RecognizedPage, RecognizedWord, ScanReader } from '../../domain/ingest/scan.ts';

/** Where the build puts the engine's files (vite.config.ts). */
export const OCR_PATHS = { worker: '/ocr/worker.min.js', core: '/ocr/core', lang: '/ocr/lang' } as const;
/** How large a page is drawn for recognising: twice pdf.js's own size, about 150 dots an inch for an A4 page. */
const SCALE = 2;

interface PdfPage { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> }; cleanup?(): void }
interface PdfDoc { getPage(n: number): Promise<PdfPage> }
interface PdfModule { getDocument(src: { data: Uint8Array }): { promise: Promise<PdfDoc>; destroy(): Promise<void> } }

/** What recognises one drawn page. */
interface Recognizer { recognize(canvas: HTMLCanvasElement, page: number): Promise<RecognizedPage>; done(): Promise<void> }

interface StandInPages { pages: Record<number, { paragraphs: string[]; confidence?: number }>; /** Pictures inside Word and PowerPoint files, by id. */ pictures?: Record<number, { paragraphs: string[]; confidence?: number }>; fail?: boolean }
declare global { interface Window { __avalaScanStandIn?: StandInPages; __avalaScanStandInLog?: number[] } }

/** The browser tests' stand-in: what it "recognises" on each page, from the test (only in the test build). */
function standInRecognizer(s: StandInPages, which: 'pages' | 'pictures' = 'pages'): Recognizer {
  return {
    async recognize(canvas, page) {
      if (s.fail) throw new Error('Made-up: the engine could not start.');
      // The page or picture was really drawn: a stand-in must not hide one the browser cannot draw.
      if (!canvas.width || !canvas.height) throw new Error('The page was not drawn.');
      (window.__avalaScanStandInLog ??= []).push(page);
      const p = (which === 'pictures' ? s.pictures ?? {} : s.pages)[page] ?? { paragraphs: [] };
      const words = p.paragraphs.join(' ').split(/\s+/).filter(Boolean).map(text => ({ text, confidence: p.confidence ?? 92 }));
      return { page, paragraphs: p.paragraphs, words };
    },
    async done() {},
  };
}

/** Tesseract, from this site's own files, recognising English. */
async function tesseractRecognizer(): Promise<Recognizer> {
  const { createWorker } = await import('tesseract.js');
  // OEM 1: the LSTM engine only, whose data is the smaller "best_int" set the build serves.
  const worker = await createWorker('eng', 1, { workerPath: OCR_PATHS.worker, corePath: OCR_PATHS.core, langPath: OCR_PATHS.lang, workerBlobURL: false, gzip: true });
  return {
    async recognize(canvas, page) {
      const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
      return fromTesseract(page, data as unknown as TesseractData);
    },
    done: () => worker.terminate().then(() => undefined),
  };
}

interface TesseractWord { text?: string; confidence?: number }
interface TesseractParagraph { text?: string; lines?: { words?: TesseractWord[] }[] }
interface TesseractData { text?: string; confidence?: number; blocks?: { paragraphs?: TesseractParagraph[] }[] | null }

/** Tesseract's answer as a recognised page: its paragraphs in reading order and every word's confidence. */
export function fromTesseract(page: number, data: TesseractData): RecognizedPage {
  const paras = (data.blocks ?? []).flatMap(b => b.paragraphs ?? []);
  if (paras.length) {
    const words: RecognizedWord[] = paras.flatMap(p => (p.lines ?? []).flatMap(l => l.words ?? [])).map(w => ({ text: w.text ?? '', confidence: w.confidence ?? 0 })).filter(w => w.text.trim());
    return { page, paragraphs: paras.map(p => (p.text ?? '').replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean), words };
  }
  // No structure given: the page's text by blank lines, each word at the page's own confidence.
  const text = data.text ?? '';
  return {
    page,
    paragraphs: text.split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean),
    words: text.split(/\s+/).filter(Boolean).map(t => ({ text: t, confidence: data.confidence ?? 0 })),
  };
}

/** Reads the given pages of a PDF on this device: each drawn by pdf.js, then recognised. */
export function browserScanReader(loadPdf: () => Promise<unknown>): ScanReader {
  return {
    async readPages(bytes, pages) {
      const pdfjs = (await loadPdf()) as PdfModule;
      const stand = __AVALA_STAND_INS__ ? window.__avalaScanStandIn : undefined;
      const recognizer = stand ? standInRecognizer(stand) : await tesseractRecognizer();
      const task = pdfjs.getDocument({ data: bytes.slice() });
      try {
        const doc = await task.promise;
        const out: RecognizedPage[] = [];
        for (const n of pages) {
          const page = await doc.getPage(n);
          const viewport = page.getViewport({ scale: SCALE });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext('2d');
          if (!context) throw new Error('This browser cannot draw the page.');
          await page.render({ canvasContext: context, viewport }).promise;
          out.push(await recognizer.recognize(canvas, n));
          page.cleanup?.();
          canvas.width = 0;
        }
        return out;
      } finally {
        await recognizer.done();
        await task.destroy();
      }
    },
    // Pictures inside a Word or PowerPoint file (domain/ingest/pictures.ts): each decoded by the browser and drawn,
    // at twice its size when it is narrower than 1,200 dots, since small print is read better larger.
    async readPictures(pictures) {
      const stand = __AVALA_STAND_INS__ ? window.__avalaScanStandIn : undefined;
      const recognizer = stand ? standInRecognizer(stand, 'pictures') : await tesseractRecognizer();
      try {
        const out: RecognizedPage[] = [];
        for (const p of pictures) {
          const bitmap = await createImageBitmap(new Blob([p.bytes as BlobPart], { type: p.type }));
          const scale = bitmap.width < 1200 ? 2 : 1;
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width * scale;
          canvas.height = bitmap.height * scale;
          const context = canvas.getContext('2d');
          if (!context) throw new Error('This browser cannot draw the picture.');
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          bitmap.close();
          out.push(await recognizer.recognize(canvas, p.id));
          canvas.width = 0;
        }
        return out;
      } finally {
        await recognizer.done();
      }
    },
  };
}
