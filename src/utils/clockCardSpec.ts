/**
 * Single source of truth for HOTFIX N+10 Clock Card geometry, colour tokens,
 * superellipse squircle math (equal arc-length ticks & numerals), hand angles,
 * date formatting, and Sunday-first week strip calculation.
 *
 * All coordinates are in card-local px inside viewBox="0 0 400 170".
 */

/** Single constant for week start day: 0 = Sunday. */
export const WEEK_START = 0;

const BASE_WEEK_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;

export const CLOCK_COLORS = {
  RED: '#B5122B',
  RED_TINT: '#FDE7EA',
  NAVY: '#0F172A',
  GREEN: '#0F7A3A',
  SLATE: '#64748B',
  DIVIDER: '#DCDFE8',
  FACE: '#F7F8FC',
  GREEN_TINT: '#E6F6EA',
  GREEN_BORDER: '#9FD3AE',
  CHIP: '#F1F3F9',
  BORDER: '#C9CFDD',
  WHITE: '#FFFFFF',
} as const;

export const CLOCK_CARD = {
  WIDTH: 400,
  HEIGHT: 170,
  RADIUS: 22,
  BORDER_WIDTH: 1,
  ASPECT_RATIO: '400 / 170',
} as const;

export const CLOCK_DIAL = {
  CX: 85,
  CY: 85,
  SIZE: 145,
  HALF: 72.5,
  EXPONENT: 4,
  RIM_WIDTH: 5,
  PATH_POINTS: 160,
  TICK_RADIUS: 66,
  TICK_COUNT: 60,
  MINUTE_TICK_LEN: 4.5,
  MINUTE_TICK_WIDTH: 1.1,
  HOUR_TICK_LEN: 8,
  HOUR_TICK_WIDTH: 2.6,
  TWELVE_TICK_LEN: 8,
  TWELVE_TICK_WIDTH: 3.4,
  NUMERAL_RADIUS: 50,
  NUMERAL_FONT_SIZE: 14,
  NUMERAL_FONT_WEIGHT: 800,
  ARC_SAMPLES: 7200,
} as const;

export const CLOCK_HANDS = {
  HOUR_POINTS: '-4.5,13 -9,0 0,-36 9,0 4.5,13',
  HOUR_TIP_RADIUS: 36,
  MINUTE_POINTS: '-2.4,15 -4.2,0 0,-48 4.2,0 2.4,15',
  MINUTE_TIP_RADIUS: 48,
  SECOND_Y1: 16,
  SECOND_Y2: -56,
  SECOND_TIP_RADIUS: 56,
  SECOND_WIDTH: 2,
  HAND_STROKE_WIDTH: 1,
  CAP_OUTER_R: 6,
  CAP_INNER_R: 2.4,
} as const;

export const CLOCK_DIVIDER = {
  X: 171,
  Y1: 23,
  Y2: 147,
  WIDTH: 1,
} as const;

export const CLOCK_DIGITAL = {
  FONT_FAMILY: "'Roboto Condensed', 'Arial Narrow', Arial, sans-serif",
  FONT_WEIGHT: 700,
  CONTENT_X: 182,
  CONTENT_END_X: 383,
  CONTENT_WIDTH: 201,
  BLOCK_TOP: 20,
  BLOCK_BOTTOM: 150,
  HOURS_X: 182,
  HOURS_WIDTH: 68,
  MINUTES_X: 270,
  MINUTES_WIDTH: 68,
  MAIN_FONT_SIZE: 84,
  MAIN_BASELINE_Y: 80,
  MAIN_CAP_HEIGHT: 60,
  COLON_X: 260,
  COLON_Y1: 40,
  COLON_Y2: 60,
  COLON_R: 3.8,
  SECONDS_X: 344,
  SECONDS_WIDTH: 39,
  SECONDS_FONT_SIZE: 47,
  SECONDS_BASELINE_Y: 80,
  PILL_X: 344,
  PILL_Y: 20,
  PILL_WIDTH: 39,
  PILL_HEIGHT: 19,
  PILL_RADIUS: 9.5,
  PILL_BORDER_WIDTH: 1.2,
  PILL_FONT_SIZE: 11,
  DATE_LINE_Y: 92,
  DATE_BASELINE_Y: 110,
  DATE_FONT_SIZE: 14,
} as const;

