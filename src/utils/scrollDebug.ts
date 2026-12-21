/**
 * Lightweight runtime Scroll Debug inspector for diagnosing touch/scroll blocking
 * on real mobile browsers / WebViews (Settings -> Diagnostics -> Scroll debug).
 */

export interface ScrollAncestorInfo {
  tag: string;
  id: string;
  marker: string;
  className: string;
  scrollHeight: number;
  clientHeight: number;
  canScrollY: boolean;
  overflowY: string;
  touchAction: string;
  position: string;
  transform: string;
  pointerEvents: string;
}

export interface PreventDefaultCounter {
  handler: string;
  eventType: 'touchstart' | 'touchmove';
  count: number;
  lastAt: number;
}

export interface ScrollDebugReport {
  capturedAtIso: string;
  viewport: { width: number; height: number };
  bodyOverflow: string;
  sidePanelScrollFound: boolean;
  curatedCardFound: boolean;
  ancestors: ScrollAncestorInfo[];
  preventDefaults: PreventDefaultCounter[];
  totalTouchStartPrevented: number;
  totalTouchMovePrevented: number;
  warnings: string[];
}

const preventDefaultCounters = new Map<string, PreventDefaultCounter>();

export function recordTouchPreventDefault(
  handler: string,
  eventType: 'touchstart' | 'touchmove'
): void {
  const key = `${handler}:${eventType}`;
  const prev = preventDefaultCounters.get(key);
  if (prev) {
    prev.count += 1;
    prev.lastAt = Date.now();
  } else {
    preventDefaultCounters.set(key, {
      handler,
      eventType,
      count: 1,
      lastAt: Date.now(),
    });
  }
}

export function getTouchPreventDefaultCounts(): PreventDefaultCounter[] {
  return Array.from(preventDefaultCounters.values()).sort((a, b) => b.count - a.count);
}

export function resetTouchPreventDefaultCounts(): void {
  preventDefaultCounters.clear();
}

function summarizeClassName(el: Element): string {
  const raw = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className : '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 120);
}

function getMarker(el: Element): string {
  const attrs = [
    'data-curated-lists-card',
    'data-sidebar-scroll',
    'data-drawer-sidebar',
    'data-stacked-deck',
  ];
  for (const attr of attrs) {
    if (el.hasAttribute(attr)) return attr;
  }
  return '';
}

export function inspectElementChain(startEl: Element | null, doc: Document = document): ScrollAncestorInfo[] {
  const chain: ScrollAncestorInfo[] = [];
  const win = doc.defaultView;
  let curr: Element | null = startEl;
  let safety = 0;

  while (curr && safety < 40) {
    safety += 1;
    const cs = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(curr) : null;
    const htmlEl = curr as HTMLElement;
    const scrollHeight = Number(htmlEl.scrollHeight || 0);
    const clientHeight = Number(htmlEl.clientHeight || 0);
    chain.push({
      tag: curr.tagName.toLowerCase(),
      id: curr.id || '',
      marker: getMarker(curr),
      className: summarizeClassName(curr),
      scrollHeight,
      clientHeight,
      canScrollY: scrollHeight > clientHeight + 1,
      overflowY: cs?.overflowY || 'unknown',
      touchAction: cs?.touchAction || 'unknown',
      position: cs?.position || 'unknown',
      transform: cs?.transform || 'none',
      pointerEvents: cs?.pointerEvents || 'auto',
    });
    if (curr === doc.body) break;
    curr = curr.parentElement;
  }

  return chain;
}

