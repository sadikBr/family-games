/** «الأندر أغلى» — rules, draft, turns, traps / تمرير / خاطر, hidden answers, bots, content checks. */
import { expect, test } from 'bun:test';

import { answerKey, norm, stripAl } from '../src/shared/arabic';
import { ANDAR_BOARD, ANDAR_PICKS, type AndarView } from '../src/shared/games/andar';
import { ANDAR_CATEGORIES, ANDAR_QUESTIONS, parseQuestion, type AndarQuestion } from './andar-content';
import { andarCandidates, andarNames, matchAndar } from './andar-match';
import { andar, botMove, HUMAN_LEAD, knowChance, REVEAL_MS, type AndarState } from './games/andar';
import { GameError, type GameCtx } from './types';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

interface Job {
  at: number;
  by: string;
  key: string;
  a: { type: string; [k: string]: unknown };
}

function fakeCtx(bots: string[] = [], level: 'easy' | 'smart' | 'expert' = 'expert') {
  const jobs: Job[] = [];
  const keys = new Set<string>();
  const said: string[] = [];
  const offline = new Set<string>();
  const ctx: GameCtx & { jobs: Job[]; said: string[]; offline: Set<string> } = {
    now: 1_000_000,
    fx: () => {},
    isConnected: (id) => !offline.has(id),
    isBot: (id) => bots.includes(id),
    playerName: (id) => id,
    memo: new Map(),
    bot: (by, key, d, a) => {
      const k = `${by}|${key}`;
      if (keys.has(k)) return;
      keys.add(k);
      jobs.push({ at: ctx.now + d, by, key: k, a });
    },
    say: (t) => said.push(t),
    botLevel: () => level,
    jobs,
    said,
    offline,
  };
  return ctx;
}

/** A small known question (answers 1…10 and two traps). */
const Q: AndarQuestion = parseQuestion(
  'food',
  'سؤال تجريبي :: شاي، أتاي | قهوة | حليب | عصير | ماء | لبن | كاكاو | زنجبيل | سحلب | كركديه :: بيرة الشعير | مشروب غازي، كولا',
);

/** Four players [a, b] vs [c, d], the draft begun with team 0 picking first. */
function setup(rounds = 1, seconds = 25, bots: string[] = [], level: 'easy' | 'smart' | 'expert' = 'expert') {
  const ctx = fakeCtx(bots, level);
  const s = andar.start(ctx, ['a', 'b', 'c', 'd'], { rounds, seconds }) as AndarState;
  s.teams = [['a', 'b'], ['c', 'd']];
  s.starter = 0;
  andar.act(ctx, s, 'a', { type: 'begin' });
  return { ctx, s };
}

/** Draft done (a, c, b, d pick cards 0–3) and every question replaced by Q. */
function toPlay(rounds = 1, seconds = 25) {
  const r = setup(rounds, seconds);
  draft(r.ctx, r.s);
  return r;
}

function draft(ctx: GameCtx, s: AndarState) {
  const order = s.draftTurn === 0 ? ['a', 'c', 'b', 'd'] : ['c', 'a', 'd', 'b'];
  order.forEach((p, i) => andar.act(ctx, s, p, { type: 'pick', index: i }));
  s.queue = s.queue.map((l) => ({ ...l, q: Q }));
  // restart the first question on the known board
  s.found = Q.answers.map(() => null);
  s.got = Q.answers.map(() => null);
}

const view = (ctx: GameCtx, s: AndarState, me = 'a') => andar.view(ctx, s, me) as AndarView;
const say = (ctx: GameCtx, s: AndarState, by: string, text: string) => andar.act(ctx, s, by, { type: 'answer', text });
const timeout = (ctx: GameCtx & { now: number }, s: AndarState) => {
  ctx.now = s.endsAt! + 1;
  andar.tick!(ctx, s);
};

/* ------------------------------------------------------------------ */
/* Matching                                                            */
/* ------------------------------------------------------------------ */