export const CLOCK_WEEK = {
  COLUMN_XS: [191, 221.5, 252, 282.5, 313, 343.5, 374] as const,
  LETTERS: Array.from({ length: 7 }, (_, i) => BASE_WEEK_LETTERS[(WEEK_START + i) % 7]),
  LETTER_Y: 123,
  LETTER_FONT_SIZE: 9,
  CHIP_Y: 140,
  CHIP_R: 10,
  CHIP_FONT_SIZE: 10.5,
} as const;

export interface Point2D {
  x: number;
  y: number;
}

export interface SquircleTick {
  index: number;
  kind: 'twelve' | 'hour' | 'minute';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  length: number;
  strokeWidth: number;
  color: string;
  arcFraction: number;
  /** Distance from dial center to the inner tick endpoint (x2, y2). */
  innerRadius: number;
}

export interface SquircleNumeral {
  label: string;
  value: number;
  x: number;
  y: number;
  color: string;
  arcFraction: number;
}

export interface HandAngles {
  hour: number;
  minute: number;
  second: number;
}

export interface WeekDayChip {
  index: number;
  letter: string;
  dayNumber: number;
  colX: number;
  isToday: boolean;
  isSunday: boolean;
  letterColor: string;
  chipFill: string;
  chipTextColor: string;
}

export interface ClockCardDisplayData {
  hoursText: string;
  minutesText: string;
  secondsText: string;
  ampm: 'AM' | 'PM';
  weekdayText: string;
  dayMonthText: string;
  yearText: string;
  fullDateText: string;
  angles: HandAngles;
  weekDays: WeekDayChip[];
}

/**
 * Evaluates a point on the superellipse |x|^4 + |y|^4 = radius^4 centered at (0, 0),
 * parameterized clockwise starting at 12 o'clock (theta = 0 -> (0, -radius)).
 */
export function sampleSuperellipse(radius: number, theta: number): Point2D {
  const s = Math.sin(theta);
  const c = -Math.cos(theta);
  return {
    x: radius * Math.sign(s) * Math.sqrt(Math.abs(s)),
    y: radius * Math.sign(c) * Math.sqrt(Math.abs(c)),
  };
}

/**
 * Computes the inward unit normal of |x|^4 + |y|^4 = R^4 at local point (x, y).
 * Outward gradient is (4*x^3, 4*y^3), so inward direction is (-x^3, -y^3).
 */
export function superellipseInwardNormal(localX: number, localY: number): Point2D {
  const nx = -(localX * localX * localX);
  const ny = -(localY * localY * localY);
  const len = Math.hypot(nx, ny) || 1;
  return { x: nx / len, y: ny / len };
}

/**
 * Builds an arc-length lookup table for one full clockwise loop of |x|^4 + |y|^4 = radius^4.
 */
export function buildSuperellipseArcTable(
  radius: number,
  samples: number = CLOCK_DIAL.ARC_SAMPLES
): {
  points: Point2D[];
  cumLen: number[];
  totalLength: number;
} {
  const points: Point2D[] = new Array(samples + 1);
  const cumLen: number[] = new Array(samples + 1);
  cumLen[0] = 0;

  for (let i = 0; i <= samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const pt = sampleSuperellipse(radius, theta);
    points[i] = pt;
    if (i > 0) {
      const prev = points[i - 1];
      cumLen[i] = cumLen[i - 1] + Math.hypot(pt.x - prev.x, pt.y - prev.y);
    }
  }

  return { points, cumLen, totalLength: cumLen[samples] };
}

