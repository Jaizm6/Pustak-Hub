/**
 * Pure UI motion & rendering audit helpers.
 * Ensures progress fills animate only on the compositor (transform: scaleX/scaleY)
 * and provides static checks for keyframe properties, backdrop-filter on lists,
 * and transition-all regressions.
 */

export function toProgressScale(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(1, percent / 100));
}

export function extractKeyframeProperties(css: string): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const keyframeHeader = /@keyframes\s+([a-zA-Z0-9_-]+)\s*\{/g;
  let match: RegExpExecArray | null;

  while ((match = keyframeHeader.exec(css)) !== null) {
    const name = match[1];
    let depth = 1;
    let i = keyframeHeader.lastIndex;
    const bodyStart = i;
    while (i < css.length && depth > 0) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}') depth -= 1;
      i += 1;
    }
    const body = css.slice(bodyStart, Math.max(bodyStart, i - 1));
    const props = new Set<string>();
    const propRegex = /(?:^|[;{\s])([a-z-]+)\s*:/gm;
    let propMatch: RegExpExecArray | null;
    while ((propMatch = propRegex.exec(body)) !== null) {
      const prop = propMatch[1].trim().toLowerCase();
      if (prop && prop !== 'from' && prop !== 'to') {
        props.add(prop);
      }
    }
    result[name] = Array.from(props).sort();
  }

  return result;
}

export function findDisallowedKeyframeProps(
  css: string,
  allowed: ReadonlySet<string> = new Set(['transform', 'opacity'])
): Array<{ keyframe: string; property: string }> {
  const parsed = extractKeyframeProperties(css);
  const violations: Array<{ keyframe: string; property: string }> = [];
  for (const [keyframe, props] of Object.entries(parsed)) {
    for (const property of props) {
      if (!allowed.has(property)) {
        violations.push({ keyframe, property });
      }
    }
  }
  return violations;
}

export function findBackdropFilterClasses(source: string): number[] {
  const lines = source.split(/\r?\n/);
  const hits: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    // Ignore comments explaining intentional absence
    if (/^\s*(\*|\/\/|{\/\*)/.test(line)) continue;
    if (/\bbackdrop-blur(?:-[a-z0-9]+)?\b|\bbackdrop-filter\s*:/.test(line)) {
      hits.push(i + 1);
    }
  }
  return hits;
}

export function findTransitionAllClasses(source: string): number[] {
  const lines = source.split(/\r?\n/);
  const hits: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (/\btransition-all\b/.test(lines[i])) {
      hits.push(i + 1);
    }
  }
  return hits;
}