export function collectScrollDebugReport(doc: Document = document): ScrollDebugReport {
  const curatedCard = doc.querySelector('[data-curated-lists-card="true"]');
  const scrollContainer = doc.querySelector('[data-sidebar-scroll="true"]');
  const target = curatedCard || scrollContainer || doc.querySelector('[data-drawer-sidebar="true"]');
  const ancestors = inspectElementChain(target, doc);
  const preventDefaults = getTouchPreventDefaultCounts();

  let totalTouchStartPrevented = 0;
  let totalTouchMovePrevented = 0;
  for (const row of preventDefaults) {
    if (row.eventType === 'touchstart') totalTouchStartPrevented += row.count;
    if (row.eventType === 'touchmove') totalTouchMovePrevented += row.count;
  }

  const warnings: string[] = [];
  const scroller = ancestors.find((a) => a.marker === 'data-sidebar-scroll');
  if (!scrollContainer) {
    warnings.push('Side panel scroll container ([data-sidebar-scroll="true"]) not found in DOM.');
  } else if (scroller) {
    if (scroller.overflowY !== 'auto' && scroller.overflowY !== 'scroll') {
      warnings.push(`Scroll container overflow-y is "${scroller.overflowY}" (expected "auto").`);
    }
    if (scroller.touchAction === 'none' || scroller.touchAction === 'pan-x') {
      warnings.push(`Scroll container touch-action is "${scroller.touchAction}" (blocks vertical scroll).`);
    }
    if (!scroller.canScrollY && scroller.scrollHeight > 0) {
      warnings.push(`Scroll container does not overflow (${scroller.scrollHeight} <= ${scroller.clientHeight}).`);
    }
  }
  const nestedScroller = ancestors.find(
    (a) =>
      a.marker !== 'data-sidebar-scroll' &&
      a.tag !== 'body' &&
      a.tag !== 'html' &&
      (a.overflowY === 'auto' || a.overflowY === 'scroll')
  );
  if (nestedScroller) {
    warnings.push(`Unexpected nested scroller detected: <${nestedScroller.tag}> (${nestedScroller.marker || nestedScroller.className}).`);
  }
  if (curatedCard) {
    const cInfo = ancestors[0];
    if (cInfo && (cInfo.touchAction === 'none' || cInfo.touchAction === 'pan-x')) {
      warnings.push(`Curated Lists touch-action is "${cInfo.touchAction}" (blocks vertical scroll).`);
    }
    if (cInfo && cInfo.pointerEvents === 'none') {
      warnings.push('Curated Lists has pointer-events: none.');
    }
  }
  if (totalTouchMovePrevented > 0) {
    warnings.push(`touchmove preventDefault() fired ${totalTouchMovePrevented} time(s).`);
  }

  const win = doc.defaultView;
  return {
    capturedAtIso: new Date().toISOString(),
    viewport: {
      width: win?.innerWidth ?? 0,
      height: win?.innerHeight ?? 0,
    },
    bodyOverflow: win?.getComputedStyle?.(doc.body)?.overflow || doc.body?.style?.overflow || '',
    sidePanelScrollFound: Boolean(scrollContainer),
    curatedCardFound: Boolean(curatedCard),
    ancestors,
    preventDefaults,
    totalTouchStartPrevented,
    totalTouchMovePrevented,
    warnings,
  };
}

export function formatScrollDebugReport(report: ScrollDebugReport): string {
  const lines: string[] = [
    `Scroll Debug Report (${report.capturedAtIso})`,
    `Viewport: ${report.viewport.width}x${report.viewport.height} | body.overflow=${report.bodyOverflow || '(default)'}`,
    `Found: sidebarScroll=${report.sidePanelScrollFound}, curatedCard=${report.curatedCardFound}`,
    `preventDefault counts: touchstart=${report.totalTouchStartPrevented}, touchmove=${report.totalTouchMovePrevented}`,
  ];
  if (report.preventDefaults.length > 0) {
    lines.push('Handlers:');
    for (const p of report.preventDefaults) {
      lines.push(`  - ${p.handler} (${p.eventType}): ${p.count}`);
    }
  }
  if (report.warnings.length > 0) {
    lines.push('Warnings:');
    for (const w of report.warnings) lines.push(`  ! ${w}`);
  }
  lines.push('Ancestors (target -> body):');
  for (const a of report.ancestors) {
    const tagPart = `${a.tag}${a.id ? `#${a.id}` : ''}${a.marker ? `[${a.marker}]` : ''}`;
    lines.push(
      `  ${tagPart} | sH=${a.scrollHeight} cH=${a.clientHeight} | ovY=${a.overflowY} | ta=${a.touchAction} | pos=${a.position} | tf=${a.transform} | pe=${a.pointerEvents}`
    );
    if (a.className) lines.push(`    class="${a.className}"`);
  }
  return lines.join('\n');
}
