/** «الأندر أغلى» — the screen (teams, category draft, the board, the reveal, the end) and the lobby settings. */
import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Icon } from '@/art/icons';
import { client } from '@/lib/client';
import { haptic } from '@/lib/sfx';
import {
  ANDAR_RISK_PENALTY,
  ANDAR_ROUND_CHOICES,
  ANDAR_SECOND_CHOICES,
  ANDAR_TEAMS,
  ANDAR_TRAP_PENALTY,
  type AndarEvent,
  type AndarTeam,
  type AndarView,
} from '@/shared/games/andar';
import { li } from '@/shared/li';
import type { RoomView } from '@/shared/protocol';
import { C, F, alpha } from '@/theme';
import { Card, PlayerTag, Row } from '@/ui/bits';
import { Btn } from '@/ui/btn';
import { ChipPicker } from '@/ui/controls';
import { Field } from '@/ui/field';
import { Confetti, Shake, TimerBar } from '@/ui/fun';
import { dk } from '@/ui/layout';
import { useContentWidth } from '@/ui/screen';
import { Txt, num } from '@/ui/txt';

import { Board, DraftGrid, QuestionCard, TeamBar, Traps } from './andar-board';
import { HostNote, PhaseTitle, PlayAgain, ResultBanner, Spectator } from './common';
import { helpers, type Helpers } from './helpers';
import { RoundHeader } from './islamic-ui';
import { TeamCard, TeamResult } from './taboo-teams';

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** points in a sentence, in words (a sign next to Arabic text can land on the wrong side) */
const sn = (n: number) => (n < 0 ? `خصم ${num(-n)}` : `${num(n)} نقطة`);

/* ------------------------------------------------------------------ */
/* Teams                                                               */
/* ------------------------------------------------------------------ */

