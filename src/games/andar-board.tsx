/**
 * «الأندر أغلى» — the pieces of the screen: the two team chips (score, ✗ marks, «تمرير» / «خاطر» tokens),
 * the question card, the 10-slot board in two columns of five (rank and value always shown, the answer once
 * found, in the colour of the team that found it), the traps of the reveal and the category cards of the draft.
 */
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { Icon, type IconName } from '@/art/icons';
import { haptic } from '@/lib/sfx';
import { ANDAR_STRIKES, ANDAR_TEAMS, type AndarCard, type AndarSlot, type AndarTeam, type AndarView } from '@/shared/games/andar';
import { C, F, alpha } from '@/theme';
import { Row } from '@/ui/bits';
import { Txt, num } from '@/ui/txt';

export const BOARD_BG = '#1B1745';
const GOLD = '#F2B33D';
/** the value pills go from a quiet lilac (10) to gold (100): the rarer, the brighter */
const valueColor = (rank: number) => (rank >= 9 ? GOLD : rank >= 7 ? '#E3A6F0' : rank >= 4 ? '#B79BEA' : '#8F86C9');

const teamColor = (t: AndarTeam) => ANDAR_TEAMS[t].color;

/* ------------------------------------------------------------------ */
/* Teams                                                               */
/* ------------------------------------------------------------------ */

function Marks({ count, color }: { count: number; color: string }) {
  return (
    <Row gap={3}>
      {Array.from({ length: ANDAR_STRIKES }, (_, i) => (
        <View key={i} style={[styles.mark, i < count ? { backgroundColor: C.red, borderColor: C.red } : { borderColor: alpha(color, 0.45) }]}>
          <Icon name="close" size={10} color={i < count ? '#FFFFFF' : alpha(color, 0.5)} />
        </View>
      ))}
    </Row>
  );
}

/** One token: «تمرير» or «خاطر», faded once used. */
function Token({ label, left, on }: { label: string; left: boolean; on?: boolean }) {
  return (
    <View style={[styles.token, on ? styles.tokenOn : null, !left && !on ? { opacity: 0.35 } : null]}>
      <Txt style={{ fontFamily: F.bold, fontSize: 10, lineHeight: 15, color: on ? C.ink : C.muted, textDecorationLine: !left && !on ? 'line-through' : 'none' }}>{label}</Txt>
    </View>
  );
}

/** Both teams side by side: name, score, ✗ marks of this question and the tokens left. */
export function TeamBar({ view, myTeam, narrow }: { view: AndarView; myTeam: AndarTeam | null; narrow: boolean }) {
  const playing = view.phase === 'play' || view.phase === 'reveal';
  return (
    <Row gap={6}>
      {([0, 1] as const).map((t) => {
        const active = view.turn === t || (view.phase === 'draft' && view.draftTurn === t);
        const c = teamColor(t);
        return (
          <View
            key={t}
            accessibilityLabel={`${ANDAR_TEAMS[t].name}: ${view.scores[t]}`}
            style={[styles.team, { borderColor: active ? c : C.border, backgroundColor: active ? alpha(c, 0.22) : C.surface }]}>
            <Row gap={6}>
              <View style={[styles.dot, { backgroundColor: c }]} />
              <Txt v="tiny" numberOfLines={1} style={{ flex: 1, fontSize: 13 }}>
                {narrow ? ANDAR_TEAMS[t].short : ANDAR_TEAMS[t].name}
              </Txt>
              <Txt style={{ fontFamily: F.display, fontSize: 21, lineHeight: 30, color: active ? C.text : GOLD }}>{num(view.scores[t])}</Txt>
            </Row>
            <Row gap={4} style={{ justifyContent: 'space-between' }}>
              {playing ? <Marks count={view.strikes[t]} color={c} /> : <Txt v="tiny" color={C.muted} style={{ fontSize: 11 }}>{myTeam === t ? 'فريقك' : ' '}</Txt>}
              <Row gap={3}>
                <Token label="تمرير" left={view.passLeft[t]} />
                <Token label="خاطر" left={view.riskLeft[t]} on={view.riskOn === t} />
              </Row>
            </Row>
          </View>
        );
      })}
    </Row>
  );
}

/* ------------------------------------------------------------------ */
/* Question                                                            */
/* ------------------------------------------------------------------ */

