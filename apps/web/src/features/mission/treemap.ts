export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Weighted {
  value: number;
}

function worst(row: readonly number[], side: number): number {
  const sum = row.reduce((total, value) => total + value, 0);
  if (sum === 0 || side === 0) return Number.POSITIVE_INFINITY;
  const max = Math.max(...row);
  const min = Math.min(...row);
  const s2 = side * side;
  const sum2 = sum * sum;
  return Math.max((s2 * max) / sum2, sum2 / (s2 * min));
}

/**
 * Squarified treemap (Bruls, Huizing, van Wijk): lays items out in rows along
 * the shorter side so tiles stay close to square and labels stay readable.
 * Returns rectangles in the input order.
 */
export function squarify<T extends Weighted>(items: readonly T[], bounds: Rect, padding = 2): (T & { rect: Rect })[] {
  const total = items.reduce((sum, item) => sum + Math.max(item.value, 0), 0);
  if (items.length === 0 || total <= 0 || bounds.w <= 0 || bounds.h <= 0) return [];
  const scale = (bounds.w * bounds.h) / total;
  const order = items
    .map((item, index) => ({ item, index, area: Math.max(item.value, 0) * scale }))
    .filter((entry) => entry.area > 0)
    .sort((a, b) => b.area - a.area);
  const placed: { index: number; rect: Rect }[] = [];
  let free: Rect = { ...bounds };
  let row: typeof order = [];

  const layoutRow = (entries: typeof order) => {
    const sum = entries.reduce((total, entry) => total + entry.area, 0);
    const horizontal = free.w >= free.h;
    const thickness = horizontal ? sum / free.h : sum / free.w;
    let offset = 0;
    for (const entry of entries) {
      const length = entry.area / thickness;
      placed.push({
        index: entry.index,
        rect: horizontal
          ? { x: free.x, y: free.y + offset, w: thickness, h: length }
          : { x: free.x + offset, y: free.y, w: length, h: thickness },
      });
      offset += length;
    }
    free = horizontal
      ? { x: free.x + thickness, y: free.y, w: free.w - thickness, h: free.h }
      : { x: free.x, y: free.y + thickness, w: free.w, h: free.h - thickness };
  };

  for (const entry of order) {
    const side = Math.min(free.w, free.h);
    const candidate = [...row, entry];
    if (row.length === 0 || worst(candidate.map((item) => item.area), side) <= worst(row.map((item) => item.area), side)) {
      row = candidate;
    } else {
      layoutRow(row);
      row = [entry];
    }
  }
  if (row.length) layoutRow(row);

  const byIndex = new Map(placed.map((entry) => [entry.index, entry.rect]));
  return items.flatMap((item, index) => {
    const rect = byIndex.get(index);
    if (!rect) return [];
    const pad = Math.min(padding, rect.w / 4, rect.h / 4);
    return [{ ...item, rect: { x: rect.x + pad, y: rect.y + pad, w: Math.max(0, rect.w - pad * 2), h: Math.max(0, rect.h - pad * 2) } }];
  });
}
