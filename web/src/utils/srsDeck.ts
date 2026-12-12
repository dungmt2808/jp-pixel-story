/**
 * Personal Spaced-Repetition Deck (SM-2) + Anki TSV Exporter (no Romaji).
 */
import type { VocabItem } from "../types/story";

export type SrsGrade = "again" | "good" | "easy";

export interface SrsCard {
  id: string;
  storyId: string;
  storyTitle?: string;
  word: string;
  reading: string;
  hanViet?: string;
  level: string;
  partOfSpeech?: string;
  meaningVi: string;
  note?: string;
  exampleJa?: string;
  exampleVi?: string;
  addedAt: number;
  reps: number;
  intervalDays: number;
  ease: number;
  dueAt: number;
}

const STORAGE_KEY = "jp-pixel-srs-deck";
const DAY_MS = 24 * 60 * 60 * 1000;

export function srsCardId(storyId: string, vocabId: string): string {
  return `${storyId}:${vocabId}`;
}

export function createSrsCard(
  vocab: VocabItem,
  ctx: { storyId: string; storyTitle?: string; exampleJa?: string; exampleVi?: string },
  now = Date.now()
): SrsCard {
  return {
    id: srsCardId(ctx.storyId, vocab.id),
    storyId: ctx.storyId,
    storyTitle: ctx.storyTitle,
    word: vocab.word,
    reading: vocab.reading,
    hanViet: vocab.hanViet,
    level: vocab.level ?? "",
    partOfSpeech: vocab.partOfSpeech,
    meaningVi: vocab.meaningVi,
    note: vocab.note,
    exampleJa: ctx.exampleJa,
    exampleVi: ctx.exampleVi,
    addedAt: now,
    reps: 0,
    intervalDays: 0,
    ease: 2.5,
    dueAt: now,
  };
}

/** Deterministic SM-2 scheduling step. */
export function reviewSrsCard(card: SrsCard, grade: SrsGrade, now = Date.now()): SrsCard {
  let reps = card.reps;
  let ease = card.ease;
  let intervalDays = card.intervalDays;

  if (grade === "again") {
    reps = 0;
    intervalDays = 1;
    ease = Math.max(1.3, Math.round((ease - 0.2) * 100) / 100);
  } else if (grade === "good") {
    reps += 1;
    intervalDays = reps === 1 ? 1 : reps === 2 ? 6 : Math.max(1, Math.round(intervalDays * ease));
  } else {
    reps += 1;
    intervalDays = reps === 1 ? 4 : Math.max(1, Math.round(intervalDays * ease * 1.3));
    ease = Math.min(3.0, Math.round((ease + 0.15) * 100) / 100);
  }

  return {
    ...card,
    reps,
    ease,
    intervalDays,
    dueAt: now + intervalDays * DAY_MS,
  };
}

export function isCardDue(card: SrsCard, now = Date.now()): boolean {
  return card.dueAt <= now;
}

export function toggleSrsCard(deck: SrsCard[], card: SrsCard): { deck: SrsCard[]; saved: boolean } {
  const exists = deck.some((c) => c.id === card.id);
  if (exists) {
    return { deck: deck.filter((c) => c.id !== card.id), saved: false };
  }
  return { deck: [card, ...deck], saved: true };
}

function escapeTsvField(val: string | undefined): string {
  return (val ?? "").replace(/[\t\r\n]+/g, " ").trim();
}

/** Format saved deck into Anki-importable UTF-8 TSV (strictly zero Romaji). */
export function formatAnkiTsv(cards: SrsCard[]): string {
  const lines = [
    "#separator:tab",
    "#html:false",
    "#columns:Word\tReading\tHanViet\tMeaningVi\tExampleJa\tExampleVi\tTags",
  ];
  for (const c of cards) {
    const tags = ["jp-pixel-story", c.level || "", c.storyId || ""].filter(Boolean).join(" ");
    lines.push(
      [
        escapeTsvField(c.word),
        escapeTsvField(c.reading),
        escapeTsvField(c.hanViet),
        escapeTsvField(c.meaningVi),
        escapeTsvField(c.exampleJa),
        escapeTsvField(c.exampleVi),
        escapeTsvField(tags),
      ].join("\t")
    );
  }
  return lines.join("\n") + "\n";
}

export function loadSrsDeck(): SrsCard[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SrsCard[]) : [];
  } catch {
    return [];
  }
}

export function saveSrsDeck(cards: SrsCard[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
  } catch {
    // private mode or full quota
  }
}
