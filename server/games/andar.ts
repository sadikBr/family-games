/**
 * «الأندر أغلى» — two teams name the answers of a question; the rarer the answer, the more it is worth.
 *
 * Round: a draft — a board of 8 categories (not used yet in this room); the teams pick in turn A, B, A, B
 * (any member of the team on turn may tap; the first tap counts). Then the 4 questions, in pick order. Each
 * has 10 hidden answers ranked by popularity: rank k is worth k × 10 (the most popular 10, the rarest 100).
 * The team that did NOT pick the category answers first, then the teams alternate: on its turn a team has
 * the clock and its first submitted answer counts. Right → the slot opens in the team's colour and the
 * points are the team's; wrong or out of time → ✗. A trap («فخ») = ✗ and −30. Three ✗ put a team out of the
 * question and the other one goes on alone. An answer already on the board doesn't count: try again.
 * «تمرير» (once per game) skips the turn without a ✗; «خاطر» (once per round) makes the next answer ×2, or
 * −40 on top of the ✗ when it is wrong. After the question every answer and the traps are shown.
 * The answers are the game's own estimate of what people say (see andar-content.ts), not a poll.
 */
import type { BotLevel } from '../../src/shared/protocol';
import {
  ANDAR_BOARD,
  ANDAR_DRAFT_SECONDS,
  ANDAR_PICKS,
  ANDAR_RISK_PENALTY,
  ANDAR_ROUND_CHOICES,
  ANDAR_SECOND_CHOICES,
  ANDAR_STRIKES,
  ANDAR_TEAMS,
  ANDAR_TRAP_PENALTY,
  andarPoints,
  type AndarEvent,
  type AndarSettings,
  type AndarSummary,
  type AndarTeam,
  type AndarView,
} from '../../src/shared/games/andar';
import { ANDAR_CATEGORIES, type AndarCategory, type AndarQuestion } from '../andar-content';
import { andarNames, matchAndar } from '../andar-match';
import { randDelay } from '../cardkit';
import { qdeck } from '../qdeck';
import { botLevel, GameError, paced, type GameCtx, type GameModule } from '../types';
import { isNum, isStr, shuffle } from '../util';

/** pause on the answers of a finished question before the next one starts by itself */
export const REVEAL_MS = 8000;
const NOTICE_MS = 5000;
/** a bot whose team has people waits this share of the clock, so people lead */
export const HUMAN_LEAD = 0.6;
const MEMO_CATS = 'andar:cats';

interface Card {
  cat: AndarCategory;
  team: AndarTeam | null;
  by: string | null;
  order: number | null;
}

interface Live {
  cat: AndarCategory;
  q: AndarQuestion;
  pickedBy: AndarTeam;
}

interface State {
  settings: AndarSettings;
  participants: string[];
  teams: [string[], string[]];
  phase: AndarView['phase'];
  /** 0-based round and question of the round */
  round: number;
  qi: number;
  scores: [number, number];
  cards: Card[];
  draftTurn: AndarTeam | null;
  /** the team that picks first in the first round (alternates every round) */
  starter: AndarTeam;
  /** this round's questions in pick order */
  queue: Live[];
  /** category ids used in this game */
  usedCats: string[];
  /** found[i] = the team that found answer i (null: hidden) */
  found: (AndarTeam | null)[];
  got: (number | null)[];
  strikes: [number, number];
  turn: AndarTeam | null;
  passLeft: [boolean, boolean];
  riskLeft: [boolean, boolean];
  riskOn: AndarTeam | null;
  qPoints: [number, number];
  turnStart: number;
  endsAt: number | null;
  timerTotal: number;
  step: number;
  last: AndarEvent | null;
  lastN: number;
  notice: { text: string; until: number } | null;
  history: AndarSummary[];
  winner: AndarTeam | -1 | null;
  /** what each bot "knows" of the current question (answer i known?) — server only */
  know: Record<string, boolean[]>;
}

const other = (t: AndarTeam): AndarTeam => (t === 0 ? 1 : 0);
const NAME = (t: AndarTeam) => ANDAR_TEAMS[t].name;
const nearest = (choices: readonly number[], v: number, dflt: number) =>
  isNum(v) ? choices.reduce((b, c) => (Math.abs(c - v) < Math.abs(b - v) ? c : b), choices[0]) : dflt;

