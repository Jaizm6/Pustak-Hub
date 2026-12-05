import React, { useState, useEffect, useRef } from 'react';
import { X, Play, Pause, RotateCcw, FastForward, Rewind, Zap, Settings2 } from 'lucide-react';

interface SpeedReaderModalProps {
  isOpen: boolean;
  onClose: () => void;
  text: string;
  bookTitle: string;
}

export const SpeedReaderModal: React.FC<SpeedReaderModalProps> = ({
  isOpen,
  onClose,
  text,
  bookTitle,
}) => {
  const [wpm, setWpm] = useState<number>(300);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Extract clean words from text
  const words = React.useMemo(() => {
    if (!text) return ['No', 'text', 'available', 'to', 'speed', 'read'];
    return text
      .replace(/\r?\n/g, ' ')
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length > 0);
  }, [text]);

  const totalWords = words.length;

  // Cleanup timer on unmount or pause
  useEffect(() => {
    if (isPlaying && currentIndex < totalWords) {
      const intervalMs = Math.round((60 / wpm) * 1000);
      timerRef.current = setTimeout(() => {
        setCurrentIndex((prev) => {
          if (prev + 1 >= totalWords) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, intervalMs);
    } else {
      if (timerRef.current) clearTimeout(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [isPlaying, currentIndex, wpm, totalWords]);

  // Keyboard shortcut listener (Space to play/pause, Arrow keys to navigate)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 15));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(totalWords - 1, i + 15));
      } else if (e.code === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, totalWords, onClose]);

  if (!isOpen) return null;

  const currentWord = words[currentIndex] || '';
  // Calculate Optimal Recognition Point (ORP) - about 35% of the word length
  const orpIndex = currentWord.length <= 1 ? 0 : Math.floor((currentWord.length - 1) * 0.35);
  const prefix = currentWord.slice(0, orpIndex);
  const targetChar = currentWord[orpIndex] || '';
  const suffix = currentWord.slice(orpIndex + 1);

  const percent = totalWords > 0 ? Math.round(((currentIndex + 1) / totalWords) * 100) : 0;
  const remainingWords = Math.max(0, totalWords - currentIndex);
  const minutesLeft = Math.ceil(remainingWords / wpm);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md select-none">
      <div className="bg-[#0A0E17] border border-[#232F45] rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1E293B] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-serif-title font-bold text-sm text-slate-100 leading-tight">
                RSVP Speed Reader
              </h3>
              <p className="text-[10px] text-slate-400 truncate max-w-xs">{bookTitle}</p>
            </div>
          </div>
          <button
            onClick={() => {
              setIsPlaying(false);
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* RSVP Display Focus Box */}
        <div className="py-20 px-6 flex flex-col items-center justify-center bg-radial from-[#151D2C] to-[#0A0E17] relative">
          {/* Alignment guide notches */}
          <div className="absolute top-10 w-0.5 h-3 bg-amber-500/40" />
          <div className="absolute bottom-10 w-0.5 h-3 bg-amber-500/40" />

          {/* Word display with Centered ORP */}
          <div className="text-4xl sm:text-5xl font-mono tracking-wide flex items-center justify-center h-20 min-w-full font-bold select-none">
            <span className="text-right flex-1 text-slate-300">{prefix}</span>
            <span className="text-amber-400 font-black px-0.5 transform scale-110 underline decoration-amber-500/60 decoration-2 underline-offset-8">
              {targetChar}
            </span>
            <span className="text-left flex-1 text-slate-300">{suffix}</span>
          </div>

          <div className="text-[11px] text-slate-400 mt-6 font-mono">
            {currentIndex + 1} / {totalWords} words • ~{minutesLeft}m remaining
          </div>
        </div>

        {/* Progress Bar */}
        <div className="px-6 py-2 bg-[#0E1524] border-t border-b border-[#1E293B] space-y-1">
          <input
            type="range"
            min={0}
            max={Math.max(0, totalWords - 1)}
            value={currentIndex}
            onChange={(e) => setCurrentIndex(parseInt(e.target.value) || 0)}
            className="w-full accent-amber-500 h-1.5 cursor-pointer bg-slate-800 rounded-lg"
          />
          <div className="flex justify-between text-[10px] text-slate-400 font-mono">
            <span>{percent}% Completed</span>
            <span>Space: Play/Pause • Arrows: Skip</span>
          </div>
        </div>

        {/* Controls Footer */}
        <div className="px-6 py-4 bg-[#0A0E17] flex flex-wrap items-center justify-between gap-4">
          {/* Speed Preset Buttons */}
          <div className="flex items-center gap-1.5 bg-[#141C2B] p-1 rounded-xl border border-[#232F45]">
            {[200, 300, 450, 600].map((speed) => (
              <button
                key={speed}
                onClick={() => setWpm(speed)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                  wpm === speed
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {speed}
              </button>
            ))}
            <span className="text-[10px] text-slate-400 px-1 font-mono">WPM</span>
          </div>

          {/* Playback Transport Buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 15))}
              title="Rewind 15 words"
              className="p-2 rounded-xl bg-slate-800/80 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <Rewind className="w-4 h-4" />
            </button>

            <button
              onClick={() => setIsPlaying((p) => !p)}
              className="px-5 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 transition-all flex items-center gap-2 shadow-md hover:scale-105 active:scale-95 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              <span className="text-xs uppercase tracking-wider">{isPlaying ? 'Pause' : 'Start'}</span>
            </button>

            <button
              onClick={() => setCurrentIndex((i) => Math.min(totalWords - 1, i + 15))}
              title="Skip 15 words"
              className="p-2 rounded-xl bg-slate-800/80 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <FastForward className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                setIsPlaying(false);
                setCurrentIndex(0);
              }}
              title="Reset to beginning"
              className="p-2 rounded-xl bg-slate-800/80 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
