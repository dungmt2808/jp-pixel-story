/**
 * Progress the learner saved in this browser (localStorage), read by the library cards. Kept apart from the
 * lesson views so the library does not pull every view into the first download (the views are lazy chunks).
 */
export const dictationKey = (packId: string): string => `jp_pixel_dictation_done_${packId}`;
export const choukaiKey = (examId: string): string => `jp_pixel_choukai_ans_${examId}`;
export const dokkaiKey = (examId: string): string => `jp_pixel_dokkai_ans_${examId}`;
export const gengoKey = (examId: string): string => `jp_pixel_gengo_ans_${examId}`;

function answered(key: string): { answered: number } {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { answered: 0 };
    const parsed = JSON.parse(raw) as Record<string, number>;
    return { answered: Object.keys(parsed).length };
  } catch {
    return { answered: 0 };
  }
}

export function getSavedDictationCount(packId: string): number {
  try {
    const raw = localStorage.getItem(dictationKey(packId));
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export const getSavedChoukaiScore = (examId: string) => answered(choukaiKey(examId));
export const getSavedDokkaiScore = (examId: string) => answered(dokkaiKey(examId));
export const getSavedGengoScore = (examId: string) => answered(gengoKey(examId));