test('matching: spellings, aliases, slips, phrases, duplicates, traps', () => {
  expect(matchAndar(Q, 'الشاي')).toEqual({ kind: 'hit', slot: 0 });
  expect(matchAndar(Q, 'أتاي')).toEqual({ kind: 'hit', slot: 0 });
  expect(matchAndar(Q, 'كأس شاي')).toEqual({ kind: 'hit', slot: 0 });
  expect(matchAndar(Q, 'زنجبل')).toEqual({ kind: 'hit', slot: 7 }); // one letter missing (6 letters)
  expect(matchAndar(Q, 'كركديه')).toEqual({ kind: 'hit', slot: 9 });
  expect(matchAndar(Q, 'كولا')).toEqual({ kind: 'trap', trap: 1 });
  expect(matchAndar(Q, 'بيرة الشعير')).toEqual({ kind: 'trap', trap: 0 });
  expect(matchAndar(Q, 'سيارة')).toEqual({ kind: 'miss' });
  expect(matchAndar(Q, 'ا')).toEqual({ kind: 'miss' });
  expect(matchAndar(Q, 'شاي', [true])).toEqual({ kind: 'dup', slot: 0 });

  const city = ANDAR_QUESTIONS.find((q) => q.q.startsWith('مدينة مغربية كبيرة'))!;
  expect(matchAndar(city, 'كازا')).toEqual({ kind: 'hit', slot: 0 });
  expect(matchAndar(city, 'اكادير')).toEqual({ kind: 'hit', slot: 5 }); // hamza
  expect(matchAndar(city, 'طنجه')).toEqual({ kind: 'hit', slot: 4 }); // ة / ه
  expect(matchAndar(city, 'وهران').kind).toBe('trap');
});

/* ------------------------------------------------------------------ */
/* Teams and draft                                                     */
/* ------------------------------------------------------------------ */

test('teams: balanced for 2–12 players, host moves players, each team needs someone', () => {
  for (let n = 2; n <= 12; n++) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const s = andar.start(fakeCtx(), ids, { rounds: 2, seconds: 25 }) as AndarState;
    expect(Math.abs(s.teams[0].length - s.teams[1].length)).toBeLessThanOrEqual(1);
    expect([...s.teams[0], ...s.teams[1]].sort()).toEqual([...ids].sort());
    expect(s.phase).toBe('teams');
  }
  const ctx = fakeCtx();
  const s = andar.start(ctx, ['a', 'b', 'c'], { rounds: 1, seconds: 25 }) as AndarState;
  s.teams = [['a', 'b'], ['c']];
  andar.act(ctx, s, 'a', { type: 'swap', id: 'a' });
  expect(s.teams).toEqual([['b'], ['c', 'a']]);
  expect(() => andar.act(ctx, s, 'a', { type: 'swap', id: 'b' })).toThrow(GameError);
  expect(andar.hostOnly).toContain('begin');
  andar.act(ctx, s, 'a', { type: 'begin' });
  expect(s.phase).toBe('draft');
});

test('settings: sanitised at start and validated in the lobby', () => {
  const s = andar.start(fakeCtx(), ['a', 'b'], { rounds: 9, seconds: 7 } as never) as AndarState;
  expect(s.settings).toEqual({ rounds: 3, seconds: 20 });
  const t = andar.start(fakeCtx(), ['a', 'b'], {} as never) as AndarState;
  expect(t.settings).toEqual({ rounds: 2, seconds: 25 });
  const st = { rounds: 2, seconds: 25 };
  andar.patchSettings!(st, { rounds: 1, seconds: 44 });
  expect(st).toEqual({ rounds: 1, seconds: 45 });
  andar.patchSettings!(st, { rounds: 'x', seconds: 31 });
  expect(st).toEqual({ rounds: 1, seconds: 30 });
});

