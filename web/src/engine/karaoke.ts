/**
 * Karaoke by mora: a caption lights up as its voice says it, mora by mora (furigana included), on the same clock as
 * the mouths (the playing clip's own time; the virtual clock when recording), so a video shows it frame-exact.
 *
 * Timing, best first:
 *   1. `moras` — the onset of every mora of the clip ("0.10:コ 0.24:ン 0.31:ニ …", seconds into the clip : the
 *      mora, from VOICEVOX's audio_query: lipsync.py `mora_string`; a song's from its sung phonemes). The caption's
 *      own morae (its kana and furigana) are counted; as many as the voice said, mora k lights at onset k, else
 *      each lights at the same share of the voice's.
 *   2. `mouth` — a line voiced before `moras` existed, or by other means (lipsync.py: Rhubarb / loudness): its
 *      morae are spread over the time the mouth moves (closures longer than a pause are left out).
 *   Neither: no karaoke (the caption shows as before).
 *
 * A long line's caption page or a song's lyric shows from its `at` to the next one's: `window` keeps the timing to
 * that part of the clip. Pure (the DOM side is karaokeDom.ts): the same line gives the same times.
 */
import type { RubySegment, RubyTextValue } from "../types/story";
import { parseRuby } from "../utils/ruby";
import { parseMouth } from "./lipSync";

export interface MoraMark {
  t: number;
  /** the mora as the voice said it (VOICEVOX katakana), or the phoneme a song sang */
  kana: string;
}

export interface KaraokeTiming {
  moras?: string;
  mouth?: string;
}

/** a caption segment with the time each of its characters starts being said (s into the clip), per code point */
export interface KaraokeSeg extends RubySegment {
  base: number[];
  read: number[];
}

/** A mouth closed at least this long is a pause between words, not a consonant (ん, っ, m / b / p are shorter). */
export const PAUSE_SEC = 0.12;
/** a character that is not written in kana (no furigana given) is counted as this many morae */
const GUESS_MORAE = 2;

const moraCache = new Map<string, MoraMark[]>();

export function parseMoras(text: string | undefined | null): MoraMark[] {
  if (!text) return [];
  const hit = moraCache.get(text);
  if (hit) return hit;
  const out: MoraMark[] = [];
  for (const tok of text.trim().split(/\s+/)) {
    const i = tok.indexOf(":");
    const t = Number(i < 0 ? tok : tok.slice(0, i));
    if (Number.isFinite(t) && t >= 0) out.push({ t, kana: i < 0 ? "" : tok.slice(i + 1) });
  }
  out.sort((a, b) => a.t - b.t);
  moraCache.set(text, out);
  return out;
}

const SMALL_KANA = new Set([..."ゃゅょぁぃぅぇぉゎゕゖャュョァィゥェォヮ"]);
const KANA = /^[ぁ-ゖゝゞァ-ヺー-ヾ]$/u;
/** opening brackets light with what follows them, other silent characters with what came before */
const OPENING = new Set([..."「『（(【〈《［[〔｛{“‘"]);

/** morae of one character: 1 a kana (ー, っ and ん included), 0 a small kana (it joins the one before) or a mark,
 * null a character written without its reading (kanji, Latin, digits) */
export function charMorae(ch: string): number | null {
  if (SMALL_KANA.has(ch)) return 0;
  if (KANA.test(ch)) return 1;
  if (/^[\s\p{P}\p{S}]$/u.test(ch) || ch === "・") return 0;
  return null;
}

/** morae of a text; `exact` false when some characters had to be guessed (no furigana for them) */
export function moraeOf(text: string): { n: number; exact: boolean } {
  let n = 0;
  let exact = true;
  for (const ch of text) {
    const m = charMorae(ch);
    if (m === null) {
      n += GUESS_MORAE;
      exact = false;
    } else n += m;
  }
  return { n, exact };
}

/** the stretches of a mouth timeline the voice speaks in, inside [from, to) */
export function voicedSpans(mouth: string | undefined, from = 0, to = Infinity): [number, number][] {
  const marks = parseMouth(mouth);
  // the speech: from the first open mouth to the closure after the last (the clip's silence around it is none)
  const first = marks.findIndex((m) => m.shape !== "n");
  let last = -1;
  for (let i = marks.length - 1; i >= 0; i--) {
    if (marks[i].shape !== "n") {
      last = i;
      break;
    }
  }
  if (first < 0 || last + 1 >= marks.length) return [];
  const spans: [number, number][] = [];
  for (let i = first; i <= last; i++) {
    const a = Math.max(from, marks[i].t);
    const b = Math.min(to, marks[i + 1].t);
    if (b <= a) continue;
    // a short closure inside a word (ん, っ, the lips of m / b / p) is still speech; a longer one is a pause
    if (marks[i].shape === "n" && marks[i + 1].t - marks[i].t >= PAUSE_SEC) continue;
    const end = spans[spans.length - 1];
    if (end && Math.abs(end[1] - a) < 1e-6) end[1] = b;
    else spans.push([a, b]);
  }
  return spans;
}

