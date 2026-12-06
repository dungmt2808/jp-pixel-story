/**
 * Caption pages: a line too long for a fixed caption box (a video, the 9:16 player) is shown in two or three parts,
 * each while the voice says it, instead of one caption shrunk until it is hard to read (×0.6 on a phone).
 *
 * The Japanese is cut only at punctuation outside 「」 (a sentence end first, then 、, then a space), into parts of
 * about the same length; the Vietnamese at the matching sentence when both have as many, else at the clause or the
 * word nearest the same share of the text. A part shows from the pause the voice makes at its cut: the share of the
 * line's morae said before it, placed on the line's mouth timeline (lipsync.py: "0.10:a … 2.07:n 2.62:a") and
 * moved onto the nearest pause there. The parts are `LyricCue`s, so the caption follows them on the voice's clock
 * exactly as it follows a song's lyrics (engine/lyrics.ts). Pure: the same line gives the same parts.
 */
import type { DialogueLine, LyricCue } from "../types/story";

/** When a line is split (plain Japanese characters / Vietnamese characters) and how long a part may be. */
export interface PageBudget {
  /** split a line longer than this … */
  ja: number;
  vi: number;
  /** … into parts of about this length */
  jaPage: number;
  viPage: number;
}

/** measured on every lesson's captions: longer lines shrank below ×0.8 (9:16) / ×0.85 (a 16:10 video) */
export const PAGE_BUDGET: Record<"portrait" | "landscape", PageBudget> = {
  portrait: { ja: 36, vi: 92, jaPage: 30, viPage: 80 },
  landscape: { ja: 48, vi: 125, jaPage: 44, viPage: 110 },
};

const MAX_PAGES = 3;
const SENTENCE_END = new Set(["。", "！", "？", "!", "?"]);
const CLAUSE_END = new Set(["、", "，", ","]);
const OPEN = new Set(["「", "『", "（", "(", "【"]);
const CLOSE = new Set(["」", "』", "）", ")", "】"]);
const SMALL_KANA = new Set([..."ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ"]);

interface Unit {
  /** the jaRuby source of this unit ("{今日|きょう}" or one character) */
  src: string;
  /** what it shows (the base text) and what it is read as */
  base: string;
  reading: string;
}

/** a jaRuby string as units: a {base|reading} group is one unit, every other character one */
function units(jaRuby: string): Unit[] {
  const out: Unit[] = [];
  const re = /\{([^|{}]*)\|([^{}]*)\}/g;
  let i = 0;
  for (let m = re.exec(jaRuby); m; m = re.exec(jaRuby)) {
    for (const ch of jaRuby.slice(i, m.index)) out.push({ src: ch, base: ch, reading: ch });
    out.push({ src: m[0], base: m[1], reading: m[2] });
    i = m.index + m[0].length;
  }
  for (const ch of jaRuby.slice(i)) out.push({ src: ch, base: ch, reading: ch });
  return out;
}

const isSpace = (s: string) => /^\s$/.test(s);
const plainLen = (us: Unit[]) => us.reduce((n, u) => n + (isSpace(u.base) ? 0 : [...u.base].length), 0);
/** morae said: kana of the readings, small kana joining the one before, punctuation and spaces silent */
const moraeOf = (us: Unit[]) =>
  us.reduce((n, u) => n + [...u.reading].filter((c) => /[぀-ヿ]/.test(c) && !SMALL_KANA.has(c) && c !== "ー").length, 0);

interface Cut {
  /** units before the cut */
  at: number;
  /** 0 a sentence end, 1 a clause, 2 a space */
  strength: number;
}

/** where a line may be cut: after punctuation outside brackets (or after the bracket closing right after it) */
function cutsOf(us: Unit[]): Cut[] {
  const cuts: Cut[] = [];
  let depth = 0;
  for (let i = 0; i < us.length - 1; i++) {
    const b = us[i].base;
    if (OPEN.has(b)) depth++;
    else if (CLOSE.has(b)) depth = Math.max(0, depth - 1);
    let strength = -1;
    if (depth === 0 && SENTENCE_END.has(b)) strength = 0;
    else if (depth === 0 && CLAUSE_END.has(b)) strength = 1;
    else if (depth === 0 && isSpace(b)) strength = 2;
    else if (depth === 0 && CLOSE.has(b) && i > 0 && SENTENCE_END.has(us[i - 1].base)) strength = 0;
    if (strength < 0) continue;
    // a cut takes the spaces and closing marks that follow with it
    let at = i + 1;
    while (at < us.length && (isSpace(us[at].base) || (CLOSE.has(us[at].base) && depth === 0 && strength < 2))) at++;
    if (at >= us.length) continue;
    if (cuts.length && cuts[cuts.length - 1].at === at) cuts[cuts.length - 1].strength = Math.min(cuts[cuts.length - 1].strength, strength);
    else cuts.push({ at, strength });
  }
  return cuts;
}

