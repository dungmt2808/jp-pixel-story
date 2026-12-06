import type { ReactNode } from "react";
import type { RubySegment } from "../types/story";
import { shouldShowRuby, type FuriganaMode } from "../utils/furigana";
import { parseRuby } from "../utils/ruby";

interface RubyTextProps {
  segments: string | RubySegment[];
  showFurigana: boolean | FuriganaMode;
  /**
   * Group the text into `.ruby-phrase` spans at its spaces (the lessons write `夜に なりました。お{月|つき}さまが …`) and
   * after 、。！？, so a narrow caption can keep each phrase on one line (the portrait player: お / 月さま never
   * splits). A phrase longer than LONG_PHRASE characters (a sentence written without spaces) may still wrap inside:
   * kept whole, it ran past the caption's edges and was cut.
   */
  phrases?: boolean;
}

/** characters past which a phrase may wrap inside (about a line of the portrait caption) */
export const LONG_PHRASE = 12;

export function RubyText({ segments, showFurigana, phrases = false }: RubyTextProps) {
  const list = parseRuby(segments);
  const node = (seg: RubySegment, key: number | string, text: string = seg.t): ReactNode =>
    shouldShowRuby(seg, showFurigana) ? (
      <ruby key={key}>
        {seg.t}
        <rp>(</rp>
        <rt>{seg.r}</rt>
        <rp>)</rp>
      </ruby>
    ) : (
      <span key={key}>{text}</span>
    );
  if (!phrases) return <>{list.map((seg, idx) => node(seg, idx))}</>;
  const out: ReactNode[] = [];
  let phrase: ReactNode[] = [];
  let chars = 0;
  const close = () => {
    if (phrase.length) {
      out.push(<span key={`p${out.length}`} className={chars > LONG_PHRASE ? "ruby-phrase long" : "ruby-phrase"}>{phrase}</span>);
    }
    phrase = [];
    chars = 0;
  };
  list.forEach((seg, idx) => {
    if (shouldShowRuby(seg, showFurigana)) {
      phrase.push(node(seg, idx));
      chars += [...seg.t].length;
      return;
    }
    // spaces end a phrase (and stay between phrases); 、。！？ end the phrase they close
    seg.t.split(/(\s+|[、。！？!?]+)/).forEach((part, j) => {
      if (!part) return;
      if (/^\s+$/.test(part)) {
        close();
        out.push(part);
        return;
      }
      phrase.push(node(seg, `${idx}.${j}`, part));
      chars += [...part].length;
      if (/^[、。！？!?]+$/.test(part)) {
        close();
        // two nowrap phrases side by side have no break between them: <wbr> is one (else the whole sentence was one
        // unbreakable line, as wide as the caption allowed ×0.6 of it)
        out.push(<wbr key={`w${out.length}`} />);
      }
    });
  });
  close();
  return <>{out}</>;
}