export function teamOf(s: State, id: string): AndarTeam | null {
  if (s.teams[0].includes(id)) return 0;
  if (s.teams[1].includes(id)) return 1;
  return null;
}

function makeTeams(ids: string[]): [string[], string[]] {
  const a: string[] = [];
  const b: string[] = [];
  shuffle(ids).forEach((id, i) => (i % 2 === 0 ? a : b).push(id));
  return [a, b];
}

function sanitize(raw: Partial<AndarSettings> | undefined): AndarSettings {
  return {
    rounds: nearest(ANDAR_ROUND_CHOICES, raw?.rounds as number, 2),
    seconds: nearest(ANDAR_SECOND_CHOICES, raw?.seconds as number, 25),
  };
}

const live = (s: State): Live | null => s.queue[s.qi] ?? null;
const turnMs = (s: State) => s.settings.seconds * 1000;
const out = (s: State, t: AndarTeam) => s.strikes[t] >= ANDAR_STRIKES;
/** points in a sentence, in words (a sign next to Arabic text can land on the wrong side) */
const pointsWord = (n: number) => (n < 0 ? `خصم ${-n}` : `${n}`);
const clip = (t: string) => (t.length > 40 ? `${t.slice(0, 39)}…` : t);

function setTimer(ctx: GameCtx, s: State, ms: number) {
  s.timerTotal = ms;
  s.turnStart = ctx.now;
  s.endsAt = ctx.now + ms;
}

function note(ctx: GameCtx, s: State, text: string) {
  s.notice = { text, until: ctx.now + paced(ctx, NOTICE_MS) };
}

function event(s: State, e: Omit<AndarEvent, 'id'>) {
  s.last = { id: ++s.lastN, ...e };
}

/* ------------------------------------------------------------------ */
/* Draft                                                               */
/* ------------------------------------------------------------------ */

/** 8 categories not used yet in this room (the room's list starts over once most have been played). */
function dealBoard(ctx: GameCtx, s: State): AndarCategory[] {
  const usable = ANDAR_CATEGORIES.filter((c) => c.questions.length > 0 && !s.usedCats.includes(c.id));
  let used = (ctx.memo.get(MEMO_CATS) as string[] | undefined) ?? [];
  let fresh = usable.filter((c) => !used.includes(c.id));
  if (fresh.length < ANDAR_BOARD) {
    used = used.filter((id) => s.usedCats.includes(id));
    fresh = usable;
  }
  const board = shuffle(fresh).slice(0, ANDAR_BOARD);
  ctx.memo.set(MEMO_CATS, [...used, ...board.map((c) => c.id)]);
  return board;
}

function startDraft(ctx: GameCtx, s: State) {
  s.phase = 'draft';
  s.qi = 0;
  s.queue = [];
  s.found = [];
  s.got = [];
  s.turn = null;
  s.riskOn = null;
  s.riskLeft = [true, true];
  s.last = null;
  s.cards = dealBoard(ctx, s).map((cat) => ({ cat, team: null, by: null, order: null }));
  s.draftTurn = s.round % 2 === 0 ? s.starter : other(s.starter);
  s.step++;
  setTimer(ctx, s, ANDAR_DRAFT_SECONDS * 1000);
}

function pickCard(ctx: GameCtx, s: State, index: number, by: string | null) {
  const card = s.cards[index];
  const team = s.draftTurn;
  if (!card || card.team !== null || team === null) return;
  const order = s.cards.filter((c) => c.team !== null).length + 1;
  card.team = team;
  card.by = by;
  card.order = order;
  s.usedCats.push(card.cat.id);
  ctx.fx('card', by ?? undefined);
  ctx.say?.(by ? `اختيار من ${ctx.playerName(by)}: «${card.cat.title}»` : `اختيار تلقائي ل${NAME(team).slice(1)}: «${card.cat.title}»`, by ?? undefined);
  if (order >= ANDAR_PICKS) {
    s.queue = s.cards
      .filter((c) => c.team !== null)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((c) => ({ cat: c.cat, q: qdeck(ctx, `andar:${c.cat.id}`, c.cat.questions).draw(), pickedBy: c.team as AndarTeam }));
    s.draftTurn = null;
    return startQuestion(ctx, s);
  }
  s.draftTurn = other(team);
  s.step++;
  setTimer(ctx, s, ANDAR_DRAFT_SECONDS * 1000);
}

