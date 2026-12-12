import type { CSSProperties, MutableRefObject, ReactNode } from "react";
import { createPortal } from "react-dom";
import { retroAudio } from "../../audio/chiptune";
import type { CinemaSceneKind } from "../../engine/cinemaModel";
import { dragTagShown, jaClockRuby, shownTapTags, tagEdge, toPct, type DragItemState } from "../../engine/cinemaUi";
import { personBox, type PersonState } from "../../engine/people";
import type { SpriteSheet } from "../../engine/spriteAnimator";
import type {
  LineTelop,
  MascotTip,
  MiniGameChoice,
  SceneStamp,
  StageLabel,
  StoryData,
  StoryScene,
} from "../../types/story";
import type { FuriganaMode } from "../../utils/furigana";
import { RubyText } from "../RubyText";
import { InfoCard } from "./InfoCard";
import { MascotBubble, MascotCorner } from "./MascotCorner";
import type { CinemaPhase } from "./stageActor";

interface StageOverlaysProps {
  story: StoryData;
  sceneIdx: number;
  currentScene: StoryScene;
  kind: CinemaSceneKind;
  phase: CinemaPhase;
  furiganaMode: FuriganaMode;
  stageHint: string | null;
  stamp: SceneStamp | null;
  visibleLabels: StageLabel[];
  progress: number;
  total: number;
  draggingId: string | null;
  foundIds: string[];
  /** the camera is zoomed in: the word tags of a finished game would float off their cards */
  cameraZoomed: boolean;
  turnReadout: number | null;
  pumpPop: number;
  dragRef: MutableRefObject<DragItemState[]>;
  spritesRef: MutableRefObject<Record<string, SpriteSheet>>;
  peopleStateRef: MutableRefObject<Record<string, PersonState>>;
  telop: LineTelop | null;
  telopOn: boolean;
  /** the telop colour when a line names none (the lesson's direction preset; default "shu") */
  telopColor?: string;
  activeLineId?: string;
  tip: MascotTip | null;
  title: string;
  subtitle: string;
  checklistChoices: MiniGameChoice[];
  checkedIds: string[];
  pickOne: boolean;
  allChecked: boolean;
  isLast: boolean;
  showVi: boolean;
  showCard: boolean;
  reachedEnd: boolean;
  /**
   * Portrait (9:16): the frame showing a window of the stage. The stage there is larger than the frame and its edges
   * are cut, so what must stay in sight whatever the window (TIẾP TỤC, a reveal note) is put in the frame instead.
   */
  frameHost?: HTMLElement | null;
  onStartMusic: () => void;
  onGoScene: (idx: number) => void;
  onSelectChoice: (choice: MiniGameChoice) => void;
  onCloseCard: () => void;
}

