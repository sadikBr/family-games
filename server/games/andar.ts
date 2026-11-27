/** «الأندر أغلى» — STUB (to be written). */
import { ANDAR_DEFAULTS, type AndarSettings, type AndarView } from '../../src/shared/games/andar';
import type { GameModule } from '../types';

interface State {
  settings: AndarSettings;
  participants: string[];
  scores: Record<string, number>;
}

export const andar: GameModule<State, AndarSettings> = {
  id: 'andar',
  start(_ctx, participants, settings) {
    return { settings: { ...ANDAR_DEFAULTS, ...settings }, participants: [...participants], scores: Object.fromEntries(participants.map((p) => [p, 0])) };
  },
  act() {},
  view(_ctx, s): AndarView {
    return { game: 'andar', phase: 'play', players: s.participants, scores: s.scores };
  },
};