test('draft: 8 fresh categories, picks A B A B by any team member, then 4 questions in pick order', () => {
  const { ctx, s } = setup();
  expect(s.cards.length).toBe(ANDAR_BOARD);
  expect(new Set(s.cards.map((c) => c.cat.id)).size).toBe(ANDAR_BOARD);
  expect(s.draftTurn).toBe(0);
  // the other team may not pick
  expect(() => andar.act(ctx, s, 'c', { type: 'pick', index: 0 })).toThrow(GameError);
  andar.act(ctx, s, 'b', { type: 'pick', index: 2 });
  expect(s.cards[2]).toMatchObject({ team: 0, by: 'b', order: 1 });
  expect(s.draftTurn).toBe(1);
  // a card already taken is ignored
  andar.act(ctx, s, 'c', { type: 'pick', index: 2 });
  expect(s.draftTurn).toBe(1);
  andar.act(ctx, s, 'd', { type: 'pick', index: 5 });
  // a stale tap (old step) is ignored
  andar.act(ctx, s, 'a', { type: 'pick', index: 0, step: s.step - 1 });
  expect(s.draftTurn).toBe(0);
  andar.act(ctx, s, 'a', { type: 'pick', index: 0 });
  andar.act(ctx, s, 'c', { type: 'pick', index: 7 });
  expect(s.phase).toBe('play');
  expect(s.queue.map((l) => l.cat.id)).toEqual([s.cards[2].cat.id, s.cards[5].cat.id, s.cards[0].cat.id, s.cards[7].cat.id]);
  expect(s.queue.map((l) => l.pickedBy)).toEqual([0, 1, 0, 1]);
  expect(s.queue.every((l) => l.cat.questions.includes(l.q))).toBe(true);
  // the team that did not pick answers first
  expect(s.turn).toBe(1);
  const v = view(ctx, s);
  expect(v.question?.category).toBe(s.cards[2].cat.title);
  expect(v.qNum).toBe(1);
  expect(v.perRound).toBe(ANDAR_PICKS);
});

test('draft: a team that lets the clock run out gets a random category; the next round deals new ones', () => {
  const { ctx, s } = setup(2);
  const first = s.cards.map((c) => c.cat.id);
  for (let i = 0; i < 4; i++) timeout(ctx, s);
  expect(s.phase).toBe('play');
  const picked = s.cards.filter((c) => c.team !== null).map((c) => c.cat.id);
  expect(picked.every((id) => first.includes(id))).toBe(true);
  expect(s.cards.filter((c) => c.team !== null).every((c) => c.by === null)).toBe(true);
  expect(ctx.said.some((t) => t.startsWith('اختيار تلقائي للفريق'))).toBe(true);
  // play the round out
  while (s.phase !== 'draft') {
    if (s.phase === 'play') timeout(ctx, s);
    else if (s.phase === 'reveal') andar.act(ctx, s, 'a', { type: 'next' });
  }
  expect(s.round).toBe(1);
  // round 2: the other team picks first; the board has none of the categories picked in round 1
  expect(s.draftTurn).toBe(1);
  expect(s.cards.some((c) => picked.includes(c.cat.id))).toBe(false);
  expect(s.riskLeft).toEqual([true, true]);
});

/* ------------------------------------------------------------------ */
/* Answers                                                             */
/* ------------------------------------------------------------------ */

test('answers: rank k is worth k×10, the board opens in the team colour, the turn passes', () => {
  const { ctx, s } = toPlay();
  expect(s.turn).toBe(1);
  // the team not on turn cannot answer
  expect(() => say(ctx, s, 'a', 'شاي')).toThrow(GameError);
  say(ctx, s, 'd', 'كركديه');
  expect(s.scores).toEqual([0, 100]);
  expect(s.found[9]).toBe(1);
  expect(s.turn).toBe(0);
  say(ctx, s, 'b', 'شاي');
  expect(s.scores).toEqual([10, 100]);
  const v = view(ctx, s, 'c');
  expect(v.slots[0]).toMatchObject({ rank: 1, points: 10, text: 'شاي', team: 0, got: 10 });
  expect(v.slots[9]).toMatchObject({ rank: 10, points: 100, text: 'كركديه', team: 1 });
  expect(v.slots[4]).toMatchObject({ rank: 5, points: 50, text: null, team: null });
  expect(ctx.said.some((t) => t === 'جواب من d: «كركديه» — رقم 10: 100 نقطة')).toBe(true);
});

