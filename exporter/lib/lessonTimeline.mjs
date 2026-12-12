/**
 * A lesson's timeline as the player played it: when each scene starts and ends, each line (its clip's length, who
 * says it, its words), each mini-game (from its start to the player's last move), the music. Compiled from the
 * page's story events (window.__JP_STORY_EVENTS__, on the exporter's virtual clock) and its outline
 * (window.__JP_OUTLINE__, web/src/engine/storyOutline.ts): measured, never re-computed, so it is the MP4's own
 * timeline. export_video.mjs puts it in its report (`timeline`, also in --check mode); the MCP tool lesson_timeline
 * and タヌ Studio's ⏱ Timeline show it, and lesson_preview(line=…) seeks to one of its lines.
 */

const sec = (ms) => Math.round(ms) / 1000;

/** the words of a caption (parseRuby segments or a plain string), without readings */
export function captionWords(caption) {
  const ja = caption?.ja;
  if (Array.isArray(ja)) return ja.map((s) => (typeof s === "string" ? s : s?.t ?? "")).join("");
  return typeof ja === "string" ? ja : "";
}

/**
 * @param {object} p
 * @param {Array<{type:string, perfMs:number, sceneIdx?:number, lineId?:string, durationSec?:number, phase?:string,
 *   theme?:string, caption?:object}>} p.events
 * @param {number} p.t0 the virtual performance.now() of the video's frame 0
 * @param {{scenes: Array<{id:string, title:string, lines:string[], game:{type:string,hint:string}|null, gameLines:string[]}>}|null} p.outline
 * @param {number} p.lessonSec where the lesson ends (before the end card)
 * @param {Array<{theme:string, offsetMs:number, durationMs:number}>} [p.bgm] buildBgmPlan's segments
 */
export function compileTimeline({ events, t0, outline, lessonSec, bgm = [] }) {
  const at = (e) => Math.max(0, e.perfMs - t0);
  const endMs = Math.round(lessonSec * 1000);
  const outlined = outline?.scenes ?? [];
  const scenes = [];
  let cur = null;
  const close = (ms) => {
    if (!cur) return;
    cur.end = sec(ms);
    cur.sec = sec(ms - cur.start * 1000);
    if (cur.game && cur.game.end === null) cur.game.end = cur.end;
    if (cur.game) cur.game.sec = Math.round((cur.game.end - cur.game.start) * 1000) / 1000;
  };
  for (const e of [...events].filter((x) => typeof x.perfMs === "number").sort((a, b) => a.perfMs - b.perfMs)) {
    if (e.type === "scene") {
      close(at(e));
      const o = outlined[e.sceneIdx] ?? null;
      cur = { idx: e.sceneIdx, id: o?.id ?? `scene${e.sceneIdx}`, title: o?.title ?? "", start: sec(at(e)), end: null, sec: null, lines: [], game: null };
      scenes.push(cur);
    } else if (e.type === "voice" && cur) {
      const o = outlined[cur.idx];
      const kind = o?.lines.includes(e.lineId) ? "line" : o?.gameLines.includes(e.lineId) ? "game" : "other";
      cur.lines.push({
        id: e.lineId ?? null,
        kind,
        start: sec(at(e)),
        sec: Math.round((e.durationSec ?? 0) * 1000) / 1000,
        ...(e.caption?.speaker ? { speaker: e.caption.speaker } : {}),
        ja: captionWords(e.caption),
        ...(e.caption?.vi ? { vi: e.caption.vi } : {}),
      });
    } else if (e.type === "phase" && cur) {
      const o = outlined[cur.idx];
      if (e.phase === "interact") cur.game = { type: o?.game?.type ?? "", hint: o?.game?.hint ?? "", start: sec(at(e)), end: null, sec: null };
      else if (e.phase === "done" && cur.game && cur.game.end === null) cur.game.end = sec(at(e));
    }
  }
  close(endMs);
  return {
    durationSec: sec(endMs),
    scenes,
    bgm: bgm.map((b) => ({ theme: b.theme, start: sec(b.offsetMs), end: sec(b.offsetMs + b.durationMs) })),
    // every line of the outline that never played (a scene skipped, a game that never ended)
    unplayed: outlined.flatMap((o, i) => {
      const said = new Set(scenes.filter((s) => s.idx === i).flatMap((s) => s.lines.map((l) => l.id)));
      return o.lines.filter((id) => !said.has(id)).map((id) => `${o.id}/${id}`);
    }),
  };
}

const clock = (s) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};

/** the timeline as lines of text: what an agent reads (lesson_timeline) and `export_video.mjs --check` prints */
export function timelineText(tl, { maxWords = 28 } = {}) {
  const out = [`${clock(tl.durationSec)} in ${tl.scenes.length} scene(s)`];
  for (const s of tl.scenes) {
    out.push(`${clock(s.start)} ▸ scene ${s.idx} ${s.id}${s.title ? ` "${s.title}"` : ""} — ${s.sec.toFixed(1)} s`);
    const rows = [
      ...s.lines.map((l) => ({ t: l.start, text: `${l.id}${l.kind === "game" ? " (game)" : ""} ${l.speaker ? `${l.speaker}: ` : ""}${l.ja.length > maxWords ? `${l.ja.slice(0, maxWords)}…` : l.ja} (${l.sec.toFixed(1)} s)` })),
      ...(s.game ? [{ t: s.game.start, text: `🎮 ${s.game.type}${s.game.hint ? ` "${s.game.hint}"` : ""} (${s.game.sec.toFixed(1)} s)` }] : []),
    ].sort((a, b) => a.t - b.t);
    for (const r of rows) out.push(`  ${clock(r.t)} ${r.text}`);
  }
  if (tl.unplayed?.length) out.push(`never played: ${tl.unplayed.join(", ")}`);
  return out.join("\n");
}
