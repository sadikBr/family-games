/**
 * «الأندر أغلى» — matching a typed answer against a question's ten answers and its traps, with the tolerant
 * matcher of «ماذا قال الناس؟» (survey-match.ts): hamza shapes, ة/ه, «ال», a slip in longer words, aliases,
 * and a phrase that contains an answer. Answers and traps are compared tier by tier together, so an exact
 * trap beats a fuzzy answer and the other way round.
 */
import type { AndarQuestion } from './andar-content';
import { candidates } from './survey-match';
import type { SurveyQuestion } from './survey-content';

const asSurvey = new WeakMap<AndarQuestion, SurveyQuestion>();

/** The question as survey-match sees it: the ten answers, then the traps. */
function combined(q: AndarQuestion): SurveyQuestion {
  let s = asSurvey.get(q);
  if (!s) {
    s = { q: q.q, answers: [...q.answers, ...q.traps].map((a) => ({ text: a.text, points: 0, aliases: a.aliases })) };
    asSurvey.set(q, s);
  }
  return s;
}

export type AndarMatch = { kind: 'hit'; slot: number } | { kind: 'dup'; slot: number } | { kind: 'trap'; trap: number } | { kind: 'miss' };

/**
 * What a typed answer is: an answer not yet revealed (hit), only answers already on the board (dup), a trap,
 * or nothing. `revealed[i]` = answer i is already on the board.
 */
export function matchAndar(q: AndarQuestion, typed: string, revealed: readonly boolean[] = []): AndarMatch {
  const hits = candidates(combined(q), typed);
  if (!hits.length) return { kind: 'miss' };
  const n = q.answers.length;
  const answers = hits.filter((i) => i < n);
  if (answers.length) {
    const open = answers.filter((i) => !revealed[i]);
    return open.length ? { kind: 'hit', slot: open[0] } : { kind: 'dup', slot: answers[0] };
  }
  return { kind: 'trap', trap: hits[0] - n };
}

/** Every name that counts for an answer: its text first, then its aliases. */
export const andarNames = (a: { text: string; aliases: string[] }) => [a.text, ...a.aliases];

/** The candidates of a typed text among the answers and traps (indexes ≥ 10 are traps) — for tests. */
export const andarCandidates = (q: AndarQuestion, typed: string) => candidates(combined(q), typed);
