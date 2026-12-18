import React, { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react';
import { toProgressScale } from '../utils/uiAudit';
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
import { VirtualizedCollection, getTwoColCardLayout } from './VirtualizedCollection';

const VocabWordCard: React.FC<{
  item: VocabWord;
  index: number;
  onStudyCard: (index: number) => void;
  onPronounce: (word: string) => void;
  onDelete: (id: string) => void;
}> = memo(({ item, index, onStudyCard, onPronounce, onDelete }) => (
  <div className="m3-list-item-enter p-3.5 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 flex items-start justify-between gap-3 text-xs transition-colors h-full">
    <div className="space-y-1.5 min-w-0 flex-1">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => onStudyCard(index)}
          title="Study in Flashcards"
          className="font-serif-title font-semibold text-base text-[var(--amber)] hover:underline cursor-pointer text-left"
        >
          {item.word}
        </button>
        {item.phonetic && (
          <span className="text-[11px] text-[var(--text3)] font-mono">{item.phonetic}</span>
        )}
        {item.partOfSpeech && (
          <span className="text-[11px] text-[var(--text3)] font-mono">
            · {item.partOfSpeech}
          </span>
        )}
        <button
          type="button"
          onClick={() => onPronounce(item.word)}
          title="Pronounce"
          className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] cursor-pointer"
        >
          <Volume2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <p className="text-[var(--text)] font-medium leading-relaxed text-xs sm:text-sm">
        {item.definition}
      </p>

      {item.contextSentence && (
        <p className="text-[11px] text-[var(--text2)] italic bg-[var(--surface2)]/75 p-2 rounded-xl">
          “{item.contextSentence}”
        </p>
      )}

      {item.bookTitle && (
        <div className="text-[10px] text-[var(--text3)] flex items-center gap-1 pt-0.5">
          <BookOpen className="w-3 h-3 text-[var(--amber)]" />
          <span className="truncate">{item.bookTitle}</span>
        </div>
      )}
    </div>

    <button
      type="button"
      onClick={() => onDelete(item.id)}
      title="Delete word"
      className="m3-press w-8 h-8 rounded-full text-[var(--text3)] hover:text-red-500 hover:bg-red-500/10 flex items-center justify-center cursor-pointer shrink-0"
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  </div>
));

VocabWordCard.displayName = 'VocabWordCard';

interface VocabPageProps {
  onBack: () => void;
  vocabWords: VocabWord[];
  onUpdateVocab: (words: VocabWord[]) => void;
  showToast: (msg: string) => void;
  initialTab?: 'flashcards' | 'list';
  isActive?: boolean;
}

