/**
 * Smart Furigana helpers (no DOM):
 *  - "all"   : show ruby on every kanji compound
 *  - "smart" : hide ruby on elementary N5 kanji the learner already knows; keep ruby on N4+ kanji
 *  - "off"   : hide all furigana
 */
import type { RubySegment } from "../types/story";

export type FuriganaMode = "all" | "smart" | "off";

const KANJI_CHAR_RE = /[\u4e00-\u9faf]/;
const KANJI_GLOBAL_RE = /[\u4e00-\u9faf]/g;

/** Standard JLPT N5 Kanji set (~110 core characters). */
export const N5_KANJI: ReadonlySet<string> = new Set([
  // Numbers & counting
  "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "百", "千", "万",
  // Time & calendar
  "日", "月", "火", "水", "木", "金", "土", "年", "週", "時", "間", "分", "半", "今", "前", "後", "午", "毎",
  // Direction & adjectives
  "上", "下", "左", "右", "中", "大", "小", "長", "高", "安", "新", "古", "多", "少", "外", "内", "北", "南", "東", "西",
  // People & school
  "人", "男", "女", "子", "供", "父", "母", "友", "先", "生", "学", "校", "名", "本", "語",
  // Core verbs & things
  "話", "言", "読", "聞", "書", "見", "食", "飲", "買", "売", "行", "来", "帰", "出", "入", "会", "休", "立", "歩", "走", "持", "待", "物",
  // Daily life & nature
  "車", "電", "駅", "道", "店", "社", "国", "天", "雨", "雪", "花", "山", "川", "田", "海", "口", "目", "耳", "手", "足",
  "力", "何", "誰", "白", "黒", "赤", "青", "円", "気", "魚", "肉", "茶", "空", "木", "林", "森", "犬", "猫", "家", "町",
]);

/** Returns true iff `text` contains >= 1 kanji and every kanji character in `text` is in `knownSet`. */
export function isKnownKanjiSegment(text: string, knownSet: ReadonlySet<string> = N5_KANJI): boolean {
  if (!KANJI_CHAR_RE.test(text)) return false;
  const matches = text.match(KANJI_GLOBAL_RE);
  if (!matches || matches.length === 0) return false;
  return matches.every((ch) => knownSet.has(ch));
}

export function shouldShowRuby(
  seg: Pick<RubySegment, "t" | "r">,
  mode: boolean | FuriganaMode,
  knownSet: ReadonlySet<string> = N5_KANJI
): boolean {
  if (!seg.r) return false;
  if (mode === false || mode === "off") return false;
  if (mode === true || mode === "all") return true;
  return !isKnownKanjiSegment(seg.t, knownSet);
}

export function nextFuriganaMode(mode: FuriganaMode): FuriganaMode {
  if (mode === "all") return "smart";
  if (mode === "smart") return "off";
  return "all";
}

export function furiganaShortLabel(mode: FuriganaMode): string {
  if (mode === "smart") return "ふ N4+";
  if (mode === "off") return "ふ OFF";
  return "ふ 全";
}
