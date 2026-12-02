import { useState } from "react";
import type { DialogueLine } from "../../types/story";
import type { FuriganaMode } from "../../utils/furigana";
import { formatAnkiTsv, isCardDue, reviewSrsCard, type SrsCard, type SrsGrade } from "../../utils/srsDeck";
import { RubyText } from "../RubyText";
import type { TranscriptEntry } from "./useScenePlayback";

interface TranscriptDrawerProps {
  tab: "transcript" | "srs";
  onChangeTab: (tab: "transcript" | "srs") => void;
  onClose: () => void;
  entries: TranscriptEntry[];
  activeLineId?: string;
  furiganaMode: FuriganaMode;
  showVi: boolean;
  onReplayLine: (line: DialogueLine) => void;
  deck: SrsCard[];
  onUpdateDeck: (next: SrsCard[]) => void;
}

function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: "text/tab-separated-values;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function TranscriptDrawer({
  tab,
  onChangeTab,
  onClose,
  entries,
  activeLineId,
  furiganaMode,
  showVi,
  onReplayLine,
  deck,
  onUpdateDeck,
}: TranscriptDrawerProps) {
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false);

  const dueCards = deck.filter((c) => isCardDue(c));
  const activeReviewCard = reviewingId ? deck.find((c) => c.id === reviewingId) ?? null : null;

  const gradeCard = (card: SrsCard, grade: SrsGrade) => {
    const updated = reviewSrsCard(card, grade);
    const nextDeck = deck.map((c) => (c.id === card.id ? updated : c));
    onUpdateDeck(nextDeck);
    setFlipped(false);
    const nextDue = nextDeck.find((c) => c.id !== card.id && isCardDue(c));
    setReviewingId(nextDue ? nextDue.id : null);
  };

  return (
    <div className="cine-drawer-backdrop" onClick={onClose}>
      <div className="cine-drawer" role="dialog" aria-label="Hội thoại và Thẻ SRS" onClick={(e) => e.stopPropagation()}>
        <div className="cine-drawer-head">
          <div className="cine-drawer-tabs">
            <button
              type="button"
              className={`cine-drawer-tab ${tab === "transcript" ? "on" : ""}`}
              onClick={() => onChangeTab("transcript")}
            >
              📜 Hội thoại ({entries.length})
            </button>
            <button
              type="button"
              className={`cine-drawer-tab ${tab === "srs" ? "on" : ""}`}
              onClick={() => onChangeTab("srs")}
            >
              ★ Thẻ SRS ({deck.length})
            </button>
          </div>
          <button type="button" className="cine-tool" onClick={onClose} aria-label="Đóng">
            ✕
          </button>
        </div>

        <div className="cine-drawer-body">
          {tab === "transcript" ? (
            entries.length === 0 ? (
              <p className="cine-drawer-empty">Chưa có câu thoại nào được phát trong phiên này.</p>
            ) : (
              <div className="cine-transcript-list">
                {entries.map((entry) => {
                  const isCurrent = entry.line.id === activeLineId;
                  return (
                    <div key={entry.key} className={`cine-transcript-row ${isCurrent ? "active" : ""}`}>
                      <div className="cine-transcript-meta">
                        <span>{entry.line.speakerLabel ?? entry.sceneTitle}</span>
                        {entry.line.audioUrl && (
                          <button
                            type="button"
                            className="cine-replay-btn"
                            onClick={() => onReplayLine(entry.line)}
                            title="Nghe lại câu này"
                          >
                            🔊 Nghe
                          </button>
                        )}
                      </div>
                      <div className="cine-transcript-ja">
                        <RubyText segments={entry.line.jaRuby} showFurigana={furiganaMode} />
                      </div>
                      {showVi && <div className="cine-transcript-vi">{entry.line.vi}</div>}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="cine-srs-pane">
              <div className="cine-srs-bar">
                <span>
                  Tổng: <b>{deck.length}</b> thẻ · Cần ôn hôm nay: <b>{dueCards.length}</b>
                </span>
                <div className="cine-srs-actions">
                  {dueCards.length > 0 && !activeReviewCard && (
                    <button
                      type="button"
                      className="cine-btn mini"
                      onClick={() => {
                        setReviewingId(dueCards[0].id);
                        setFlipped(false);
                      }}
                    >
                      ▶ Ôn nhanh ({dueCards.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="cine-btn ghost mini"
                    disabled={deck.length === 0}
                    onClick={() => downloadText("jp-pixel-story-anki.tsv", formatAnkiTsv(deck))}
                  >
                    ⬇ Xuất Anki (.tsv)
                  </button>
                </div>
              </div>

              {activeReviewCard && (
                <div className="cine-srs-review">
                  <div className="cine-srs-review-word">{activeReviewCard.word}</div>
                  {!flipped ? (
                    <button type="button" className="cine-btn" onClick={() => setFlipped(true)}>
                      Hiện nghĩa &amp; cách đọc
                    </button>
                  ) : (
                    <>
                      <div className="cine-srs-review-read">
                        {activeReviewCard.reading}
                        {activeReviewCard.hanViet ? ` · ${activeReviewCard.hanViet}` : ""}
                      </div>
                      <div className="cine-srs-review-meaning">{activeReviewCard.meaningVi}</div>
                      {activeReviewCard.exampleJa && <div className="cine-srs-review-ex">{activeReviewCard.exampleJa}</div>}
                      <div className="cine-srs-grade-row">
                        <button type="button" className="cine-btn ghost" onClick={() => gradeCard(activeReviewCard, "again")}>
                          Lại (1d)
                        </button>
                        <button type="button" className="cine-btn" onClick={() => gradeCard(activeReviewCard, "good")}>
                          Tốt
                        </button>
                        <button type="button" className="cine-btn" onClick={() => gradeCard(activeReviewCard, "easy")}>
                          Dễ
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {deck.length === 0 ? (
                <p className="cine-drawer-empty">
                  Bấm vào từ được gạch chân trên phụ đề hoặc trong Bài đọc để lưu thẻ SRS và xuất Anki (.tsv).
                </p>
              ) : (
                <div className="cine-srs-list">
                  {deck.map((c) => (
                    <div key={c.id} className="cine-srs-card">
                      <div>
                        <div className="cine-srs-word">
                          <strong>{c.word}</strong> <span>({c.reading})</span>
                          {c.hanViet && <em> · {c.hanViet}</em>}
                        </div>
                        <div className="cine-srs-meaning">{c.meaningVi}</div>
                        <div className="cine-srs-sub">
                          {c.level} · ôn {c.reps} lần · chu kỳ {c.intervalDays} ngày
                        </div>
                      </div>
                      <button
                        type="button"
                        className="cine-replay-btn"
                        title="Xoá khỏi bộ thẻ"
                        onClick={() => {
                          if (reviewingId === c.id) setReviewingId(null);
                          onUpdateDeck(deck.filter((x) => x.id !== c.id));
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