export const VocabPage: React.FC<VocabPageProps> = ({
  onBack,
  vocabWords,
  onUpdateVocab,
  showToast,
  initialTab = 'flashcards',
  isActive = true,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'flashcards' | 'list'>(initialTab);
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const [isAddingWord, setIsAddingWord] = useState(false);
  const [newWord, setNewWord] = useState('');
  const [newDef, setNewDef] = useState('');
  const [newContext, setNewContext] = useState('');

  const filteredWords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const base = vocabWords.filter(
      (w) =>
        !w.deletedAt &&
        (!q ||
          w.word.toLowerCase().includes(q) ||
          w.definition.toLowerCase().includes(q) ||
          (w.bookTitle && w.bookTitle.toLowerCase().includes(q)))
    );
    if (shuffleSeed === 0) return base;
    const copy = [...base];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = (i * 7 + shuffleSeed * 13) % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }, [vocabWords, searchQuery, shuffleSeed]);

  useEffect(() => {
    if (flashcardIndex >= filteredWords.length && filteredWords.length > 0) {
      setFlashcardIndex(filteredWords.length - 1);
    } else if (filteredWords.length === 0) {
      setFlashcardIndex(0);
    }
  }, [filteredWords.length, flashcardIndex]);

  useEffect(() => {
    if (!isActive) return;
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
  }, [isActive, activeTab, filteredWords.length, onBack]);

  const handlePronounce = useCallback((word: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.rate = 0.85;
      window.speechSynthesis.speak(utterance);
    } else {
      showToast('Speech synthesis not available in this browser');
    }
  }, [showToast]);

  // Tombstone-safe word deletion
  const handleDeleteWord = useCallback((id: string) => {
    const nowMs = Date.now();
    const updated = vocabWords.map((w) =>
      w.id === id ? { ...w, deletedAt: nowMs, updatedAt: nowMs } : w
    );
    onUpdateVocab(updated);
    showToast('Word removed from vocabulary vault');
  }, [vocabWords, onUpdateVocab, showToast]);

  const handleStudyCard = useCallback((idx: number) => {
    setFlashcardIndex(idx);
    setIsFlipped(false);
    setActiveTab('flashcards');
  }, []);

  const handleSaveNewWord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim() || !newDef.trim()) return;

    const nowMs = Date.now();
    const item: VocabWord = {
      id: uid(),
      word: newWord.trim(),
      definition: newDef.trim(),
      contextSentence: newContext.trim() || undefined,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    };

    onUpdateVocab([item, ...vocabWords]);
    setNewWord('');
    setNewDef('');
    setNewContext('');
    setIsAddingWord(false);
    setFlashcardIndex(0);
    setIsFlipped(false);
    showToast(`Added "${item.word}" to Vocabulary Vault`);
  };

  const activeWords = useMemo(() => vocabWords.filter((w) => !w.deletedAt), [vocabWords]);

  const handleExportMarkdown = () => {
    if (activeWords.length === 0) {
      showToast('No vocabulary words to export');
      return;
    }
    const md =
      `# Vocabulary Bank (${activeWords.length} Words)\n\n` +
      activeWords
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
    showToast('Vocabulary exported as Markdown ✓');
  };

  const currentFlashcard = filteredWords[flashcardIndex];
  const deckPercent =
    filteredWords.length > 0 ? Math.round(((flashcardIndex + 1) / filteredWords.length) * 100) : 0;

  return (
    <div
      ref={scrollContainerRef}
      className="absolute inset-0 z-[25] bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in"
    >
      {/* Compact M3 Top App Bar */}
      <header className="sticky top-0 z-40 h-14 bg-[var(--surface)] border-b border-[var(--border)] px-3 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Library"
            className="w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[var(--amber)]" />
          </button>

          <div className="min-w-0">
            <h1 className="font-serif-title font-semibold text-base sm:text-lg text-[var(--text)] truncate leading-tight">
              Vocabulary &amp; Flashcards
            </h1>
            <p className="text-[11px] text-[var(--text3)] tabular-nums truncate">
              {activeWords.length} {activeWords.length === 1 ? 'word' : 'words'} saved
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportMarkdown}
            title="Export Vocabulary as Markdown"
            className="w-9 sm:w-auto sm:px-3 h-8 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[var(--amber)]" />
            <span className="hidden sm:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAddingWord((v) => !v)}
            className="px-3.5 h-8 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
          >
            {isAddingWord ? <X className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
            <span>{isAddingWord ? 'Close' : 'Add Word'}</span>
          </button>
        </div>
      </header>

      <div className="flex-1 max-w-4xl w-full mx-auto px-3 sm:px-6 py-3.5 sm:py-5 space-y-3.5 pb-28 md:pb-12">
        {/* Segmented Filter & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="inline-flex items-center gap-0.5 bg-[var(--surface)] border border-[var(--border)] p-1 rounded-full self-start">
            <button
              type="button"
              onClick={() => {
                setActiveTab('flashcards');
                setIsFlipped(false);
              }}
              className={`px-3.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'flashcards'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                  : 'text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Flashcards ({filteredWords.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className={`px-3.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'list'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                  : 'text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Word List ({filteredWords.length})</span>
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setFlashcardIndex(0);
                setIsFlipped(false);
              }}
              placeholder="Filter words..."
              className="w-full h-9 pl-8 pr-8 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text3)] focus:outline-none focus:border-[var(--amber)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Inline Add Word Card */}
        {isAddingWord && (
          <form
            onSubmit={handleSaveNewWord}
            className="m3-animate-in p-4 bg-[var(--surface)] border border-[var(--amber)]/40 rounded-[20px] space-y-2.5 text-xs shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="font-serif-title font-semibold text-sm text-[var(--amber)]">Add Vocabulary Card</span>
              <button
                type="button"
                onClick={() => setIsAddingWord(false)}
                className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                autoFocus
                placeholder="Word (e.g. Ephemeral)"
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                required
              />
              <input
                type="text"
                placeholder="Definition"
                value={newDef}
                onChange={(e) => setNewDef(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                required
              />
            </div>
            <input
              type="text"
              placeholder="Context sentence or quote (optional)"
              value={newContext}
              onChange={(e) => setNewContext(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsAddingWord(false)}
                className="px-3.5 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold cursor-pointer"
              >
                Save Card
              </button>
            </div>
          </form>
        )}

        {filteredWords.length === 0 ? (
          <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-[var(--amber)]" />
            </div>
            <h2 className="font-serif-title font-semibold text-base text-[var(--text)]">
              {searchQuery ? 'No matching vocabulary cards' : 'Your Flashcard Deck is Empty'}
            </h2>
            <p className="text-xs text-[var(--text3)] max-w-sm">
              {searchQuery
                ? `No saved words match "${searchQuery}".`
                : 'Look up words inside the E-Reader or add your own cards to practice here.'}
            </p>
            {!searchQuery && (
              <button
                type="button"
                onClick={() => setIsAddingWord(true)}
                className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Create First Flashcard</span>
              </button>
            )}
          </div>
        ) : activeTab === 'flashcards' ? (
          <div className="space-y-4 m3-animate-in">
            {/* Deck Progress & Shuffle */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[20px] px-4 py-3 flex items-center justify-between gap-4">
              <div className="flex-1 space-y-1.5 min-w-0">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-[var(--text2)]">
                    Card <strong className="text-[var(--amber)] font-mono">{flashcardIndex + 1}</strong> /{' '}
                    <span className="font-mono">{filteredWords.length}</span>
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text3)]">{deckPercent}%</span>
                </div>
                <div className="w-full h-1.5 bg-[var(--surface3)] rounded-full overflow-hidden">
                  <div
                    className="h-full w-full origin-left bg-[var(--amber)] rounded-full transition-transform duration-300"
                    style={{ transform: `scaleX(${toProgressScale(deckPercent)})` }}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShuffleSeed((s) => (s === 0 ? Math.floor(Math.random() * 100) + 1 : 0));
                  setFlashcardIndex(0);
                  setIsFlipped(false);
                  showToast(shuffleSeed === 0 ? 'Deck shuffled' : 'Original order restored');
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border cursor-pointer shrink-0 ${
                  shuffleSeed > 0
                    ? 'bg-[var(--amber)]/15 border-[var(--amber)]/40 text-[var(--amber)]'
                    : 'bg-[var(--surface2)] border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)]'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>{shuffleSeed > 0 ? 'Shuffled' : 'Shuffle'}</span>
              </button>
            </div>

            {/* Study Flashcard */}
            <div className="flex flex-col items-center">
              <div
                onClick={() => setIsFlipped(!isFlipped)}
                className="w-full min-h-[280px] sm:min-h-[320px] rounded-[24px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/60 p-6 sm:p-10 shadow-sm flex flex-col items-center justify-center text-center cursor-pointer relative transition-colors"
              >
                <div className="absolute top-4 left-5 right-5 flex items-center justify-between text-[11px] text-[var(--text3)]">
                  <span className="font-mono font-semibold text-[var(--amber)]">
                    {isFlipped ? 'Definition' : 'Term'}
                  </span>
                  <span className="flex items-center gap-1">
                    <RotateCw className="w-3 h-3" /> Tap to flip
                  </span>
                </div>

                {!isFlipped ? (
                  <div className="space-y-3.5 max-w-lg py-6">
                    {currentFlashcard?.partOfSpeech && (
                      <div className="text-[11px] font-mono text-[var(--text3)]">
                        {currentFlashcard.partOfSpeech}
                      </div>
                    )}
                    <h2 className="font-serif-title font-bold text-3xl sm:text-5xl text-[var(--text)] tracking-tight">
                      {currentFlashcard?.word}
                    </h2>
                    {currentFlashcard?.phonetic && (
                      <p className="font-mono text-sm text-[var(--text3)]">{currentFlashcard.phonetic}</p>
                    )}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (currentFlashcard) handlePronounce(currentFlashcard.word);
                        }}
                        className="px-4 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--amber)] text-[var(--text2)] hover:text-[var(--amber-contrast)] border border-[var(--border)] inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Pronounce</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3.5 max-w-xl py-6 m3-animate-in">
                    <div className="text-sm font-serif-title font-semibold text-[var(--amber)]">
                      {currentFlashcard?.word}
                    </div>
                    <p className="text-base sm:text-xl text-[var(--text)] font-medium leading-relaxed">
                      {currentFlashcard?.definition}
                    </p>
                    {currentFlashcard?.contextSentence && (
                      <p className="text-xs sm:text-sm text-[var(--text2)] italic bg-[var(--surface2)] p-3 rounded-xl border border-[var(--border)] max-w-lg mx-auto">
                        “{currentFlashcard.contextSentence}”
                      </p>
                    )}
                    {currentFlashcard?.bookTitle && (
                      <div className="text-[11px] text-[var(--text3)] inline-flex items-center gap-1.5">
                        <BookOpen className="w-3 h-3 text-[var(--amber)]" />
                        <span>{currentFlashcard.bookTitle}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-center gap-2.5 mt-4 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setIsFlipped(false);
                    setFlashcardIndex((i) => Math.max(0, i - 1));
                  }}
                  disabled={flashcardIndex === 0}
                  className="px-4 py-2 rounded-full bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsFlipped((f) => !f)}
                  className="px-4 py-2 rounded-full bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] text-[var(--amber)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Flip</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsFlipped(false);
                    setFlashcardIndex((i) => Math.min(filteredWords.length - 1, i + 1));
                  }}
                  disabled={flashcardIndex >= filteredWords.length - 1}
                  className="px-5 py-2 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <VirtualizedCollection
            items={filteredWords}
            scrollElementRef={scrollContainerRef}
            mode="grid"
            estimateRowHeight={144}
            getLayout={getTwoColCardLayout}
            unvirtualizedClassName="grid grid-cols-1 md:grid-cols-2 gap-3 m3-animate-in"
            getItemKey={(item) => item.id}
            renderItem={(item, idx) => (
              <VocabWordCard
                item={item}
                index={idx}
                onStudyCard={handleStudyCard}
                onPronounce={handlePronounce}
                onDelete={handleDeleteWord}
              />
            )}
          />
        )}
      </div>
    </div>
  );
};