function choose<T>(items: T[], k: number, from = 0): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  for (let i = from; i <= items.length - k; i++) for (const rest of choose(items, k - 1, i + 1)) out.push([items[i], ...rest]);
  return out;
}

/** the n-1 cuts that make the most even parts (a sentence end preferred, a bare space last) */
function bestCuts(us: Unit[], cuts: Cut[], n: number): Cut[] | null {
  if (cuts.length < n - 1) return null;
  const total = plainLen(us);
  let best: Cut[] | null = null;
  let bestCost = Infinity;
  for (const pick of choose(cuts, n - 1)) {
    const bounds = [0, ...pick.map((c) => c.at), us.length];
    let cost = 0;
    for (let i = 0; i < n; i++) {
      const len = plainLen(us.slice(bounds[i], bounds[i + 1]));
      if (len < 4) cost += 1e6; // never a part of a word or two
      cost += ((len - total / n) / total) ** 2;
    }
    cost += pick.reduce((s, c) => s + [0, 0.012, 0.05][c.strength], 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = pick;
    }
  }
  return best && bestCost < 1e5 ? best : null;
}

/** sentence ends of a Vietnamese caption (an index after the punctuation and its space) */
function viCandidates(vi: string): { at: number; strength: number }[] {
  const out: { at: number; strength: number }[] = [];
  // never inside quotes ('cuộc sống kiểu Nhật', "…", “…”, 「…」): Vietnamese writes no apostrophes, so ' and " toggle
  let quoted = 0;
  let straight: Record<string, boolean> = { "'": false, '"': false };
  for (let i = 0; i < vi.length - 1; i++) {
    const c = vi[i];
    if ("“‘「『(".includes(c)) quoted++;
    else if ("”’」』)".includes(c)) quoted = Math.max(0, quoted - 1);
    else if (c === "'" || c === '"') straight = { ...straight, [c]: !straight[c] };
    if (vi[i + 1] !== " " || quoted > 0 || straight["'"] || straight['"']) continue;
    const strength = /[.!?…]/.test(c) ? 0 : /[,;:—–]/.test(c) ? 1 : 2;
    let at = i + 1;
    while (at < vi.length && vi[at] === " ") at++;
    if (at < vi.length) out.push({ at, strength });
  }
  return out;
}

/** cut the Vietnamese where the Japanese is cut: the same sentence, or the clause / word nearest the same share */
export function splitVi(vi: string, shares: number[], jaSentenceIdx: (number | null)[], jaSentenceEnds = -1): string[] | null {
  const cands = viCandidates(vi);
  // the sentences match one to one only when both have as many (a translation may join or split sentences)
  const viSentences = cands.filter((c) => c.strength === 0);
  const aligned = viSentences.length === jaSentenceEnds;
  const picks: number[] = [];
  let last = 0;
  for (let k = 0; k < shares.length; k++) {
    const sIdx = jaSentenceIdx[k];
    let at: number | null = null;
    if (aligned && sIdx !== null && sIdx < viSentences.length && viSentences[sIdx].at > last) at = viSentences[sIdx].at;
    if (at === null) {
      const target = shares[k] * vi.length;
      let bestCost = Infinity;
      for (const c of cands) {
        if (c.at <= last + 3) continue;
        const cost = Math.abs(c.at - target) / vi.length + [0, 0.03, 0.16][c.strength];
        if (cost < bestCost) {
          bestCost = cost;
          at = c.at;
        }
      }
    }
    if (at === null || at >= vi.length - 3) return null;
    picks.push(at);
    last = at;
  }
  const bounds = [0, ...picks, vi.length];
  return bounds.slice(0, -1).map((b, i) => vi.slice(b, bounds[i + 1]).trim());
}

function parseMouth(mouth: string | undefined): { t: number; shape: string }[] {
  if (!mouth) return [];
  return mouth
    .trim()
    .split(/\s+/)
    .map((tok) => {
      const [t, shape] = tok.split(":");
      return { t: Number(t), shape: shape ?? "n" };
    })
    .filter((m) => Number.isFinite(m.t));
}