/* ------------------------------------------------------------------ */
/* Questions                                                           */
/* ------------------------------------------------------------------ */

function startQuestion(ctx: GameCtx, s: State) {
  const l = live(s)!;
  s.phase = 'play';
  s.found = l.q.answers.map(() => null);
  s.got = l.q.answers.map(() => null);
  s.strikes = [0, 0];
  s.qPoints = [0, 0];
  s.riskOn = null;
  s.last = null;
  s.know = {};
  s.turn = other(l.pickedBy);
  s.step++;
  setTimer(ctx, s, turnMs(s));
  ctx.fx('start');
}

/** The turn goes to the other team, unless it is out of the question; both out (or the board full) → the end. */
function nextTurn(ctx: GameCtx, s: State) {
  if (s.found.every((f) => f !== null)) return endQuestion(ctx, s);
  const cur = s.turn!;
  const o = other(cur);
  if (!out(s, o)) s.turn = o;
  else if (!out(s, cur)) s.turn = cur;
  else return endQuestion(ctx, s);
  s.step++;
  setTimer(ctx, s, turnMs(s));
}

function endQuestion(ctx: GameCtx, s: State) {
  const l = live(s)!;
  s.phase = 'reveal';
  s.turn = null;
  s.riskOn = null;
  s.history.push({ category: l.cat.title, color: l.cat.color, points: [...s.qPoints] as [number, number] });
  s.step++;
  setTimer(ctx, s, paced(ctx, REVEAL_MS));
  ctx.fx('reveal');
  const pts = (t: AndarTeam) => `${ANDAR_TEAMS[t].short} ${pointsWord(s.qPoints[t])}`;
  ctx.say?.(`نهاية السؤال: ${pts(0)} · ${pts(1)}`);
}

function advance(ctx: GameCtx, s: State) {
  s.qi++;
  if (s.qi < s.queue.length) return startQuestion(ctx, s);
  s.round++;
  if (s.round < s.settings.rounds) return startDraft(ctx, s);
  finish(ctx, s);
}

function finish(ctx: GameCtx, s: State) {
  s.phase = 'final';
  s.round = Math.min(s.round, s.settings.rounds - 1);
  s.turn = null;
  s.draftTurn = null;
  s.riskOn = null;
  s.endsAt = null;
  const [a, b] = s.scores;
  s.winner = a === b ? -1 : a > b ? 0 : 1;
  ctx.fx('win');
  ctx.say?.(s.winner === -1 ? 'تعادل!' : `الفوز ل${NAME(s.winner).slice(1)}!`);
}

function strike(ctx: GameCtx, s: State, team: AndarTeam) {
  s.strikes[team]++;
  if (out(s, team) && !out(s, other(team)) && s.found.some((f) => f === null)) {
    note(ctx, s, `${NAME(team)} خارج السؤال — يكمل ${NAME(other(team))} وحده`);
  }
}