test('answers: already revealed = no ✗ and the same turn; first submitted answer of the team counts', () => {
  const { ctx, s } = toPlay();
  say(ctx, s, 'c', 'قهوة');
  expect(s.turn).toBe(0);
  const step = s.step;
  const ends = s.endsAt;
  say(ctx, s, 'a', 'القهوة');
  expect(s.last?.kind).toBe('dup');
  expect(s.turn).toBe(0);
  expect(s.strikes).toEqual([0, 0]);
  expect(s.step).toBe(step);
  expect(s.endsAt).toBe(ends);
  // a team-mate's answer sent at the same step still counts after a dup
  andar.act(ctx, s, 'b', { type: 'answer', text: 'حليب', step });
  expect(s.found[2]).toBe(0);
  // a second answer of the same team at that step is stale now
  andar.act(ctx, s, 'a', { type: 'answer', text: 'عصير', step });
  expect(s.found[3]).toBeNull();
});

test('wrong, timeout and traps: ✗, −30 for a trap, 3 ✗ puts a team out and the other plays alone', () => {
  const { ctx, s } = toPlay();
  say(ctx, s, 'c', 'سيارة'); // ✗ team 1
  expect(s.strikes).toEqual([0, 1]);
  expect(s.scores).toEqual([0, 0]);
  say(ctx, s, 'a', 'كولا'); // trap team 0
  expect(s.strikes).toEqual([1, 1]);
  expect(s.scores).toEqual([-30, 0]);
  expect(s.last?.kind).toBe('trap');
  expect(ctx.said.at(-1)).toContain('فخ!');
  timeout(ctx, s); // team 1 out of time
  expect(s.strikes).toEqual([1, 2]);
  expect(s.last?.kind).toBe('timeout');
  say(ctx, s, 'b', 'شاي');
  say(ctx, s, 'd', 'بيرة الشعير'); // trap: third ✗ for team 1
  expect(s.strikes).toEqual([1, 3]);
  expect(s.scores).toEqual([-20, -30]);
  expect(s.notice?.text).toContain('خارج السؤال');
  // team 0 goes on alone
  expect(s.turn).toBe(0);
  say(ctx, s, 'a', 'قهوة');
  expect(s.turn).toBe(0);
  expect(() => say(ctx, s, 'c', 'حليب')).toThrow(GameError);
  say(ctx, s, 'a', 'لا شيء');
  say(ctx, s, 'b', 'لا شيء أيضاً');
  expect(s.phase).toBe('reveal');
});

test('the question ends when the board is full; the reveal shows every answer and the traps', () => {
  const { ctx, s } = toPlay();
  for (const a of Q.answers) say(ctx, s, s.turn === 0 ? 'a' : 'c', a.text);
  expect(s.phase).toBe('reveal');
  const v = view(ctx, s);
  expect(v.slots.every((x) => x.text !== null)).toBe(true);
  expect(v.traps).toEqual(['بيرة الشعير', 'مشروب غازي']);
  expect(v.qPoints[0] + v.qPoints[1]).toBe(550);
  expect(s.history.length).toBe(1);
  // the reveal moves on by itself at the room's pace
  expect(s.timerTotal).toBe(REVEAL_MS);
  timeout(ctx, s);
  expect(s.phase).toBe('play');
  expect(s.qi).toBe(1);
  // question 2 was picked by team 1: team 0 starts
  expect(s.turn).toBe(0);
});

test('a reveal shows the answers nobody found without a team colour', () => {
  const { ctx, s } = toPlay();
  say(ctx, s, 'c', 'عصير');
  while (s.phase === 'play') timeout(ctx, s);
  expect(s.strikes).toEqual([3, 3]);
  expect(s.phase).toBe('reveal');
  const v = view(ctx, s);
  expect(v.slots[3]).toMatchObject({ text: 'عصير', team: 1 });
  expect(v.slots[0]).toMatchObject({ text: 'شاي', team: null, got: null });
});

