import type { ReactNode } from "react";
import { retroAudio } from "../../audio/chiptune";
import type { CinemaSceneKind } from "../../engine/cinemaModel";
import type { DialogueLine, StoryScene, VocabItem } from "../../types/story";
import type { FuriganaMode } from "../../utils/furigana";
import { chunkByVocab } from "../../utils/readingText";
import { RubyText } from "../RubyText";
import type { CinemaPhase } from "./stageActor";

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
}: CaptionBarProps) {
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
        <div className="cine-cap-ja">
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

  return <div className="cine-caption">{caption}</div>;
}
