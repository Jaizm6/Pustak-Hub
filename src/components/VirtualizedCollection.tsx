import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { DENSITY_TOKENS, type DensityMode } from '../design/tokens';

export interface VirtualGridLayout {
  columns: number;
  gapX: number;
  gapY: number;
}

export interface VirtualizedCollectionHandle {
  scrollToIndex: (itemIndex: number) => void;
}

export interface VirtualizedCollectionProps<T> {
  items: readonly T[];
  scrollElementRef?: React.RefObject<HTMLElement | null>;
  controllerRef?: React.MutableRefObject<VirtualizedCollectionHandle | null>;
  mode?: 'grid' | 'list';
  estimateRowHeight: number;
  /**
   * Optional custom responsive layout calculator (given container width in px).
   * Used in both virtualized (> threshold) and non-virtualized modes only for grid sizing;
   * non-virtualized mode uses `unvirtualizedClassName` directly for zero overhead.
   */
  getLayout?: (containerWidth: number) => VirtualGridLayout;
  /**
   * Threshold above which @tanstack/react-virtual activates. Default is 60.
   */
  virtualizeThreshold?: number;
  overscan?: number;
  unvirtualizedClassName?: string;
  className?: string;
  getItemKey: (item: T, index: number) => string | number;
  renderItem: (item: T, index: number) => React.ReactNode;
  isItemElevated?: (item: T, index: number) => boolean;
}

export function getDensityBookGridLayout(width: number, density: DensityMode): VirtualGridLayout {
  const { gridGapX, gridGapY } = DENSITY_TOKENS[density];
  const minCol = density === 'compact'
    ? (width >= 1024 ? 102 : width >= 640 ? 92 : 82)
    : (width >= 1024 ? 112 : width >= 640 ? 102 : 90);
  return {
    columns: Math.max(1, Math.floor((width + gridGapX) / (minCol + gridGapX))),
    gapX: gridGapX,
    gapY: gridGapY,
  };
}

export function getBookGridLayout(width: number): VirtualGridLayout {
  if (width >= 1024) {
    const gapX = 12;
    const minCol = 106;
    return {
      columns: Math.max(1, Math.floor((width + gapX) / (minCol + gapX))),
      gapX,
      gapY: 16,
    };
  }
  if (width >= 640) {
    const gapX = 12;
    const minCol = 98;
    return {
      columns: Math.max(1, Math.floor((width + gapX) / (minCol + gapX))),
      gapX,
      gapY: 16,
    };
  }
  const gapX = 10;
  const minCol = 84;
  return {
    columns: Math.max(1, Math.floor((width + gapX) / (minCol + gapX))),
    gapX,
    gapY: 14,
  };
}

export function getThreeColCardLayout(width: number): VirtualGridLayout {
  if (width >= 1024) return { columns: 3, gapX: 12, gapY: 12 };
  if (width >= 640) return { columns: 2, gapX: 12, gapY: 12 };
  return { columns: 1, gapX: 12, gapY: 12 };
}

export function getTwoColCardLayout(width: number): VirtualGridLayout {
  if (width >= 768) return { columns: 2, gapX: 12, gapY: 12 };
  return { columns: 1, gapX: 12, gapY: 12 };
}

export function getSingleColListLayout(gapY = 8): () => VirtualGridLayout {
  return () => ({ columns: 1, gapX: 0, gapY });
}

interface VirtualizedInnerProps<T> extends VirtualizedCollectionProps<T> {
  isVirtualized: true;
}

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let curr = el?.parentElement ?? null;
  while (curr) {
    const style = window.getComputedStyle(curr);
    const overflowY = style.overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return curr;
    }
    curr = curr.parentElement;
  }
  return document.scrollingElement as HTMLElement | null;
}