/* ------------------------------------------------------------------ */
/* تمرير and خاطر                                                      */
/* ------------------------------------------------------------------ */

test('تمرير: once per game per team, skips the turn without a ✗', () => {
  const { ctx, s } = toPlay(2);
  andar.act(ctx, s, 'c', { type: 'pass' });
  expect(s.strikes).toEqual([0, 0]);
  expect(s.turn).toBe(0);
  expect(s.passLeft).toEqual([true, false]);
  expect(s.last?.kind).toBe('pass');
  say(ctx, s, 'a', 'شاي');
  expect(() => andar.act(ctx, s, 'd', { type: 'pass' })).toThrow(GameError);
  expect(() => andar.act(ctx, s, 'a', { type: 'pass' })).toThrow(GameError); // not team 0's turn
});

test('خاطر: once per round, the next answer ×2 if right, −40 and ✗ if wrong; no pass while it is on', () => {
  const { ctx, s } = toPlay(2);
  andar.act(ctx, s, 'c', { type: 'risk' });
  expect(s.riskOn).toBe(1);
  expect(view(ctx, s).riskOn).toBe(1);
  expect(() => andar.act(ctx, s, 'd', { type: 'pass' })).toThrow(GameError);
  say(ctx, s, 'd', 'سحلب'); // rank 9 → 90 × 2
  expect(s.scores).toEqual([0, 180]);
  expect(s.got[8]).toBe(180);
  expect(s.riskOn).toBeNull();
  expect(s.riskLeft).toEqual([true, false]);
  andar.act(ctx, s, 'a', { type: 'risk' });
  say(ctx, s, 'a', 'سيارة');
  expect(s.scores).toEqual([-40, 180]);
  expect(s.strikes).toEqual([1, 0]);
  // a trap with خاطر: −30 −40
  s.riskLeft[1] = true;
  andar.act(ctx, s, 'c', { type: 'risk' });
  say(ctx, s, 'c', 'كولا');
  expect(s.scores).toEqual([-40, 110]);
  // used up for this round
  say(ctx, s, 'a', 'لا أعرف');
  expect(() => andar.act(ctx, s, 'c', { type: 'risk' })).toThrow(GameError);
});

/* ------------------------------------------------------------------ */
/* Hidden information                                                  */
/* ------------------------------------------------------------------ */

test('hidden: no phone gets an answer or a trap before the reveal', () => {
  const { ctx, s } = setup();
  draft(ctx, s);
  const hidden = [...Q.answers, ...Q.traps].flatMap(andarNames);
  const check = () => {
    for (const me of ['a', 'b', 'c', 'd', 'x']) {
      const json = JSON.stringify(view(ctx, s, me));
      const open = s.found.map((f, i) => (f !== null ? i : -1)).filter((i) => i >= 0);
      for (const [i, a] of Q.answers.entries()) {
        if (open.includes(i)) continue;
        for (const n of andarNames(a)) expect(json).not.toContain(`"${n}"`);
      }
      for (const t of Q.traps.flatMap(andarNames)) expect(json).not.toContain(t);
    }
  };
  expect(hidden.length).toBeGreaterThan(10);
  check();
  say(ctx, s, 'c', 'زنجبيل');
  check();
  say(ctx, s, 'a', 'سيارة');
  check();
  // also with a real question from the bank
  s.queue[s.qi] = { ...s.queue[s.qi], q: ANDAR_QUESTIONS[5] };
  s.found = ANDAR_QUESTIONS[5].answers.map(() => null);
  const json = JSON.stringify(view(ctx, s, 'a'));
  for (const n of [...ANDAR_QUESTIONS[5].answers, ...ANDAR_QUESTIONS[5].traps].flatMap(andarNames)) expect(json).not.toContain(`"${n}"`);
  // the reveal shows them
  for (let i = 0; i < 6; i++) if (s.phase === 'play') timeout(ctx, s);
  expect(s.phase).toBe('reveal');
  expect(JSON.stringify(view(ctx, s, 'a'))).toContain(ANDAR_QUESTIONS[5].answers[9].text);
});

