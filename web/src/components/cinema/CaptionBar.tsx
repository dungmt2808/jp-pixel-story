import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { retroAudio } from "../../audio/chiptune";
import type { CinemaSceneKind } from "../../engine/cinemaModel";
import type { DialogueLine, StoryScene, VocabItem } from "../../types/story";
import type { FuriganaMode } from "../../utils/furigana";
import { chunkByVocab } from "../../utils/readingText";
import { RubyText } from "../RubyText";
import type { CinemaPhase } from "./stageActor";

/** the smallest the caption's text is shrunk to (× its size) before it may be cut */
export const MIN_CAPTION_FIT = 0.6;

/**
 * Shrink a caption's text (`--cap-fit`: 1, 0.95, … ≥ MIN_CAPTION_FIT) until it fits its box. The box has a fixed
 * height in a video (`record`) and in portrait, where a long line (two lines of Japanese, a Vietnamese line that
 * wraps) used to be cut; in the landscape app the box grows with its text, so it always fits at 1.
 * Layout is synchronous: the same line in the same box gives the same scale (the exporter's frames are deterministic).
 * Returns the scale and whether the text fits at it.
 */
export function fitCaption(box: HTMLElement | null, inner: HTMLElement | null): { fit: number; fits: boolean } | null {
  if (!box || !inner) return null;
  const cs = getComputedStyle(box);
  const roomH = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const roomW = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const fits = () => inner.scrollHeight <= roomH + 0.5 && inner.scrollWidth <= roomW + 0.5;
  let fit = 1;
  box.style.setProperty("--cap-fit", "1");
  while (!fits() && fit > MIN_CAPTION_FIT + 1e-6) {
    fit = Math.max(MIN_CAPTION_FIT, Math.round((fit - 0.05) * 100) / 100);
    box.style.setProperty("--cap-fit", String(fit));
  }
  const ok = fits();
  box.dataset.fit = String(fit);
  box.dataset.fits = ok ? "1" : "0";
  return { fit, fits: ok };
}

interface CaptionBarProps {
  currentScene: StoryScene;
  kind: CinemaSceneKind;
  phase: CinemaPhase;
  checkedCount: number;
  activeLine: DialogueLine | null;
  furiganaMode: FuriganaMode;
  recordMode: boolean;
  vocab: VocabItem[];
  savedVocabIds: Set<string>;
  onReplayLine: (line: DialogueLine) => void;
  onPickVocab: (item: VocabItem, line: DialogueLine) => void;
  onOpenReading: () => void;
  onOpenDictation: () => void;
  onOpenCard: () => void;
  onReplayStory: () => void;
  /** the Japanese line's element: the stage lights it up as the voice says it (karaoke, engine/karaokeDom.ts) */
  jaRef?: Ref<HTMLDivElement>;
}

export function CaptionBar({
  currentScene,
  kind,
  phase,
  checkedCount,
  activeLine,
  furiganaMode,
  recordMode,
  vocab,
  savedVocabIds,
  onReplayLine,
  onPickVocab,
  onOpenReading,
  onOpenDictation,
  onOpenCard,
  onReplayStory,
  jaRef,
}: CaptionBarProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const refit = useCallback(() => void fitCaption(boxRef.current, innerRef.current), []);
  // after every render (a new line, a lyric, furigana or JA·VI toggled) and when the player is resized or a font loads
  useLayoutEffect(refit);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(refit) : null;
    ro?.observe(box);
    document.fonts?.addEventListener?.("loadingdone", refit);
    return () => {
      ro?.disconnect();
      document.fonts?.removeEventListener?.("loadingdone", refit);
    };
  }, [refit]);
  const labels = currentScene.outroLabels ?? {};
  const choicePrompt =
    kind === "checklist" && phase === "ready" && checkedCount === 0 ? currentScene.minigame?.prompt : undefined;

  let caption: ReactNode = null;

  if (choicePrompt) {
    caption = <div className="cine-cap-hint">{choicePrompt.toLocaleUpperCase("vi-VN")}</div>;
  } else if (kind === "outro" && phase === "ready") {
    caption = (
      <>
        {currentScene.summary && (
          <div className="cine-cap-summary">
            <RubyText segments={currentScene.summary} showFurigana={furiganaMode} />
          </div>
        )}
        <div className="cine-cap-actions">
          <button type="button" className="cine-btn" onClick={() => { retroAudio.playClick(); onOpenReading(); }}>
            {labels.reading ?? "📖 ĐỌC BÀI & LÀM QUIZ →"}
          </button>
          <button type="button" className="cine-btn ghost" onClick={() => { retroAudio.playClick(); onOpenDictation(); }}>
            {labels.dictation ?? "🎧 NGHE CHÉP"}
          </button>
          <button type="button" className="cine-btn ghost" onClick={() => { retroAudio.playClick(); onOpenCard(); }}>
            {labels.card ?? "THẺ NHÂN VẬT"}
          </button>
          <button type="button" className="cine-btn ghost" onClick={() => { retroAudio.playClick(); onReplayStory(); }}>
            {labels.replay ?? "↺ XEM LẠI"}
          </button>
        </div>
      </>
    );
  } else if (activeLine) {
    const chunks = !recordMode && vocab.length > 0 ? chunkByVocab(activeLine.jaRuby, vocab) : null;
    const vocabById = new Map(vocab.map((v) => [v.id, v]));

    caption = (
      <>
        <div className="cine-cap-head">
          {activeLine.speakerLabel && <div className="cine-cap-speaker">{activeLine.speakerLabel}</div>}
          {!recordMode && activeLine.audioUrl && (
            <button
              type="button"
              className="cine-replay-btn"
              title="Nghe lại câu này (R)"
              onClick={() => onReplayLine(activeLine)}
            >
              ↺ Nghe lại
            </button>
          )}
        </div>
        <div className="cine-cap-ja" ref={jaRef} data-line={activeLine.id}>
          {chunks ? (
            chunks.map((ch, idx) => {
              const item = ch.vocabId ? vocabById.get(ch.vocabId) : undefined;
              if (!item) {
                return <RubyText key={idx} segments={ch.segs} showFurigana={furiganaMode} />;
              }
              const saved = savedVocabIds.has(item.id);
              return (
                <button
                  key={idx}
                  type="button"
                  className={`cine-vocab-hit ${saved ? "saved" : ""}`}
                  title={`${item.word} (${item.meaningVi}) — Bấm để xem & lưu thẻ SRS`}
                  onClick={() => onPickVocab(item, activeLine)}
                >
                  <RubyText segments={ch.segs} showFurigana={furiganaMode} />
                </button>
              );
            })
          ) : (
            <RubyText segments={activeLine.jaRuby} showFurigana={furiganaMode} phrases />
          )}
        </div>
        <div className="cine-cap-vi">{activeLine.vi}</div>
      </>
    );
  } else if (currentScene.instruction && kind !== "intro") {
    caption = <div className="cine-cap-hint">{currentScene.instruction.toLocaleUpperCase("vi-VN")}</div>;
  }

  return (
    <div className="cine-caption" ref={boxRef}>
      <div className="cine-cap-fit" ref={innerRef}>
        {caption}
      </div>
    </div>
  );
}