function VirtualizedInner<T>({
  items,
  scrollElementRef,
  controllerRef,
  mode = 'list',
  estimateRowHeight,
  getLayout,
  overscan = 4,
  className = '',
  getItemKey,
  renderItem,
  isItemElevated,
}: VirtualizedInnerProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.min(1024, Math.max(320, window.innerWidth - 32)) : 960
  );
  const [scrollMargin, setScrollMargin] = useState(0);

  const updateMeasurements = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    // Skip hidden/collapsed containers so switching panels never overwrites cached dimensions with 0
    if (width <= 0) return;
    setContainerWidth((prev) => (Math.abs(prev - width) >= 2 ? width : prev));
    const scrollEl = scrollElementRef?.current ?? findScrollParent(el);
    if (scrollEl) {
      const elRect = el.getBoundingClientRect();
      const scrollRect = scrollEl.getBoundingClientRect();
      const margin = Math.max(0, Math.round(elRect.top - scrollRect.top + scrollEl.scrollTop));
      setScrollMargin((prev) => (Math.abs(prev - margin) >= 2 ? margin : prev));
    }
  }, [scrollElementRef]);

  useEffect(() => {
    updateMeasurements();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId: number | null = null;
    const ro = new ResizeObserver(() => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateMeasurements();
      });
    });
    ro.observe(el);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [updateMeasurements]);

  const layout = useMemo<VirtualGridLayout>(() => {
    if (getLayout) return getLayout(containerWidth);
    if (mode === 'grid') return getBookGridLayout(containerWidth);
    return { columns: 1, gapX: 0, gapY: 8 };
  }, [getLayout, mode, containerWidth]);

  const cols = Math.max(1, layout.columns);
  const rowCount = Math.ceil(items.length / cols);
  const estimatedRowSize = estimateRowHeight + layout.gapY;

  const getScrollElement = useCallback(() => {
    if (scrollElementRef?.current) return scrollElementRef.current;
    return findScrollParent(containerRef.current);
  }, [scrollElementRef]);

  const estimateSize = useCallback(() => estimatedRowSize, [estimatedRowSize]);

  const safeMeasureElement = useCallback(
    (element: Element, _entry: ResizeObserverEntry | undefined, instance: { itemSizeCache: Map<unknown, number>; options: { indexAttribute: string; getItemKey: (index: number) => unknown } }) => {
      if (!element.isConnected) return estimatedRowSize;
      const rect = element.getBoundingClientRect();
      if (rect.height <= 0) {
        const idxAttr = element.getAttribute(instance.options.indexAttribute);
        const idx = idxAttr !== null ? Number(idxAttr) : -1;
        if (Number.isInteger(idx) && idx >= 0) {
          const key = instance.options.getItemKey(idx);
          const cached = instance.itemSizeCache.get(key);
          if (typeof cached === 'number' && cached > 0) return cached;
        }
        return estimatedRowSize;
      }
      return Math.round(rect.height);
    },
    [estimatedRowSize]
  );

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement,
    estimateSize,
    measureElement: safeMeasureElement,
    useFlushSync: false,
    overscan,
    scrollMargin,
    initialRect: { width: containerWidth, height: 800 },
  });

  // Batch row element measurements onto the next animation frame so React's commit-phase
  // ref callbacks NEVER trigger synchronous dispatchReducerAction loops.
  const pendingMeasureNodesRef = useRef<Set<HTMLElement>>(new Set());
  const measureRafRef = useRef<number | null>(null);
  const virtualizerRef = useRef(virtualizer);
  virtualizerRef.current = virtualizer;

  const flushPendingMeasurements = useCallback(() => {
    measureRafRef.current = null;
    const nodes = pendingMeasureNodesRef.current;
    if (nodes.size === 0) return;
    const batch = Array.from(nodes);
    nodes.clear();
    const v = virtualizerRef.current;
    for (const node of batch) {
      if (node.isConnected) {
        v.measureElement(node);
      }
    }
  }, []);

  const rowMeasureRef = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      pendingMeasureNodesRef.current.add(node);
      if (measureRafRef.current !== null || typeof window === 'undefined') return;
      measureRafRef.current = window.requestAnimationFrame(flushPendingMeasurements);
    },
    [flushPendingMeasurements]
  );

  useEffect(() => {
    return () => {
      if (measureRafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = null;
      }
      pendingMeasureNodesRef.current.clear();
    };
  }, []);

  const prevColsRef = useRef(cols);
  useEffect(() => {
    if (prevColsRef.current === cols) return;
    prevColsRef.current = cols;
    const rafId = window.requestAnimationFrame(() => {
      const el = containerRef.current;
      if (!el || el.clientWidth <= 0) return;
      virtualizer.measure();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [cols, virtualizer]);

  useEffect(() => {
    if (!controllerRef) return;
    controllerRef.current = {
      scrollToIndex: (itemIndex: number) => {
        if (items.length === 0) return;
        const clampedItem = Math.max(0, Math.min(items.length - 1, Math.trunc(itemIndex)));
        const targetRow = Math.floor(clampedItem / cols);
        virtualizer.scrollToIndex(targetRow, { align: 'start', behavior: 'auto' });
      },
    };
    return () => {
      if (controllerRef.current) {
        controllerRef.current = null;
      }
    };
  }, [controllerRef, items.length, cols, virtualizer]);

  const virtualRows = virtualizer.getVirtualItems();
  const totalHeight = Math.max(0, virtualizer.getTotalSize() - layout.gapY);

  return (
    <div
      ref={containerRef}
      data-virtualized="true"
      className={`relative w-full ${className}`.trim()}
      style={{ height: `${totalHeight}px`, overflowAnchor: 'none' }}
    >
      {virtualRows.map((virtualRow) => {
        const startIdx = virtualRow.index * cols;
        const rowItems = items.slice(startIdx, startIdx + cols);
        const yOffset = virtualRow.start - virtualizer.options.scrollMargin;
        const hasElevatedItem =
          isItemElevated &&
          rowItems.some((item, offset) => isItemElevated(item, startIdx + offset));

        return (
          <div
            key={virtualRow.key}
            data-index={virtualRow.index}
            ref={rowMeasureRef}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${yOffset}px)`,
              paddingBottom: `${layout.gapY}px`,
              zIndex: hasElevatedItem ? 30 : undefined,
            }}
          >
            {cols === 1 ? (
              renderItem(rowItems[0], startIdx)
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  columnGap: `${layout.gapX}px`,
                }}
              >
                {rowItems.map((item, offset) => {
                  const itemIndex = startIdx + offset;
                  return (
                    <React.Fragment key={getItemKey(item, itemIndex)}>
                      {renderItem(item, itemIndex)}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function UnvirtualizedInner<T>(props: VirtualizedCollectionProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const controllerRef = props.controllerRef;
    if (!controllerRef) return;
    controllerRef.current = {
      scrollToIndex: (itemIndex: number) => {
        const container = containerRef.current;
        if (!container || props.items.length === 0) return;
        const clampedItem = Math.max(0, Math.min(props.items.length - 1, Math.trunc(itemIndex)));
        const targetEl = container.querySelector<HTMLElement>(`[data-item-index="${clampedItem}"]`);
        const scrollEl = props.scrollElementRef?.current ?? findScrollParent(container);
        if (!targetEl || !scrollEl) return;
        const targetRect = targetEl.getBoundingClientRect();
        const scrollRect = scrollEl.getBoundingClientRect();
        const top = Math.max(0, Math.round(targetRect.top - scrollRect.top + scrollEl.scrollTop));
        scrollEl.scrollTo({ top, behavior: 'auto' });
      },
    };
    return () => {
      if (controllerRef.current) {
        controllerRef.current = null;
      }
    };
  }, [props.controllerRef, props.items.length, props.scrollElementRef]);

  return (
    <div
      ref={containerRef}
      data-virtualized="false"
      className={props.unvirtualizedClassName || props.className || ''}
    >
      {props.items.map((item, index) => (
        <div key={props.getItemKey(item, index)} data-item-index={index} className="min-w-0">
          {props.renderItem(item, index)}
        </div>
      ))}
    </div>
  );
}

export function VirtualizedCollection<T>(props: VirtualizedCollectionProps<T>) {
  const threshold = props.virtualizeThreshold ?? 60;
  if (props.items.length <= threshold) {
    return <UnvirtualizedInner {...props} />;
  }

  return <VirtualizedInner {...props} isVirtualized={true} />;
}