function TeamsPhase({ room, view, h }: { room: RoomView; view: AndarView; h: Helpers }) {
  return (
    <>
      <PhaseTitle icon="users" title="الفريقان" sub={h.isHost ? 'اضغط على لاعب لنقله إلى الفريق الآخر' : 'المضيف يجهّز الفريقين'} />
      {([0, 1] as const).map((t) => (
        <TeamCard key={t} name={ANDAR_TEAMS[t].name} color={ANDAR_TEAMS[t].color} count={view.teams[t].length}>
          {view.teams[t].map((id) => (
            <PlayerTag key={id} player={h.player(id)} size={50} sub={id === h.me ? '(أنت)' : undefined} onPress={h.isHost ? () => h.act('swap', { id }) : undefined} />
          ))}
        </TeamCard>
      ))}
      <Txt v="tiny" center color={C.dim}>
        {`${num(view.rounds)} ${view.rounds === 1 ? 'جولة' : view.rounds === 2 ? 'جولتان' : 'جولات'} · ${num(view.perRound)} أسئلة في كل جولة · ${num(room.settings.andar.seconds)} ثانية لكل دور`}
      </Txt>
      {h.isHost ? (
        <>
          <Btn size="md" ghost icon="shuffle" label="خلط الفريقين" onPress={() => h.act('shuffle')} />
          <Btn size="xl" icon="play" label="هيا نبدأ" color={C.green} onPress={() => h.act('begin')} />
        </>
      ) : (
        <HostNote>في انتظار المضيف</HostNote>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Draft                                                               */
/* ------------------------------------------------------------------ */

function DraftPhase({ view, h, myTeam, width }: { view: AndarView; h: Helpers; myTeam: AndarTeam | null; width: number }) {
  const t = view.draftTurn;
  const mine = t !== null && t === myTeam;
  const picks = view.cards.filter((c) => c.team !== null).length;
  return (
    <>
      <Txt v="h2" center>
        {`اختيار الفئات · الجولة ${num(view.round)}`}
      </Txt>
      {t !== null ? (
        <View style={[styles.turn, { backgroundColor: alpha(ANDAR_TEAMS[t].color, 0.2), borderColor: ANDAR_TEAMS[t].color }]}>
          <Txt v="bold" center>
            {mine ? `دور فريقك في الاختيار (${num(picks + 1)} من ${num(view.perRound)})` : `دور ${ANDAR_TEAMS[t].name} في الاختيار`}
          </Txt>
          <Txt v="tiny" center color={C.muted}>
            {mine ? 'اختر فئة: أول ضغطة من الفريق هي التي تُحسب' : 'الفريق الآخر يجيب أولاً في الفئة التي يختارها خصمه'}
          </Txt>
        </View>
      ) : null}
      {view.endsAt ? <TimerBar endsAt={view.endsAt} total={view.timerTotal} onTick={mine} /> : null}
      <DraftGrid
        view={view}
        width={width}
        canPick={mine}
        nameOf={(id) => (id ? (id === h.me ? 'اختيارك' : `اختيار من ${h.player(id).name}`) : null)}
        onPick={(index) => h.act('pick', { index, step: view.step })}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Play                                                                */
/* ------------------------------------------------------------------ */

/** The answer box: enabled only for the team on turn; emptied after each send and for every new prompt. */
function AnswerBox({ view, h, enabled }: { view: AndarView; h: Helpers; enabled: boolean }) {
  const [typed, setTyped] = useState({ step: -1, text: '' });
  const text = typed.step === view.step ? typed.text : '';
  const send = () => {
    if (!enabled || !text.trim()) return;
    haptic.medium();
    h.act('answer', { text, step: view.step });
    setTyped({ step: view.step, text: '' });
  };
  return (
    <Row gap={8}>
      <Field
        value={text}
        onChangeText={(t) => setTyped({ step: view.step, text: t })}
        onSubmitEditing={send}
        editable={enabled}
        placeholder={enabled ? 'اكتب جواباً من العشرة' : 'انتظر دور فريقك'}
        placeholderTextColor={C.dim}
        autoFocus={enabled}
        autoCorrect={false}
        maxLength={60}
        returnKeyType="send"
        style={[styles.input, !enabled && styles.inputOff]}
      />
      <Btn size="md" icon="check" label="أرسل" disabled={!enabled || !text.trim()} onPress={send} />
    </Row>
  );
}

function eventLine(e: AndarEvent, h: Helpers): { text: string; color: string } {
  const who = e.by ? (e.by === h.me ? 'منك' : `من ${h.player(e.by).name}`) : '';
  switch (e.kind) {
    case 'hit':
      return { text: `جواب ${who}: «${e.text}» ✓ ${sn(e.delta)}${e.doubled ? ' (خاطر ×2)' : ''}`, color: C.green };
    case 'trap':
      return { text: `فخ! «${e.text}» — ${sn(e.delta)}`, color: C.red };
    case 'miss':
      return { text: `جواب ${who}: «${e.text}» ✗${e.delta ? ` و${sn(e.delta)}` : ''}`, color: C.red };
    case 'dup':
      return { text: `«${e.text}»: مكشوف من قبل — جرّب جواباً آخر`, color: C.yellow };
    case 'timeout':
      return { text: `انتهى الوقت: ✗ ل${ANDAR_TEAMS[e.team].name.slice(1)}${e.delta ? ` و${sn(e.delta)}` : ''}`, color: C.red };
    case 'pass':
      return { text: `تمرير ${who} (${ANDAR_TEAMS[e.team].name})`, color: C.cyan };
    case 'risk':
      return { text: `خاطر ${who}: الجواب التالي ×2`, color: C.yellow };
  }
}

function LastLine({ e, h }: { e: AndarEvent | null; h: Helpers }) {
  if (!e) return null;
  const { text, color } = eventLine(e, h);
  const trap = e.kind === 'trap';
  return (
    <Shake trigger={trap ? e.id : null}>
      <Animated.View key={e.id} entering={FadeIn.duration(200)} style={[styles.last, { borderColor: alpha(color, 0.6), backgroundColor: alpha(color, trap ? 0.24 : 0.12) }]}>
        {trap ? <Icon name="siren" size={18} color={C.red} /> : null}
        <Txt v="bold" numberOfLines={2} style={{ flex: 1, fontSize: trap ? 16 : 14 }} color={C.text}>
          {text}
        </Txt>
      </Animated.View>
    </Shake>
  );
}

function TurnPanel({ view, h, myTeam }: { view: AndarView; h: Helpers; myTeam: AndarTeam | null }) {
  const t = view.turn;
  if (t === null) return null;
  const mine = t === myTeam;
  const other: AndarTeam = t === 0 ? 1 : 0;
  const alone = view.strikes[other] >= 3;
  const riskOn = view.riskOn === t;
  const c = ANDAR_TEAMS[t].color;
  return (
    <View style={[styles.panel, { borderColor: alpha(c, 0.8) }]}>
      <Row gap={8} style={{ justifyContent: 'space-between' }}>
        <View style={[styles.turnChip, { backgroundColor: c }]}>
          <Txt v="bold" color="#FFFFFF" numberOfLines={1} style={{ fontSize: 14 }}>
            {`دور ${ANDAR_TEAMS[t].name}`}
          </Txt>
        </View>
        <Txt v="tiny" color={mine ? C.yellow : C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>
          {mine ? (alone ? 'فريقك يكمل وحده' : 'فريقك: تشاوروا!') : alone ? 'يكمل وحده' : 'انتظر دور فريقك'}
        </Txt>
      </Row>
      {riskOn ? (
        <Animated.View entering={FadeIn.duration(200)} style={styles.riskOn}>
          <Icon name="flame" size={16} color={C.ink} />
          <Txt v="bold" color={C.ink} style={{ flex: 1, fontSize: 14 }}>
            {`خاطر مفعّل: الجواب التالي ×2، والخطأ ${sn(-ANDAR_RISK_PENALTY)}`}
          </Txt>
        </Animated.View>
      ) : null}
      {view.endsAt ? <TimerBar endsAt={view.endsAt} total={view.timerTotal} onTick={mine} /> : null}
      <AnswerBox view={view} h={h} enabled={mine} />
      {mine ? (
        <Row gap={8}>
          <Btn
            size="sm"
            flex
            ghost
            icon="skip"
            label={view.passLeft[t] ? 'تمرير' : 'تمرير (استُعمل)'}
            disabled={!view.passLeft[t] || riskOn}
            onPress={() => h.act('pass', { step: view.step })}
          />
          <Btn
            size="sm"
            flex
            icon="flame"
            color={C.orange}
            label={riskOn ? 'خاطر مفعّل' : view.riskLeft[t] ? 'خاطر ×2' : 'خاطر (استُعمل)'}
            disabled={!view.riskLeft[t] || riskOn}
            onPress={() => h.act('risk', { step: view.step })}
          />
        </Row>
      ) : null}
    </View>
  );
}

function RevealPanel({ view, h }: { view: AndarView; h: Helpers }) {
  const last = view.round >= view.rounds && view.qNum >= view.perRound;
  const nextRound = !last && view.qNum >= view.perRound;
  return (
    <Animated.View entering={FadeIn.duration(240)} style={{ gap: 10 }}>
      {view.traps?.length ? <Traps traps={view.traps} /> : null}
      <Row gap={6}>
        {([0, 1] as const).map((t) => (
          <View key={t} style={[styles.qpts, { backgroundColor: alpha(ANDAR_TEAMS[t].color, 0.85) }]}>
            <Txt v="tiny" color="#FFFFFF" numberOfLines={1}>
              {ANDAR_TEAMS[t].name}
            </Txt>
            <Txt style={{ fontFamily: F.display, fontSize: 24, lineHeight: 34, color: '#FFFFFF' }}>{num(signed(view.qPoints[t]))}</Txt>
          </View>
        ))}
      </Row>
      {view.endsAt ? <TimerBar endsAt={view.endsAt} total={view.timerTotal} /> : null}
      {h.isHost ? (
        <Btn size="lg" icon="play" label={last ? 'النتيجة النهائية' : nextRound ? 'الجولة التالية' : 'السؤال التالي'} onPress={() => h.act('next')} />
      ) : (
        <HostNote>{last ? 'النتيجة النهائية بعد قليل' : nextRound ? 'الجولة التالية بعد قليل' : 'السؤال التالي بعد قليل'}</HostNote>
      )}
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* Final                                                               */
/* ------------------------------------------------------------------ */

function FinalPhase({ room, view, h, myTeam }: { room: RoomView; view: AndarView; h: Helpers; myTeam: AndarTeam | null }) {
  const w = view.winner;
  const won = w !== null && w !== -1 && w === myTeam;
  return (
    <>
      {won ? <Confetti /> : null}
      <ResultBanner
        tone={w === -1 || w === null ? 'neutral' : won ? 'good' : myTeam === null ? 'neutral' : 'bad'}
        title={w === -1 || w === null ? 'تعادل!' : won ? 'الفوز لفريقكم!' : `الفوز ${li(ANDAR_TEAMS[w].name)}`}
        sub={`${ANDAR_TEAMS[0].short} ${num(view.scores[0])} · ${ANDAR_TEAMS[1].short} ${num(view.scores[1])}`}
      />
      <TeamResult
        me={h.me}
        winner={w ?? -1}
        teams={([0, 1] as const).map((t) => ({ name: ANDAR_TEAMS[t].name, color: ANDAR_TEAMS[t].color, score: view.scores[t], players: view.teams[t].map(h.player) }))}
      />
      {view.history.length ? (
        <Card style={{ gap: 6 }}>
          <Row gap={6}>
            <Txt v="tiny" color={C.muted} style={{ flex: 1 }}>
              الأسئلة
            </Txt>
            {([0, 1] as const).map((t) => (
              <Txt key={t} v="tiny" center color={ANDAR_TEAMS[t].color} style={styles.histCol}>
                {ANDAR_TEAMS[t].short}
              </Txt>
            ))}
          </Row>
          {view.history.map((x, i) => (
            <Row key={i} gap={6}>
              <View style={[styles.histDot, { backgroundColor: x.color }]} />
              <Txt v="tiny" numberOfLines={1} style={{ flex: 1 }}>
                {x.category}
              </Txt>
              {x.points.map((p, t) => (
                <Txt key={t} center style={[styles.histCol, { fontFamily: F.black, fontSize: 14, lineHeight: 22 }]} color={p > 0 ? C.text : C.dim}>
                  {num(signed(p))}
                </Txt>
              ))}
            </Row>
          ))}
        </Card>
      ) : null}
      <PlayAgain room={room} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export function AndarGame({ room, view }: { room: RoomView; view: AndarView }) {
  const h = helpers(room);
  const cw = useContentWidth();
  const width = Math.min(cw, dk(720));
  const { height } = useWindowDimensions();
  const narrow = width < 340;
  const myTeam: AndarTeam | null = view.teams[0].includes(h.me) ? 0 : view.teams[1].includes(h.me) ? 1 : null;
  if (myTeam === null && view.phase !== 'final') return <Spectator room={room} />;
  if (view.phase === 'teams') return <TeamsPhase room={room} view={view} h={h} />;
  if (view.phase === 'final') return <FinalPhase room={room} view={view} h={h} myTeam={myTeam} />;

  const header = (
    <>
      <RoundHeader label={view.phase === 'draft' ? `الجولة ${num(view.round)} من ${num(view.rounds)}` : `الجولة ${num(view.round)} · السؤال ${num(view.qNum)} من ${num(view.perRound)}`} round={0} rounds={0} />
      <TeamBar view={view} myTeam={myTeam} narrow={narrow} />
      {view.notice ? (
        <Card color={alpha(C.yellow, 0.16)} style={{ paddingVertical: 8 }}>
          <Txt v="bold" center>
            {view.notice}
          </Txt>
        </Card>
      ) : null}
    </>
  );

  if (view.phase === 'draft') {
    return (
      <View style={{ gap: 12, width, alignSelf: 'center' }}>
        {header}
        <DraftPhase view={view} h={h} myTeam={myTeam} width={width} />
      </View>
    );
  }

  const onTurn = view.turn !== null && view.turn === myTeam;
  return (
    <View style={{ gap: 10, width, alignSelf: 'center' }}>
      {header}
      <QuestionCard view={view} narrow={narrow} />
      {/* the team on turn types above the board (on screen on small phones); the others see the board first */}
      {view.phase === 'play' && onTurn ? <TurnPanel view={view} h={h} myTeam={myTeam} /> : null}
      <LastLine e={view.phase === 'play' ? view.last : null} h={h} />
      <Board view={view} narrow={narrow} compact={height < 700} />
      {view.phase === 'play' && !onTurn ? <TurnPanel view={view} h={h} myTeam={myTeam} /> : null}
      {view.phase === 'reveal' ? <RevealPanel view={view} h={h} /> : null}
      {view.phase === 'play' ? (
        <Txt v="tiny" center color={C.dim}>
          {`فخ = ✗ وخصم ${num(ANDAR_TRAP_PENALTY)} نقطة · ثلاثة ✗ تُخرج الفريق من السؤال · الترتيب تقدير من اللعبة`}
        </Txt>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Lobby settings                                                      */
/* ------------------------------------------------------------------ */

export function AndarSettings({ room, editable }: { room: RoomView; editable: boolean }) {
  const s = room.settings.andar;
  const change = (patch: Partial<typeof s>) => client.roomAction({ type: 'settings', game: 'andar', patch });
  const roundLabel = (r: number) => (r === 1 ? 'جولة واحدة' : r === 2 ? 'جولتان' : `${num(r)} جولات`);
  return (
    <View style={{ gap: 10 }}>
      <Txt v="bold">عدد الجولات</Txt>
      <ChipPicker<string> editable={editable} value={String(s.rounds)} onChange={(v) => change({ rounds: Number(v) })} options={ANDAR_ROUND_CHOICES.map((r) => ({ key: String(r), label: roundLabel(r) }))} />
      <Txt v="tiny" color={C.muted}>
        في كل جولة يختار الفريقان 4 فئات بالتناوب، ولكل فئة سؤال.
      </Txt>
      <Txt v="bold">وقت كل دور</Txt>
      <ChipPicker<string> editable={editable} value={String(s.seconds)} onChange={(v) => change({ seconds: Number(v) })} options={ANDAR_SECOND_CHOICES.map((x) => ({ key: String(x), label: `${num(x)} ث` }))} />
    </View>
  );
}

const styles = StyleSheet.create({
  turn: { borderRadius: 16, borderWidth: 1.5, padding: 10, gap: 2 },
  panel: { backgroundColor: C.surface, borderRadius: 18, borderWidth: 2, padding: 10, gap: 8 },
  turnChip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 2, flexShrink: 0 },
  riskOn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F2B33D', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  input: { flex: 1, backgroundColor: C.bg2, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, minHeight: 46, color: C.text, fontFamily: F.bold, fontSize: 17, textAlign: 'right', borderWidth: 2, borderColor: '#8E4FD6' },
  inputOff: { borderColor: C.border, opacity: 0.6 },
  last: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 },
  qpts: { flex: 1, borderRadius: 14, paddingVertical: 6, alignItems: 'center' },
  histCol: { width: 64 },
  histDot: { width: 8, height: 8, borderRadius: 4 },
});
