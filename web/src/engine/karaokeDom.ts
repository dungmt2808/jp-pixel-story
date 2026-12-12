/**
 * The page side of karaoke (engine/karaoke.ts): lights a caption's characters with the CSS Custom Highlight API
 * (`::highlight(<name>)` in the stylesheet), so React's caption stays as it is — no span per mora, no re-render per
 * frame. The text is mapped once per line (again whenever React replaced it: a page, furigana, JA·VI toggled), and
 * the highlight changes only when another mora begins. A browser without the API shows the caption unlit.
 *
 * The caption element gets `data-karaoke="<lit>/<of>"` (characters lit / characters timed): what the E2E tests read.
 */
import { chunkTimes, sungPrefix, type KaraokeSeg, type TextChunk } from "./karaoke";

interface Mapped {
  node: Text;
  times: number[];
  /** UTF-16 offset after each code point of the node */
  ends: number[];
}

export function karaokeSupported(): boolean {
  return typeof CSS !== "undefined" && !!CSS.highlights && typeof Highlight !== "undefined";
}

/** the text of `root` as the page shows it: words and furigana in order, the (fallback brackets) of <rp> left out */
export function textChunks(root: HTMLElement): { node: Text; chunk: TextChunk }[] {
  const out: { node: Text; chunk: TextChunk }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.nodeValue ?? "";
    if (!text) continue;
    const el = n.parentElement?.closest("rt, rp");
    const inside = el && root.contains(el) ? el : null;
    if (inside?.tagName === "RP") continue;
    out.push({ node: n as Text, chunk: { text, kind: inside ? "rt" : "base" } });
  }
  return out;
}

function ends(text: string): number[] {
  const out: number[] = [];
  let u = 0;
  for (const ch of text) {
    u += ch.length;
    out.push(u);
  }
  return out;
}

export class KaraokeHighlighter {
  private root: HTMLElement | null = null;
  private sig = "";
  private mapped: Mapped[] = [];
  private lit = -1;

  constructor(readonly name: string) {}

  /**
   * Light `root`'s text as said by `t` seconds into the clip. `key` names what it shows (the line, its page), `segs`
   * its timing — asked only when the key or the text changed.
   */
  update(root: HTMLElement | null, key: string, segs: () => KaraokeSeg[] | null, t: number): void {
    if (!root || !karaokeSupported()) {
      this.clear();
      return;
    }
    const sig = `${key}\u0000${root.textContent ?? ""}`;
    if (root !== this.root || sig !== this.sig || this.mapped.some((m) => !m.node.isConnected)) {
      if (this.root && this.root !== root) delete this.root.dataset.karaoke;
      this.root = root;
      this.sig = sig;
      this.lit = -1;
      const timing = segs();
      const chunks = timing ? textChunks(root) : [];
      const times = timing ? chunkTimes(chunks.map((c) => c.chunk), timing) : [];
      this.mapped = chunks.map((c, i) => ({ node: c.node, times: times[i], ends: ends(c.chunk.text) }));
      if (!this.mapped.length) {
        delete root.dataset.karaoke;
        CSS.highlights.delete(this.name);
        return;
      }
    }
    if (!this.mapped.length) return;
    const counts = this.mapped.map((m) => sungPrefix(m.times, t));
    const lit = counts.reduce((a, b) => a + b, 0);
    if (lit === this.lit) return;
    this.lit = lit;
    const ranges: Range[] = [];
    this.mapped.forEach((m, i) => {
      const k = counts[i];
      if (!k) return;
      const r = document.createRange();
      r.setStart(m.node, 0);
      r.setEnd(m.node, m.ends[k - 1]);
      ranges.push(r);
    });
    if (ranges.length) CSS.highlights.set(this.name, new Highlight(...ranges));
    else CSS.highlights.delete(this.name);
    root.dataset.karaoke = `${lit}/${this.mapped.reduce((a, m) => a + m.times.length, 0)}`;
  }

  /** the whole text lit (the line has been said and its caption stays up), if it is still the one mapped */
  finish(root: HTMLElement | null): void {
    if (!root || root !== this.root || !this.mapped.length) {
      this.clear();
      return;
    }
    this.update(root, this.sig.slice(0, this.sig.indexOf("\u0000")), () => null, Infinity);
  }

  clear(): void {
    if (this.root) delete this.root.dataset.karaoke;
    this.root = null;
    this.sig = "";
    this.mapped = [];
    this.lit = -1;
    if (karaokeSupported()) CSS.highlights.delete(this.name);
  }
}
