import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CLOCK_CARD,
  CLOCK_COLORS,
  CLOCK_DIAL,
  CLOCK_DIVIDER,
  CLOCK_DIGITAL,
  CLOCK_HANDS,
  CLOCK_NUMERALS,
  CLOCK_TICKS,
  CLOCK_WEEK,
  SQUIRCLE_PATH,
  TICK_ARC_TABLE,
  WEEK_START,
  buildWeekStrip,
  computeHandAngles,
  formatClockCardData,
  pointAtArcFraction,
} from '../utils/clockCardSpec';
import { ClockCard } from './ClockCard';

const REFERENCE_DATE = new Date(2026, 11, 21, 23, 51, 53); // Mon 21 Dec 2026, 11:51:53 PM

describe('HOTFIX N+10 / N+9 Clock Card Design & Sunday-First Week Strip', () => {
  it('defines WEEK_START = 0 (Sunday) and RED_TINT #FDE7EA once in shared constants', () => {
    expect(WEEK_START).toBe(0);
    expect(CLOCK_COLORS.RED_TINT).toBe('#FDE7EA');
    expect(CLOCK_WEEK.LETTERS).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
  });

  it('matches golden values for time text, AM/PM, seconds, date text, and Sunday-first week strip', () => {
    const data = formatClockCardData(REFERENCE_DATE);
    expect(data.hoursText).toBe('11');
    expect(data.minutesText).toBe('51');
    expect(data.secondsText).toBe('53');
    expect(data.ampm).toBe('PM');
    expect(data.weekdayText).toBe('MON');
    expect(data.dayMonthText).toBe('21 DECEMBER');
    expect(data.yearText).toBe('2026');
    expect(data.fullDateText).toBe('MON 21 DECEMBER 2026');

    expect(data.weekDays).toHaveLength(7);
    expect(data.weekDays.map((d) => d.letter)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
    expect(data.weekDays.map((d) => d.dayNumber)).toEqual([20, 21, 22, 23, 24, 25, 26]);

    // Today = Mon 21: green solid chip with white text, green letter
    expect(data.weekDays.filter((d) => d.isToday)).toHaveLength(1);
    expect(data.weekDays[1].isToday).toBe(true);
    expect(data.weekDays[1].chipFill).toBe(CLOCK_COLORS.GREEN);
    expect(data.weekDays[1].chipTextColor).toBe(CLOCK_COLORS.WHITE);
    expect(data.weekDays[1].letterColor).toBe(CLOCK_COLORS.GREEN);

    // Sunday = 20 (not today): RED_TINT chip with RED text, RED letter
    expect(data.weekDays[0].isSunday).toBe(true);
    expect(data.weekDays[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);
    expect(data.weekDays[0].chipTextColor).toBe(CLOCK_COLORS.RED);
    expect(data.weekDays[0].letterColor).toBe(CLOCK_COLORS.RED);

    // Tue-Sat (including Saturday): CHIP fill with NAVY text, SLATE letter
    for (const idx of [2, 3, 4, 5, 6]) {
      expect(data.weekDays[idx].chipFill).toBe(CLOCK_COLORS.CHIP);
      expect(data.weekDays[idx].chipTextColor).toBe(CLOCK_COLORS.NAVY);
      expect(data.weekDays[idx].letterColor).toBe(CLOCK_COLORS.SLATE);
    }

    // Exactly ONE green-filled chip, NO red-filled chip, Saturday NOT green
    expect(data.weekDays.filter((d) => d.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(1);
    expect(data.weekDays.filter((d) => d.chipFill === CLOCK_COLORS.RED)).toHaveLength(0);
    expect(data.weekDays[6].chipFill).not.toBe(CLOCK_COLORS.GREEN);
    expect(data.weekDays[6].chipFill).not.toBe(CLOCK_COLORS.GREEN_TINT);
    expect(data.weekDays[6].letterColor).not.toBe(CLOCK_COLORS.GREEN);
  });

  describe('frozen-clock week strip dates, boundaries & midnight rollover', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('renders Sun 2026-12-20 with today winning (green chip & green letter)', () => {
      vi.setSystemTime(new Date(2026, 11, 20, 10, 0, 0));
      const days = buildWeekStrip(new Date());
      expect(days.map((d) => d.dayNumber)).toEqual([20, 21, 22, 23, 24, 25, 26]);
      expect(days[0].isToday).toBe(true);
      expect(days[0].isSunday).toBe(true);
      expect(days[0].chipFill).toBe(CLOCK_COLORS.GREEN);
      expect(days[0].chipTextColor).toBe(CLOCK_COLORS.WHITE);
      expect(days[0].letterColor).toBe(CLOCK_COLORS.GREEN);
      expect(days.filter((d) => d.chipFill === CLOCK_COLORS.RED)).toHaveLength(0);
      expect(days.filter((d) => d.chipFill === CLOCK_COLORS.RED_TINT)).toHaveLength(0);
      expect(days.filter((d) => d.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(1);
    });

    it('renders Sat 2026-12-26 with same week and chip 26 green-filled', () => {
      vi.setSystemTime(new Date(2026, 11, 26, 15, 30, 0));
      const days = buildWeekStrip(new Date());
      expect(days.map((d) => d.dayNumber)).toEqual([20, 21, 22, 23, 24, 25, 26]);
      expect(days[6].isToday).toBe(true);
      expect(days[6].chipFill).toBe(CLOCK_COLORS.GREEN);
      expect(days[6].chipTextColor).toBe(CLOCK_COLORS.WHITE);
      expect(days[6].letterColor).toBe(CLOCK_COLORS.GREEN);
      expect(days[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);
      expect(days[0].letterColor).toBe(CLOCK_COLORS.RED);
      expect(days.filter((d) => d.chipFill === CLOCK_COLORS.RED)).toHaveLength(0);
    });

    it('handles year boundary Fri 2027-01-01 (Dec 27..Jan 2)', () => {
      vi.setSystemTime(new Date(2027, 0, 1, 9, 0, 0));
      const days = buildWeekStrip(new Date());
      expect(days.map((d) => d.letter)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
      expect(days.map((d) => d.dayNumber)).toEqual([27, 28, 29, 30, 31, 1, 2]);
      expect(days[5].isToday).toBe(true);
      expect(days[5].chipFill).toBe(CLOCK_COLORS.GREEN);
      expect(days[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);
      expect(days.filter((d) => d.chipFill === CLOCK_COLORS.RED)).toHaveLength(0);
    });

    it('handles leap day 2024-02-29 and non-leap 2026-02-28 month rollovers', () => {
      vi.setSystemTime(new Date(2024, 1, 29, 12, 0, 0));
      const leapDays = buildWeekStrip(new Date());
      // Sun 25, Mon 26, Tue 27, Wed 28, Thu 29, Fri 1, Sat 2
      expect(leapDays.map((d) => d.dayNumber)).toEqual([25, 26, 27, 28, 29, 1, 2]);
      expect(leapDays[4].isToday).toBe(true);
      expect(leapDays[4].chipFill).toBe(CLOCK_COLORS.GREEN);
      expect(leapDays[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);

      vi.setSystemTime(new Date(2026, 1, 28, 12, 0, 0));
      const nonLeapDays = buildWeekStrip(new Date());
      // Sun 22, Mon 23, Tue 24, Wed 25, Thu 26, Fri 27, Sat 28
      expect(nonLeapDays.map((d) => d.dayNumber)).toEqual([22, 23, 24, 25, 26, 27, 28]);
      expect(nonLeapDays[6].isToday).toBe(true);
      expect(nonLeapDays[6].chipFill).toBe(CLOCK_COLORS.GREEN);
      expect(nonLeapDays[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);
    });

    it('rolls over across midnight (21->22) and across Saturday-to-Sunday week shift', () => {
      vi.setSystemTime(new Date(2026, 11, 21, 23, 59, 59));
      const before = formatClockCardData(new Date());
      expect(before.weekDays.find((d) => d.isToday)?.dayNumber).toBe(21);
      expect(before.weekDays.map((d) => d.dayNumber)).toEqual([20, 21, 22, 23, 24, 25, 26]);

      vi.advanceTimersByTime(2000);
      const after = formatClockCardData(new Date());
      expect(after.weekDays.find((d) => d.isToday)?.dayNumber).toBe(22);
      expect(after.weekDays.find((d) => d.dayNumber === 22)?.chipFill).toBe(CLOCK_COLORS.GREEN);
      expect(after.weekDays.find((d) => d.dayNumber === 21)?.chipFill).toBe(CLOCK_COLORS.CHIP);

      // Saturday -> Sunday shifts entire week to next Sunday-start week
      vi.setSystemTime(new Date(2026, 11, 26, 23, 59, 59));
      const satBefore = formatClockCardData(new Date());
      expect(satBefore.weekDays.map((d) => d.dayNumber)).toEqual([20, 21, 22, 23, 24, 25, 26]);
      expect(satBefore.weekDays.find((d) => d.isToday)?.dayNumber).toBe(26);

      vi.advanceTimersByTime(2000);
      const sunAfter = formatClockCardData(new Date());
      expect(sunAfter.weekDays.map((d) => d.dayNumber)).toEqual([27, 28, 29, 30, 31, 1, 2]);
      expect(sunAfter.weekDays[0].isToday).toBe(true);
      expect(sunAfter.weekDays[0].chipFill).toBe(CLOCK_COLORS.GREEN);
      expect(sunAfter.weekDays[0].letterColor).toBe(CLOCK_COLORS.GREEN);
    });
  });

  it('computes exact hand angles for 12:00:00, 03:00:00, 06:00:00, 09:00:00, and 11:51:53', () => {
    expect(computeHandAngles(new Date(2026, 11, 21, 0, 0, 0))).toEqual({
      hour: 0,
      minute: 0,
      second: 0,
    });
    expect(computeHandAngles(new Date(2026, 11, 21, 12, 0, 0))).toEqual({
      hour: 0,
      minute: 0,
      second: 0,
    });
    expect(computeHandAngles(new Date(2026, 11, 21, 3, 0, 0))).toEqual({
      hour: 90,
      minute: 0,
      second: 0,
    });
    expect(computeHandAngles(new Date(2026, 11, 21, 6, 0, 0))).toEqual({
      hour: 180,
      minute: 0,
      second: 0,
    });
    expect(computeHandAngles(new Date(2026, 11, 21, 9, 0, 0))).toEqual({
      hour: 270,
      minute: 0,
      second: 0,
    });
    const refAngles = computeHandAngles(REFERENCE_DATE);
    expect(refAngles.hour).toBeCloseTo(11 * 30 + 51 * 0.5 + 53 * (0.5 / 60), 6);
    expect(refAngles.minute).toBeCloseTo(51 * 6 + 53 * 0.1, 6);
    expect(refAngles.second).toBeCloseTo(53 * 6, 6);
  });

  it('enforces card size 400x170, radius 22, aspect ratio, vertical balance, and zero min-height/margins', () => {
    expect(CLOCK_CARD.WIDTH).toBe(400);
    expect(CLOCK_CARD.HEIGHT).toBe(170);
    expect(CLOCK_CARD.RADIUS).toBe(22);

    const topGap = CLOCK_DIGITAL.BLOCK_TOP;
    const bottomGap = CLOCK_CARD.HEIGHT - CLOCK_DIGITAL.BLOCK_BOTTOM;
    expect(Math.abs(topGap - bottomGap)).toBeLessThanOrEqual(1);
    expect(topGap).toBe(20);
    expect(bottomGap).toBe(20);
    expect(CLOCK_DIAL.CY).toBe(CLOCK_CARD.HEIGHT / 2);

    const html = renderToStaticMarkup(<ClockCard date={REFERENCE_DATE} live={false} />);
    expect(html).toContain('viewBox="0 0 400 170"');
    expect(html).toContain('aspect-ratio:400 / 170');
    expect(html).not.toContain('min-h-');
    expect(html).not.toContain('minHeight');
    expect(html).not.toMatch(/\bm[trblxy]?-\d/);
    expect(html).toContain(`fill="${CLOCK_COLORS.WHITE}"`);
    expect(html).toContain(`stroke="${CLOCK_COLORS.BORDER}"`);
  });

  it('builds a closed squircle path with >=96 points, 60 equal arc-length ticks (<=1%), 12 numerals, and >=2px hand-to-tick clearance', () => {
    const pathCommands = SQUIRCLE_PATH.trim().split(/\s+(?=[MLZ])/);
    expect(pathCommands.length).toBeGreaterThanOrEqual(97); // >=96 vertices + Z
    expect(SQUIRCLE_PATH.endsWith('Z')).toBe(true);
    expect(CLOCK_DIAL.SIZE).toBe(145);
    expect(CLOCK_DIAL.CX).toBe(85);
    expect(CLOCK_DIAL.CY).toBe(85);
    expect(CLOCK_DIAL.HALF).toBe(72.5);

    expect(CLOCK_TICKS).toHaveLength(60);
    expect(CLOCK_TICKS[0].kind).toBe('twelve');
    expect(CLOCK_TICKS[0].color).toBe(CLOCK_COLORS.RED);
    expect(CLOCK_TICKS[0].strokeWidth).toBe(3.4);
    expect(CLOCK_TICKS[0].length).toBe(8);
    expect(CLOCK_TICKS[5].kind).toBe('hour');
    expect(CLOCK_TICKS[5].color).toBe(CLOCK_COLORS.NAVY);
    expect(CLOCK_TICKS[5].strokeWidth).toBe(2.6);
    expect(CLOCK_TICKS[5].length).toBe(8);
    expect(CLOCK_TICKS[1].kind).toBe('minute');
    expect(CLOCK_TICKS[1].color).toBe(CLOCK_COLORS.SLATE);
    expect(CLOCK_TICKS[1].strokeWidth).toBe(1.1);
    expect(CLOCK_TICKS[1].length).toBe(4.5);

    const expectedStep = TICK_ARC_TABLE.totalLength / 60;
    for (let k = 0; k < 60; k++) {
      const p0 = pointAtArcFraction(TICK_ARC_TABLE, k / 60);
      const p1 = pointAtArcFraction(TICK_ARC_TABLE, ((k + 1) % 60) / 60);
      const chord = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const relDiff = Math.abs(chord - expectedStep) / expectedStep;
      expect(relDiff).toBeLessThanOrEqual(0.01);
    }

    expect(CLOCK_NUMERALS).toHaveLength(12);
    expect(CLOCK_NUMERALS[0].label).toBe('12');
    expect(CLOCK_NUMERALS[0].color).toBe(CLOCK_COLORS.RED);
    for (let k = 1; k < 12; k++) {
      expect(CLOCK_NUMERALS[k].color).toBe(CLOCK_COLORS.NAVY);
      expect(CLOCK_NUMERALS[k].arcFraction).toBeCloseTo(k / 12, 8);
    }

    const minTickInnerRadius = Math.min(...CLOCK_TICKS.map((t) => t.innerRadius));
    expect(minTickInnerRadius - CLOCK_HANDS.SECOND_TIP_RADIUS).toBeGreaterThanOrEqual(2 - 1e-9);
    expect(minTickInnerRadius - CLOCK_HANDS.MINUTE_TIP_RADIUS).toBeGreaterThanOrEqual(2);
    expect(minTickInnerRadius - CLOCK_HANDS.HOUR_TIP_RADIUS).toBeGreaterThanOrEqual(2);
  });

  it('renders exact SVG positions, typography, divider, pill, date row, Sunday-first week strip, and zero ghost digits', () => {
    const html = renderToStaticMarkup(<ClockCard date={REFERENCE_DATE} live={false} />);

    // Divider
    expect(html).toContain(`x1="${CLOCK_DIVIDER.X}"`);
    expect(html).toContain(`y1="${CLOCK_DIVIDER.Y1}"`);
    expect(html).toContain(`y2="${CLOCK_DIVIDER.Y2}"`);

    // Hands polygons & drawn above numerals
    expect(html).toContain(`points="${CLOCK_HANDS.HOUR_POINTS}"`);
    expect(html).toContain(`points="${CLOCK_HANDS.MINUTE_POINTS}"`);
    expect(html.indexOf('data-clock-hands="true"')).toBeGreaterThan(
      html.indexOf('data-clock-numerals="true"')
    );

    // Digital text, baselines, widths, textLength, AM/PM pill
    expect(html).toContain('>11</text>');
    expect(html).toContain('>51</text>');
    expect(html).toContain('>53</text>');
    expect(html).toContain('>PM</text>');
    expect(html).toContain(`x="${CLOCK_DIGITAL.HOURS_X}"`);
    expect(html).toContain(`x="${CLOCK_DIGITAL.MINUTES_X}"`);
    expect(html).toContain(`x="${CLOCK_DIGITAL.SECONDS_X}"`);
    expect(html).toContain(`textLength="${CLOCK_DIGITAL.HOURS_WIDTH}"`);
    expect(html).toContain(`textLength="${CLOCK_DIGITAL.SECONDS_WIDTH}"`);
    expect(html).toContain('lengthAdjust="spacingAndGlyphs"');
    expect(html).toContain(`y="${CLOCK_DIGITAL.PILL_Y}"`);
    expect(html).toContain(`width="${CLOCK_DIGITAL.PILL_WIDTH}"`);
    expect(html).toContain(`height="${CLOCK_DIGITAL.PILL_HEIGHT}"`);

    // Colon dots
    expect(html).toContain(`cx="${CLOCK_DIGITAL.COLON_X}" cy="${CLOCK_DIGITAL.COLON_Y1}" r="${CLOCK_DIGITAL.COLON_R}"`);
    expect(html).toContain(`cx="${CLOCK_DIGITAL.COLON_X}" cy="${CLOCK_DIGITAL.COLON_Y2}" r="${CLOCK_DIGITAL.COLON_R}"`);

    // Date row
    expect(html).toContain(`y1="${CLOCK_DIGITAL.DATE_LINE_Y}"`);
    expect(html).toContain(`y="${CLOCK_DIGITAL.DATE_BASELINE_Y}"`);
    expect(html).toContain(`textLength="${CLOCK_DIGITAL.CONTENT_WIDTH}"`);
    expect(html).toContain('MON');
    expect(html).toContain('21 DECEMBER');
    expect(html).toContain('2026');

    // Week strip geometry unchanged (columns, r=10, y=123/140, fonts 9/10.5)
    for (const cx of CLOCK_WEEK.COLUMN_XS) {
      expect(html).toContain(`cx="${cx}"`);
    }
    expect(html).toContain(`y="${CLOCK_WEEK.LETTER_Y}" font-size="${CLOCK_WEEK.LETTER_FONT_SIZE}"`);
    expect(html).toContain(`cy="${CLOCK_WEEK.CHIP_Y}" r="${CLOCK_WEEK.CHIP_R}"`);
    expect(html).toContain(`y="${CLOCK_WEEK.CHIP_Y}" font-size="${CLOCK_WEEK.CHIP_FONT_SIZE}"`);

    // Exactly ONE GREEN-filled chip (today = Mon 21), ONE RED_TINT chip (Sun 20), NO RED-filled chip
    const greenChips = html.match(new RegExp(`data-week-chip="true"[^>]*fill="${CLOCK_COLORS.GREEN}"`, 'g')) ?? [];
    const redChips = html.match(new RegExp(`data-week-chip="true"[^>]*fill="${CLOCK_COLORS.RED}"`, 'g')) ?? [];
    const redTintChips = html.match(new RegExp(`data-week-chip="true"[^>]*fill="${CLOCK_COLORS.RED_TINT}"`, 'g')) ?? [];
    expect(greenChips).toHaveLength(1);
    expect(redChips).toHaveLength(0);
    expect(redTintChips).toHaveLength(1);

    // Zero ghost/unlit/shaded segment elements
    expect(html).not.toContain('>88<');
    expect(html).not.toContain('ghost');
    expect(html).not.toContain('unlit');
    expect(html).not.toContain('<filter');
  });

  it('bundles Roboto Condensed Bold locally and listens for visibilitychange/focus with cleanup', () => {
    const src = readFileSync(resolve('src/components/ClockCard.tsx'), 'utf8');
    expect(src).toContain('@fontsource/roboto-condensed/700.css');
    expect(src).not.toContain('fonts.googleapis.com');
    expect(src).toContain('visibilitychange');
    expect(src).toContain('removeEventListener');
    expect(src).toContain('clearInterval');
    expect(src).toContain('clearTimeout');
  });
});