/**
 * Interpolates a local (x, y) point at normalized arc-length fraction f in [0, 1).
 */
export function pointAtArcFraction(
  table: ReturnType<typeof buildSuperellipseArcTable>,
  fraction: number
): Point2D {
  const wrapped = ((fraction % 1) + 1) % 1;
  const target = wrapped * table.totalLength;
  const { cumLen, points } = table;

  let lo = 0;
  let hi = cumLen.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumLen[mid] < target) lo = mid + 1;
    else hi = mid;
  }

  const idx = Math.max(1, lo);
  const len0 = cumLen[idx - 1];
  const len1 = cumLen[idx];
  const t = len1 > len0 ? (target - len0) / (len1 - len0) : 0;
  const p0 = points[idx - 1];
  const p1 = points[idx];
  return {
    x: p0.x + (p1.x - p0.x) * t,
    y: p0.y + (p1.y - p0.y) * t,
  };
}

/**
 * Generates the closed SVG path string for the 145x145 squircle centered at (cx, cy).
 */
export function buildSquirclePath(
  cx: number = CLOCK_DIAL.CX,
  cy: number = CLOCK_DIAL.CY,
  radius: number = CLOCK_DIAL.HALF,
  pointCount: number = CLOCK_DIAL.PATH_POINTS
): string {
  const parts: string[] = [];
  for (let i = 0; i < pointCount; i++) {
    const theta = (i / pointCount) * Math.PI * 2;
    const pt = sampleSuperellipse(radius, theta);
    const x = (cx + pt.x).toFixed(3);
    const y = (cy + pt.y).toFixed(3);
    parts.push(i === 0 ? `M ${x} ${y}` : `L ${x} ${y}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Precomputed squircle path, 60 equal arc-length ticks, and 12 equal arc-length numerals.
 */
export const SQUIRCLE_PATH = buildSquirclePath();
export const TICK_ARC_TABLE = buildSuperellipseArcTable(CLOCK_DIAL.TICK_RADIUS);
export const NUMERAL_ARC_TABLE = buildSuperellipseArcTable(CLOCK_DIAL.NUMERAL_RADIUS);

export function buildEqualArcTicks(): SquircleTick[] {
  const ticks: SquircleTick[] = [];
  for (let k = 0; k < CLOCK_DIAL.TICK_COUNT; k++) {
    const fraction = k / CLOCK_DIAL.TICK_COUNT;
    const localPt = pointAtArcFraction(TICK_ARC_TABLE, fraction);
    const normal = superellipseInwardNormal(localPt.x, localPt.y);

    const isTwelve = k === 0;
    const isHour = k % 5 === 0;
    const length = isTwelve
      ? CLOCK_DIAL.TWELVE_TICK_LEN
      : isHour
        ? CLOCK_DIAL.HOUR_TICK_LEN
        : CLOCK_DIAL.MINUTE_TICK_LEN;
    const strokeWidth = isTwelve
      ? CLOCK_DIAL.TWELVE_TICK_WIDTH
      : isHour
        ? CLOCK_DIAL.HOUR_TICK_WIDTH
        : CLOCK_DIAL.MINUTE_TICK_WIDTH;
    const color = isTwelve
      ? CLOCK_COLORS.RED
      : isHour
        ? CLOCK_COLORS.NAVY
        : CLOCK_COLORS.SLATE;

    const x1 = CLOCK_DIAL.CX + localPt.x;
    const y1 = CLOCK_DIAL.CY + localPt.y;
    const x2 = x1 + normal.x * length;
    const y2 = y1 + normal.y * length;

    ticks.push({
      index: k,
      kind: isTwelve ? 'twelve' : isHour ? 'hour' : 'minute',
      x1,
      y1,
      x2,
      y2,
      length,
      strokeWidth,
      color,
      arcFraction: fraction,
      innerRadius: Math.hypot(x2 - CLOCK_DIAL.CX, y2 - CLOCK_DIAL.CY),
    });
  }
  return ticks;
}

export function buildEqualArcNumerals(): SquircleNumeral[] {
  const labels = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  return labels.map((value, k) => {
    const fraction = k / 12;
    const localPt = pointAtArcFraction(NUMERAL_ARC_TABLE, fraction);
    return {
      label: String(value),
      value,
      x: CLOCK_DIAL.CX + localPt.x,
      y: CLOCK_DIAL.CY + localPt.y,
      color: value === 12 ? CLOCK_COLORS.RED : CLOCK_COLORS.NAVY,
      arcFraction: fraction,
    };
  });
}

export const CLOCK_TICKS: readonly SquircleTick[] = buildEqualArcTicks();
export const CLOCK_NUMERALS: readonly SquircleNumeral[] = buildEqualArcNumerals();

export function computeHandAngles(date: Date): HandAngles {
  const h = date.getHours();
  const m = date.getMinutes();
  const s = date.getSeconds();
  return {
    hour: (h % 12) * 30 + m * 0.5 + s * (0.5 / 60),
    minute: m * 6 + s * 0.1,
    second: s * 6,
  };
}

const WEEKDAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
const MONTH_NAMES = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
] as const;

export function buildWeekStrip(date: Date): WeekDayChip[] {
  const jsDay = date.getDay(); // 0=Sun..6=Sat
  const startOffset = (jsDay - WEEK_START + 7) % 7;
  const weekStartDate = new Date(date.getFullYear(), date.getMonth(), date.getDate() - startOffset);

  return CLOCK_WEEK.LETTERS.map((letter, idx) => {
    const dayDate = new Date(
      weekStartDate.getFullYear(),
      weekStartDate.getMonth(),
      weekStartDate.getDate() + idx
    );
    const isToday = idx === startOffset;
    const isSunday = dayDate.getDay() === 0;

    // TODAY wins even if today is Sunday.
    const letterColor = isToday
      ? CLOCK_COLORS.GREEN
      : isSunday
        ? CLOCK_COLORS.RED
        : CLOCK_COLORS.SLATE;

    const chipFill = isToday
      ? CLOCK_COLORS.GREEN
      : isSunday
        ? CLOCK_COLORS.RED_TINT
        : CLOCK_COLORS.CHIP;

    const chipTextColor = isToday
      ? CLOCK_COLORS.WHITE
      : isSunday
        ? CLOCK_COLORS.RED
        : CLOCK_COLORS.NAVY;

    return {
      index: idx,
      letter,
      dayNumber: dayDate.getDate(),
      colX: CLOCK_WEEK.COLUMN_XS[idx],
      isToday,
      isSunday,
      letterColor,
      chipFill,
      chipTextColor,
    };
  });
}

export function formatClockCardData(date: Date): ClockCardDisplayData {
  const rawHours = date.getHours();
  const ampm: 'AM' | 'PM' = rawHours >= 12 ? 'PM' : 'AM';
  const hours12 = rawHours % 12 === 0 ? 12 : rawHours % 12;
  const hoursText = String(hours12).padStart(2, '0');
  const minutesText = String(date.getMinutes()).padStart(2, '0');
  const secondsText = String(date.getSeconds()).padStart(2, '0');

  const weekdayText = WEEKDAY_NAMES[date.getDay()];
  const dayMonthText = `${date.getDate()} ${MONTH_NAMES[date.getMonth()]}`;
  const yearText = String(date.getFullYear());
  const fullDateText = `${weekdayText} ${dayMonthText} ${yearText}`;

  return {
    hoursText,
    minutesText,
    secondsText,
    ampm,
    weekdayText,
    dayMonthText,
    yearText,
    fullDateText,
    angles: computeHandAngles(date),
    weekDays: buildWeekStrip(date),
  };
}
