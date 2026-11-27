/**
 * «الأندر أغلى» — the categories and their questions.
 *
 * Honesty note: the ten answers of a question and their order are OUR OWN ESTIMATE of what people usually
 * say (most common first), not the result of a real poll; the how-to says so. The rarest answers are still
 * correct and fair — "rare but real", never obscure trivia.
 *
 * Format of a question (the banks in andar-bank-*.ts): «question :: answers :: traps».
 * - answers: exactly 10, separated by «|», from the most common (1, worth 10 points) to the rarest (10, worth
 *   100). Each answer is «shown text، alias، alias» — the first name is what the board shows (فصحى); the
 *   others are spellings and synonyms that also count (they may be Moroccan words players type).
 * - traps: 1–3 answers that sound right but are NOT among the ten (a common mistake, or the 11th–12th
 *   place), same «text، alias» form. Naming one costs points.
 * «ال», hamza shapes, ة/ه and small slips are forgiven by the matcher (survey-match.ts): aliases are only
 * needed for real synonyms or very different spellings.
 *
 * Geography follows the family's rules: Morocco is whole with its Sahara; Palestine is named, never Israel.
 */
import { BANK_A } from './andar-bank-a';
import { BANK_B } from './andar-bank-b';
import { BANK_C } from './andar-bank-c';
import { BANK_D } from './andar-bank-d';

export interface AndarAnswer {
  text: string;
  aliases: string[];
}

export interface AndarQuestion {
  /** the category id */
  cat: string;
  q: string;
  answers: AndarAnswer[];
  traps: AndarAnswer[];
}

export interface AndarCategory {
  id: string;
  title: string;
  /** an icon name of src/art/icons.tsx */
  icon: string;
  color: string;
  questions: AndarQuestion[];
}

/** The categories, in the order of the banks: id → title, icon, colour. */
const META: [id: string, title: string, icon: string, color: string][] = [
  ['morocco', 'المغرب', 'star', '#C8323F'],
  ['food', 'الأكل المغربي', 'tea', '#E8A417'],
  ['football', 'كرة القدم', 'target', '#2FB67C'],
  ['islam', 'إسلاميات', 'moon', '#22B8B0'],
  ['ramadan', 'رمضان والعيد', 'gift', '#B76FE0'],
  ['geo', 'جغرافيا', 'globe', '#3D9BE9'],
  ['history', 'تاريخ', 'book', '#B8860B'],
  ['science', 'علوم', 'bolt', '#7B61D9'],
  ['space', 'الفضاء', 'rocket', '#4F5BD5'],
  ['animals', 'الحيوانات', 'paw', '#C77A3A'],
  ['home', 'البيت', 'house', '#E86FA6'],
  ['school', 'المدرسة', 'edit', '#3FA34D'],
  ['jobs', 'المهن', 'users', '#D9822B'],
  ['transport', 'السيارات والتنقل', 'train', '#5C7CFA'],
  ['health', 'الصحة', 'heart', '#E2475F'],
  ['tech', 'التقنية', 'sparkle', '#14A3C7'],
  ['cartoons', 'الرسوم المتحركة', 'smile', '#F06595'],
  ['sports', 'الرياضة', 'trophy', '#F2B33D'],
  ['capitals', 'العواصم', 'bank', '#2E86AB'],
  ['arabic', 'اللغة العربية', 'chat', '#9C6ADE'],
  ['nature', 'الطبيعة والنبات', 'leaf', '#4CAF50'],
  ['world', 'حول العالم', 'go', '#00A6A6'],
];

const RAW: Record<string, string[]> = { ...BANK_A, ...BANK_B, ...BANK_C, ...BANK_D };

const parseAnswer = (part: string): AndarAnswer => {
  const names = part
    .split('،')
    .map((x) => x.trim())
    .filter(Boolean);
  return { text: names[0] ?? '', aliases: names.slice(1) };
};

export function parseQuestion(cat: string, line: string): AndarQuestion {
  const [q, answers, traps] = line.split('::').map((x) => x.trim());
  return {
    cat,
    q: q ?? '',
    answers: (answers ?? '').split('|').map(parseAnswer),
    traps: (traps ?? '')
      .split('|')
      .map((x) => x.trim())
      .filter(Boolean)
      .map(parseAnswer),
  };
}

export const ANDAR_CATEGORIES: AndarCategory[] = META.map(([id, title, icon, color]) => ({
  id,
  title,
  icon,
  color,
  questions: (RAW[id] ?? []).map((line) => parseQuestion(id, line)),
}));

export const ANDAR_QUESTIONS: AndarQuestion[] = ANDAR_CATEGORIES.flatMap((c) => c.questions);

export const categoryById = (id: string) => ANDAR_CATEGORIES.find((c) => c.id === id);
