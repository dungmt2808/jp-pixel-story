/**
 * Voice credits of a lesson: VOICEVOX asks every published work to credit each voice as "VOICEVOX:<character>".
 * The table (src/data/voicevox_characters.json) is the one mcp-server/lesson_package.py reads, and this walks the same
 * voiced objects as tts_spec.iter_story_lines, so the line under the player and a package's CREDITS.md agree.
 */
import table from "../data/voicevox_characters.json";

export interface VoiceCredit {
  credit: string;
  character: string | null;
  roles: string[];
  lines: number;
  speakerIds: number[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** every voiced object of a story.json (tts_spec.iter_story_lines) */
export function voicedObjects(story: unknown): Obj[] {
  const out: Obj[] = [];
  if (!isObj(story)) return out;
  const push = (v: unknown) => {
    if (isObj(v)) out.push(v);
  };
  for (const sc of arr(story.scenes)) {
    if (!isObj(sc)) continue;
    arr(sc.lines).forEach(push);
    if (isObj(sc.minigame)) for (const c of arr(sc.minigame.choices)) if (isObj(c)) push(c.responseLine);
    if (isObj(sc.people)) for (const p of Object.values(sc.people)) if (isObj(p) && isObj(p.onTap)) push(p.onTap.line);
    const inter = sc.interaction;
    if (isObj(inter)) {
      push(inter.doneLine);
      arr(inter.doneLines).forEach(push);
      for (const s of arr(inter.spots)) if (isObj(s)) push(s.line);
      for (const it of arr(inter.items)) if (isObj(it)) push(it.line);
      arr(inter.stepLines).forEach(push);
    }
  }
  if (isObj(story.reading)) arr(story.reading.sentences).forEach(push);
  return out;
}

const styles = (table as unknown as { styles: Record<string, [string, string]> }).styles;

/** the VOICEVOX characters a story's clips use, most lines first (lesson_package.voice_credits) */
export function voiceCredits(story: unknown): VoiceCredit[] {
  const voices = isObj(story) && isObj(story.voices) ? story.voices : {};
  const byChar = new Map<string, VoiceCredit & { clips: Set<string> }>();
  for (const line of voicedObjects(story)) {
    if (typeof line.audioUrl !== "string" || !line.audioUrl) continue;
    const hasText = [line.ttsText, line.jaPlain, line.ja, line.jaRuby].some((t) => typeof t === "string" && t);
    if (!hasText) continue;
    const voiceKey = typeof line.voice === "string" ? line.voice : "narrator";
    const cfg = isObj(voices[voiceKey]) ? (voices[voiceKey] as Obj) : { speakerId: 13 };
    const labelOf = (key: string) => (isObj(voices[key]) ? (voices[key] as Obj).label : undefined);
    // the line's voice, then the voices that sing along on its clip (a song's `singers`); a song's caption label
    // ("みんな ♪") is no role: its voice's name is
    const sung = Array.isArray(line.lyrics);
    const heard: [number, unknown][] = [[Number(line.speakerId ?? cfg.speakerId ?? 13), (!sung && line.speakerLabel) || labelOf(voiceKey) || line.voice]];
    if (isObj(line.singers)) for (const [who, sid] of Object.entries(line.singers)) heard.push([Number(sid), labelOf(who) || who]);
    for (const [id, label] of heard) {
      if (!Number.isFinite(id)) continue;
      const known = styles[String(id)];
      const character = known ? known[0] : null;
      const key = character ?? `#${id}`;
      let e = byChar.get(key);
      if (!e) {
        e = {
          credit: character ? `VOICEVOX:${character}` : `VOICEVOX (speaker ${id})`,
          character,
          roles: [],
          lines: 0,
          speakerIds: [],
          clips: new Set(),
        };
        byChar.set(key, e);
      }
      if (!e.speakerIds.includes(id)) e.speakerIds.push(id);
      const role = String(label ?? "").replace(/\s*\(.*\)\s*$/, "").trim();
      if (role && !e.roles.includes(role)) e.roles.push(role);
      e.clips.add(line.audioUrl);
    }
  }
  return [...byChar.values()]
    .map(({ clips, ...rest }) => ({ ...rest, lines: clips.size }))
    .sort((a, b) => b.lines - a.lines || (a.credit < b.credit ? -1 : a.credit > b.credit ? 1 : 0));
}

export const VOICEVOX_TERMS_URL = (table as { terms: string }).terms;
