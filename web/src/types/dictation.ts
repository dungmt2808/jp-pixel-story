import type { RubyTextValue } from "./story";

export interface DictationItem {
  id: string;
  speakerLabel?: string;
  jaPlain: string;
  jaKana: string;
  jaRuby: RubyTextValue;
  vi: string;
  audioUrl: string;
  durationSec?: number;
  /** the clip's lip sync and mora onsets (story lines): the answer lights up mora by mora while it plays */
  mouth?: string;
  moras?: string;
}

export interface DictationPack {
  id: string;
  titleJa: string;
  titleVi: string;
  level: string;
  backHref?: string;
  items: DictationItem[];
}