/** onsets of `count` morae spread over the voiced spans */
function spreadOver(spans: [number, number][], count: number): number[] {
  const total = spans.reduce((s, [a, b]) => s + (b - a), 0);
  if (total <= 0 || count <= 0) return [];
  const out: number[] = [];
  let si = 0;
  let before = 0; // voiced seconds before spans[si]
  for (let k = 0; k < count; k++) {
    const at = (k / count) * total;
    // a mora due right at the end of a stretch starts the next one (after the pause, not before it)
    while (si < spans.length - 1 && before + (spans[si][1] - spans[si][0]) <= at + 1e-9) {
      before += spans[si][1] - spans[si][0];
      si++;
    }
    out.push(Math.round((spans[si][0] + (at - before)) * 1000) / 1000);
  }
  return out;
}

/** when each of the caption's `count` morae starts, from the line's timing inside the window; null: no timing */
function onsets(timing: KaraokeTiming, count: number, exact: boolean, from: number, to: number): number[] | null {
  if (count <= 0) return null;
  const said = parseMoras(timing.moras).filter((m) => m.t >= from - 1e-6 && m.t < to);
  if (said.length) {
    if (exact && said.length === count) return said.map((m) => m.t);
    return Array.from({ length: count }, (_, k) => said[Math.min(said.length - 1, Math.floor((k * said.length) / count))].t);
  }
  const spread = spreadOver(voicedSpans(timing.mouth, from, to), count);
  return spread.length ? spread : null;
}

/**
 * The caption `jaRuby` with the time each character (and each character of its furigana) starts being said,
 * or null when the line has no timing (no `moras`, no `mouth`) or nothing to say.
 */
export function karaokeOf(
  jaRuby: RubyTextValue | undefined,
  timing: KaraokeTiming | null | undefined,
  window: [number, number] = [0, Infinity]
): KaraokeSeg[] | null {
  if (!timing || (!timing.moras && !timing.mouth)) return null;
  const segs = parseRuby(jaRuby ?? "");
  let count = 0;
  let exact = true;
  for (const s of segs) {
    const m = moraeOf(s.r ?? s.t);
    count += m.n;
    exact &&= m.exact;
  }
  const at = onsets(timing, count, exact, window[0], window[1]);
  if (!at) return null;
  let k = 0; // the next mora
  let prev = at[0];
  const next = () => at[Math.min(k, at.length - 1)];
  const take = (n: number) => {
    const t = next();
    k += n;
    prev = t;
    return t;
  };
  // a mark lights with the mora before it; an opening bracket (and what follows it) with the mora after it
  const silent = (ch: string) => {
    if (OPENING.has(ch)) prev = next();
    return prev;
  };
  return segs.map((s) => {
    const base: number[] = [];
    const read: number[] = [];
    if (s.r) {
      const start = k;
      for (const ch of s.r) {
        const m = charMorae(ch);
        if (m === null) read.push(take(GUESS_MORAE));
        else if (m === 1) read.push(take(1));
        else read.push(silent(ch));
      }
      const n = k - start;
      const chars = [...s.t];
      chars.forEach((_, j) => base.push(at[Math.min(at.length - 1, start + Math.floor((j * n) / chars.length))]));
    } else {
      for (const ch of s.t) {
        const m = charMorae(ch);
        if (m === null) base.push(take(GUESS_MORAE));
        else if (m === 1) base.push(take(1));
        else base.push(silent(ch));
      }
    }
    return { ...s, base, read };
  });
}

/** A piece of the caption's text as the page shows it: words (base) or a furigana (rt). */
export interface TextChunk {
  text: string;
  kind: "base" | "rt";
}

/**
 * The time of every character of the shown text, chunk by chunk (code points): the page's text is the caption's
 * words in order (maybe cut into spans and phrases), each furigana right after its words. A character the caption
 * does not have (a page that changed under it) takes the time of the one before.
 */
export function chunkTimes(chunks: TextChunk[], segs: KaraokeSeg[]): number[][] {
  const chars: string[] = [];
  const times: number[] = [];
  const segOf: number[] = [];
  segs.forEach((s, i) => {
    [...s.t].forEach((ch, j) => {
      chars.push(ch);
      times.push(s.base[j] ?? s.base[s.base.length - 1] ?? 0);
      segOf.push(i);
    });
  });
  let bi = 0;
  let seg = -1;
  let prev = times[0] ?? 0;
  return chunks.map((c) => {
    const out: number[] = [];
    if (c.kind === "rt") {
      const read = segs[seg]?.read ?? [];
      [...c.text].forEach((_, j) => {
        const t = read[j] ?? read[read.length - 1] ?? prev;
        out.push(t);
      });
      return out;
    }
    for (const ch of c.text) {
      let hit = -1;
      for (let a = bi; a < Math.min(chars.length, bi + 4); a++) {
        if (chars[a] === ch) {
          hit = a;
          break;
        }
      }
      if (hit < 0) {
        out.push(prev);
        continue;
      }
      bi = hit + 1;
      seg = segOf[hit];
      prev = times[hit];
      out.push(prev);
    }
    return out;
  });
}

/** how many leading characters are being said or have been at `t` */
export function sungPrefix(times: number[], t: number): number {
  let k = 0;
  while (k < times.length && times[k] <= t + 1e-6) k++;
  return k;
}

/** per caption segment, when it starts being said (subtitles: WebVTT karaoke timestamps) */
export function segmentStarts(segs: KaraokeSeg[]): number[] {
  return segs.map((s) => Math.min(s.base[0] ?? Infinity, s.read[0] ?? Infinity));
}
