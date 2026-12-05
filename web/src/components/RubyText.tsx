import type { ReactNode } from "react";
import type { RubySegment } from "../types/story";
import { shouldShowRuby, type FuriganaMode } from "../utils/furigana";
import { parseRuby } from "../utils/ruby";

interface RubyTextProps {
  segments: string | RubySegment[];
  showFurigana: boolean | FuriganaMode;
  /**
   * Group the text into `.ruby-phrase` spans at its spaces (the lessons write `夜に なりました。お{月|つき}さまが …`),
   * so a narrow caption can keep each phrase on one line (the portrait player: お / 月さま never splits).
   */
  phrases?: boolean;
}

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
  const close = () => {
    if (phrase.length) out.push(<span key={`p${out.length}`} className="ruby-phrase">{phrase}</span>);
    phrase = [];
  };
  list.forEach((seg, idx) => {
    if (shouldShowRuby(seg, showFurigana)) {
      phrase.push(node(seg, idx));
      return;
    }
    seg.t.split(/(\s+)/).forEach((part, j) => {
      if (!part) return;
      if (/^\s+$/.test(part)) {
        close();
        out.push(part);
      } else phrase.push(node(seg, `${idx}.${j}`, part));
    });
  });
  close();
  return <>{out}</>;
}