export function StageOverlays({
  story,
  sceneIdx,
  currentScene,
  kind,
  phase,
  furiganaMode,
  stageHint,
  stamp,
  visibleLabels,
  progress,
  total,
  draggingId,
  foundIds,
  cameraZoomed,
  turnReadout,
  pumpPop,
  dragRef,
  spritesRef,
  peopleStateRef,
  telop,
  telopOn,
  telopColor,
  activeLineId,
  tip,
  title,
  subtitle,
  checklistChoices,
  checkedIds,
  pickOne,
  allChecked,
  isLast,
  showVi,
  showCard,
  reachedEnd,
  frameHost,
  onStartMusic,
  onGoScene,
  onSelectChoice,
  onCloseCard,
}: StageOverlaysProps) {
  const interaction = currentScene.interaction;
  const inSight = (node: ReactNode) => (frameHost ? createPortal(node, frameHost) : node);
  const tapTags = interaction?.type === "tap" && (phase === "interact" || !cameraZoomed) ? shownTapTags((interaction.spots ?? []).filter((s) => s.label), foundIds) : [];

  return (
    <>
      {!stageHint && <div className="cine-brand">{story.brand ?? "jp-pixel-story"}</div>}

      {stamp && kind !== "intro" && !stageHint && (
        <div className="cine-stamp" style={toPct(stamp.x ?? 160, stamp.y ?? 18)}>
          {stamp.text}
        </div>
      )}
      {stageHint && <div className="cine-hint">{stageHint}</div>}

      {visibleLabels.map((l, i) => (
        <div key={`${sceneIdx}-${i}`} className={`cine-tag ${l.style === "letter" ? "letter" : ""} ${tagEdge(l.x)}`} style={toPct(l.x, l.y)}>
          <RubyText segments={l.text} showFurigana={furiganaMode} />
          {l.sub && <span className="cine-tag-sub">{l.sub}</span>}
        </div>
      ))}

      {interaction?.type === "drag" &&
        (interaction.items ?? []).map((it, i) => {
          // a word card (no picture, no person) keeps its word where it was put, after the game too: the learner sees
          // which word went where (a blank card on each target told nothing); a picture or a person speaks for itself
          const placed = !!dragRef.current[i]?.placed;
          if (!it.label || !dragTagShown(phase, placed, it, draggingId === it.id, cameraZoomed)) return null;
          const pdef = it.person ? currentScene.people?.[it.person] : undefined;
          // a word card (no picture) is small: its label sits just above it
          const lift = pdef ? personBox(pdef.kind, spritesRef.current, pdef.scale).h + 12 : !it.item ? 14 : 22;
          const [ax, ay] = placed ? it.to : it.from;
          return (
            <div key={it.id} className={`cine-tag ${tagEdge(ax)}${placed ? " placed" : ""}`} style={toPct(ax, ay - lift)}>
              <RubyText segments={it.label} showFurigana={furiganaMode} />
              {it.labelVi && <span className="cine-tag-sub">{it.labelVi}</span>}
            </div>
          );
        })}

      {interaction?.type === "tap" &&
        (interaction.spots ?? []).map((s) =>
          s.label && tapTags.includes(s.id) ? (
            <div key={s.id} className={`cine-tag ${tagEdge(s.x)}`} style={toPct(s.x, s.y - 18)}>
              <RubyText segments={s.label} showFurigana={furiganaMode} />
              {s.labelVi && <span className="cine-tag-sub">{s.labelVi}</span>}
            </div>
          ) : null
        )}

      {interaction?.type === "slide" && phase === "interact" && interaction.slide?.label && (
        <div className={`cine-tag ${tagEdge(interaction.slide.from[0])}`} style={toPct(interaction.slide.from[0], interaction.slide.from[1] - 16)}>
          <RubyText segments={interaction.slide.label} showFurigana={furiganaMode} />
        </div>
      )}

      {interaction?.type === "turn" && phase === "interact" && interaction.turn && turnReadout !== null && (
        <div className="cine-tag cine-readout" style={toPct(interaction.turn.x, interaction.turn.y + interaction.turn.r + 9)}>
          {interaction.turn.label && (
            <span className="cine-tag-sub">
              <RubyText segments={interaction.turn.label} showFurigana={furiganaMode} />
            </span>
          )}
          <RubyText
            segments={
              (interaction.turn.kind ?? "clock") === "clock"
                ? jaClockRuby(turnReadout)
                : `${Math.round(turnReadout)}${interaction.turn.unit ?? ""}`
            }
            showFurigana={furiganaMode}
          />
        </div>
      )}

      {interaction?.type === "pump" && phase === "interact" && interaction.pump?.label && pumpPop > 0 && (
        <div
          key={`pump-${pumpPop}`}
          className={`cine-tag cine-pump-pop ${tagEdge(interaction.pump.x)}`}
          style={toPct(interaction.pump.x, interaction.pump.y - interaction.pump.r - 10)}
        >
          <RubyText segments={interaction.pump.label} showFurigana={furiganaMode} />
        </div>
      )}

      {interaction?.type === "hold" && phase === "interact" && interaction.hold && (
        <div className={`cine-tag ${tagEdge(interaction.hold.x)}`} style={toPct(interaction.hold.x, interaction.hold.y - 12)}>
          <RubyText segments={interaction.hold.label} showFurigana={furiganaMode} />
        </div>
      )}

      {telop && telopOn && phase !== "interact" && inSight(
        <div
          key={activeLineId}
          className={`cine-telop ${telop.color ?? telopColor ?? "shu"}`}
          style={{ left: `${telop.x ?? 50}%`, top: `${telop.y ?? (stamp ? 32 : 24)}%` }}
        >
          <div className="cine-telop-t">
            <RubyText segments={telop.text} showFurigana={furiganaMode} />
          </div>
          {telop.sub && showVi && <div className="cine-telop-s">{telop.sub}</div>}
        </div>
      )}

      {tip && tip.who && peopleStateRef.current[tip.who] ? (
        <MascotBubble
          key={tip.text}
          tip={tip}
          showFurigana={furiganaMode !== "off"}
          at={[
            peopleStateRef.current[tip.who].x,
            peopleStateRef.current[tip.who].y -
              personBox(currentScene.people?.[tip.who]?.kind ?? "", spritesRef.current, currentScene.people?.[tip.who]?.scale).h -
              6,
          ]}
        />
      ) : (
        tip && <MascotCorner key={tip.text} tip={tip} wear={story.mascot?.wear} showFurigana={furiganaMode !== "off"} />
      )}

      {interaction && phase === "interact" && total > 1 && (
        <div className="cine-counter">
          {progress} / {total}
        </div>
      )}

      {kind === "intro" && inSight(
        <div className="cine-titlecard">
          <h1>
            <RubyText segments={title} showFurigana={furiganaMode} />
          </h1>
          <div className="sub">{subtitle}</div>
          <button
            type="button"
            className="cine-btn"
            onClick={() => {
              onStartMusic();
              retroAudio.playClick();
              onGoScene(1);
            }}
          >
            ▶ {currentScene.actionLabel ?? "BẮT ĐẦU"}
          </button>
          {currentScene.titleCard?.credit && <div className="credit">{currentScene.titleCard.credit}</div>}
        </div>
      )}

      {currentScene.revealNote && phase === "ready" && inSight(
        <div className="cine-note">
          {currentScene.revealNote.map((note, i) => (
            <div key={i}>
              <b style={{ color: note.color ?? "#ffd875" }}>{note.label}</b> {note.text}
            </div>
          ))}
        </div>
      )}

      {kind === "checklist" && phase === "ready" && (
        <div className="cine-choices">
          {checklistChoices.map((ch, i) => (
            <button
              key={ch.id}
              type="button"
              className={`cine-choice ${checkedIds.includes(ch.id) ? "done" : ""}`}
              style={{ "--i": i } as CSSProperties}
              disabled={pickOne && checkedIds.length > 0 && !checkedIds.includes(ch.id)}
              onClick={() => void onSelectChoice(ch)}
            >
              {checkedIds.includes(ch.id) ? "✓ " : ""}
              {ch.labelRuby ? <RubyText segments={ch.labelRuby} showFurigana={furiganaMode} /> : ch.labelJa}
            </button>
          ))}
        </div>
      )}

      {phase === "ready" && !isLast && kind !== "intro" && (kind !== "checklist" || allChecked) && inSight(
        <div className="cine-stage-actions">
          <button
            type="button"
            className="cine-btn"
            onClick={() => {
              retroAudio.playClick();
              onGoScene(sceneIdx + 1);
            }}
          >
            {currentScene.actionLabel ?? "TIẾP TỤC →"}
          </button>
        </div>
      )}

      {showCard && story.characterCard && (
        <InfoCard
          card={story.characterCard}
          portraitUrl={story.assets?.cardPortrait}
          unlocked={reachedEnd}
          showFurigana={furiganaMode !== "off"}
          onClose={() => {
            retroAudio.playClick();
            onCloseCard();
          }}
        />
      )}
    </>
  );
}