/** when the voice reaches each cut: its share of the morae on the voiced span, moved onto the nearest pause */
export function pageTimes(line: Pick<DialogueLine, "mouth" | "durationSec">, moraShares: number[]): number[] | null {
  const marks = parseMouth(line.mouth);
  const voiced = marks.filter((m) => m.shape !== "n");
  if (voiced.length) {
    const start = voiced[0].t;
    const end = marks[marks.length - 1].t;
    // a pause: the mouth shut for 0.2 s or more between two voiced marks
    const pauses: number[] = [];
    for (let i = 0; i < marks.length - 1; i++) {
      if (marks[i].shape === "n" && marks[i].t > start && marks[i + 1].t - marks[i].t >= 0.2) pauses.push(marks[i].t);
    }
    let last = 0;
    const out: number[] = [];
    for (const share of moraShares) {
      const est = start + share * (end - start);
      let at = est;
      let bestD = 1.0; // a pause within a second of the estimate
      for (const p of pauses) {
        const d = Math.abs(p - est);
        if (p > last && d < bestD) {
          bestD = d;
          at = p;
        }
      }
      at = Math.round(Math.max(last + 0.3, at) * 100) / 100;
      out.push(at);
      last = at;
    }
    return out;
  }
  if (line.durationSec && line.durationSec > 0) {
    return moraShares.map((s) => Math.round(s * line.durationSec! * 100) / 100);
  }
  return null;
}

/**
 * The parts a long line is shown in (cues timed on its voice), or null to show it whole: short enough, not a string
 * of jaRuby, no place to cut, or no voice to time the parts on.
 */
export function captionPages(line: DialogueLine | null | undefined, budget: PageBudget): LyricCue[] | null {
  if (!line || typeof line.jaRuby !== "string" || line.lyrics?.length) return null;
  const us = units(line.jaRuby);
  const jaLen = plainLen(us);
  const vi = (line.vi ?? "").trim();
  if (jaLen <= budget.ja && vi.length <= budget.vi) return null;
  const n = Math.min(MAX_PAGES, Math.max(2, Math.ceil(jaLen / budget.jaPage), Math.ceil(vi.length / budget.viPage)));
  const cuts = cutsOf(us);
  let picked: Cut[] | null = null;
  for (let k = n; k >= 2 && !picked; k--) picked = bestCuts(us, cuts, k);
  if (!picked) return null;
  const bounds = [0, ...picked.map((c) => c.at), us.length];
  const parts = bounds.slice(0, -1).map((b, i) => us.slice(b, bounds[i + 1]));
  const totalMorae = Math.max(1, moraeOf(us));
  const shares: number[] = [];
  const moraShares: number[] = [];
  const sentenceIdx: (number | null)[] = [];
  let len = 0;
  let morae = 0;
  for (let i = 0; i < parts.length - 1; i++) {
    len += plainLen(parts[i]);
    morae += moraeOf(parts[i]);
    shares.push(len / Math.max(1, jaLen));
    moraShares.push(morae / totalMorae);
    // a cut at the end of the k-th sentence (0-based) meets the k-th sentence end of the Vietnamese
    const before = us.slice(0, bounds[i + 1]);
    const sentencesBefore = before.filter((u) => SENTENCE_END.has(u.base)).length;
    sentenceIdx.push(picked[i].strength === 0 ? sentencesBefore - 1 : null);
  }
  const viParts = vi ? splitVi(vi, shares, sentenceIdx, cuts.filter((c) => c.strength === 0).length) : parts.map(() => "");
  if (!viParts) return null;
  const times = pageTimes(line, moraShares);
  if (!times) return null;
  return parts.map((p, i) => ({
    at: i === 0 ? 0 : times[i - 1],
    jaRuby: p.map((u) => u.src).join("").trim(),
    vi: viParts[i],
  }));
}

/** the parts of each line, made once (a line object is never changed while it plays) */
const memo = new WeakMap<object, Map<PageBudget, LyricCue[] | null>>();
export function captionPagesOf(line: DialogueLine | null | undefined, budget: PageBudget): LyricCue[] | null {
  if (!line) return null;
  let byBudget = memo.get(line);
  if (!byBudget) memo.set(line, (byBudget = new Map()));
  if (!byBudget.has(budget)) byBudget.set(budget, captionPages(line, budget));
  return byBudget.get(budget) ?? null;
}