/* ------------------------------------------------------------------ */
/* End of game                                                         */
/* ------------------------------------------------------------------ */

test('final: the team with more points wins; result() puts its members first; a tie shares the place', () => {
  const { ctx, s } = toPlay(1);
  say(ctx, s, 'c', 'كركديه');
  while (s.phase !== 'final') {
    if (s.phase === 'play') timeout(ctx, s);
    else if (s.phase === 'reveal') andar.act(ctx, s, 'a', { type: 'next' });
  }
  expect(s.history.length).toBe(4);
  expect(s.winner).toBe(1);
  expect(andar.result!(s)).toEqual({ places: [['c', 'd'], ['a', 'b']] });
  expect(view(ctx, s).winner).toBe(1);
  s.scores = [5, 5];
  s.winner = -1;
  expect(andar.result!(s)).toEqual({ places: [['a', 'b', 'c', 'd']] });
  // no result while playing
  const r = toPlay();
  expect(andar.result!(r.s)).toBeNull();
});

test('leaving: an emptied team gets a player from the other; a 2-player game ends cleanly', () => {
  const { ctx, s } = toPlay();
  andar.onLeave!(ctx, s, 'c');
  andar.onLeave!(ctx, s, 'd');
  expect(s.teams[1].length).toBe(1);
  expect(s.teams[0].length).toBe(1);
  expect(s.phase).toBe('play');
  const r = setup();
  const two = andar.start(r.ctx, ['a', 'c'], { rounds: 1, seconds: 25 }) as AndarState;
  two.teams = [['a'], ['c']];
  andar.act(r.ctx, two, 'a', { type: 'begin' });
  andar.onLeave!(r.ctx, two, 'c');
  expect(two.phase).toBe('final');
  expect(andar.result!(two)).toBeNull();
});

/* ------------------------------------------------------------------ */
/* Bots                                                                */
/* ------------------------------------------------------------------ */

test('bots: popular answers are known more often; strength matters', () => {
  for (const lv of ['easy', 'smart', 'expert'] as const) expect(knowChance(lv, 1)).toBeGreaterThan(knowChance(lv, 10));
  expect(knowChance('expert', 10)).toBeGreaterThan(knowChance('easy', 10));
});

test('bots: easy names the obvious answers, expert the rare ones it knows; expert arms خاطر', () => {
  const avgRank = (level: 'easy' | 'smart' | 'expert') => {
    let sum = 0;
    let n = 0;
    let risks = 0;
    for (let k = 0; k < 400; k++) {
      const { s } = toPlay();
      s.know = {};
      const m = botMove(s, 'c', level);
      if (m.kind !== 'answer') continue;
      const r = matchAndar(Q, m.text);
      if (r.kind === 'hit') {
        sum += r.slot + 1;
        n++;
      }
      if (m.risk) risks++;
    }
    return { rank: sum / n, risks };
  };
  const easy = avgRank('easy');
  const expert = avgRank('expert');
  expect(easy.rank).toBeLessThan(4);
  expect(expert.rank).toBeGreaterThan(6);
  expect(expert.risks).toBeGreaterThan(100);
  expect(easy.risks).toBe(0);
});

