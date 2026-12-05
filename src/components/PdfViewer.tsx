import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Download,
  FileText,
  Eye,
  Loader2,
  AlertCircle,
  RotateCw,
  Columns,
  Square,
  BookOpen,
  Upload,
} from 'lucide-react';

interface PdfViewerProps {
  pdfUrl?: string | null;
  pdfBlob?: Blob | null;
  initialPage?: number;
  totalPages?: number;
  onPageChange?: (page: number, total: number) => void;
  onAttachFile?: (file: File) => void;
  onTextExtracted?: (text: string) => void;
  bookTitle?: string;
  theme?: string;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({
  pdfUrl,
  pdfBlob,
  initialPage = 1,
  totalPages: propTotalPages,
  onPageChange,
  onAttachFile,
  onTextExtracted,
  bookTitle,
}) => {
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [currentPage, setCurrentPage] = useState<number>(Math.max(1, initialPage));
  const [numPages, setNumPages] = useState<number>(propTotalPages || 0);
  const [scale, setScale] = useState<number>(1.1);
  const [rotation, setRotation] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'native'>('canvas');
  const [extractedPageText, setExtractedPageText] = useState<string>('');
  const [showTextLayer, setShowTextLayer] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Load PDF Document
  useEffect(() => {
    let isCancelled = false;

    async function loadPdf() {
      if (!pdfUrl && !pdfBlob) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setErrorMessage(null);

      try {
        let source: any;
        if (pdfBlob) {
          const buf = await pdfBlob.arrayBuffer();
          source = { data: buf };
        } else if (pdfUrl) {
          source = { url: pdfUrl };
        }

        const loadingTask = pdfjsLib.getDocument(source);
        const doc = await loadingTask.promise;

        if (isCancelled) return;

        setPdfDoc(doc);
        const total = doc.numPages;
        setNumPages(total);
        setLoading(false);

        // Ensure current page is within bounds
        const targetPage = Math.min(Math.max(1, currentPage), total);
        setCurrentPage(targetPage);
        if (onPageChange) {
          onPageChange(targetPage, total);
        }
      } catch (err: any) {
        console.error('Failed to load PDF document:', err);
        if (!isCancelled) {
          setErrorMessage(err.message || 'Could not load PDF document.');
          setLoading(false);
        }
      }
    }

    loadPdf();

    return () => {
      isCancelled = true;
    };
  }, [pdfUrl, pdfBlob]);

  // Render Current Page on Canvas
  const renderPage = useCallback(
    async (pageNum: number) => {
      if (!pdfDoc || !canvasRef.current) return;

      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
        }

        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale, rotation });

        const canvas = canvasRef.current;
        const context = canvas.getContext('2d');
        if (!context) return;

        // Support high-DPI screens
        const outputScale = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;

        const renderContext = {
          canvasContext: context,
          viewport,
          transform,
        };

        const renderTask = page.render(renderContext);
        renderTaskRef.current = renderTask;
        await renderTask.promise;