/** A typed answer of the team on turn (or a timeout when `text` is null). */
function answer(ctx: GameCtx, s: State, by: string | null, text: string | null) {
  const l = live(s)!;
  const team = s.turn!;
  const doubled = s.riskOn === team;
  const who = by ? ctx.playerName(by) : '';
  const shown = text ?? '';
  if (text === null) {
    const delta = doubled ? -ANDAR_RISK_PENALTY : 0;
    s.scores[team] += delta;
    s.qPoints[team] += delta;
    s.riskOn = null;
    event(s, { by: null, team, text: '', kind: 'timeout', rank: null, delta, doubled });
    strike(ctx, s, team);
    ctx.fx('buzz');
    ctx.say?.(`انتهى الوقت: ✗ ل${NAME(team).slice(1)}${delta ? ` و${pointsWord(delta)}` : ''}`);
    return nextTurn(ctx, s);
  }
  const m = matchAndar(
    l.q,
    text,
    s.found.map((f) => f !== null),
  );
  if (m.kind === 'dup') {
    // already on the board: no ✗, the same turn goes on (the clock keeps running)
    event(s, { by, team, text: shown, kind: 'dup', rank: m.slot + 1, delta: 0, doubled: false });
    ctx.say?.(`جواب من ${who}: «${clip(shown)}» — مكشوف من قبل`, by ?? undefined);
    return;
  }
  if (m.kind === 'hit') {
    const rank = m.slot + 1;
    const pts = andarPoints(rank) * (doubled ? 2 : 1);
    s.found[m.slot] = team;
    s.got[m.slot] = pts;
    s.scores[team] += pts;
    s.qPoints[team] += pts;
    s.riskOn = null;
    event(s, { by, team, text: shown, kind: 'hit', rank, delta: pts, doubled });
    ctx.fx('correct', by ?? undefined);
    ctx.say?.(`جواب من ${who}: «${l.q.answers[m.slot].text}» — رقم ${rank}: ${pts} نقطة${doubled ? ' (خاطر ×2)' : ''}`, by ?? undefined);
    return nextTurn(ctx, s);
  }
  const trap = m.kind === 'trap';
  const delta = (trap ? -ANDAR_TRAP_PENALTY : 0) - (doubled ? ANDAR_RISK_PENALTY : 0);
  s.scores[team] += delta;
  s.qPoints[team] += delta;
  s.riskOn = null;
  event(s, { by, team, text: shown, kind: trap ? 'trap' : 'miss', rank: null, delta, doubled });
  strike(ctx, s, team);
  ctx.fx('buzz', by ?? undefined);
  ctx.say?.(`جواب من ${who}: «${clip(shown)}» — ${trap ? 'فخ!' : '✗'}${delta ? ` ${pointsWord(delta)}` : ''}`, by ?? undefined);
  return nextTurn(ctx, s);
}

/* ------------------------------------------------------------------ */
/* Bots                                                                */
/* ------------------------------------------------------------------ */

/** How likely a bot knows the answer of rank `rank` (1 = most popular … 10 = rarest), by strength. */
export function knowChance(level: BotLevel, rank: number): number {
  const k = rank - 1;
  if (level === 'expert') return 0.95 - 0.05 * k;
  if (level === 'smart') return 0.88 - 0.06 * k;
  return 0.8 - 0.065 * k;
}

/** Chance a bot falls into a trap although it knows an answer left. */
const TRAP_SLIP: Record<BotLevel, number> = { easy: 0.15, smart: 0.07, expert: 0.03 };
/** …and when it knows nothing left (instead of a plain wrong answer). */
const TRAP_BLANK: Record<BotLevel, number> = { easy: 0.55, smart: 0.4, expert: 0.3 };

export type BotMove = { kind: 'pass' } | { kind: 'answer'; text: string; risk: boolean };

/** What the bot knows of the current question (rolled once per question and bot). */
function knowledge(s: State, bot: string, level: BotLevel, rnd: () => number): boolean[] {
  const l = live(s)!;
  s.know[bot] ??= l.q.answers.map((_, i) => rnd() < knowChance(level, i + 1));
  return s.know[bot];
}

const sayName = (a: { text: string; aliases: string[] }, rnd: () => number) => {
  const names = andarNames(a);
  return rnd() < 0.7 ? a.text : names[Math.floor(rnd() * names.length)];
};

/** A plausible wrong answer: an answer of another question of the same category that isn't on this board. */
function wrongGuess(s: State, rnd: () => number): string {
  const l = live(s)!;
  const pool = l.cat.questions.filter((q) => q !== l.q);
  for (let k = 0; k < 20 && pool.length; k++) {
    const oq = pool[Math.floor(rnd() * pool.length)];
    const t = oq.answers[Math.floor(rnd() * oq.answers.length)].text;
    if (matchAndar(l.q, t).kind === 'miss') return t;
  }
  return 'لا أعرف';
}

/**
 * A bot's move on its team's turn. It names an answer it knows that is still hidden: an easy bot the obvious
 * (popular) ones, smart and expert bots the rarer ones (more points). Sometimes it falls into a trap (easy
 * more often). Knowing nothing left, it passes if its team still has «تمرير» (and the other team is still
 * in), else guesses. An expert arms «خاطر» when it is sure of a rare answer.
 */