test('bots: fall into traps sometimes (easy more often), pass when they know nothing left', () => {
  const traps = (level: 'easy' | 'expert') => {
    let n = 0;
    for (let k = 0; k < 600; k++) {
      const { s } = toPlay();
      const m = botMove(s, 'c', level);
      if (m.kind === 'answer' && matchAndar(Q, m.text).kind === 'trap') n++;
    }
    return n;
  };
  expect(traps('easy')).toBeGreaterThan(traps('expert'));
  expect(traps('easy')).toBeGreaterThan(20);
  const { s } = toPlay();
  s.know = { c: Q.answers.map(() => false) };
  expect(botMove(s, 'c', 'expert')).toEqual({ kind: 'pass' });
  s.passLeft[1] = false;
  const m = botMove(s, 'c', 'expert');
  expect(m.kind).toBe('answer');
  if (m.kind === 'answer') expect(matchAndar(Q, m.text).kind === 'hit').toBe(false);
});

test('bots: alone they answer in human time; with a person on the team they wait for 60% of the clock', () => {
  // team 1 = two bots
  const ctx = fakeCtx(['c', 'd']);
  const s = andar.start(ctx, ['a', 'b', 'c', 'd'], { rounds: 1, seconds: 25 }) as AndarState;
  s.teams = [['a', 'b'], ['c', 'd']];
  s.starter = 1;
  andar.act(ctx, s, 'a', { type: 'begin' });
  andar.botPlan!(ctx, s, ['c', 'd']);
  const pick = ctx.jobs.find((j) => j.a.type === 'pick')!;
  expect(pick.at - ctx.now).toBeGreaterThanOrEqual(1800);
  expect(pick.at - ctx.now).toBeLessThan(25_000);
  // bots and a person on team 1: the bot waits
  const ctx2 = fakeCtx(['d']);
  const s2 = andar.start(ctx2, ['a', 'b', 'c', 'd'], { rounds: 1, seconds: 25 }) as AndarState;
  s2.teams = [['a', 'b'], ['c', 'd']];
  s2.starter = 0;
  andar.act(ctx2, s2, 'a', { type: 'begin' });
  draft(ctx2, s2);
  expect(s2.turn).toBe(1);
  andar.botPlan!(ctx2, s2, ['d']);
  const ans = ctx2.jobs.find((j) => j.a.type === 'answer' || j.a.type === 'pass')!;
  expect(ans.at - s2.turnStart).toBeGreaterThanOrEqual(25_000 * HUMAN_LEAD);
  expect(ans.at - s2.turnStart).toBeLessThan(25_000);
  // a bot never answers for the team that is not on turn
  expect(ctx2.jobs.every((j) => j.by === 'd')).toBe(true);
});

test('bots: a room of bots plays a whole game by itself', () => {
  const bots = ['b1', 'b2', 'b3', 'b4'];
  const ctx = fakeCtx(bots, 'smart');
  const s = andar.start(ctx, bots, { rounds: 2, seconds: 20 }) as AndarState;
  for (let k = 0; k < 4000 && s.phase !== 'final'; k++) {
    andar.botPlan!(ctx, s, bots);
    ctx.jobs.sort((x, y) => x.at - y.at);
    const job = ctx.jobs.shift();
    const next = Math.min(job?.at ?? Infinity, s.endsAt ?? Infinity);
    if (next === Infinity) break;
    ctx.now = next;
    if (job && job.at <= (s.endsAt ?? Infinity)) {
      try {
        andar.act(ctx, s, job.by, job.a);
      } catch {
        /* a stale bot move */
      }
    } else {
      if (job) ctx.jobs.unshift(job);
      andar.tick!(ctx, s);
    }
  }
  expect(s.phase).toBe('final');
  expect(s.history.length).toBe(8);
  expect(s.scores[0] + s.scores[1]).not.toBe(0);
});

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

/** Dialect words that must not be shown (the question, answers and traps as shown are فصحى). */
const DIALECT = ['ماشي', 'بزاف', 'ديال', 'واش', 'دابا', 'كيفاش', 'شنو', 'علاش', 'فين', 'بغيت', 'كاين', 'مزيان', 'زوين', 'حوايج', 'ساروت', 'تلفون', 'بورطابل', 'طوموبيل', 'طوبيس', 'موطور', 'كبوط', 'صباط', 'تقاشر', 'شطيب', 'تصبين', 'شارجور', 'دلاح', 'طاكسي', 'أتاي', 'براد', 'غميضة', 'خيزو', 'مطيشة', 'دنجال', 'كرموس', 'قمرون', 'فرماج', 'ياغورت', 'سداري', 'طابلة', 'ريموت', 'تليكوموند', 'لامبة', 'وزرة', 'مريلة', 'كراب', 'حلايقي', 'شورط'].map((w) => norm(w));

