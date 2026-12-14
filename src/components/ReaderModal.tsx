import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Type,
  Sun,
  Moon,
  Scroll,
  Sparkles,
  Quote as QuoteIcon,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Clock,
  CircleDot,
  Minus,
  Plus,
  Columns,
  Square,
  Search,
  Highlighter,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Zap,
  List,
  BookOpen,
  Share2,
  Download,
  Eye,
  FileText,
  Sliders,
  Check,
  Palette,
  AlignLeft,
  ArrowLeft,
  Upload,
  SlidersHorizontal,
} from 'lucide-react';
import { Book, Quote, BookHighlight, HighlightColor, VocabWord } from '../types/book';
import { uid } from '../utils/storage';
import { AI_SERVER_REQUIRED_MESSAGE, apiUrl, isAiServerUnavailable } from '../utils/apiBase';
import {
  getBookFile,
  saveBookFile,
  extractTextFromPdf,
  getBookText,
  setBookText,
  isBookAssetsAvailable,
} from '../utils/fileStore';
import { QuoteCardModal } from './QuoteCardModal';
import { SpeedReaderModal } from './SpeedReaderModal';
import { PdfViewer } from './PdfViewer';

interface ReaderModalProps {
  book: Book;
  isOpen: boolean;
  onClose: () => void;
  onAddQuote: (quote: Quote) => void;
  onUpdateBook?: (updated: Book) => void;
  onUpdateProgress?: (bookId: string, pagesRead: number) => void;
  showToast: (msg: string) => void;
}

type ReaderTheme = 'mint' | 'parchment' | 'sepia' | 'dark' | 'amoled' | 'light';
type ReaderLayout = 'single' | 'spread' | 'continuous';

const HIGHLIGHT_COLORS: { id: HighlightColor; name: string; bg: string; text: string; hex: string }[] = [
  { id: 'yellow', name: 'Yellow', bg: 'bg-yellow-300/40 border-yellow-400', text: 'text-yellow-900', hex: '#fde047' },
  { id: 'green', name: 'Mint', bg: 'bg-emerald-300/40 border-emerald-400', text: 'text-emerald-950', hex: '#6ee7b7' },
  { id: 'blue', name: 'Sky', bg: 'bg-sky-300/40 border-sky-400', text: 'text-sky-950', hex: '#7dd3fc' },
  { id: 'pink', name: 'Rose', bg: 'bg-pink-300/40 border-pink-400', text: 'text-pink-950', hex: '#f472b6' },
  { id: 'purple', name: 'Violet', bg: 'bg-purple-300/40 border-purple-400', text: 'text-purple-950', hex: '#c084fc' },
];

