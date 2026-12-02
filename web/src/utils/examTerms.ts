import type { StoryCatalogEntry } from "../types/catalog";

export interface ExamGroup {
  key: string;
  term: string;
  levelLabel: string;
  items: StoryCatalogEntry[];
}

export function shortLevel(level: string): string {
  return level.replace(/^JLPT\s*/i, "").split("·")[0].trim() || level;
}

export function extractExamTerm(
  item: Pick<StoryCatalogEntry, "id" | "level" | "titleJa">
): string {
  const dotIdx = item.level.indexOf("·");
  if (dotIdx >= 0) {
    const afterDot = item.level.slice(dotIdx + 1).trim();
    if (afterDot) return afterDot;
  }

  const mmYyyy =
    item.level.match(/(\d{2}\/\d{4})/) ?? item.titleJa.match(/(\d{2}\/\d{4})/);
  if (mmYyyy) return mmYyyy[1];

  const paren = item.titleJa.match(/\(([^()]+)\)\s*$/);
  if (paren && paren[1].trim()) return paren[1].trim();

  const year =
    item.level.match(/\b((?:19|20)\d{2})\b/) ??
    item.titleJa.match(/\b((?:19|20)\d{2})\b/);
  if (year) return year[1];

  return "Khác";
}

export function formatExamTermTitle(levelLabel: string, term: string): string {
  if (/^\d{2}\/\d{4}$/.test(term)) return `JLPT ${levelLabel} · Kỳ tháng ${term}`;
  if (/^\d{4}$/.test(term)) return `JLPT ${levelLabel} · Đề năm ${term}`;
  if (/^LĐ/i.test(term)) return `JLPT ${levelLabel} · Đề luyện ${term}`;
  return `JLPT ${levelLabel} · ${term}`;
}

export function examEyebrow(term: string): string {
  return /^LĐ/i.test(term) ? "Đề thi thử" : "Đề thi chính thức";
}

export function groupJlptExams(stories: StoryCatalogEntry[]): ExamGroup[] {
  const map = new Map<string, ExamGroup>();
  for (const s of stories) {
    if (s.category !== "jlpt") continue;
    const term = extractExamTerm(s);
    const levelLabel = shortLevel(s.level);
    const key = `${levelLabel}::${term}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        term,
        levelLabel,
        items: [],
      });
    }
    map.get(key)!.items.push(s);
  }
  return [...map.values()];
}
