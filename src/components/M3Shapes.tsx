import React from 'react';

export type M3ShapeKind =
  | 'squircle'
  | 'clover4'
  | 'cookie6'
  | 'cookie8'
  | 'sunny'
  | 'arch'
  | 'gem'
  | 'puffy';

const SHAPE_PATHS: Record<M3ShapeKind, string> = {
  // Smooth superellipse squircle (0..100 viewBox)
  squircle:
    'M50,2 C82,2 98,18 98,50 C98,82 82,98 50,98 C18,98 2,82 2,50 C2,18 18,2 50,2 Z',
  // 4-Leaf Clover
  clover4:
    'M50,14 C62,2 82,4 86,22 C96,26 98,42 86,50 C98,58 96,74 86,78 C82,96 62,98 50,86 C38,98 18,96 14,78 C4,74 2,58 14,50 C2,42 4,26 14,22 C18,4 38,2 50,14 Z',
  // 6-Sided Scalloped Cookie
  cookie6:
    'M50,3 C59,3 64,10 72,13 C80,16 88,16 92,24 C96,32 91,41 91,50 C91,59 96,68 92,76 C88,84 80,84 72,87 C64,90 59,97 50,97 C41,97 36,90 28,87 C20,84 12,84 8,76 C4,68 9,59 9,50 C9,41 4,32 8,24 C12,16 20,16 28,13 C36,10 41,3 50,3 Z',
  // 8-Sided Scalloped Cookie
  cookie8:
    'M50,2 C57,2 62,8 69,10 C76,12 83,9 88,14 C93,19 90,26 92,33 C94,40 99,44 99,50 C99,56 94,60 92,67 C90,74 93,81 88,86 C83,91 76,88 69,90 C62,92 57,98 50,98 C43,98 38,92 31,90 C24,88 17,91 12,86 C7,81 10,74 8,67 C6,60 1,56 1,50 C1,44 6,40 8,33 C10,26 7,19 12,14 C17,9 24,12 31,10 C38,8 43,2 50,2 Z',
  // Sunny 10-point soft burst
  sunny:
    'M50,2 L58,12 L70,6 L73,19 L86,18 L83,31 L96,36 L88,47 L98,56 L87,63 L93,75 L80,78 L80,91 L67,87 L62,99 L50,91 L38,99 L33,87 L20,91 L20,78 L7,75 L13,63 L2,56 L12,47 L4,36 L17,31 L14,18 L27,19 L30,6 L42,12 Z',
  // Arch (dome top, soft flat base)
  arch:
    'M50,3 C78,3 95,22 95,52 L95,84 C95,92 88,97 80,97 L20,97 C12,97 5,92 5,84 L5,52 C5,22 22,3 50,3 Z',
  // Gem (chamfered diamond)
  gem:
    'M50,4 C56,4 61,6 66,11 L89,34 C94,39 96,44 96,50 C96,56 94,61 89,66 L66,89 C61,94 56,96 50,96 C44,96 39,94 34,89 L11,66 C6,61 4,56 4,50 C4,44 6,39 11,34 L34,11 C39,6 44,4 50,4 Z',
  // Puffy organic pill/cloud
  puffy:
    'M30,14 C40,6 60,6 70,14 C86,14 96,28 94,46 C98,60 90,78 74,84 C62,94 38,94 26,84 C10,78 2,60 6,46 C4,28 14,14 30,14 Z',
};

interface M3ShapeBadgeProps {
  shape?: M3ShapeKind;
  className?: string;
  fillClassName?: string;
  strokeClassName?: string;
  children?: React.ReactNode;
}

/**
 * Material 3 Expressive Shape Badge Container.
 * Renders an SVG geometric/organic shape backdrop with optional centered icon/content.
 */
export const M3ShapeBadge: React.FC<M3ShapeBadgeProps> = ({
  shape = 'clover4',
  className = 'w-9 h-9',
  fillClassName = 'fill-[var(--amber)]/18',
  strokeClassName = 'stroke-[var(--amber)]/40',
  children,
}) => {
  const path = SHAPE_PATHS[shape];
  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}>
      <svg
        viewBox="0 0 100 100"
        className={`absolute inset-0 w-full h-full transition-transform duration-300 ease-[cubic-bezier(0.38,1.21,0.22,1)] ${fillClassName} ${strokeClassName}`}
        strokeWidth="3"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
      <div className="relative z-10 flex items-center justify-center">{children}</div>
    </div>
  );
};

/**
 * Material 3 Expressive Shape-Morphing Loading Indicator.
 * Designed for short background operations with GPU-composited rotation & pulsing.
 */
export const M3ExpressiveLoader: React.FC<{ size?: 'sm' | 'md' | 'lg'; className?: string }> = ({
  size = 'md',
  className = '',
}) => {
  const dim = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-8 h-8' : 'w-5 h-5';
  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${dim} ${className}`}>
      <svg
        viewBox="0 0 100 100"
        className="w-full h-full fill-current animate-[spin_2.4s_linear_infinite]"
        aria-hidden="true"
      >
        <path d={SHAPE_PATHS.cookie8} />
      </svg>
    </span>
  );
};