export function botMove(s: State, bot: string, level: BotLevel, rnd: () => number = Math.random): BotMove {
  const l = live(s)!;
  const team = s.turn!;
  const know = knowledge(s, bot, level, rnd);
  const open = l.q.answers.map((a, i) => ({ a, rank: i + 1, i })).filter((o) => s.found[o.i] === null && know[o.i]);
  const traps = l.q.traps;
  if (!open.length) {
    const canPass = s.passLeft[team] && !out(s, other(team)) && (level !== 'easy' || rnd() < 0.5);
    if (canPass) return { kind: 'pass' };
    if (traps.length && rnd() < TRAP_BLANK[level]) return { kind: 'answer', text: sayName(traps[Math.floor(rnd() * traps.length)], rnd), risk: false };
    return { kind: 'answer', text: wrongGuess(s, rnd), risk: false };
  }
  if (traps.length && rnd() < TRAP_SLIP[level]) return { kind: 'answer', text: sayName(traps[Math.floor(rnd() * traps.length)], rnd), risk: false };
  let choice = open[0];
  if (level === 'expert' && rnd() < 0.75) choice = open[open.length - 1];
  else {
    const weight = (r: number) => (level === 'easy' ? (11 - r) ** 2 : level === 'smart' ? r ** 1.5 : r ** 2);
    const total = open.reduce((n, o) => n + weight(o.rank), 0);
    let x = rnd() * total;
    for (const o of open) {
      x -= weight(o.rank);
      if (x <= 0) {
        choice = o;
        break;
      }
    }
  }
  const canRisk = s.riskLeft[team] && s.riskOn === null;
  const risk = canRisk && ((level === 'expert' && choice.rank >= 6) || (level === 'smart' && choice.rank >= 8 && rnd() < 0.5));
  return { kind: 'answer', text: sayName(choice.a, rnd), risk };
}

/* ------------------------------------------------------------------ */
/* Module                                                              */
/* ------------------------------------------------------------------ */

