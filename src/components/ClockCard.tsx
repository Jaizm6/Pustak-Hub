import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import '@fontsource/roboto-condensed/700.css';
import {
  CLOCK_CARD,
  CLOCK_COLORS,
  CLOCK_DIAL,
  CLOCK_DIGITAL,
  CLOCK_DIVIDER,
  CLOCK_HANDS,
  CLOCK_NUMERALS,
  CLOCK_TICKS,
  CLOCK_WEEK,
  SQUIRCLE_PATH,
  formatClockCardData,
} from '../utils/clockCardSpec';

export interface ClockCardProps {
  /** Optional fixed date for tests/snapshots; defaults to live device clock. */
  date?: Date;
  /** When false, disables the 1-second device clock timer. */
  live?: boolean;
}

export const ClockCard: React.FC<ClockCardProps> = memo(({ date, live = true }) => {
  const [now, setNow] = useState<Date>(() => date ?? new Date());
  const cachedWeekRef = useRef<{ dateKey: string; weekDays: ReturnType<typeof formatClockCardData>['weekDays'] } | null>(null);

  useEffect(() => {
    if (date) {
      setNow(date);
      return undefined;
    }
    if (!live || typeof window === 'undefined') return undefined;

    let intervalId: number | null = null;
    const syncNow = () => setNow(new Date());
    syncNow();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    };
    const msToNextSecond = 1000 - (Date.now() % 1000);
    const timeoutId = window.setTimeout(() => {
      syncNow();
      intervalId = window.setInterval(syncNow, 1000);
    }, msToNextSecond);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', syncNow);

    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', syncNow);
    };
  }, [date, live]);

  const effectiveDate = date ?? now;
  const data = useMemo(() => {
    const next = formatClockCardData(effectiveDate);
    const dateKey = `${effectiveDate.getFullYear()}-${effectiveDate.getMonth()}-${effectiveDate.getDate()}`;
    if (cachedWeekRef.current && cachedWeekRef.current.dateKey === dateKey) {
      return { ...next, weekDays: cachedWeekRef.current.weekDays };
    }
    cachedWeekRef.current = { dateKey, weekDays: next.weekDays };
    return next;
  }, [effectiveDate]);

  return (
    <div data-clock-card-wrapper="true" className="w-full">
      <svg
        data-clock-card="true"
        role="img"
        aria-label={`${data.hoursText}:${data.minutesText}:${data.secondsText} ${data.ampm}, ${data.fullDateText}`}
        viewBox={`0 0 ${CLOCK_CARD.WIDTH} ${CLOCK_CARD.HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full block"
        style={{ aspectRatio: CLOCK_CARD.ASPECT_RATIO }}
      >
        {/* Outer card shell: 400 x 170, radius 22, white fill, 1 px border #C9CFDD */}
        <rect
          x={0.5}
          y={0.5}
          width={CLOCK_CARD.WIDTH - 1}
          height={CLOCK_CARD.HEIGHT - 1}
          rx={CLOCK_CARD.RADIUS - 0.5}
          ry={CLOCK_CARD.RADIUS - 0.5}
          fill={CLOCK_COLORS.WHITE}
          stroke={CLOCK_COLORS.BORDER}
          strokeWidth={CLOCK_CARD.BORDER_WIDTH}
        />

        {/* ANALOG CLOCK (LEFT): 145 x 145 squircle centred at (85, 85), 5 px NAVY rim, FACE fill */}
        <g data-clock-analog="true">
          <path
            data-clock-squircle="true"
            d={SQUIRCLE_PATH}
            fill={CLOCK_COLORS.FACE}
            stroke={CLOCK_COLORS.NAVY}
            strokeWidth={CLOCK_DIAL.RIM_WIDTH}
            strokeLinejoin="round"
          />

          {/* 60 equal arc-length ticks pointing inward along superellipse normal */}
          <g data-clock-ticks="true">
            {CLOCK_TICKS.map((t) => (
              <line
                key={t.index}
                data-tick-kind={t.kind}
                x1={t.x1.toFixed(2)}
                y1={t.y1.toFixed(2)}
                x2={t.x2.toFixed(2)}
                y2={t.y2.toFixed(2)}
                stroke={t.color}
                strokeWidth={t.strokeWidth}
                strokeLinecap="round"
              />
            ))}
          </g>

          {/* 12 numerals at equal arc-length k/12 on |x|^4 + |y|^4 = 50^4 */}
          <g
            data-clock-numerals="true"
            style={{ fontFamily: CLOCK_DIGITAL.FONT_FAMILY }}
          >
            {CLOCK_NUMERALS.map((n) => (
              <text
                key={n.value}
                x={n.x.toFixed(2)}
                y={n.y.toFixed(2)}
                fill={n.color}
                fontSize={CLOCK_DIAL.NUMERAL_FONT_SIZE}
                fontWeight={CLOCK_DIAL.NUMERAL_FONT_WEIGHT}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {n.label}
              </text>
            ))}
          </g>

          {/* Hands drawn ABOVE numerals, pivot at (85, 85) */}
          <g data-clock-hands="true">
            <g transform={`translate(${CLOCK_DIAL.CX} ${CLOCK_DIAL.CY}) rotate(${data.angles.hour.toFixed(3)})`}>
              <polygon
                data-hand="hour"
                points={CLOCK_HANDS.HOUR_POINTS}
                fill={CLOCK_COLORS.RED}
                stroke={CLOCK_COLORS.FACE}
                strokeWidth={CLOCK_HANDS.HAND_STROKE_WIDTH}
                strokeLinejoin="round"
              />
            </g>
            <g transform={`translate(${CLOCK_DIAL.CX} ${CLOCK_DIAL.CY}) rotate(${data.angles.minute.toFixed(3)})`}>
              <polygon
                data-hand="minute"
                points={CLOCK_HANDS.MINUTE_POINTS}
                fill={CLOCK_COLORS.NAVY}
                stroke={CLOCK_COLORS.FACE}
                strokeWidth={CLOCK_HANDS.HAND_STROKE_WIDTH}
                strokeLinejoin="round"
              />
            </g>
            <g transform={`translate(${CLOCK_DIAL.CX} ${CLOCK_DIAL.CY}) rotate(${data.angles.second.toFixed(3)})`}>
              <line
                data-hand="second"
                x1={0}
                y1={CLOCK_HANDS.SECOND_Y1}
                x2={0}
                y2={CLOCK_HANDS.SECOND_Y2}
                stroke={CLOCK_COLORS.GREEN}
                strokeWidth={CLOCK_HANDS.SECOND_WIDTH}
                strokeLinecap="round"
              />
            </g>
            <circle
              cx={CLOCK_DIAL.CX}
              cy={CLOCK_DIAL.CY}
              r={CLOCK_HANDS.CAP_OUTER_R}
              fill={CLOCK_COLORS.NAVY}
            />
            <circle
              cx={CLOCK_DIAL.CX}
              cy={CLOCK_DIAL.CY}
              r={CLOCK_HANDS.CAP_INNER_R}
              fill={CLOCK_COLORS.WHITE}
            />
          </g>
        </g>

        {/* VERTICAL DIVIDER */}
        <line
          data-clock-divider="true"
          x1={CLOCK_DIVIDER.X}
          y1={CLOCK_DIVIDER.Y1}
          x2={CLOCK_DIVIDER.X}
          y2={CLOCK_DIVIDER.Y2}
          stroke={CLOCK_COLORS.DIVIDER}
          strokeWidth={CLOCK_DIVIDER.WIDTH}
        />

        {/* DIGITAL BLOCK (RIGHT): x=182..383 (width 201), y=20..150 */}
        <g
          data-clock-digital="true"
          style={{ fontFamily: CLOCK_DIGITAL.FONT_FAMILY }}
          fontWeight={CLOCK_DIGITAL.FONT_WEIGHT}
        >
          {/* Hours */}
          <text
            data-clock-hours="true"
            x={CLOCK_DIGITAL.HOURS_X}
            y={CLOCK_DIGITAL.MAIN_BASELINE_Y}
            textLength={CLOCK_DIGITAL.HOURS_WIDTH}
            lengthAdjust="spacingAndGlyphs"
            fontSize={CLOCK_DIGITAL.MAIN_FONT_SIZE}
            fill={CLOCK_COLORS.RED}
          >
            {data.hoursText}
          </text>

          {/* Colon */}
          <circle
            cx={CLOCK_DIGITAL.COLON_X}
            cy={CLOCK_DIGITAL.COLON_Y1}
            r={CLOCK_DIGITAL.COLON_R}
            fill={CLOCK_COLORS.NAVY}
          />
          <circle
            cx={CLOCK_DIGITAL.COLON_X}
            cy={CLOCK_DIGITAL.COLON_Y2}
            r={CLOCK_DIGITAL.COLON_R}
            fill={CLOCK_COLORS.NAVY}
          />

          {/* Minutes */}
          <text
            data-clock-minutes="true"
            x={CLOCK_DIGITAL.MINUTES_X}
            y={CLOCK_DIGITAL.MAIN_BASELINE_Y}
            textLength={CLOCK_DIGITAL.MINUTES_WIDTH}
            lengthAdjust="spacingAndGlyphs"
            fontSize={CLOCK_DIGITAL.MAIN_FONT_SIZE}
            fill={CLOCK_COLORS.NAVY}
          >
            {data.minutesText}
          </text>

          {/* AM/PM Pill */}
          <g data-clock-ampm-pill="true">
            <rect
              x={CLOCK_DIGITAL.PILL_X}
              y={CLOCK_DIGITAL.PILL_Y}
              width={CLOCK_DIGITAL.PILL_WIDTH}
              height={CLOCK_DIGITAL.PILL_HEIGHT}
              rx={CLOCK_DIGITAL.PILL_RADIUS}
              ry={CLOCK_DIGITAL.PILL_RADIUS}
              fill={CLOCK_COLORS.GREEN_TINT}
              stroke={CLOCK_COLORS.GREEN_BORDER}
              strokeWidth={CLOCK_DIGITAL.PILL_BORDER_WIDTH}
            />
            <text
              x={CLOCK_DIGITAL.PILL_X + CLOCK_DIGITAL.PILL_WIDTH / 2}
              y={CLOCK_DIGITAL.PILL_Y + CLOCK_DIGITAL.PILL_HEIGHT / 2}
              fontSize={CLOCK_DIGITAL.PILL_FONT_SIZE}
              fontWeight={CLOCK_DIGITAL.FONT_WEIGHT}
              fill={CLOCK_COLORS.GREEN}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {data.ampm}
            </text>
          </g>

          {/* Seconds */}
          <text
            data-clock-seconds="true"
            x={CLOCK_DIGITAL.SECONDS_X}
            y={CLOCK_DIGITAL.SECONDS_BASELINE_Y}
            textLength={CLOCK_DIGITAL.SECONDS_WIDTH}
            lengthAdjust="spacingAndGlyphs"
            fontSize={CLOCK_DIGITAL.SECONDS_FONT_SIZE}
            fill={CLOCK_COLORS.GREEN}
          >
            {data.secondsText}
          </text>

          {/* DATE ROW */}
          <line
            data-clock-date-divider="true"
            x1={CLOCK_DIGITAL.CONTENT_X}
            y1={CLOCK_DIGITAL.DATE_LINE_Y}
            x2={CLOCK_DIGITAL.CONTENT_END_X}
            y2={CLOCK_DIGITAL.DATE_LINE_Y}
            stroke={CLOCK_COLORS.DIVIDER}
            strokeWidth={1}
          />
          <text
            data-clock-date="true"
            x={CLOCK_DIGITAL.CONTENT_X}
            y={CLOCK_DIGITAL.DATE_BASELINE_Y}
            textLength={CLOCK_DIGITAL.CONTENT_WIDTH}
            lengthAdjust="spacingAndGlyphs"
            fontSize={CLOCK_DIGITAL.DATE_FONT_SIZE}
            fontWeight={CLOCK_DIGITAL.FONT_WEIGHT}
            fill={CLOCK_COLORS.NAVY}
          >
            <tspan fill={CLOCK_COLORS.RED}>{data.weekdayText}</tspan>
            <tspan fill={CLOCK_COLORS.NAVY}>{` ${data.dayMonthText} `}</tspan>
            <tspan fill={CLOCK_COLORS.GREEN}>{data.yearText}</tspan>
          </text>

          {/* WEEK STRIP */}
          <g data-clock-week-strip="true">
            {data.weekDays.map((day) => (
              <g key={day.index}>
                <text
                  x={day.colX}
                  y={CLOCK_WEEK.LETTER_Y}
                  fontSize={CLOCK_WEEK.LETTER_FONT_SIZE}
                  fontWeight={CLOCK_DIGITAL.FONT_WEIGHT}
                  fill={day.letterColor}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {day.letter}
                </text>
                <circle
                  data-week-chip="true"
                  data-today={day.isToday ? 'true' : undefined}
                  cx={day.colX}
                  cy={CLOCK_WEEK.CHIP_Y}
                  r={CLOCK_WEEK.CHIP_R}
                  fill={day.chipFill}
                />
                <text
                  x={day.colX}
                  y={CLOCK_WEEK.CHIP_Y}
                  fontSize={CLOCK_WEEK.CHIP_FONT_SIZE}
                  fontWeight={CLOCK_DIGITAL.FONT_WEIGHT}
                  fill={day.chipTextColor}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {day.dayNumber}
                </text>
              </g>
            ))}
          </g>
        </g>
      </svg>
    </div>
  );
});

ClockCard.displayName = 'ClockCard';