        // Also extract text for narration & quotes
        try {
          const textContent = await page.getTextContent();
          const pageStrings = textContent.items
            .map((item: any) => ('str' in item ? item.str : ''))
            .filter(Boolean);
          const joined = pageStrings.join(' ').replace(/\s+/g, ' ').trim();
          setExtractedPageText(joined);
          if (onTextExtracted && joined) {
            onTextExtracted(joined);
          }
        } catch {
          // ignore text extraction errors
        }
      } catch (err: any) {
        if (err.name !== 'RenderingCancelledException') {
          console.warn('Page render error:', err);
        }
      }
    },
    [pdfDoc, scale, rotation, onTextExtracted]
  );

  useEffect(() => {
    if (pdfDoc && viewMode === 'canvas') {
      renderPage(currentPage);
    }
  }, [pdfDoc, currentPage, scale, rotation, viewMode, renderPage]);

  // Page Controls
  const handlePrevPage = () => {
    if (currentPage > 1) {
      const next = currentPage - 1;
      setCurrentPage(next);
      if (onPageChange) onPageChange(next, numPages);
      if (containerRef.current) containerRef.current.scrollTop = 0;
    }
  };

  const handleNextPage = () => {
    if (currentPage < numPages) {
      const next = currentPage + 1;
      setCurrentPage(next);
      if (onPageChange) onPageChange(next, numPages);
      if (containerRef.current) containerRef.current.scrollTop = 0;
    }
  };

  const handleZoomIn = () => {
    setScale((s) => Math.min(3.0, s + 0.15));
  };

  const handleZoomOut = () => {
    setScale((s) => Math.max(0.5, s - 0.15));
  };

  const handleFitWidth = () => {
    if (containerRef.current && pdfDoc) {
      const w = containerRef.current.clientWidth - 40;
      setScale(Math.max(0.6, Math.min(2.0, w / 650)));
    }
  };

  const handleRotate = () => {
    setRotation((r) => (r + 90) % 360);
  };

  // If no PDF file is attached
  if (!pdfUrl && !pdfBlob) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none bg-black/5">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 mb-4">
          <BookOpen className="w-8 h-8" />
        </div>
        <h3 className="font-serif-title font-bold text-base sm:text-lg mb-1">
          {bookTitle || 'PDF Document'}
        </h3>
        <p className="text-xs opacity-75 max-w-md mb-5 leading-relaxed">
          No PDF file is currently loaded for this book. Select the PDF file from your phone or computer to start reading immediately.
        </p>

        {onAttachFile && (
          <label className="px-5 py-2.5 rounded-xl bg-amber-500 text-black font-bold text-xs hover:bg-amber-400 active:scale-95 transition-all shadow-md flex items-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Select PDF File to Open</span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onAttachFile(file);
              }}
            />
          </label>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden relative">
      {/* PDF Sub-Toolbar */}
      <div className="px-3 sm:px-6 py-2 border-b border-current/10 bg-black/10 flex flex-wrap items-center justify-between gap-2 text-xs select-none flex-shrink-0">
        {/* Page navigation */}
        <div className="flex items-center gap-1 sm:gap-2">
          <button
            onClick={handlePrevPage}
            disabled={currentPage <= 1 || loading}
            title="Previous Page (Left Arrow)"
            className="p-1.5 rounded-lg bg-black/10 hover:bg-black/20 disabled:opacity-30 cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1 font-mono text-[11px] font-bold px-1">
            <input
              type="number"
              min={1}
              max={numPages || 1}
              value={currentPage}
              onChange={(e) => {
                const p = parseInt(e.target.value);
                if (p >= 1 && p <= numPages) {
                  setCurrentPage(p);
                  if (onPageChange) onPageChange(p, numPages);
                }
              }}
              className="w-12 text-center bg-black/15 rounded py-0.5 border border-current/20 outline-none text-xs font-mono font-bold"
            />
            <span className="opacity-70">/ {numPages || '?'}</span>
          </div>

          <button
            onClick={handleNextPage}
            disabled={currentPage >= numPages || loading}
            title="Next Page (Right Arrow)"
            className="p-1.5 rounded-lg bg-black/10 hover:bg-black/20 disabled:opacity-30 cursor-pointer transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Zoom & View Controls */}
        <div className="flex items-center gap-1 sm:gap-2">
          {viewMode === 'canvas' && (
            <>
              <button
                onClick={handleZoomOut}
                title="Zoom Out"
                className="p-1.5 rounded-lg bg-black/10 hover:bg-black/20 cursor-pointer transition-colors"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={handleFitWidth}
                title="Fit to Width"
                className="px-2 py-1 rounded-lg bg-black/10 hover:bg-black/20 font-mono text-[10px] font-bold cursor-pointer transition-colors"
              >
                {Math.round(scale * 100)}%
              </button>
              <button
                onClick={handleZoomIn}
                title="Zoom In"
                className="p-1.5 rounded-lg bg-black/10 hover:bg-black/20 cursor-pointer transition-colors"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={handleRotate}
                title="Rotate 90°"
                className="p-1.5 rounded-lg bg-black/10 hover:bg-black/20 cursor-pointer transition-colors hidden sm:block"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {/* Toggle between Canvas and Native PDF Iframe */}
          <div className="flex bg-black/10 rounded-lg p-0.5">
            <button
              onClick={() => setViewMode('canvas')}
              title="Interactive Canvas Reader"
              className={`px-2 py-1 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                viewMode === 'canvas' ? 'bg-black/25 text-amber-400 font-extrabold shadow-xs' : 'opacity-60'
              }`}
            >
              Canvas
            </button>
            <button
              onClick={() => setViewMode('native')}
              title="Browser Native PDF View"
              className={`px-2 py-1 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                viewMode === 'native' ? 'bg-black/25 text-amber-400 font-extrabold shadow-xs' : 'opacity-60'
              }`}
            >
              Native
            </button>
          </div>

          {/* Extracted text view toggle */}
          {extractedPageText && (
            <button
              onClick={() => setShowTextLayer(!showTextLayer)}
              title="Toggle Extracted Text Overlay"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                showTextLayer ? 'bg-amber-400 text-black font-bold' : 'bg-black/10 hover:bg-black/20'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Download PDF button */}
          {pdfUrl && (
            <a
              href={pdfUrl}
              download={`${(bookTitle || 'document').replace(/[^a-z0-9]/gi, '_')}.pdf`}
              title="Download PDF"
              className="p-1.5 rounded-lg bg-black/10 hover:bg-black/20 cursor-pointer transition-colors hidden xs:flex items-center justify-center"
            >
              <Download className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Main PDF Viewport */}
      <div
        ref={containerRef}
        className="flex-1 overflow-auto p-2 sm:p-6 flex flex-col items-center justify-start bg-black/5 relative"
      >
        {loading && (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-amber-500 mb-3" />
            <p className="text-xs font-semibold">Rendering PDF page {currentPage}...</p>
          </div>
        )}

        {errorMessage && (
          <div className="max-w-md p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-center space-y-2 m-4">
            <AlertCircle className="w-6 h-6 text-red-400 mx-auto" />
            <p className="text-xs font-semibold text-red-400">{errorMessage}</p>
            <p className="text-[11px] opacity-75">
              Switching to Native Browser PDF mode may allow you to view the document.
            </p>
            <button
              onClick={() => setViewMode('native')}
              className="px-3 py-1 bg-red-500 text-white rounded-lg text-xs font-bold"
            >
              Try Native PDF View
            </button>
          </div>
        )}

        {/* Canvas Mode */}
        {viewMode === 'canvas' && !errorMessage && (
          <div className="flex flex-col items-center my-auto transition-transform duration-150 relative">
            <canvas
              ref={canvasRef}
              className="shadow-2xl rounded-lg bg-white max-w-full h-auto block select-text"
            />

            {/* Optional Extracted Text Panel */}
            {showTextLayer && extractedPageText && (
              <div className="w-full max-w-2xl mt-4 p-4 rounded-xl bg-black/20 border border-current/20 text-xs leading-relaxed max-h-60 overflow-y-auto select-text">
                <div className="font-bold text-[10px] uppercase opacity-75 mb-2">
                  Extracted Page Text (Page {currentPage})
                </div>
                <p className="whitespace-pre-wrap">{extractedPageText}</p>
              </div>
            )}
          </div>
        )}

        {/* Native Browser PDF Iframe Mode */}
        {viewMode === 'native' && pdfUrl && (
          <div className="w-full h-full min-h-[500px] rounded-xl overflow-hidden shadow-xl border border-current/20 bg-white">
            <iframe
              src={`${pdfUrl}#page=${currentPage}`}
              title={bookTitle || 'PDF Document'}
              className="w-full h-full border-0"
            />
          </div>
        )}
      </div>
    </div>
  );
};
