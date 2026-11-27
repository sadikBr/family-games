/**
 * «الأندر أغلى» — STUB (to be written): the types shared by the server and the app, the default settings and the
 * game's card on the home screen.
 */

export interface AndarSettings {
  rounds: number;
}

export const ANDAR_DEFAULTS: AndarSettings = { rounds: 1 };

export interface AndarView {
  game: 'andar';
  phase: 'play' | 'final';
  players: string[];
  scores: Record<string, number>;
}

export const ANDAR_INFO = {
  title: 'الأندر أغلى',
  tagline: 'عشرة أجوبة لكل سؤال… والجواب الأندر نقاطه أكثر. فريقان يتناوبان!',
  color: '#8E4FD6',
  maxPlayers: 12,
  howTo: ['قريباً.'],
};
