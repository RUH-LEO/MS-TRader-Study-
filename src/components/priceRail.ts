interface RailLabel { index: number; y: number; height: number }

/** Input order sets visibility priority; actual chart Y sets vertical order. */
export function placePriceRail(labels: readonly RailLabel[], height: number, maxLabels = Infinity) {
  const pad = 3, gap = 4;
  const kept: RailLabel[] = [];
  let used = 2 * pad - gap;
  for (const label of labels) {
    if (kept.length >= maxLabels) break;
    if (!Number.isFinite(label.y) || label.y < 0 || label.y > height ||
        !Number.isFinite(label.height) || label.height <= 0 ||
        used + label.height + gap > height) continue;
    used += label.height + gap;
    kept.push(label);
  }
  kept.sort((a, b) => a.y - b.y || a.index - b.index);
  let floor = pad;
  const rows = kept.map(label => {
    const top = Math.max(floor, label.y - label.height / 2);
    floor = top + label.height + gap;
    return { ...label, top };
  });
  let ceiling = height - pad;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    row.top = Math.min(row.top, ceiling - row.height);
    ceiling = row.top - gap;
  }
  return rows;
}