export const andar: GameModule<State, AndarSettings> = {
  id: 'andar',
  hostOnly: ['shuffle', 'swap', 'begin', 'next'],

  start(_ctx, participants, raw) {
    return {
      settings: sanitize(raw),
      participants: [...participants],
      teams: makeTeams(participants),
      phase: 'teams',
      round: 0,
      qi: 0,
      scores: [0, 0],
      cards: [],
      draftTurn: null,
      starter: Math.random() < 0.5 ? 0 : 1,
      queue: [],
      usedCats: [],
      found: [],
      got: [],
      strikes: [0, 0],
      turn: null,
      passLeft: [true, true],
      riskLeft: [true, true],
      riskOn: null,
      qPoints: [0, 0],
      turnStart: 0,
      endsAt: null,
      timerTotal: 0,
      step: 0,
      last: null,
      lastN: 0,
      notice: null,
      history: [],
      winner: null,
      know: {},
    };
  },

  act(ctx, s, by, a) {
    if (s.phase === 'final') return;
    const stale = isNum(a.step) && a.step !== s.step;
    switch (a.type) {
      case 'shuffle':
        if (s.phase === 'teams') s.teams = makeTeams(s.participants);
        return;
      case 'swap': {
        if (s.phase !== 'teams' || !isStr(a.id)) return;
        const t = teamOf(s, a.id);
        if (t === null) return;
        if (s.teams[t].length <= 1) throw new GameError('كل فريق يحتاج لاعباً واحداً على الأقل');
        s.teams[t] = s.teams[t].filter((p) => p !== a.id);
        s.teams[other(t)] = [...s.teams[other(t)], a.id];
        return;
      }
      case 'begin':
        if (s.phase !== 'teams') return;
        if (!s.teams[0].length || !s.teams[1].length) throw new GameError('كل فريق يحتاج لاعباً واحداً على الأقل');
        startDraft(ctx, s);
        return;
      case 'next':
        if (s.phase === 'reveal') advance(ctx, s);
        return;
      case 'pick': {
        if (s.phase !== 'draft' || stale || !isNum(a.index)) return;
        if (teamOf(s, by) !== s.draftTurn) throw new GameError('ليس دور فريقك في الاختيار');
        const card = s.cards[a.index];
        if (!card || card.team !== null) return;
        pickCard(ctx, s, a.index, by);
        return;
      }
      case 'answer': {
        if (s.phase !== 'play' || stale || !isStr(a.text)) return;
        const team = teamOf(s, by);
        if (team === null || team !== s.turn) throw new GameError('ليس دور فريقك');
        const text = a.text.trim().slice(0, 60);
        if (!text) return;
        answer(ctx, s, by, text);
        return;
      }
      case 'pass': {
        if (s.phase !== 'play' || stale) return;
        const team = teamOf(s, by);
        if (team === null || team !== s.turn) throw new GameError('ليس دور فريقك');
        if (!s.passLeft[team]) throw new GameError('استُعمل «تمرير» فريقك من قبل');
        if (s.riskOn === team) throw new GameError('«خاطر» مفعّل: أرسل جواباً');
        s.passLeft[team] = false;
        event(s, { by, team, text: '', kind: 'pass', rank: null, delta: 0, doubled: false });
        ctx.fx('skip', by);
        ctx.say?.(`تمرير من ${ctx.playerName(by)} (${NAME(team)})`, by);
        nextTurn(ctx, s);
        return;
      }
      case 'risk': {
        if (s.phase !== 'play' || stale) return;
        const team = teamOf(s, by);
        if (team === null || team !== s.turn) throw new GameError('ليس دور فريقك');
        if (s.riskOn === team) return;
        if (!s.riskLeft[team]) throw new GameError('استُعمل «خاطر» فريقك في هذه الجولة');
        s.riskLeft[team] = false;
        s.riskOn = team;
        event(s, { by, team, text: '', kind: 'risk', rank: null, delta: 0, doubled: true });
        ctx.fx('throw', by);
        ctx.say?.(`خاطر من ${ctx.playerName(by)}: الجواب التالي ×2`, by);
        return;
      }
    }
  },

  tick(ctx, s) {
    let changed = false;
    if (s.notice && ctx.now >= s.notice.until) {
      s.notice = null;
      changed = true;
    }
    if (s.endsAt === null || ctx.now < s.endsAt) return changed;
    switch (s.phase) {
      case 'draft': {
        const open = s.cards.map((c, i) => (c.team === null ? i : -1)).filter((i) => i >= 0);
        pickCard(ctx, s, open[Math.floor(Math.random() * open.length)], null);
        return true;
      }
      case 'play':
        answer(ctx, s, null, null);
        return true;
      case 'reveal':
        advance(ctx, s);
        return true;
    }
    return changed;
  },

  turnOf(s) {
    if (s.phase === 'draft' && s.draftTurn !== null) return s.teams[s.draftTurn];
    if (s.phase === 'play' && s.turn !== null) return s.teams[s.turn];
    return [];
  },

  botPlan(ctx, s, bots) {
    const isBot = (id: string) => bots.includes(id) || ctx.isBot(id);
    const level = botLevel(ctx);
    const humansIn = (t: AndarTeam) => s.teams[t].some((p) => !isBot(p) && ctx.isConnected(p));
    /** ms from now until `share` of the current clock has gone by */
    const until = (share: number) => Math.max(0, s.turnStart + s.timerTotal * share - ctx.now);
    switch (s.phase) {
      case 'teams':
        // only a room of bots (everyone else offline) begins by itself; people press «هيا نبدأ»
        if (s.participants.length && s.participants.every((p) => isBot(p) || !ctx.isConnected(p)) && s.participants.some(isBot)) {
          const b = s.participants.find(isBot)!;
          ctx.bot(b, 'begin', randDelay(1500, 2500), { type: 'begin' });
        }
        return;
      case 'draft': {
        const t = s.draftTurn;
        if (t === null) return;
        const mine = s.teams[t].filter(isBot);
        if (!mine.length) return;
        const open = s.cards.map((c, i) => (c.team === null ? i : -1)).filter((i) => i >= 0);
        if (!open.length) return;
        const who = mine[s.step % mine.length];
        const delay = humansIn(t) ? until(HUMAN_LEAD) + randDelay(800, 2200) : randDelay(1800, 4200);
        ctx.bot(who, `pick:${s.step}`, Math.min(delay, Math.max(0, s.endsAt! - ctx.now - 500)), { type: 'pick', index: open[Math.floor(Math.random() * open.length)], step: s.step });
        return;
      }
      case 'play': {
        const t = s.turn;
        if (t === null) return;
        const mine = s.teams[t].filter(isBot);
        if (!mine.length) return;
        const who = mine[s.step % mine.length];
        const move = botMove(s, who, level, Math.random);
        const ms = s.timerTotal;
        const think = level === 'expert' ? randDelay(1200, 3000) : level === 'smart' ? randDelay(1800, 4500) : randDelay(2500, 6000);
        const typing = move.kind === 'answer' ? 600 + move.text.length * 160 : 400;
        const lead = humansIn(t);
        const start = lead ? until(HUMAN_LEAD) + randDelay(600, 1800) : 0;
        const cap = Math.max(0, s.turnStart + ms * (lead ? 0.93 : 0.85) - ctx.now);
        const at = Math.min(cap, start + (lead ? Math.min(think, 2500) : think) + typing);
        if (move.kind === 'pass') {
          ctx.bot(who, `ans:${s.step}`, at, { type: 'pass', step: s.step });
          return;
        }
        if (move.risk) ctx.bot(who, `risk:${s.step}`, Math.max(0, at - typing), { type: 'risk', step: s.step });
        ctx.bot(who, `ans:${s.step}`, at, { type: 'answer', text: move.text, step: s.step });
        return;
      }
      case 'reveal':
        return;
    }
  },

  view(_ctx, s): AndarView {
    const l = s.phase === 'play' || s.phase === 'reveal' ? live(s) : null;
    const all = s.phase === 'reveal';
    return {
      game: 'andar',
      phase: s.phase,
      teams: s.teams,
      scores: s.scores,
      round: s.round + 1,
      rounds: s.settings.rounds,
      qNum: s.qi + 1,
      perRound: ANDAR_PICKS,
      cards:
        s.phase === 'draft'
          ? s.cards.map((c) => ({ id: c.cat.id, title: c.cat.title, icon: c.cat.icon, color: c.cat.color, team: c.team, by: c.by, order: c.order }))
          : [],
      draftTurn: s.phase === 'draft' ? s.draftTurn : null,
      question: l ? { category: l.cat.title, icon: l.cat.icon, color: l.cat.color, text: l.q.q, pickedBy: l.pickedBy } : null,
      slots: l
        ? l.q.answers.map((a, i) => ({
            rank: i + 1,
            points: andarPoints(i + 1),
            text: s.found[i] !== null || all ? a.text : null,
            team: s.found[i] ?? null,
            got: s.got[i] ?? null,
          }))
        : [],
      traps: l && all ? l.q.traps.map((t) => t.text) : null,
      strikes: s.strikes,
      turn: s.phase === 'play' ? s.turn : null,
      passLeft: s.passLeft,
      riskLeft: s.riskLeft,
      riskOn: s.phase === 'play' ? s.riskOn : null,
      qPoints: s.qPoints,
      endsAt: s.endsAt,
      timerTotal: s.timerTotal,
      step: s.step,
      last: s.last,
      notice: s.notice?.text ?? null,
      history: s.history,
      winner: s.winner,
    };
  },

  onLeave(ctx, s, id) {
    s.participants = s.participants.filter((p) => p !== id);
    const t = teamOf(s, id);
    if (t === null) return;
    s.teams[t] = s.teams[t].filter((p) => p !== id);
    delete s.know[id];
    if (s.phase === 'teams' || s.phase === 'final') return;
    if (!s.teams[t].length) {
      const o = other(t);
      if (s.teams[o].length < 2) return finish(ctx, s);
      // move someone over so both teams can still play
      const mover = s.teams[o].find((p) => ctx.isConnected(p) && !ctx.isBot(p)) ?? s.teams[o][0];
      s.teams[o] = s.teams[o].filter((p) => p !== mover);
      s.teams[t] = [mover];
      note(ctx, s, `انتقال ${ctx.playerName(mover)} إلى ${NAME(t)} ليبقى في كل فريق لاعب`);
    }
  },

  patchSettings(settings, patch) {
    if (isNum(patch.rounds)) settings.rounds = nearest(ANDAR_ROUND_CHOICES, patch.rounds, 2);
    if (isNum(patch.seconds)) settings.seconds = nearest(ANDAR_SECOND_CHOICES, patch.seconds, 25);
  },

  result(s) {
    if (s.phase !== 'final' || s.winner === null || !s.teams[0].length || !s.teams[1].length) return null;
    if (s.winner === -1) return { places: [[...s.teams[0], ...s.teams[1]]] };
    return { places: [[...s.teams[s.winner]], [...s.teams[other(s.winner)]]] };
  },
};

export type { State as AndarState };
