import type { DayKey, HolidayTextLayout, ScheduleHoliday } from '../data/types';

export const DAY_KEY_ORDER: readonly DayKey[] = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;

export const DAY_FULL_LABELS: Record<DayKey, string> = {
  mon: 'Thứ 2',
  tue: 'Thứ 3',
  wed: 'Thứ 4',
  thu: 'Thứ 5',
  fri: 'Thứ 6',
  sat: 'Thứ 7',
  sun: 'Chủ Nhật',
};

export interface ResolvedHolidayBlock {
  /** All source holiday IDs that were merged into this visual block */
  ids: string[];
  /** Primary holiday ID (first source entry in this merged block) */
  primaryId: string;
  /** Zero-based starting column index (0 = Mon .. 6 = Sun) */
  startCol: number;
  /** Zero-based ending column index, inclusive */
  endCol: number;
  /** Number of consecutive columns spanned (>= 1) */
  colSpan: number;
  startDay: DayKey;
  endDay: DayKey;
  days: DayKey[];
  label: string;
  layout: HolidayTextLayout;
}

export function resolveHolidayLayout(value: unknown): HolidayTextLayout {
  return value === 'horizontal' ? 'horizontal' : 'vertical';
}

/**
 * Split holiday text into display lines based on chosen layout:
 * - 'vertical' (default): 1 word per line (matches Fanpage poster style, e.g. Ngày / Văn / Hoá / Việt / Nam)
 * - 'horizontal': preserve natural horizontal wording (and any manual line breaks)
 */