export const ReaderModal: React.FC<ReaderModalProps> = ({
  book,
  isOpen,
  onClose,
  onAddQuote,
  onUpdateBook,
  onUpdateProgress,
  showToast,
}) => {
  // Reader Settings
  const [fontSize, setFontSize] = useState<number>(17);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>('mint');
  const [readerLayout, setReaderLayout] = useState<ReaderLayout>('single');
  const [fontFamily, setFontFamily] = useState<'serif' | 'sans' | 'dyslexic' | 'custom'>('serif');
  const [customFontName, setCustomFontName] = useState<string | null>(null);
  const [marginMode, setMarginMode] = useState<'compact' | 'standard' | 'wide'>('standard');
  const [lineSpacing, setLineSpacing] = useState<number>(1.85);
  const [isBionicMode, setIsBionicMode] = useState<boolean>(false);
  const [isMobileAppearanceOpen, setIsMobileAppearanceOpen] = useState<boolean>(false);

  // ReadEra Pro Page Thumbnail Scrubber & Return-to-Previous-Page Anchor
  const [isThumbnailStripOpen, setIsThumbnailStripOpen] = useState<boolean>(false);
  const [previousPageAnchor, setPreviousPageAnchor] = useState<number | null>(null);
  const [dictDefinitionCard, setDictDefinitionCard] = useState<{
    word: string;
    phonetic?: string;
    partOfSpeech?: string;
    definition: string;
  } | null>(null);

  // PDF & View Mode State
  const [pdfRecord, setPdfRecord] = useState<{ blob: Blob; url: string; fileName: string } | null>(null);
  const [loadedBookText, setLoadedBookText] = useState<string | null>(null);
  const [activeViewTab, setActiveViewTab] = useState<'reader' | 'pdf'>('reader');
  const [isCheckingPdf, setIsCheckingPdf] = useState<boolean>(true);

  // Pagination & Reading
  const [currentPages, setCurrentPages] = useState<number>(book.pagesRead || 0);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  // In-Book Search
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSearchIndex, setActiveSearchIndex] = useState<number>(0);

  // Selection & Annotations
  const [selectedText, setSelectedText] = useState<string>('');
  const [selectionRange, setSelectionRange] = useState<Range | null>(null);
  const [highlightNote, setHighlightNote] = useState<string>('');
  const [isAddingNote, setIsAddingNote] = useState<boolean>(false);
  const [activeHighlightColor, setActiveHighlightColor] = useState<HighlightColor>('yellow');
  const [highlights, setHighlights] = useState<BookHighlight[]>(book.highlights || []);

  // Drawers
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'toc' | 'highlights' | 'settings'>('none');

  // Sub-modals
  const [isQuoteCardOpen, setIsQuoteCardOpen] = useState<boolean>(false);
  const [isSpeedReaderOpen, setIsSpeedReaderOpen] = useState<boolean>(false);
  const [quoteCardText, setQuoteCardText] = useState<string>('');

  // TTS / Storyteller Read-Aloud
  const [isTtsPlaying, setIsTtsPlaying] = useState<boolean>(false);
  const [ttsRate, setTtsRate] = useState<number>(1.0);
  const [currentSpokenSentence, setCurrentSpokenSentence] = useState<string>('');
  const speechUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  // Gemini Analysis State
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [isExplaining, setIsExplaining] = useState<boolean>(false);

  const contentContainerRef = useRef<HTMLDivElement>(null);

  // Determine if book is inherently a PDF
  const isLikelyPdf = useMemo(() => {
    return (
      book.format === 'pdf' ||
      (book.fileName && book.fileName.toLowerCase().endsWith('.pdf')) ||
      (book.fileType && book.fileType.includes('pdf'))
    );
  }, [book.format, book.fileName, book.fileType]);

  // Load PDF file and book text lazily from IndexedDB only when Reader opens
  useEffect(() => {
    let isCancelled = false;
    async function checkFile() {
      setIsCheckingPdf(true);
      try {
        const [stored, storedText] = await Promise.all([
          getBookFile(book.id),
          book.hasLocalText ? getBookText(book.id) : Promise.resolve<string | null>(null),
        ]);
        if (isCancelled) return;
        const resolvedText = storedText || book.fileContent || null;
        setLoadedBookText(resolvedText);
        if (stored) {
          setPdfRecord(stored);
          if (isLikelyPdf || !resolvedText) {
            setActiveViewTab('pdf');
          }
        } else if (book.fileUrl && isLikelyPdf) {
          setActiveViewTab('pdf');
        } else if (isLikelyPdf && !resolvedText) {
          setActiveViewTab('pdf');
        } else {
          setActiveViewTab('reader');
        }
      } catch (e) {
        console.warn('Could not check book file:', e);
      } finally {
        if (!isCancelled) setIsCheckingPdf(false);
      }
    }

    if (isOpen) {
      checkFile();
    } else {
      setLoadedBookText(null);
    }

    return () => {
      isCancelled = true;
    };
  }, [book.id, isOpen, isLikelyPdf, book.hasLocalText, book.fileContent, book.fileUrl]);

  // Keyboard Escape listener to exit reader
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Raw Content
  const contentToDisplay = useMemo(() => {
    return (
      loadedBookText ||
      book.fileContent ||
      book.synopsis ||
      ''
    );
  }, [loadedBookText, book.fileContent, book.synopsis]);

  // Extract Chapters for Table of Contents (Koodo Reader feature)
  const chapters = useMemo(() => {
    if (!contentToDisplay) return [{ id: 'ch-1', title: 'Chapter 1: Beginning', lineIndex: 0 }];
    const lines = contentToDisplay.split('\n');
    const chs: { id: string; title: string; lineIndex: number }[] = [];
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (
        /^(chapter|book|part|section|prologue|epilogue|act)\b/i.test(trimmed) ||
        (trimmed.length >= 3 && trimmed.length <= 45 && /^[A-Z0-9\s:—–\-]+$/.test(trimmed) && idx > 0 && lines[idx - 1].trim() === '')
      ) {
        chs.push({
          id: `ch-${chs.length + 1}`,
          title: trimmed,
          lineIndex: idx,
        });
      }
    });
    if (chs.length === 0) {
      chs.push({ id: 'ch-1', title: 'Chapter 1: Beginning', lineIndex: 0 });
    }
    return chs;
  }, [contentToDisplay]);

  // Search Results inside book
  const searchMatches = useMemo(() => {
    if (!searchQuery.trim() || searchQuery.trim().length < 2 || !contentToDisplay) return [];
    const q = searchQuery.toLowerCase();
    const results: { text: string; index: number }[] = [];
    let startIdx = 0;
    const lowerContent = contentToDisplay.toLowerCase();
    while ((startIdx = lowerContent.indexOf(q, startIdx)) !== -1) {
      const snippetStart = Math.max(0, startIdx - 30);
      const snippetEnd = Math.min(contentToDisplay.length, startIdx + q.length + 40);
      const snippet = contentToDisplay.substring(snippetStart, snippetEnd);
      results.push({ text: `...${snippet}...`, index: startIdx });
      startIdx += q.length;
      if (results.length >= 100) break;
    }
    return results;
  }, [contentToDisplay, searchQuery]);

  // Reading Session Timer
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  // Sync highlights if book prop changes
  useEffect(() => {
    if (book.highlights) {
      setHighlights(book.highlights);
    }
  }, [book.highlights]);

  // Clean TTS on close
  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  if (!isOpen) return null;

  // Direct file attach inside Reader (e.g. user uploaded book before or wants to open PDF now)
  const handleAttachFileDirectly = async (file: File) => {
    try {
      showToast(`Loading ${file.name}...`);
      const url = await saveBookFile(book.id, file, file.name);
      setPdfRecord({ blob: file, url, fileName: file.name });

      let extractedText = loadedBookText || book.fileContent || null;
      let totalPages = book.totalPages;

      if (file.name.toLowerCase().endsWith('.pdf') || file.type.includes('pdf')) {
        const res = await extractTextFromPdf(file, 40);
        if (res.text) extractedText = res.text;
        if (res.totalPages > 0) totalPages = res.totalPages;
        setActiveViewTab('pdf');
      } else if (file.name.toLowerCase().endsWith('.txt')) {
        extractedText = await file.text();
        setActiveViewTab('reader');
      }

      let storedInAssets = Boolean(book.hasLocalText);
      if (extractedText) {
        setLoadedBookText(extractedText);
        if (isBookAssetsAvailable()) {
          await setBookText(book.id, extractedText);
          storedInAssets = true;
        }
      }

      const updatedBook: Book = {
        ...book,
        fileName: file.name,
        fileUrl: url,
        fileContent: storedInAssets ? undefined : extractedText,
        hasLocalText: storedInAssets,
        totalPages: totalPages || book.totalPages,
        format: file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : book.format,
        hasFile: true,
      };

      if (onUpdateBook) {
        onUpdateBook(updatedBook);
      }
      showToast(`Successfully opened ${file.name} 📖`);
    } catch (err) {
      console.error('File load failed:', err);
      showToast('Could not load file. Please try again.');
    }
  };

  const handlePdfTextExtracted = (text: string) => {
    if (!book.fileContent && text.length > 20 && onUpdateBook) {
      onUpdateBook({ ...book, fileContent: text });
    }
  };

  // Handle TTS Play / Pause
  const handleToggleTts = () => {
    if (!('speechSynthesis' in window)) {
      showToast('Speech synthesis not supported in this browser');
      return;
    }

    if (isTtsPlaying) {
      window.speechSynthesis.cancel();
      setIsTtsPlaying(false);
      setCurrentSpokenSentence('');
      return;
    }

    window.speechSynthesis.cancel();
    const textToSpeak = selectedText || contentToDisplay.slice(0, 5000);
    if (!textToSpeak) {
      showToast('No text available to narrate');
      return;
    }

    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.rate = ttsRate;

    utterance.onboundary = (event) => {
      if (event.name === 'sentence' || event.name === 'word') {
        const sentence = textToSpeak.substring(event.charIndex, event.charIndex + 80);
        setCurrentSpokenSentence(sentence);
      }
    };

    utterance.onend = () => {
      setIsTtsPlaying(false);
      setCurrentSpokenSentence('');
      showToast('Narration finished');
    };

    utterance.onerror = () => {
      setIsTtsPlaying(false);
      setCurrentSpokenSentence('');
    };

    speechUtteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
    setIsTtsPlaying(true);
    showToast(`Storyteller narration started (${ttsRate}x)`);
  };

  const handlePageChange = (newVal: number, totalFromPdf?: number) => {
    const total = totalFromPdf || book.totalPages || 9999;
    const clamped = Math.max(0, Math.min(total, newVal));
    if (Math.abs(clamped - currentPages) >= 4) {
      setPreviousPageAnchor(currentPages);
    }
    setCurrentPages(clamped);
    if (onUpdateProgress) {
      onUpdateProgress(book.id, clamped);
    }
    if (totalFromPdf && totalFromPdf !== book.totalPages && onUpdateBook) {
      onUpdateBook({ ...book, totalPages: totalFromPdf });
    }
  };

  // ReadEra Pro Custom Typography ("My Fonts" .ttf / .otf / .woff2) Upload
  const handleUploadCustomFont = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const cleanName = file.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[^a-zA-Z0-9_-]/g, '') || 'MyCustomBookFont';
      const fontFace = new FontFace(cleanName, buffer);
      await fontFace.load();
      (document.fonts as any).add(fontFace);
      setCustomFontName(cleanName);
      setFontFamily('custom');
      showToast(`Loaded custom font "${cleanName}" ✓`);
    } catch {
      showToast('Could not load font file. Please select a valid .ttf, .otf, or .woff2 font.');
    }
  };

  const handleTextSelection = () => {
    const sel = window.getSelection();
    const text = sel?.toString().trim();
    if (text && text.length >= 2) {
      setSelectedText(text);
      if (sel && sel.rangeCount > 0) {
        setSelectionRange(sel.getRangeAt(0));
      }
    }
  };

  // Save selected highlight with color
  const handleAddHighlight = (color: HighlightColor) => {
    if (!selectedText) return;
    const nowMs = Date.now();
    const newHighlight: BookHighlight = {
      id: uid(),
      text: selectedText,
      color,
      note: highlightNote.trim() || undefined,
      page: Math.max(1, currentPages || 1),
      chapterTitle: chapters[0]?.title,
      createdAt: nowMs,
      updatedAt: nowMs,
    };

    const updated = [newHighlight, ...highlights];
    setHighlights(updated);
    if (onUpdateBook) {
      onUpdateBook({ ...book, highlights: updated });
    }
    showToast(`Saved ${color} highlight 🖍️`);
    setSelectedText('');
    setHighlightNote('');
    setIsAddingNote(false);
  };

  const activeHighlights = highlights.filter((h) => !h.deletedAt);

  const handleDeleteHighlight = (id: string) => {
    const nowMs = Date.now();
    const updated = highlights.map((h) =>
      h.id === id ? { ...h, deletedAt: nowMs, updatedAt: nowMs } : h
    );
    setHighlights(updated);
    if (onUpdateBook) {
      onUpdateBook({ ...book, highlights: updated });
    }
    showToast('Highlight removed');
  };

  // Export highlights to Markdown
  const handleExportHighlights = () => {
    if (activeHighlights.length === 0) {
      showToast('No highlights in this book to export');
      return;
    }
    const md = `# Highlights: ${book.title}\n**Author:** ${book.author}\n**Total Highlights:** ${activeHighlights.length}\n\n---\n\n` +
      activeHighlights.map((h, i) =>
        `### ${i + 1}. [${h.color.toUpperCase()}] p. ${h.page || '?'}\n> "${h.text}"\n` +
        (h.note ? `\n*Note:* ${h.note}\n` : '') +
        `\n*Date:* ${new Date(h.createdAt).toLocaleDateString()}\n`
      ).join('\n---\n\n');

    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${book.title.replace(/[^a-z0-9]/gi, '_')}_Highlights.md`;
    link.click();
    showToast('Highlights exported as Markdown! 📑');
  };

  const handleSaveSelectedQuote = () => {
    if (!selectedText) return;
    const nowMs = Date.now();
    const newQuote: Quote = {
      id: uid(),
      text: selectedText,
      page: Math.max(1, currentPages || 1),
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    onAddQuote(newQuote);
    showToast('Quote saved to your library! 💬');
    setSelectedText('');
  };

  const handleOpenQuoteCard = () => {
    if (!selectedText) return;
    setQuoteCardText(selectedText);
    setIsQuoteCardOpen(true);
  };

  const handleLookupWord = async () => {
    if (!selectedText) return;
    const cleanWord = selectedText.replace(/[^a-zA-Z]/g, '').toLowerCase();
    if (!cleanWord) return;

    const capitalized = cleanWord.charAt(0).toUpperCase() + cleanWord.slice(1);
    let definition = `Saved from "${book.title}" (p. ${currentPages || 1}).`;
    let phonetic: string | undefined;
    let partOfSpeech: string | undefined;

    const isStrictOffline = localStorage.getItem('pustak_strict_offline_v1') === 'true';
    if (!isStrictOffline) {
      try {
        const res = await fetch(
          `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`
        );
        if (res.ok) {
          const data = await res.json();
          const first = data?.[0];
          phonetic = first?.phonetic || first?.phonetics?.find((p: any) => p.text)?.text;
          const meaning = first?.meanings?.[0];
          partOfSpeech = meaning?.partOfSpeech;
          const defText = meaning?.definitions?.[0]?.definition;
          if (defText) definition = defText;
        }
      } catch {}
    }

    setDictDefinitionCard({
      word: capitalized,
      phonetic,
      partOfSpeech,
      definition,
    });

    const nowMs = Date.now();
    const vocabItem: VocabWord = {
      id: uid(),
      word: capitalized,
      definition,
      phonetic,
      partOfSpeech,
      contextSentence: selectedText,
      bookTitle: book.title,
      createdAt: nowMs,
      updatedAt: nowMs,
    };

    const existingVocab = book.vocabWords || [];
    const updated = [vocabItem, ...existingVocab];
    if (onUpdateBook) {
      onUpdateBook({ ...book, vocabWords: updated });
    }
    showToast(`Defined "${capitalized}" & added to Unified Vocabulary Vault! 📖`);
    setSelectedText('');
  };

  const handleExplainSelectedQuote = async () => {
    if (!selectedText) return;
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    setIsExplaining(true);
    setAiExplanation(null);
    showToast('Analyzing passage with Gemini AI...');

    try {
      const res = await fetch(apiUrl('/api/gemini/explain-quote'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quote: selectedText,
          bookTitle: book.title,
          author: book.author,
        }),
      });

      if (!res.ok) throw new Error('Explain quote error');
      const data = await res.json();
      setAiExplanation(data.text);
    } catch {
      showToast('Could not analyze passage');
    } finally {
      setIsExplaining(false);
    }
  };

  const handleJumpToChapter = (lineIdx: number) => {
    if (contentContainerRef.current) {
      const paragraphs = contentContainerRef.current.getElementsByTagName('p');
      if (paragraphs && paragraphs[lineIdx]) {
        paragraphs[lineIdx].scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        const totalLines = contentToDisplay.split('\n').length;
        const scrollTarget = (lineIdx / Math.max(1, totalLines)) * contentContainerRef.current.scrollHeight;
        contentContainerRef.current.scrollTo({ top: scrollTarget, behavior: 'smooth' });
      }
    }
    setActiveDrawer('none');
    showToast('Jumped to chapter');
  };

  const themeStyles: Record<ReaderTheme, { container: string; text: string; header: string; border: string }> = {
    mint: {
      container: 'bg-[#EBF7EE] text-[#133D24] border-[#A8DBB6]',
      text: 'text-[#133D24]',
      header: 'bg-[#DFEFE3] border-[#A8DBB6]',
      border: 'border-[#A8DBB6]',
    },
    parchment: {
      container: 'bg-[#F4EEDD] text-[#281D13] border-[#C8B896]',
      text: 'text-[#281D13]',
      header: 'bg-[#ECE4D0] border-[#C8B896]',
      border: 'border-[#C8B896]',
    },
    sepia: {
      container: 'bg-[#2B2016] text-[#E8D9C5] border-[#423223]',
      text: 'text-[#E8D9C5]',
      header: 'bg-[#221911] border-[#423223]',
      border: 'border-[#423223]',
    },
    dark: {
      container: 'bg-[#0D1520] text-[#E8E0D4] border-[#2A3A54]',
      text: 'text-[#E8E0D4]',
      header: 'bg-[#090F17] border-[#2A3A54]',
      border: 'border-[#2A3A54]',
    },
    amoled: {
      container: 'bg-[#000000] text-[#E0E0E0] border-[#222222]',
      text: 'text-[#E0E0E0]',
      header: 'bg-[#0A0A0A] border-[#222222]',
      border: 'border-[#222222]',
    },
    light: {
      container: 'bg-[#FFFFFF] text-[#1E1610] border-gray-200',
      text: 'text-[#1E1610]',
      header: 'bg-[#F9FAFB] border-gray-200',
      border: 'border-gray-200',
    },
  };

  const currentThemeStyle = themeStyles[readerTheme];

  const renderParagraphContent = (para: string, pIdx: number) => {
    if (!para.trim()) return <div key={pIdx} className="h-4" />;

    if (!isBionicMode) {
      return (
        <p key={pIdx} className="mb-4 text-justify">
          {para}
        </p>
      );
    }

    const words = para.split(/(\s+)/);
    return (
      <p key={pIdx} className="mb-4 text-justify">
        {words.map((chunk, wIdx) => {
          if (/^\s+$/.test(chunk)) {
            return chunk;
          }
          const clean = chunk;
          const fixation = clean.length <= 3 ? 1 : Math.ceil(clean.length * 0.45);
          const boldPart = clean.slice(0, fixation);
          const restPart = clean.slice(fixation);
          return (
            <span key={wIdx}>
              <strong className="font-extrabold">{boldPart}</strong>
              {restPart}
            </span>
          );
        })}
      </p>
    );
  };

  const remainingPages = Math.max(0, (book.totalPages || 0) - currentPages);
  const estimatedMins = Math.round(remainingPages * 1.5);
  const formattedTimeLeft =
    estimatedMins <= 0
      ? 'Book finished'
      : estimatedMins < 60
      ? `~${estimatedMins} min left`
      : `~${Math.floor(estimatedMins / 60)}h ${estimatedMins % 60}m left`;

  const sessionMinutes = Math.floor(elapsedSeconds / 60);

  const hasPdfAvailable = !!(pdfRecord || book.fileUrl || isLikelyPdf);
  const hasTextAvailable = !!(contentToDisplay && contentToDisplay.length > 50);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-1 sm:p-4 bg-black/90 backdrop-blur-sm select-text">
      <div
        className={`rounded-2xl w-full max-w-5xl h-[96vh] sm:h-[94vh] flex flex-col shadow-2xl border ${currentThemeStyle.container} overflow-hidden transition-colors duration-200 relative`}
      >
        {/* Top Control Bar: Always displays prominent EXIT button on the left */}
        <div
          className={`px-3 sm:px-6 py-2 border-b flex items-center justify-between gap-2 select-none flex-shrink-0 z-30 ${currentThemeStyle.header}`}
        >
          {/* Left section: PROMINENT MOBILE-FRIENDLY EXIT BUTTON + TOC + Title */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            {/* Dedicated Exit / Back Button - Always First and Always Clickable */}
            <button
              type="button"
              onClick={() => {
                if ('speechSynthesis' in window) window.speechSynthesis.cancel();
                onClose();
              }}
              title="Back to Library (Esc)"
              className="m3-press flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/15 hover:bg-black/25 text-xs font-bold shrink-0 transition-colors cursor-pointer border border-current/20 shadow-xs"
              aria-label="Go Back"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
              <span className="text-[11px] font-bold">Back</span>
            </button>

            {/* View Mode Switcher (PDF Document vs Text Reader) if PDF available */}
            {hasPdfAvailable && (
              <div className="flex bg-black/10 rounded-lg p-0.5 text-xs shrink-0">
                <button
                  onClick={() => setActiveViewTab('pdf')}
                  title="View PDF Document"
                  className={`px-2 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                    activeViewTab === 'pdf'
                      ? 'bg-[var(--amber)] text-black shadow-xs font-extrabold'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  PDF
                </button>
                <button
                  onClick={() => setActiveViewTab('reader')}
                  title="View Text & Storyteller Reader"
                  className={`px-2 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                    activeViewTab === 'reader'
                      ? 'bg-[var(--amber)] text-black shadow-xs font-extrabold'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  Text
                </button>
              </div>
            )}

            {/* Table of Contents Drawer Toggle */}
            <button
              onClick={() => setActiveDrawer(activeDrawer === 'toc' ? 'none' : 'toc')}
              title="Table of Contents (Chapters)"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                activeDrawer === 'toc' ? 'bg-black/25 text-[var(--amber)]' : 'hover:bg-black/10'
              }`}
            >
              <List className="w-4 h-4" />
            </button>

            {/* Highlights Drawer Toggle */}
            <button
              onClick={() => setActiveDrawer(activeDrawer === 'highlights' ? 'none' : 'highlights')}
              title="Highlights & Annotations"
              className={`p-1.5 rounded-lg transition-colors relative cursor-pointer shrink-0 ${
                activeDrawer === 'highlights' ? 'bg-black/25 text-[var(--amber)]' : 'hover:bg-black/10'
              }`}
            >
              <Highlighter className="w-4 h-4" />
              {activeHighlights.length > 0 && (
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-[var(--amber)] text-black rounded-full font-mono text-[9px] font-bold flex items-center justify-center">
                  {activeHighlights.length}
                </span>
              )}
            </button>

            {/* Book Title */}
            <div className="min-w-0 hidden xs:block">
              <h3 className="font-serif-title font-bold text-xs sm:text-sm truncate max-w-[130px] sm:max-w-[200px]">
                {book.title}
              </h3>
            </div>
          </div>

          {/* Right section: Reader Tools & Close Button */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* Search */}
            <button
              onClick={() => setIsSearchOpen(!isSearchOpen)}
              title="Search Book Text (Ctrl+F)"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                isSearchOpen ? 'bg-black/25 text-[var(--amber)]' : 'hover:bg-black/10'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>

            {/* Storyteller Audio Narration (TTS) */}
            <div className="flex items-center bg-black/10 rounded-lg p-0.5 shrink-0">
              <button
                onClick={handleToggleTts}
                title={isTtsPlaying ? 'Pause Audio Narration' : 'Listen with Storyteller TTS'}
                className={`p-1.5 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                  isTtsPlaying ? 'bg-[var(--amber)] text-black font-bold animate-pulse' : 'hover:bg-black/10'
                }`}
              >
                {isTtsPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span className="text-[10px] font-bold hidden md:inline">
                  {isTtsPlaying ? 'Playing' : 'Listen'}
                </span>
              </button>

              {isTtsPlaying && (
                <select
                  value={ttsRate}
                  onChange={(e) => {
                    const r = parseFloat(e.target.value);
                    setTtsRate(r);
                    if (speechUtteranceRef.current) speechUtteranceRef.current.rate = r;
                  }}
                  className="bg-transparent text-[10px] font-mono font-bold px-1 py-0.5 cursor-pointer outline-none"
                >
                  <option value={0.75} className="text-black">0.75x</option>
                  <option value={1.0} className="text-black">1.0x</option>
                  <option value={1.25} className="text-black">1.25x</option>
                  <option value={1.5} className="text-black">1.5x</option>
                  <option value={2.0} className="text-black">2.0x</option>
                </select>
              )}
            </div>

            {/* Mobile Appearance Toggle (Consolidates fonts/themes on small screens) */}
            <button
              onClick={() => setIsMobileAppearanceOpen(!isMobileAppearanceOpen)}
              title="Reading Appearance & Themes"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer md:hidden shrink-0 ${
                isMobileAppearanceOpen ? 'bg-[var(--amber)] text-black font-bold' : 'hover:bg-black/10'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            {/* Desktop Only Tools: RSVP & Bionic & Column Layout */}
            <div className="hidden md:flex items-center gap-1.5">
              {/* RSVP Speed Reader */}
              <button
                onClick={() => setIsSpeedReaderOpen(true)}
                title="Launch RSVP Speed Reader"
                className="px-2 py-1 rounded-lg bg-black/10 hover:bg-black/20 text-[11px] font-medium transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-[var(--amber)]" />
                <span>RSVP</span>
              </button>

              {/* Bionic Reading Toggle */}
              <button
                onClick={() => {
                  setIsBionicMode(!isBionicMode);
                  showToast(isBionicMode ? 'Bionic reading disabled' : 'Bionic reading enabled 🧠');
                }}
                title="Toggle Bionic Reading"
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isBionicMode ? 'bg-[var(--amber)] text-black font-bold' : 'hover:bg-black/10 opacity-80'
                }`}
              >
                <Eye className="w-4 h-4" />
              </button>

              {/* Layout Mode */}
              <div className="flex bg-black/10 rounded-lg p-0.5 text-xs">
                <button
                  onClick={() => setReaderLayout('single')}
                  title="Single Column"
                  className={`p-1 rounded cursor-pointer ${readerLayout === 'single' ? 'bg-black/25 font-bold' : 'opacity-60'}`}
                >
                  <Square className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setReaderLayout('spread')}
                  title="Two-Column Book Spread"
                  className={`p-1 rounded cursor-pointer ${readerLayout === 'spread' ? 'bg-black/25 font-bold text-[var(--amber)]' : 'opacity-60'}`}
                >
                  <Columns className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Eye-Care Themes Menu */}
              <div className="flex bg-black/10 rounded-lg p-0.5">
                <button
                  onClick={() => setReaderTheme('mint')}
                  title="Eye-Care Mint Green"
                  className={`w-6 h-6 rounded-md flex items-center justify-center font-bold text-[10px] cursor-pointer transition-all ${
                    readerTheme === 'mint' ? 'bg-[#1b4332] text-white shadow-xs' : 'opacity-60'
                  }`}
                >
                  🌿
                </button>
                <button
                  onClick={() => setReaderTheme('parchment')}
                  title="Warm Parchment"
                  className={`w-6 h-6 rounded-md flex items-center justify-center font-bold text-[10px] cursor-pointer transition-all ${
                    readerTheme === 'parchment' ? 'bg-[#8a5a36] text-white shadow-xs' : 'opacity-60'
                  }`}
                >
                  📜
                </button>
                <button
                  onClick={() => setReaderTheme('dark')}
                  title="Navy Dark"
                  className={`w-6 h-6 rounded-md flex items-center justify-center font-bold text-[10px] cursor-pointer transition-all ${
                    readerTheme === 'dark' ? 'bg-[#0f172a] text-amber-400 shadow-xs' : 'opacity-60'
                  }`}
                >
                  🌙
                </button>
                <button
                  onClick={() => setReaderTheme('amoled')}
                  title="OLED Pure Black"
                  className={`w-6 h-6 rounded-md flex items-center justify-center font-bold text-[10px] cursor-pointer transition-all ${
                    readerTheme === 'amoled' ? 'bg-black text-white border border-white/20 shadow-xs' : 'opacity-60'
                  }`}
                >
                  🖤
                </button>
              </div>

              {/* Typography Size, Custom Font ("My Fonts") & Margin Controls */}
              <div className="flex items-center bg-black/10 rounded-lg p-0.5 text-xs gap-0.5">
                <button
                  onClick={() => setFontSize((s) => Math.max(12, s - 2))}
                  className="px-2 py-0.5 font-bold hover:bg-black/10 rounded cursor-pointer"
                  title="Smaller text"
                >
                  A-
                </button>
                <span className="px-1 font-mono text-[11px]">{fontSize}</span>
                <button
                  onClick={() => setFontSize((s) => Math.min(32, s + 2))}
                  className="px-2 py-0.5 font-bold hover:bg-black/10 rounded cursor-pointer"
                  title="Larger text"
                >
                  A+
                </button>
                <label
                  title="ReadEra Pro 'My Fonts': Load custom .ttf / .otf / .woff2 font file"
                  className="px-2 py-0.5 font-bold hover:bg-black/15 rounded cursor-pointer text-[10px] text-[var(--amber)] border-l border-current/15"
                >
                  {customFontName ? `Font: ${customFontName.slice(0, 8)}` : '+Font'}
                  <input
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    onChange={handleUploadCustomFont}
                    className="hidden"
                  />
                </label>
                <button
                  onClick={() => {
                    const order: Array<'compact' | 'standard' | 'wide'> = [
                      'compact',
                      'standard',
                      'wide',
                    ];
                    setMarginMode(order[(order.indexOf(marginMode) + 1) % order.length]);
                  }}
                  title={`Page Margin Crop: ${marginMode.toUpperCase()} (Click to cycle)`}
                  className="px-1.5 py-0.5 font-mono text-[10px] hover:bg-black/15 rounded cursor-pointer border-l border-current/15"
                >
                  {marginMode === 'compact' ? 'Narrow' : marginMode === 'wide' ? 'Cropped' : 'Std'}
                </button>
              </div>
            </div>

            {/* Secondary Exit Close 'X' Button */}
            <button
              onClick={() => {
                if ('speechSynthesis' in window) window.speechSynthesis.cancel();
                onClose();
              }}
              title="Close Reader"
              className="p-1.5 rounded-lg bg-black/10 hover:bg-black/25 active:scale-95 transition-colors cursor-pointer shrink-0"
              aria-label="Close Reader"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Appearance Drawer / Dropdown */}
        {isMobileAppearanceOpen && (
          <div className="md:hidden px-4 py-3 bg-black/20 border-b border-current/15 flex flex-wrap items-center justify-between gap-3 text-xs animate-in slide-in-from-top-2">
            {/* Theme Swatches */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] uppercase font-bold opacity-75 mr-1">Theme:</span>
              <button
                onClick={() => setReaderTheme('mint')}
                className={`w-6 h-6 rounded-md flex items-center justify-center ${readerTheme === 'mint' ? 'ring-2 ring-amber-400' : ''}`}
              >
                🌿
              </button>
              <button
                onClick={() => setReaderTheme('parchment')}
                className={`w-6 h-6 rounded-md flex items-center justify-center ${readerTheme === 'parchment' ? 'ring-2 ring-amber-400' : ''}`}
              >
                📜
              </button>
              <button
                onClick={() => setReaderTheme('dark')}
                className={`w-6 h-6 rounded-md flex items-center justify-center ${readerTheme === 'dark' ? 'ring-2 ring-amber-400' : ''}`}
              >
                🌙
              </button>
              <button
                onClick={() => setReaderTheme('amoled')}
                className={`w-6 h-6 rounded-md flex items-center justify-center ${readerTheme === 'amoled' ? 'ring-2 ring-amber-400' : ''}`}
              >
                🖤
              </button>
            </div>

            {/* Font size */}
            <div className="flex items-center gap-1 bg-black/15 rounded-lg p-1">
              <span className="text-[10px] uppercase font-bold opacity-75 mr-1">Size:</span>
              <button
                onClick={() => setFontSize((s) => Math.max(12, s - 2))}
                className="px-2 py-0.5 font-bold hover:bg-black/20 rounded"
              >
                A-
              </button>
              <span className="px-1.5 font-mono text-[11px] font-bold">{fontSize}</span>
              <button
                onClick={() => setFontSize((s) => Math.min(32, s + 2))}
                className="px-2 py-0.5 font-bold hover:bg-black/20 rounded"
              >
                A+
              </button>
            </div>

            {/* Bionic mode & RSVP */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsBionicMode(!isBionicMode)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  isBionicMode ? 'bg-[var(--amber)] text-black' : 'bg-black/15'
                }`}
              >
                Bionic
              </button>
              <button
                onClick={() => setIsSpeedReaderOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-black/15 text-xs font-semibold flex items-center gap-1"
              >
                <Zap className="w-3 h-3 text-[var(--amber)]" /> RSVP
              </button>
            </div>
          </div>
        )}

        {/* In-Book Search Bar */}
        {isSearchOpen && (
          <div className="px-4 sm:px-6 py-2 bg-black/15 border-b border-current/15 flex items-center justify-between gap-3 text-xs animate-in slide-in-from-top-2 duration-150">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <Search className="w-4 h-4 opacity-70" />
              <input
                type="text"
                autoFocus
                placeholder="Search inside book..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveSearchIndex(0);
                }}
                className="w-full bg-black/10 rounded-lg px-3 py-1 text-xs border border-current/20 focus:outline-none placeholder-current/50"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] opacity-75">
                {searchMatches.length > 0
                  ? `${activeSearchIndex + 1} of ${searchMatches.length} matches`
                  : searchQuery.length >= 2
                  ? 'No matches'
                  : ''}
              </span>

              {searchMatches.length > 0 && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() =>
                      setActiveSearchIndex((i) => (i > 0 ? i - 1 : searchMatches.length - 1))
                    }
                    className="p-1 rounded bg-black/15 hover:bg-black/25 cursor-pointer"
                    title="Previous match"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      setActiveSearchIndex((i) => (i < searchMatches.length - 1 ? i + 1 : 0))
                    }
                    className="p-1 rounded bg-black/15 hover:bg-black/25 cursor-pointer"
                    title="Next match"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <button
                onClick={() => {
                  setIsSearchOpen(false);
                  setSearchQuery('');
                }}
                className="p-1 rounded hover:bg-black/15 text-xs cursor-pointer opacity-70"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Floating Text Selection & Multi-Color Annotation Toolbar */}
        {selectedText && (
          <div className="mx-4 sm:mx-6 mt-3 p-3 bg-[var(--surface)] text-[var(--text)] border-2 border-[var(--amber)] rounded-2xl shadow-2xl flex flex-wrap items-center justify-between gap-3 text-xs animate-in slide-in-from-top-2 duration-200 z-30 flex-shrink-0">
            <div className="flex items-center gap-2 truncate max-w-sm sm:max-w-md">
              <QuoteIcon className="w-4 h-4 text-[var(--amber)] flex-shrink-0" />
              <span className="italic truncate font-medium">"{selectedText}"</span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Highlight Color Pickers */}
              <div className="flex items-center gap-1 bg-black/10 p-1 rounded-xl">
                {HIGHLIGHT_COLORS.map((hc) => (
                  <button
                    key={hc.id}
                    onClick={() => handleAddHighlight(hc.id)}
                    title={`Highlight in ${hc.name}`}
                    className="w-5 h-5 rounded-full border border-black/30 hover:scale-110 transition-transform cursor-pointer shadow-xs"
                    style={{ backgroundColor: hc.hex }}
                  />
                ))}
              </div>

              {/* Quote Card */}
              <button
                onClick={handleOpenQuoteCard}
                className="px-2.5 py-1.5 rounded-xl bg-[var(--surface2)] text-[var(--amber)] border border-[var(--amber-dim)] font-semibold hover:bg-[var(--surface3)] transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Quote Card
              </button>

              {/* Word Lookup */}
              {selectedText.split(/\s+/).length <= 2 && (
                <button
                  onClick={handleLookupWord}
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--surface2)] text-emerald-400 border border-emerald-500/30 font-semibold hover:bg-[var(--surface3)] transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" /> Vocab Vault
                </button>
              )}

              {/* Save standard quote */}
              <button
                onClick={handleSaveSelectedQuote}
                className="px-3 py-1.5 bg-[var(--amber)] text-black font-bold rounded-xl hover:bg-[var(--amber-light)] transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Bookmark className="w-3.5 h-3.5" /> Save Quote
              </button>

              {/* Gemini Explain */}
              <button
                onClick={handleExplainSelectedQuote}
                className="px-2.5 py-1.5 rounded-xl bg-black/10 hover:bg-black/20 text-[var(--text2)] transition-colors cursor-pointer"
              >
                AI Explain
              </button>

              <button
                onClick={() => setSelectedText('')}
                className="p-1 rounded-lg text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ReadEra Pro In-Reader Instant Dictionary Definition Card */}
        {dictDefinitionCard && (
          <div className="mx-4 sm:mx-6 mt-3 p-3.5 bg-[var(--surface2)] border border-emerald-500/40 rounded-2xl text-xs space-y-1.5 relative animate-in fade-in z-20">
            <button
              onClick={() => setDictDefinitionCard(null)}
              className="absolute top-2.5 right-2.5 p-1 text-[var(--text2)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-serif-title font-bold text-sm text-emerald-400">
                {dictDefinitionCard.word}
              </span>
              {dictDefinitionCard.phonetic && (
                <span className="font-mono text-[11px] text-[var(--text3)]">
                  {dictDefinitionCard.phonetic}
                </span>
              )}
              {dictDefinitionCard.partOfSpeech && (
                <span className="text-[10px] italic text-[var(--amber)]">
                  {dictDefinitionCard.partOfSpeech}
                </span>
              )}
              <span className="text-[10px] text-emerald-400/90 font-medium">
                · Saved to Unified Vocabulary Vault ✓
              </span>
            </div>
            <p className="text-[var(--text)] leading-relaxed">{dictDefinitionCard.definition}</p>
          </div>
        )}

        {/* Gemini Analysis Output Banner */}
        {aiExplanation && (
          <div className="mx-4 sm:mx-6 mt-3 p-4 bg-[var(--surface2)] border border-[var(--amber)] rounded-xl text-xs space-y-2 relative animate-in fade-in z-20">
            <button
              onClick={() => setAiExplanation(null)}
              className="absolute top-2 right-2 p-1 text-[var(--text2)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-1.5 font-bold text-[var(--amber)]">
              <Sparkles className="w-3.5 h-3.5" /> Gemini Analysis
            </div>
            <div className="text-[var(--text2)] leading-relaxed whitespace-pre-wrap">
              {aiExplanation}
            </div>
          </div>
        )}

        {/* Main Body: Drawer + Viewport (either PDF or Text) */}
        <div className="flex-1 flex overflow-hidden relative">
          {/* Table of Contents Drawer */}
          {activeDrawer === 'toc' && (
            <div className="w-72 sm:w-80 border-r border-current/15 bg-black/10 flex flex-col h-full animate-in slide-in-from-left duration-200 flex-shrink-0 z-20">
              <div className="p-3.5 border-b border-current/15 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider">
                  Table of Contents ({chapters.length})
                </span>
                <button
                  onClick={() => setActiveDrawer('none')}
                  className="p-1 rounded hover:bg-black/15 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1 text-xs">
                {chapters.map((ch) => (
                  <button
                    key={ch.id}
                    onClick={() => handleJumpToChapter(ch.lineIndex)}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-black/15 transition-colors font-medium truncate cursor-pointer flex items-center gap-2"
                  >
                    <BookOpen className="w-3.5 h-3.5 opacity-60 flex-shrink-0" />
                    <span className="truncate">{ch.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Highlights & Notes Drawer */}
          {activeDrawer === 'highlights' && (
            <div className="w-72 sm:w-88 border-r border-current/15 bg-black/10 flex flex-col h-full animate-in slide-in-from-left duration-200 flex-shrink-0 z-20">
              <div className="p-3.5 border-b border-current/15 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider">
                    Highlights ({activeHighlights.length})
                  </span>
                  <p className="text-[10px] opacity-70">Saved annotations</p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={handleExportHighlights}
                    title="Export as Markdown (.md)"
                    className="p-1.5 rounded bg-black/15 hover:bg-black/25 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setActiveDrawer('none')}
                    className="p-1 rounded hover:bg-black/15 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
                {activeHighlights.length === 0 ? (
                  <div className="text-center py-8 opacity-60 space-y-1">
                    <Highlighter className="w-6 h-6 mx-auto opacity-50" />
                    <p>No highlights yet</p>
                    <p className="text-[10px]">Select text to highlight in 5 colors</p>
                  </div>
                ) : (
                  activeHighlights.map((h) => {
                    const colorDef = HIGHLIGHT_COLORS.find((c) => c.id === h.color) || HIGHLIGHT_COLORS[0];
                    return (
                      <div
                        key={h.id}
                        className="p-3 rounded-xl bg-black/10 border border-current/10 space-y-1.5 group relative"
                      >
                        <div className="flex items-center justify-between text-[10px] opacity-75">
                          <span
                            className="px-1.5 py-0.2 rounded font-mono font-bold uppercase"
                            style={{ backgroundColor: colorDef.hex, color: '#000' }}
                          >
                            {h.color}
                          </span>
                          <span>p. {h.page || 1}</span>
                        </div>

                        <p className="italic leading-relaxed">"{h.text}"</p>

                        {h.note && (
                          <div className="text-[11px] font-medium bg-black/15 p-1.5 rounded-lg border-l-2 border-[var(--amber)]">
                            {h.note}
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-1.5 pt-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={() => {
                              setQuoteCardText(h.text);
                              setIsQuoteCardOpen(true);
                            }}
                            title="Generate Quote Card"
                            className="p-1 rounded hover:bg-black/20 text-[var(--amber)] cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleDeleteHighlight(h.id)}
                            title="Delete Highlight"
                            className="p-1 rounded hover:bg-black/20 text-rose-400 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* VIEW TAB 1: PDF Document View */}
          {activeViewTab === 'pdf' ? (
            <div className="flex-1 flex flex-col h-full overflow-hidden">
              <PdfViewer
                pdfUrl={pdfRecord?.url || book.fileUrl}
                pdfBlob={pdfRecord?.blob}
                initialPage={currentPages || 1}
                totalPages={book.totalPages}
                onPageChange={handlePageChange}
                onAttachFile={handleAttachFileDirectly}
                onTextExtracted={handlePdfTextExtracted}
                bookTitle={book.title}
              />
            </div>
          ) : !hasTextAvailable ? (
            /* Friendly Upload & Prompt View if no text content is yet extracted */
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none bg-black/5">
              <div className="w-16 h-16 rounded-2xl bg-[var(--amber)]/15 border border-[var(--amber)]/30 flex items-center justify-center text-[var(--amber)] mb-4">
                <BookOpen className="w-8 h-8" />
              </div>
              <h3 className="font-serif-title font-bold text-base sm:text-xl mb-1 text-[var(--text)]">
                {book.title}
              </h3>
              <p className="text-xs text-[var(--text2)] max-w-md mb-6 leading-relaxed">
                To read this book in the reader, attach the <strong>PDF, EPUB, or TXT</strong> file from your phone or device. Your reading position and highlights will be preserved automatically.
              </p>

              <div className="flex flex-col sm:flex-row items-center gap-3">
                <label className="px-6 py-3 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] active:scale-95 text-black font-bold text-xs flex items-center gap-2 cursor-pointer shadow-lg transition-all">
                  <Upload className="w-4 h-4 stroke-[2.5]" />
                  <span>Choose PDF / E-Book File</span>
                  <input
                    type="file"
                    accept=".pdf,.epub,.txt"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleAttachFileDirectly(file);
                    }}
                    className="hidden"
                  />
                </label>

                <button
                  onClick={onClose}
                  className="px-5 py-3 rounded-xl bg-black/15 hover:bg-black/25 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Return to Library
                </button>
              </div>
            </div>
          ) : (
            /* VIEW TAB 2: Text E-Reader View */
            <div
              ref={contentContainerRef}
              onMouseUp={handleTextSelection}
              className={`flex-1 overflow-y-auto py-8 selection:bg-[var(--amber)] selection:text-black ${
                marginMode === 'compact'
                  ? 'px-3 sm:px-6'
                  : marginMode === 'wide'
                    ? 'px-8 sm:px-20'
                    : 'px-5 sm:px-12'
              } ${
                readerLayout === 'spread'
                  ? 'columns-1 md:columns-2 gap-12 max-w-5xl mx-auto w-full rule-divider'
                  : marginMode === 'compact'
                    ? 'max-w-4xl mx-auto w-full'
                    : marginMode === 'wide'
                      ? 'max-w-2xl mx-auto w-full'
                      : 'max-w-3xl mx-auto w-full'
              }`}
              style={{
                fontSize: `${fontSize}px`,
                fontFamily:
                  fontFamily === 'custom' && customFontName
                    ? `'${customFontName}', Georgia, serif`
                    : fontFamily === 'serif'
                      ? "'Lora', Georgia, serif"
                      : fontFamily === 'dyslexic'
                        ? "'Comic Sans MS', 'OpenDyslexic', 'Plus Jakarta Sans', system-ui, sans-serif"
                        : "'Plus Jakarta Sans', system-ui, sans-serif",
                lineHeight: lineSpacing,
              }}
            >
              {contentToDisplay.split('\n\n').map((para, idx) => renderParagraphContent(para, idx))}
            </div>
          )}
        </div>

        {/* ReadEra Pro Visual Page Thumbnail Scrubber Strip & Return-to-Previous-Page Pill */}
        {isThumbnailStripOpen && book.totalPages > 0 && (
          <div className="px-4 py-2.5 bg-black/25 border-t border-current/15 flex flex-col gap-2 select-none shrink-0 z-20">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[var(--amber)]">
                Visual Page Thumbnail Strip ({book.totalPages} pages)
              </span>
              <div className="flex items-center gap-2">
                {previousPageAnchor !== null && previousPageAnchor !== currentPages && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = previousPageAnchor;
                      setPreviousPageAnchor(null);
                      handlePageChange(target);
                    }}
                    className="px-2.5 py-0.5 rounded-full bg-[var(--amber)] text-black font-bold text-[10px] cursor-pointer"
                  >
                    ↩ Return to p. {previousPageAnchor}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsThumbnailStripOpen(false)}
                  className="opacity-75 hover:opacity-100 cursor-pointer"
                >
                  Hide
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {Array.from({ length: Math.min(24, Math.max(6, book.totalPages)) }).map((_, idx) => {
                const total = book.totalPages || 1;
                const count = Math.min(24, Math.max(6, total));
                const pageNum = Math.max(
                  1,
                  Math.min(total, Math.round(((idx + 1) / count) * total))
                );
                const isCurrent = Math.abs(currentPages - pageNum) <= Math.ceil(total / count / 2);
                const hasHighlightOnPage = highlights.some(
                  (h) => Number(h.page) === pageNum
                );
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handlePageChange(pageNum)}
                    className={`w-12 h-16 rounded-lg border flex flex-col items-center justify-between p-1.5 shrink-0 cursor-pointer transition-all ${
                      isCurrent
                        ? 'bg-[var(--amber)]/25 border-[var(--amber)] scale-105 font-bold'
                        : 'bg-black/20 border-current/20 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <div className="w-full space-y-0.5">
                      <div className="h-0.5 w-full bg-current/30 rounded" />
                      <div className="h-0.5 w-4/5 bg-current/30 rounded" />
                      <div className="h-0.5 w-full bg-current/30 rounded" />
                    </div>
                    {hasHighlightOnPage && (
                      <span className="w-2 h-2 rounded-full bg-[var(--amber)]" title="Has highlight" />
                    )}
                    <span className="font-mono text-[10px] tabular-nums">p.{pageNum}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer: Live Progress Slider & Session Status */}
        <div
          className={`px-3 sm:px-6 py-2.5 border-t flex flex-wrap items-center justify-between gap-2.5 text-xs opacity-90 select-none flex-shrink-0 z-20 ${currentThemeStyle.header}`}
        >
          {/* Estimated remaining reading time & session length */}
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 opacity-70" />
              <span className="font-medium text-[11px]">{formattedTimeLeft}</span>
            </div>
            {book.totalPages > 0 && (
              <button
                type="button"
                onClick={() => setIsThumbnailStripOpen(!isThumbnailStripOpen)}
                className="px-2.5 py-0.5 rounded-full bg-black/15 hover:bg-black/25 text-[10px] font-bold cursor-pointer"
                title="Toggle ReadEra Pro Page Thumbnail Strip"
              >
                {isThumbnailStripOpen ? 'Hide Pages' : 'Page Thumbnails'}
              </button>
            )}
            {previousPageAnchor !== null &&
              previousPageAnchor !== currentPages &&
              !isThumbnailStripOpen && (
                <button
                  type="button"
                  onClick={() => {
                    const target = previousPageAnchor;
                    setPreviousPageAnchor(null);
                    handlePageChange(target);
                  }}
                  className="px-2.5 py-0.5 rounded-full bg-[var(--amber)] text-black font-bold text-[10px] cursor-pointer"
                >
                  ↩ p. {previousPageAnchor}
                </button>
              )}
          </div>

          {/* Quick Exit link in footer as backup for mobile */}
          <button
            onClick={() => {
              if ('speechSynthesis' in window) window.speechSynthesis.cancel();
              onClose();
            }}
            className="text-[11px] font-bold text-[var(--amber)] hover:underline md:hidden cursor-pointer"
          >
            ← Close Reader
          </button>

          {/* Live Page Slider and Quick +/- Buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => handlePageChange(currentPages - 1)}
              title="Previous Page"
              className="p-1 rounded bg-black/10 hover:bg-black/20 transition-colors cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>

            {book.totalPages > 0 && (
              <input
                type="range"
                min="0"
                max={book.totalPages}
                value={currentPages}
                onChange={(e) => handlePageChange(parseInt(e.target.value) || 0)}
                className="w-20 sm:w-36 accent-[var(--amber)] cursor-pointer h-1.5"
              />
            )}

            <button
              onClick={() => handlePageChange(currentPages + 1)}
              title="Next Page"
              className="p-1 rounded bg-black/10 hover:bg-black/20 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>

            <span className="font-mono text-[11px] font-semibold min-w-[70px] text-right">
              {currentPages}/{book.totalPages || '?'} p
              {book.totalPages > 0 && ` (${Math.round((currentPages / book.totalPages) * 100)}%)`}
            </span>
          </div>
        </div>
      </div>

      {/* Sub-Modal: Aesthetic Quote Card Generator (BookWise) */}
      <QuoteCardModal
        isOpen={isQuoteCardOpen}
        onClose={() => setIsQuoteCardOpen(false)}
        quoteText={quoteCardText}
        book={book}
        page={currentPages}
        showToast={showToast}
      />

      {/* Sub-Modal: RSVP Speed Reader (rreading-glasses) */}
      <SpeedReaderModal
        isOpen={isSpeedReaderOpen}
        onClose={() => setIsSpeedReaderOpen(false)}
        text={contentToDisplay || book.title}
        bookTitle={book.title}
      />
    </div>
  );
};