export function QuestionCard({ view, narrow }: { view: AndarView; narrow: boolean }) {
  const q = view.question;
  if (!q) return null;
  return (
    <Animated.View key={`${view.round}-${view.qNum}`} entering={FadeIn.duration(260)} style={[styles.question, { borderColor: alpha(q.color, 0.6) }]}>
      <Row gap={6} center>
        <View style={[styles.catChip, { backgroundColor: alpha(q.color, 0.25) }]}>
          <Icon name={q.icon as IconName} size={14} color={q.color} />
          <Txt v="tiny" color={C.text} style={{ fontSize: 12 }}>
            {q.category}
          </Txt>
        </View>
        <Txt v="tiny" color={C.dim} style={{ fontSize: 11 }}>
          {`اختيار ${ANDAR_TEAMS[q.pickedBy].name}`}
        </Txt>
      </Row>
      <Txt v="h2" center style={{ fontSize: narrow ? 18 : 20, lineHeight: narrow ? 28 : 31 }}>
        {q.text}
      </Txt>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

function Slot({ slot, height, hot, narrow }: { slot: AndarSlot; height: number; hot: boolean; narrow: boolean }) {
  const open = slot.text !== null;
  const found = slot.team;
  const tint = found === null ? (open ? alpha('#FFFFFF', 0.05) : alpha('#FFFFFF', 0.07)) : alpha(teamColor(found), 0.34);
  const edge = hot ? GOLD : found === null ? C.borderStrong : teamColor(found);
  const doubled = slot.got !== null && slot.got > slot.points;
  const vc = valueColor(slot.rank);
  return (
    <View style={[styles.slot, { height, backgroundColor: tint, borderColor: edge }, hot ? { borderWidth: 2 } : null]}>
      <View style={[styles.rank, { backgroundColor: found === null ? alpha('#FFFFFF', 0.12) : teamColor(found) }]}>
        <Txt style={{ fontFamily: F.black, fontSize: 11, lineHeight: 16, color: found === null ? C.muted : '#FFFFFF' }}>{num(slot.rank)}</Txt>
      </View>
      {open ? (
        <Animated.View entering={FadeInDown.duration(320)} style={{ flex: 1, minWidth: 0 }}>
          <Txt
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            style={{ fontFamily: F.bold, fontSize: narrow ? 13 : 14, lineHeight: narrow ? 17 : 19, color: found === null ? C.muted : C.text }}>
            {slot.text}
          </Txt>
        </Animated.View>
      ) : (
        <View style={{ flex: 1 }}>
          <View style={styles.hiddenLine} />
        </View>
      )}
      <View style={[styles.value, { backgroundColor: open && found === null ? alpha(vc, 0.25) : alpha(vc, 0.9) }]}>
        <Txt style={{ fontFamily: F.black, fontSize: narrow ? 12 : 13, lineHeight: 18, color: open && found === null ? C.muted : C.ink }}>
          {doubled ? num(slot.got ?? 0) : num(slot.points)}
        </Txt>
      </View>
    </View>
  );
}

/** Ten slots in two columns of five: 1–5 (the popular ones) and 6–10 (the rare ones, worth more). */
export function Board({ view, narrow, compact }: { view: AndarView; narrow: boolean; compact: boolean }) {
  const hot = view.last && view.last.kind === 'hit' ? view.last.rank : null;
  const height = compact ? 40 : 46;
  const col = (from: number) => (
    <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
      {view.slots.slice(from, from + 5).map((s) => (
        <Slot key={`${view.round}-${view.qNum}-${s.rank}`} slot={s} height={height} hot={hot === s.rank} narrow={narrow} />
      ))}
    </View>
  );
  return (
    <View style={styles.board}>
      <Row gap={6} style={{ alignItems: 'flex-start' }}>
        {col(0)}
        {col(5)}
      </Row>
      <Row gap={6} style={{ justifyContent: 'space-between' }}>
        <Txt v="tiny" color={C.dim} style={{ fontSize: 11 }}>
          {'الأشهر ← الأندر'}
        </Txt>
        <Txt v="tiny" color={C.dim} style={{ fontSize: 11 }}>
          {`الجواب رقم ${num(10)} = ${num(100)} نقطة`}
        </Txt>
      </Row>
    </View>
  );
}

/** The traps of the question, shown with the other answers at the end. */
export function Traps({ traps }: { traps: string[] }) {
  return (
    <Animated.View entering={FadeIn.duration(260).delay(150)} style={styles.traps}>
      <Row gap={6}>
        <Icon name="siren" size={16} color={C.red} />
        <Txt v="bold" color={C.red}>
          الفخاخ
        </Txt>
        <Txt v="tiny" color={C.muted} style={{ flex: 1 }}>
          {`ليست من العشرة · خصم ${num(30)} نقطة`}
        </Txt>
      </Row>
      <Row wrap gap={6}>
        {traps.map((t) => (
          <View key={t} style={styles.trapChip}>
            <Txt v="tiny" color={C.text}>
              {t}
            </Txt>
          </View>
        ))}
      </Row>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* Draft                                                               */
/* ------------------------------------------------------------------ */

function CategoryCard({ card, width, canPick, name, onPick }: { card: AndarCard; width: number; canPick: boolean; name: string | null; onPick: () => void }) {
  const taken = card.team !== null;
  const tc = taken ? teamColor(card.team!) : null;
  return (
    <Pressable
      disabled={!canPick || taken}
      onPress={() => {
        haptic.medium();
        onPick();
      }}
      accessibilityRole="button"
      accessibilityLabel={card.title}
      style={({ pressed }) => [
        styles.cat,
        { width, borderColor: tc ?? alpha(card.color, canPick ? 0.8 : 0.35), backgroundColor: tc ? alpha(tc, 0.22) : alpha(card.color, 0.14) },
        taken && styles.catTaken,
        pressed && { transform: [{ translateY: 2 }] },
      ]}>
      <View style={[styles.catIcon, { backgroundColor: alpha(card.color, 0.28) }]}>
        <Icon name={card.icon as IconName} size={21} color={card.color} />
      </View>
      <Txt v="bold" center numberOfLines={2} style={{ fontSize: 15, lineHeight: 22 }}>
        {card.title}
      </Txt>
      {taken ? (
        <Animated.View entering={FadeIn.duration(200)} style={{ alignItems: 'center' }}>
          <Txt v="tiny" center color={C.muted} numberOfLines={1} style={{ fontSize: 11 }}>
            {name ?? 'اختيار تلقائي'}
          </Txt>
        </Animated.View>
      ) : null}
      {taken ? (
        <View style={[styles.order, { backgroundColor: tc! }]}>
          <Txt style={{ fontFamily: F.black, fontSize: 12, lineHeight: 18, color: '#FFFFFF' }}>{num(card.order ?? 0)}</Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

/** The category board of the draft: 2 columns on a phone, 4 on a wide stage. */
export function DraftGrid({ view, width, canPick, nameOf, onPick }: { view: AndarView; width: number; canPick: boolean; nameOf: (id: string | null) => string | null; onPick: (i: number) => void }) {
  const cols = width >= 560 ? 4 : 2;
  const gap = 8;
  const w = Math.floor((width - gap * (cols - 1)) / cols);
  return (
    <Row wrap gap={gap} style={{ justifyContent: 'center' }}>
      {view.cards.map((c, i) => (
        <CategoryCard key={c.id} card={c} width={w} canPick={canPick} name={nameOf(c.by)} onPick={() => onPick(i)} />
      ))}
    </Row>
  );
}

const styles = StyleSheet.create({
  team: { flex: 1, minWidth: 0, borderRadius: 14, borderWidth: 1.5, paddingVertical: 6, paddingHorizontal: 8, gap: 4 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  mark: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  token: { borderRadius: 6, paddingHorizontal: 4, backgroundColor: alpha('#FFFFFF', 0.08) },
  tokenOn: { backgroundColor: GOLD },
  question: { backgroundColor: BOARD_BG, borderRadius: 18, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1.5, gap: 4 },
  catChip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  board: { backgroundColor: BOARD_BG, borderRadius: 20, borderWidth: 1.5, borderColor: alpha('#8E4FD6', 0.5), padding: 8, gap: 6 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 11, borderWidth: 1, paddingHorizontal: 5 },
  rank: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  hiddenLine: { height: 3, borderRadius: 2, marginHorizontal: 2, backgroundColor: alpha('#FFFFFF', 0.1) },
  value: { minWidth: 34, height: 24, borderRadius: 8, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  traps: { backgroundColor: alpha(C.red, 0.1), borderRadius: 16, borderWidth: 1, borderColor: alpha(C.red, 0.4), padding: 10, gap: 8 },
  trapChip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: alpha(C.red, 0.25), borderWidth: 1, borderColor: alpha(C.red, 0.6) },
  cat: { borderRadius: 18, borderWidth: 2, paddingVertical: 8, paddingHorizontal: 8, alignItems: 'center', gap: 4, minHeight: 92, justifyContent: 'center' },
  catTaken: { opacity: 0.92 },
  catIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  order: { position: 'absolute', top: 6, start: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
