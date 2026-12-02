import type { RubySegment } from "../types/story";
import { shouldShowRuby, type FuriganaMode } from "../utils/furigana";
import { parseRuby } from "../utils/ruby";

interface RubyTextProps {
  segments: string | RubySegment[];
  showFurigana: boolean | FuriganaMode;
}

export function RubyText({ segments, showFurigana }: RubyTextProps) {
  const list = parseRuby(segments);
  return (
    <>
      {list.map((seg, idx) =>
        shouldShowRuby(seg, showFurigana) ? (
          <ruby key={idx}>
            {seg.t}
            <rp>(</rp>
            <rt>{seg.r}</rt>
            <rp>)</rp>
          </ruby>
        ) : (
          <span key={idx}>{seg.t}</span>
        )
      )}
    </>
  );
}
