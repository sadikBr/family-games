/**
 * «الأندر أغلى» — the types shared by the server and the app: settings, the view each phone gets, the rule
 * constants (slot values, penalties) and the game's card on the home screen.
 *
 * Two teams. Each round starts with a draft: the teams pick 4 categories in turn from a board of 8. Each
 * question has 10 hidden answers ranked by popularity; the most popular is worth the FEWEST points (10)
 * and the rarest the MOST (100). The teams take turns naming answers; 3 ✗ puts a team out of the question.
 * Traps («فخ») cost points; «تمرير» skips a turn once per game; «خاطر» doubles the next answer once per round.
 */

export interface AndarSettings {
  /** 1, 2 or 3 rounds (4 questions each) */
  rounds: number;
  /** seconds for each turn */
  seconds: number;
}

export type AndarTeam = 0 | 1;

export type AndarPhase = 'teams' | 'draft' | 'play' | 'reveal' | 'final';

export const ANDAR_ROUND_CHOICES = [1, 2, 3] as const;
export const ANDAR_SECOND_CHOICES = [20, 25, 30, 45] as const;
export const ANDAR_DEFAULTS: AndarSettings = { rounds: 2, seconds: 25 };

/** answers on every board */
export const ANDAR_SLOTS = 10;
/** categories on the draft board, and how many the teams pick each round */
export const ANDAR_BOARD = 8;
export const ANDAR_PICKS = 4;
/** ✗ that put a team out of the question */
export const ANDAR_STRIKES = 3;
export const ANDAR_TRAP_PENALTY = 30;
export const ANDAR_RISK_PENALTY = 40;
/** seconds a team has to pick a category in the draft */
export const ANDAR_DRAFT_SECONDS = 25;

/** Slot `rank` (1 = most popular … 10 = rarest) is worth rank × 10. */
export const andarPoints = (rank: number) => rank * 10;

/** The two teams: names and colours (the same on every screen). */
export const ANDAR_TEAMS = [
  { name: 'الفريق الأزرق', short: 'الأزرق', color: '#3D7BE9' },
  { name: 'الفريق البرتقالي', short: 'البرتقالي', color: '#F08A3E' },
] as const;

/** One answer slot on the board; hidden slots carry no text. */
export interface AndarSlot {
  /** 1 = most popular … 10 = rarest */
  rank: number;
  points: number;
  text: string | null;
  /** the team that found it; null while hidden or when shown at the end */
  team: AndarTeam | null;
  /** the points that team got for it (×2 with «خاطر») */
  got: number | null;
}

/** A category card on the draft board. */
export interface AndarCard {
  id: string;
  title: string;
  icon: string;
  color: string;
  /** the team that picked it, who tapped it, and its place in the round (1–4) */
  team: AndarTeam | null;
  by: string | null;
  order: number | null;
}

/** What just happened (drives the ✗ / trap / reveal feedback). */
export interface AndarEvent {
  id: number;
  /** the player who sent it (null for a timeout) */
  by: string | null;
  team: AndarTeam;
  text: string;
  kind: 'hit' | 'miss' | 'trap' | 'dup' | 'timeout' | 'pass' | 'risk';
  /** the slot revealed (hit) */
  rank: number | null;
  /** points won or lost */
  delta: number;
  doubled: boolean;
}

export interface AndarQuestionInfo {
  category: string;
  icon: string;
  color: string;
  text: string;
  /** the team that picked this category (the other team answers first) */
  pickedBy: AndarTeam;
}

export interface AndarSummary {
  category: string;
  color: string;
  points: [number, number];
}

export interface AndarView {
  game: 'andar';
  phase: AndarPhase;
  teams: [string[], string[]];
  scores: [number, number];
  /** 1-based */
  round: number;
  rounds: number;
  /** 1-based question of this round, out of `perRound` */
  qNum: number;
  perRound: number;
  /** draft: the board, and whose pick it is (team) */
  cards: AndarCard[];
  draftTurn: AndarTeam | null;
  question: AndarQuestionInfo | null;
  slots: AndarSlot[];
  /** shown only once the question is over */
  traps: string[] | null;
  strikes: [number, number];
  /** the team answering now */
  turn: AndarTeam | null;
  passLeft: [boolean, boolean];
  riskLeft: [boolean, boolean];
  /** the team whose next answer counts ×2 («خاطر مفعّل») */
  riskOn: AndarTeam | null;
  /** points of this question for each team */
  qPoints: [number, number];
  endsAt: number | null;
  timerTotal: number;
  /** changes with every new prompt (resets the answer box) */
  step: number;
  last: AndarEvent | null;
  notice: string | null;
  history: AndarSummary[];
  /** final: 0 / 1, or -1 for a draw */
  winner: AndarTeam | -1 | null;
}

export const ANDAR_INFO = {
  title: 'الأندر أغلى',
  tagline: 'عشرة أجوبة لكل سؤال… والجواب الأندر نقاطه أكثر. فريقان يتناوبان!',
  color: '#8E4FD6',
  maxPlayers: 12,
  howTo: [
    'فريقان: الأزرق والبرتقالي. في بداية كل جولة يختار الفريقان بالتناوب 4 فئات من لوحة فيها 8 فئات.',
    'لكل سؤال 10 أجوبة مخفية مرتبة من الأشهر (1) إلى الأندر (10). الترتيب تقدير من اللعبة لما يقوله الناس عادة، وليس نتيجة استطلاع حقيقي.',
    'الأشهر نقاطه أقل: الجواب رقم 1 بـ10 نقاط، والجواب رقم 10 بـ100 نقطة. ابحثوا عن الأجوبة النادرة الصحيحة!',
    'يبدأ الفريق الذي لم يختر الفئة، ثم يتناوب الفريقان. أي لاعب من الفريق يكتب الجواب، وأول جواب يُرسَل هو الذي يُحسب.',
    'جواب خاطئ أو انتهاء الوقت = ✗. ثلاثة ✗ تُخرج الفريق من السؤال، ويكمل الفريق الآخر وحده. جواب مكشوف من قبل لا يُحسب خطأ.',
    'احذروا الفخاخ: أجوبة تبدو صحيحة وليست من العشرة. الفخ = ✗ وخصم 30 نقطة.',
    '«تمرير»: مرة واحدة في اللعبة لكل فريق، يترك الدور بلا ✗. «خاطر»: مرة في كل جولة، الجواب التالي ×2 إن كان صحيحاً، وإن كان خاطئاً فخصم 40 نقطة مع ✗.',
    'الفريق صاحب أكثر النقاط في النهاية يفوز.',
  ],
};