export function getHolidayDisplayLines(
  label: string,
  layout: HolidayTextLayout = 'vertical'
): string[] {
  const trimmed = label.trim();
  if (!trimmed) return [];
  if (layout === 'vertical') {
    return trimmed.split(/\s+/).filter(Boolean);
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function formatHolidayDisplayText(
  label: string,
  layout: HolidayTextLayout = 'vertical'
): string {
  return getHolidayDisplayLines(label, layout).join('\n');
}

export function isValidDayKey(value: unknown): value is DayKey {
  return typeof value === 'string' && (DAY_KEY_ORDER as readonly string[]).includes(value);
}

export function getDayIndex(dayKey: DayKey): number {
  return DAY_KEY_ORDER.indexOf(dayKey);
}

export function normalizeHolidayLabel(label: string): string {
  return label
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('vi-VN');
}

/**
 * Sanitize raw holiday entries from CMS / form input.
 * Ensures valid day keys, startDay <= endDay, and non-empty labels.
 */
export function sanitizeHolidays(raw: unknown): ScheduleHoliday[] {
  if (!Array.isArray(raw)) return [];
  const result: ScheduleHoliday[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<ScheduleHoliday>;
    if (!isValidDayKey(rec.startDay) || !isValidDayKey(rec.endDay)) continue;

    const label = String(rec.label ?? '').trim();
    if (!label) continue;

    const sIdx = getDayIndex(rec.startDay);
    const eIdx = getDayIndex(rec.endDay);
    const minIdx = Math.min(sIdx, eIdx);
    const maxIdx = Math.max(sIdx, eIdx);

    let id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `holiday-${i + 1}`;
    while (seenIds.has(id)) {
      id = `${id}-${i + 1}`;
    }
    seenIds.add(id);

    result.push({
      id,
      startDay: DAY_KEY_ORDER[minIdx],
      endDay: DAY_KEY_ORDER[maxIdx],
      label,
      layout: resolveHolidayLayout(rec.layout),
    });
  }

  return result;
}

/**
 * Resolve weekly holiday definitions into non-overlapping visual column blocks.
 *
 * Rules:
 * - Each holiday covers startDay..endDay (inclusive, automatically normalized if reversed).
 * - Consecutive days belonging to the same holiday range OR sharing the exact same
 *   normalized label are merged into ONE single multi-column block (colSpan >= 2).
 * - Adjacent holiday days with DIFFERENT labels remain separate full-height blocks
 *   so neither holiday title is lost.
 * - If input entries ever overlap on a day, later entries win cleanly on that day so
 *   rendered HTML tables and Canvas posters never break or overlap.
 */
export function resolveHolidayBlocks(holidays?: ScheduleHoliday[]): ResolvedHolidayBlock[] {
  const clean = sanitizeHolidays(holidays);
  if (!clean.length) return [];

  const dayAssignments: Array<{
    id: string;
    label: string;
    normLabel: string;
    layout: HolidayTextLayout;
  } | null> = Array.from({ length: DAY_KEY_ORDER.length }, () => null);

  for (const h of clean) {
    const startIdx = getDayIndex(h.startDay);
    const endIdx = getDayIndex(h.endDay);
    const normLabel = normalizeHolidayLabel(h.label);
    const layout = resolveHolidayLayout(h.layout);
    for (let col = startIdx; col <= endIdx; col++) {
      dayAssignments[col] = {
        id: h.id,
        label: h.label,
        normLabel,
        layout,
      };
    }
  }

  const blocks: ResolvedHolidayBlock[] = [];
  let col = 0;
  while (col < DAY_KEY_ORDER.length) {
    const current = dayAssignments[col];
    if (!current) {
      col++;
      continue;
    }

    const ids: string[] = [current.id];
    let endCol = col;

    while (endCol + 1 < DAY_KEY_ORDER.length) {
      const next = dayAssignments[endCol + 1];
      if (!next) break;
      const sameSource = next.id === current.id;
      const sameLabel = next.normLabel === current.normLabel;
      if (!sameSource && !sameLabel) break;

      if (!ids.includes(next.id)) {
        ids.push(next.id);
      }
      endCol++;
    }

    const days = DAY_KEY_ORDER.slice(col, endCol + 1) as DayKey[];
    blocks.push({
      ids,
      primaryId: ids[0],
      startCol: col,
      endCol,
      colSpan: endCol - col + 1,
      startDay: DAY_KEY_ORDER[col],
      endDay: DAY_KEY_ORDER[endCol],
      days,
      label: current.label,
      layout: current.layout,
    });

    col = endCol + 1;
  }

  return blocks;
}

export function getHolidayBlockCoveringCol(
  blocks: ResolvedHolidayBlock[],
  colIdx: number
): ResolvedHolidayBlock | undefined {
  return blocks.find((b) => colIdx >= b.startCol && colIdx <= b.endCol);
}

export function getHolidayDaysSet(blocks: ResolvedHolidayBlock[]): Set<DayKey> {
  const set = new Set<DayKey>();
  for (const block of blocks) {
    for (const day of block.days) {
      set.add(day);
    }
  }
  return set;
}

export function formatHolidayDayRange(startDay: DayKey, endDay: DayKey): string {
  const sIdx = getDayIndex(startDay);
  const eIdx = getDayIndex(endDay);
  if (sIdx < 0 || eIdx < 0) return '';
  const minDay = DAY_KEY_ORDER[Math.min(sIdx, eIdx)];
  const maxDay = DAY_KEY_ORDER[Math.max(sIdx, eIdx)];
  if (minDay === maxDay) return DAY_FULL_LABELS[minDay];
  return `${DAY_FULL_LABELS[minDay]} – ${DAY_FULL_LABELS[maxDay]}`;
}

/**
 * Find any existing holiday entries that overlap the candidate [startDay, endDay] range.
 */
export function findOverlappingHolidays(
  holidays: ScheduleHoliday[],
  startDay: DayKey,
  endDay: DayKey,
  excludeId?: string
): Array<{ holiday: ScheduleHoliday; days: DayKey[] }> {
  const sIdx = Math.min(getDayIndex(startDay), getDayIndex(endDay));
  const eIdx = Math.max(getDayIndex(startDay), getDayIndex(endDay));
  if (sIdx < 0 || eIdx < 0) return [];

  const overlaps: Array<{ holiday: ScheduleHoliday; days: DayKey[] }> = [];
  for (const h of sanitizeHolidays(holidays)) {
    if (excludeId && h.id === excludeId) continue;
    const hs = getDayIndex(h.startDay);
    const he = getDayIndex(h.endDay);
    const oStart = Math.max(sIdx, hs);
    const oEnd = Math.min(eIdx, he);
    if (oStart <= oEnd) {
      overlaps.push({
        holiday: h,
        days: DAY_KEY_ORDER.slice(oStart, oEnd + 1) as DayKey[],
      });
    }
  }
  return overlaps;
}

/**
 * Sort holidays chronologically (Mon -> Sun) and coalesce adjacent/touching entries
 * that share the same normalized label into a single contiguous range.
 */
export function normalizeAndCoalesceHolidays(holidays: ScheduleHoliday[]): ScheduleHoliday[] {
  const clean = sanitizeHolidays(holidays).sort(
    (a, b) => getDayIndex(a.startDay) - getDayIndex(b.startDay)
  );
  const merged: ScheduleHoliday[] = [];

  for (const h of clean) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      getDayIndex(prev.endDay) + 1 >= getDayIndex(h.startDay) &&
      normalizeHolidayLabel(prev.label) === normalizeHolidayLabel(h.label)
    ) {
      const maxEnd = Math.max(getDayIndex(prev.endDay), getDayIndex(h.endDay));
      prev.endDay = DAY_KEY_ORDER[maxEnd];
    } else {
      merged.push({ ...h });
    }
  }

  return merged;
}
