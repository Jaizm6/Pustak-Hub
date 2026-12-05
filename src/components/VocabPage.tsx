import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Search,
  Volume2,
  Plus,
  Trash2,
  BookOpen,
  GraduationCap,
  Download,
  Layers,
  RotateCw,
  ChevronLeft,
  ChevronRight,
  Shuffle,
  X,
} from 'lucide-react';
import { VocabWord } from '../types/book';
import { uid } from '../utils/storage';
import { M3ShapeBadge } from './M3Shapes';

interface VocabPageProps {
  onBack: () => void;
  vocabWords: VocabWord[];
  onUpdateVocab: (words: VocabWord[]) => void;
  showToast: (msg: string) => void;
  initialTab?: 'flashcards' | 'list';
}

export const VocabPage: React.FC<VocabPageProps> = ({
  onBack,
  vocabWords,
  onUpdateVocab,
  showToast,
  initialTab = 'flashcards',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'flashcards' | 'list'>(initialTab);
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState<number>(0);

  // New word form state
  const [isAddingWord, setIsAddingWord] = useState(false);
  const [newWord, setNewWord] = useState('');
  const [newDef, setNewDef] = useState('');
  const [newContext, setNewContext] = useState('');

  const filteredWords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const base = vocabWords.filter(
      (w) =>
        !q ||
        w.word.toLowerCase().includes(q) ||
        w.definition.toLowerCase().includes(q) ||
        (w.bookTitle && w.bookTitle.toLowerCase().includes(q))
    );
    if (shuffleSeed === 0) return base;
    const copy = [...base];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = (i * 7 + shuffleSeed * 13) % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }, [vocabWords, searchQuery, shuffleSeed]);

  // Clamp index when list shrinks or search changes
  useEffect(() => {
    if (flashcardIndex >= filteredWords.length && filteredWords.length > 0) {
      setFlashcardIndex(filteredWords.length - 1);
    } else if (filteredWords.length === 0) {
      setFlashcardIndex(0);
    }
  }, [filteredWords.length, flashcardIndex]);

  // Keyboard shortcuts for desktop Flashcard study (Space to flip, Arrows to navigate, Esc to go back)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        onBack();
        return;
      }
      if (activeTab !== 'flashcards' || filteredWords.length === 0) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === 'ArrowRight') {
        setIsFlipped(false);
        setFlashcardIndex((i) => Math.min(filteredWords.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setIsFlipped(false);
        setFlashcardIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, filteredWords.length, onBack]);

  const handlePronounce = (word: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.rate = 0.85;
      window.speechSynthesis.speak(utterance);
    } else {
      showToast('Speech synthesis not available in this browser');
    }
  };

  const handleDeleteWord = (id: string) => {
    const updated = vocabWords.filter((w) => w.id !== id);
    onUpdateVocab(updated);
    showToast('Word removed from vocabulary vault');
  };

  const handleSaveNewWord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim() || !newDef.trim()) return;

    const item: VocabWord = {
      id: uid(),
      word: newWord.trim(),
      definition: newDef.trim(),
      contextSentence: newContext.trim() || undefined,
      createdAt: Date.now(),
    };

    onUpdateVocab([item, ...vocabWords]);
    setNewWord('');
    setNewDef('');
    setNewContext('');
    setIsAddingWord(false);
    setFlashcardIndex(0);
    setIsFlipped(false);
    showToast(`Added "${item.word}" to Flashcards & Vocabulary Vault`);
  };

  const handleExportMarkdown = () => {
    if (vocabWords.length === 0) {
      showToast('No vocabulary words to export');
      return;
    }
    const md =
      `# Vocabulary Bank (${vocabWords.length} Words)\n\n` +
      vocabWords
        .map(
          (v) =>
            `### ${v.word} ${v.phonetic ? `*(${v.phonetic})*` : ''}\n` +
            `- **Definition**: ${v.definition}\n` +
            (v.contextSentence ? `- **Context**: "${v.contextSentence}"\n` : '') +
            (v.bookTitle ? `- **Book**: ${v.bookTitle}\n` : '')
        )
        .join('\n');

    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Vocabulary_Bank_${new Date().toISOString().split('T')[0]}.md`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Vocabulary exported as Markdown! 📚');
  };

  const currentFlashcard = filteredWords[flashcardIndex];
  const deckPercent =
    filteredWords.length > 0 ? Math.round(((flashcardIndex + 1) / filteredWords.length) * 100) : 0;

  return (
    <div className="absolute inset-0 z-[25] bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in">
      {/* Sticky M3 Top App Bar */}
      <header className="sticky top-0 z-40 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 shadow-2xs shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onBack}
            className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[var(--amber)]" />
            <span className="hidden sm:inline">Back to Library</span>
            <span className="sm:hidden">Back</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <M3ShapeBadge shape="clover4" className="w-8 h-8 hidden sm:inline-flex">
              <GraduationCap className="w-4 h-4 text-[var(--amber)]" />
            </M3ShapeBadge>
            <div className="min-w-0">
              <h1 className="font-serif-title font-bold text-sm sm:text-base text-[var(--text)] truncate">
                Flashcards & Vocabulary
              </h1>
              <p className="text-[10px] text-[var(--text3)] hidden sm:block">
                {vocabWords.length} word{vocabWords.length !== 1 ? 's' : ''} acquired from your reading
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleExportMarkdown}
            title="Export Vocabulary as Markdown"
            className="m3-press p-2 sm:px-3 sm:py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[var(--amber)]" />
            <span className="hidden sm:inline">Export</span>
          </button>

          <button
            onClick={() => setIsAddingWord((v) => !v)}
            className="m3-morph-pill px-3.5 py-1.5 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            {isAddingWord ? <X className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
            <span>{isAddingWord ? 'Close' : 'Add Word'}</span>
          </button>
        </div>
      </header>

      {/* Main Dedicated Page Container */}
      <div className="flex-1 max-w-4xl w-full mx-auto p-3.5 sm:p-6 space-y-4 pb-28 md:pb-12">
        {/* Segmented Controls & Search Capsule Bar */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[24px] p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-1 bg-[var(--surface2)] p-1 rounded-full border border-[var(--border)]">
            <button
              onClick={() => {
                setActiveTab('flashcards');
                setIsFlipped(false);
              }}
              className={`m3-press px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'flashcards'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                  : 'text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Flashcards ({filteredWords.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('list')}
              className={`m3-press px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'list'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                  : 'text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Word List ({filteredWords.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-[200px] sm:max-w-xs">
            <div className="relative w-full">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setFlashcardIndex(0);
                  setIsFlipped(false);
                }}
                placeholder="Filter words, definitions..."
                className="w-full pl-8 pr-8 py-1.5 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text3)] focus:outline-none focus:border-[var(--amber)]"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Inline Add Word Card */}
        {isAddingWord && (
          <form
            onSubmit={handleSaveNewWord}
            className="m3-animate-in p-4 sm:p-5 bg-[var(--surface)] border border-[var(--amber)]/40 rounded-[24px] space-y-3 text-xs shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-[var(--amber)]">Add New Vocabulary Card</span>
              <button
                type="button"
                onClick={() => setIsAddingWord(false)}
                className="m3-press p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface2)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                autoFocus
                placeholder="Word (e.g. Ephemeral)"
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                className="px-3.5 py-2 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                required
              />
              <input
                type="text"
                placeholder="Definition"
                value={newDef}
                onChange={(e) => setNewDef(e.target.value)}
                className="px-3.5 py-2 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                required
              />
            </div>
            <input
              type="text"
              placeholder="Context sentence or quote where you found it (optional)"
              value={newContext}
              onChange={(e) => setNewContext(e.target.value)}
              className="w-full px-3.5 py-2 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsAddingWord(false)}
                className="m3-press px-4 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="m3-press px-5 py-1.5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold cursor-pointer shadow-xs"
              >
                Save Card
              </button>
            </div>
          </form>
        )}

        {/* Dedicated Page Content */}
        {filteredWords.length === 0 ? (
          <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] py-16 px-6 text-center flex flex-col items-center space-y-3 shadow-2xs">
            <M3ShapeBadge shape="sunny" className="w-18 h-18">
              <GraduationCap className="w-7 h-7 text-[var(--amber)]" />
            </M3ShapeBadge>
            <h2 className="font-serif-title font-bold text-lg text-[var(--text)]">
              {searchQuery ? 'No matching vocabulary cards' : 'Your Flashcard Deck is Empty'}
            </h2>
            <p className="text-xs text-[var(--text3)] max-w-sm leading-relaxed">
              {searchQuery
                ? `No saved words match "${searchQuery}". Try clearing your search filter.`
                : 'Select words while reading inside the E-Reader or add your own cards to practice vocabulary here.'}
            </p>
            {!searchQuery && (
              <button
                onClick={() => setIsAddingWord(true)}
                className="m3-morph-pill px-5 py-2.5 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Create First Flashcard</span>
              </button>
            )}
          </div>
        ) : activeTab === 'flashcards' ? (
          /* Full-Page Flashcards Study Workspace */
          <div className="space-y-5 m3-animate-in">
            {/* Deck Progress & Shuffle Bar */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[22px] p-3.5 sm:p-4 flex items-center justify-between gap-4 shadow-2xs">
              <div className="flex-1 space-y-1.5 min-w-0">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text2)]">
                    Card <strong className="text-[var(--amber)] font-mono">{flashcardIndex + 1}</strong> of{' '}
                    <span className="font-mono">{filteredWords.length}</span>
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text3)]">{deckPercent}%</span>
                </div>
                <div className="relative w-full h-2 bg-[var(--surface3)] rounded-full overflow-hidden flex items-center">
                  <div
                    className="h-full bg-[var(--amber)] rounded-full transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)]"
                    style={{ width: `${deckPercent}%` }}
                  />
                  {deckPercent < 98 && (
                    <span className="absolute right-0.5 w-1 h-1 rounded-full bg-[var(--amber)]/50" />
                  )}
                </div>
              </div>

              <button
                onClick={() => {
                  setShuffleSeed((s) => (s === 0 ? Math.floor(Math.random() * 100) + 1 : 0));
                  setFlashcardIndex(0);
                  setIsFlipped(false);
                  showToast(shuffleSeed === 0 ? 'Deck shuffled 🔀' : 'Restored original order');
                }}
                className={`m3-press px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 border cursor-pointer shrink-0 ${
                  shuffleSeed > 0
                    ? 'bg-[var(--amber)]/18 border-[var(--amber)]/40 text-[var(--amber)]'
                    : 'bg-[var(--surface2)] border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)]'
                }`}
                title="Shuffle deck order"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>{shuffleSeed > 0 ? 'Shuffled' : 'Shuffle'}</span>
              </button>
            </div>

            {/* Main Study Card */}
            <div className="flex flex-col items-center">
              <div
                onClick={() => setIsFlipped(!isFlipped)}
                className="m3-press w-full min-h-[300px] sm:min-h-[340px] rounded-[32px] bg-gradient-to-br from-[var(--surface)] via-[var(--surface2)] to-[var(--surface3)] border border-[var(--border2)] hover:border-[var(--amber)] p-6 sm:p-10 shadow-xl flex flex-col items-center justify-center text-center cursor-pointer relative"
              >
                {/* Top Card Meta */}
                <div className="absolute top-4 left-5 right-5 flex items-center justify-between text-[11px]">
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface)]/80 border border-[var(--border)] font-mono text-[var(--amber)] font-bold">
                    {isFlipped ? 'Definition' : 'Term'}
                  </span>
                  <span className="font-mono text-[var(--text3)] flex items-center gap-1.5">
                    <RotateCw className="w-3.5 h-3.5" /> Tap card to flip
                  </span>
                </div>

                {!isFlipped ? (
                  <div className="space-y-4 max-w-lg py-6">
                    {currentFlashcard?.partOfSpeech && (
                      <span className="inline-block text-[10px] uppercase font-mono tracking-widest px-2.5 py-0.5 rounded-full bg-[var(--amber)]/12 text-[var(--amber)] border border-[var(--amber)]/25 font-bold">
                        {currentFlashcard.partOfSpeech}
                      </span>
                    )}
                    <h2 className="font-serif-title font-bold text-3xl sm:text-5xl text-[var(--text)] tracking-tight">
                      {currentFlashcard?.word}
                    </h2>
                    {currentFlashcard?.phonetic && (
                      <p className="font-mono text-sm text-[var(--text3)]">{currentFlashcard.phonetic}</p>
                    )}
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (currentFlashcard) handlePronounce(currentFlashcard.word);
                        }}
                        className="m3-press px-4 py-2 rounded-full bg-[var(--surface)] hover:bg-[var(--amber)] text-[var(--text2)] hover:text-[var(--amber-contrast)] border border-[var(--border)] inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shadow-2xs"
                      >
                        <Volume2 className="w-4 h-4" />
                        <span>Pronounce</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 max-w-xl py-6 m3-animate-in">
                    <div className="text-sm font-serif-title font-bold text-[var(--amber)]">
                      {currentFlashcard?.word}
                    </div>
                    <p className="text-base sm:text-xl text-[var(--text)] font-medium leading-relaxed">
                      {currentFlashcard?.definition}
                    </p>
                    {currentFlashcard?.contextSentence && (
                      <p className="text-xs sm:text-sm text-[var(--text2)] italic bg-[var(--surface)]/75 p-3.5 rounded-[18px] border-l-4 border-[var(--amber)] max-w-lg mx-auto">
                        "{currentFlashcard.contextSentence}"
                      </p>
                    )}
                    {currentFlashcard?.bookTitle && (
                      <div className="text-[11px] text-[var(--text3)] inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface)]/60 border border-[var(--border)]">
                        <BookOpen className="w-3 h-3 text-[var(--amber)]" />
                        <span>{currentFlashcard.bookTitle}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Study Navigation Controls */}
              <div className="flex items-center justify-center gap-3 mt-5 w-full">
                <button
                  onClick={() => {
                    setIsFlipped(false);
                    setFlashcardIndex((i) => Math.max(0, i - 1));
                  }}
                  disabled={flashcardIndex === 0}
                  className="m3-press px-5 py-2.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>

                <button
                  onClick={() => setIsFlipped((f) => !f)}
                  className="m3-press px-5 py-2.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--amber)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Flip</span>
                </button>

                <button
                  onClick={() => {
                    setIsFlipped(false);
                    setFlashcardIndex((i) => Math.min(filteredWords.length - 1, i + 1));
                  }}
                  disabled={flashcardIndex >= filteredWords.length - 1}
                  className="m3-press px-6 py-2.5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shadow-sm"
                >
                  <span>Next Card</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Full-Page Word List Grid */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 m3-animate-in">
            {filteredWords.map((item, idx) => (
              <div
                key={item.id}
                className="m3-press p-4 rounded-[22px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 hover:bg-[var(--surface2)] flex items-start justify-between gap-3 text-xs group shadow-2xs"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      onClick={() => {
                        setFlashcardIndex(idx);
                        setIsFlipped(false);
                        setActiveTab('flashcards');
                      }}
                      title="Study in Flashcards"
                      className="font-serif-title font-bold text-base text-[var(--amber)] hover:underline tracking-wide cursor-pointer text-left"
                    >
                      {item.word}
                    </button>
                    {item.phonetic && (
                      <span className="text-[11px] text-[var(--text3)] font-mono">{item.phonetic}</span>
                    )}
                    {item.partOfSpeech && (
                      <span className="text-[9px] uppercase font-mono px-2 py-0.5 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-[var(--text3)]">
                        {item.partOfSpeech}
                      </span>
                    )}
                    <button
                      onClick={() => handlePronounce(item.word)}
                      title="Listen to pronunciation"
                      className="m3-press p-1.5 rounded-full text-[var(--text3)] hover:text-[var(--amber)] hover:bg-[var(--surface3)] cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className="text-[var(--text)] font-medium leading-relaxed text-xs sm:text-sm">
                    {item.definition}
                  </p>

                  {item.contextSentence && (
                    <p className="text-[11px] text-[var(--text2)] italic bg-[var(--surface2)] p-2 rounded-[12px] border-l-2 border-[var(--amber)]">
                      "{item.contextSentence}"
                    </p>
                  )}

                  {item.bookTitle && (
                    <div className="text-[10px] text-[var(--text3)] flex items-center gap-1 pt-0.5">
                      <BookOpen className="w-3 h-3 opacity-60 text-[var(--amber)]" />
                      <span className="truncate">From {item.bookTitle}</span>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => handleDeleteWord(item.id)}
                  title="Delete word"
                  className="m3-press p-2 rounded-full text-[var(--text3)] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer flex-shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