test('content: 20+ categories × 15+ questions (≥ 320), each with 10 distinct answers and 1–3 traps', () => {
  expect(ANDAR_CATEGORIES.length).toBeGreaterThanOrEqual(20);
  for (const c of ANDAR_CATEGORIES) expect(c.questions.length, c.id).toBeGreaterThanOrEqual(15);
  expect(ANDAR_QUESTIONS.length).toBeGreaterThanOrEqual(320);
  const texts = new Set<string>();
  for (const q of ANDAR_QUESTIONS) {
    const where = `${q.cat}: ${q.q}`;
    expect(q.q.length, where).toBeGreaterThan(3);
    expect(texts.has(`${q.cat}|${q.q}`), `duplicate ${where}`).toBe(false);
    texts.add(`${q.cat}|${q.q}`);
    expect(q.answers.length, where).toBe(10);
    expect(q.traps.length, where).toBeGreaterThanOrEqual(1);
    expect(q.traps.length, where).toBeLessThanOrEqual(3);
    for (const a of [...q.answers, ...q.traps]) expect(a.text.length, where).toBeGreaterThan(0);
    expect(new Set(q.answers.map((a) => answerKey(a.text))).size, where).toBe(10);
  }
});

test('content: every name finds only its own answer; no answer is a trap; no alias collides', () => {
  const bad: string[] = [];
  for (const q of ANDAR_QUESTIONS) {
    const answerKeys = q.answers.map((a) => new Set(andarNames(a).map(answerKey)));
    q.answers.forEach((a, i) => {
      for (const n of andarNames(a)) {
        const hits = andarCandidates(q, n);
        if (hits.length !== 1 || hits[0] !== i) bad.push(`${q.q}: «${n}» → ${hits.join(',')} (want ${i})`);
        answerKeys.forEach((keys, j) => {
          if (j !== i && keys.has(answerKey(n))) bad.push(`${q.q}: alias «${n}» of ${i} is also ${j}`);
        });
      }
    });
    q.traps.forEach((t, i) => {
      for (const n of andarNames(t)) {
        const hits = andarCandidates(q, n);
        if (hits.length !== 1 || hits[0] !== 10 + i) bad.push(`${q.q}: trap «${n}» → ${hits.join(',')} (want trap ${i})`);
        if (answerKeys.some((keys) => keys.has(answerKey(n)))) bad.push(`${q.q}: trap «${n}» is an answer`);
      }
    });
  }
  expect(bad).toEqual([]);
});

test('content: what is shown is فصحى, and the map rules hold', () => {
  const bad: string[] = [];
  for (const q of ANDAR_QUESTIONS) {
    for (const s of [q.q, ...q.answers.map((a) => a.text), ...q.traps.map((t) => t.text)]) {
      const words = norm(s.replace(/[()«»"'.,،؛:!?؟\-–—|]/g, ' '))
        .split(' ')
        .filter(Boolean);
      for (const w of words) if (DIALECT.includes(w) || DIALECT.includes(stripAl(w))) bad.push(`${q.q}: «${s}»`);
    }
    for (const n of [...q.answers, ...q.traps].flatMap(andarNames)) {
      if (n.includes('الصحراء الغربية') || n.includes('إسرائيل') || n.includes('اسرائيل')) bad.push(`${q.q}: «${n}»`);
    }
  }
  expect(bad).toEqual([]);
  // Palestine is named where it belongs
  const arab = ANDAR_QUESTIONS.find((q) => q.q === 'دولة عربية')!;
  expect(arab.answers.some((a) => a.text === 'فلسطين')).toBe(true);
});
