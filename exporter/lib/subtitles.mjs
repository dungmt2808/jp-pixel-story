/**
 * Subtitles of a video, from what the player showed: each voice event carries its line's caption (web
 * engine/stageRuntime.ts captionOf: the words with their furigana, the translation, a song's lyric cues), and its
 * clip says when and how long. Written beside the MP4:
 *
 *   <out>.ja.srt       Japanese as read (漢字)
 *   <out>.ja-kana.srt  Japanese with each reading after its word (漢字(かんじ)): for players without ruby
 *   <out>.ja.vtt       Japanese with <ruby> readings (WebVTT draws them over the words)
 *   <out>.vi.srt / <out>.vi.vtt  the Vietnamese translation
 *
 * A cue lasts from its line's start to its end, held a little longer (HOLD_MS) when the next line leaves time, so a
 * short line can be read; a song's line is one cue per lyric, from its `at` to the next lyric.
 *
 * Karaoke: a caption with mora times (`kara`, web engine/karaoke.ts) gets WebVTT timestamps inside its Japanese cue
 * (`お<00:00:01.240>月<00:00:01.400>さま`), so a player that styles `:past` / `:future` lights it as the MP4 does.
 */

const HOLD_MS = 700; // a caption stays up to this long after its clip when nothing follows at once
const GAP_MS = 40; // and never runs into the next cue

/**
 * one caption's text in a format: "plain" 漢字, "kana" 漢字(かんじ), "ruby" <ruby>漢字<rt>かんじ</rt></ruby> (VTT).
 * `karaoke` ({kara, clipMs, startMs, endMs}): "ruby" with a timestamp wherever the next mora starts inside the cue.
 */
export function captionText(ja, how, karaoke = null) {
  const segs = (ja ?? []).map((s) => ({ ...s, t: s.t.replace(/<<[a-z0-9]+:(.*?)>>/g, "$1") }));
  let last = karaoke ? karaoke.startMs : 0;
  const mark = (sec) => {
    if (!karaoke || typeof sec !== "number" || !Number.isFinite(sec)) return "";
    const ms = Math.round(karaoke.clipMs + sec * 1000);
    if (ms <= last || ms >= karaoke.endMs) return "";
    last = ms;
    return `<${stamp(ms, ".")}>`;
  };
  return segs
    .map((s, i) => {
      const times = karaoke?.kara?.[i] ?? [];
      if (!s.r || s.r === s.t) {
        if (how !== "ruby") return s.t;
        return [...s.t].map((ch, j) => mark(times[j]) + escVtt(ch)).join("");
      }
      if (how === "kana") return `${s.t}(${s.r})`;
      if (how === "ruby") return `${mark(times[0])}<ruby>${escVtt(s.t)}<rt>${escVtt(s.r)}</rt></ruby>`;
      return s.t;
    })
    .join("")
    .replace(/<<[a-z0-9]+:(.*?)>>/g, "$1") // highlights (<<v1:約束>>) show their words
    .trim();
}

function escVtt(t) {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * The cues of a video: voice events with captions, placed like the audio (perfMs − t0), in order.
 * @returns {{startMs:number, endMs:number, ja:{t:string,r?:string}[], vi:string, speaker?:string, lineId?:string, kara?:number[][], clipMs?:number}[]}
 */
export function buildCues(events, t0, endMs = Infinity) {
  const raw = [];
  for (const ev of events) {
    if (ev.type !== "voice" || !ev.caption || typeof ev.perfMs !== "number") continue;
    const start = Math.max(0, Math.round(ev.perfMs - t0));
    const dur = Math.max(300, Math.round((ev.durationSec ?? 1.5) * 1000));
    const cap = ev.caption;
    if (Array.isArray(cap.lyrics) && cap.lyrics.length) {
      const lyrics = [...cap.lyrics].sort((a, b) => a.at - b.at);
      lyrics.forEach((l, k) => {
        const s = start + Math.round(l.at * 1000);
        const e = k + 1 < lyrics.length ? start + Math.round(lyrics[k + 1].at * 1000) : start + dur;
        if (e > s) raw.push({ startMs: s, endMs: e, ja: l.ja, vi: l.vi, speaker: l.speaker, lineId: ev.lineId, sung: true, kara: l.kara, clipMs: start });
      });
    } else {
      raw.push({ startMs: start, endMs: start + dur, ja: cap.ja, vi: cap.vi, speaker: cap.speaker, lineId: ev.lineId, kara: cap.kara, clipMs: start });
    }
  }
  raw.sort((a, b) => a.startMs - b.startMs);
  const cues = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    const next = raw[i + 1]?.startMs ?? endMs;
    const end = Math.min(c.sung ? c.endMs : c.endMs + HOLD_MS, next - GAP_MS, endMs);
    if (end - c.startMs < 200 || !(captionText(c.ja, "plain") || c.vi)) continue;
    cues.push({ ...c, endMs: end });
  }
  return cues;
}

function stamp(ms, sep) {
  const t = Math.max(0, Math.round(ms));
  const h = Math.floor(t / 3600000);
  const m = Math.floor((t % 3600000) / 60000);
  const s = Math.floor((t % 60000) / 1000);
  const f = t % 1000;
  const two = (n) => String(n).padStart(2, "0");
  return `${two(h)}:${two(m)}:${two(s)}${sep}${String(f).padStart(3, "0")}`;
}

/** SRT of the cues: lang "ja" (plain or kana) or "vi" */
export function toSrt(cues, lang, how = "plain") {
  const blocks = [];
  for (const c of cues) {
    const text = lang === "vi" ? c.vi : captionText(c.ja, how);
    if (!text) continue;
    blocks.push(`${blocks.length + 1}\n${stamp(c.startMs, ",")} --> ${stamp(c.endMs, ",")}\n${text}\n`);
  }
  return blocks.join("\n");
}

/** WebVTT of the cues: Japanese with <ruby> readings and the speaker as a voice span, or the Vietnamese */
export function toVtt(cues, lang) {
  const out = ["WEBVTT", ""];
  for (const c of cues) {
    const karaoke = Array.isArray(c.kara) ? { kara: c.kara, clipMs: c.clipMs ?? c.startMs, startMs: c.startMs, endMs: c.endMs } : null;
    const text = lang === "vi" ? escVtt(c.vi ?? "") : captionText(c.ja, "ruby", karaoke);
    if (!text) continue;
    const who = c.speaker ? `<v ${escVtt(c.speaker).replace(/[<>]/g, "")}>` : "";
    out.push(`${stamp(c.startMs, ".")} --> ${stamp(c.endMs, ".")}`, `${who}${text}`, "");
  }
  return out.join("\n");
}

/** the five subtitle files of `<out>.mp4`: {file: text} */
export function subtitleFiles(outPath, cues) {
  const base = outPath.replace(/\.mp4$/i, "");
  return {
    [`${base}.ja.srt`]: toSrt(cues, "ja", "plain"),
    [`${base}.ja-kana.srt`]: toSrt(cues, "ja", "kana"),
    [`${base}.ja.vtt`]: toVtt(cues, "ja"),
    [`${base}.vi.srt`]: toSrt(cues, "vi"),
    [`${base}.vi.vtt`]: toVtt(cues, "vi"),
  };
}
