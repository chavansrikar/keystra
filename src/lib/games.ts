import type { GameId } from '../types';

export interface GameMeta {
  id: GameId;
  title: string;
  kicker: string;
  tagline: string;
  description: string;
  durationSec: number;
  lives: number;
  targetScore: number;
  rules: string[];
  accent: 'coral' | 'lime';
  preview: string;
}

export const GAME_META: Record<GameId, GameMeta> = {
  'word-rain': {
    id: 'word-rain',
    title: 'Word Rain',
    kicker: '60 seconds · 3 lives',
    tagline: 'Catch falling words before they hit the ground.',
    description: 'Words drift down from the top of the board. Type each one completely to clear it and keep the sky open.',
    durationSec: 60,
    lives: 3,
    targetScore: 300,
    rules: [
      'Start typing any visible word — matching words light up as you go.',
      'Finish a word to clear it and grow your combo multiplier.',
      'A word that reaches the ground costs one life.',
      'Wrong keys break your combo. Accuracy keeps you alive.',
    ],
    accent: 'coral',
    preview: 'garden',
  },
  'key-pop': {
    id: 'key-pop',
    title: 'Key Pop',
    kicker: '45 seconds · 3 lives',
    tagline: 'Pop rising letters before they float away.',
    description: 'Single letters bubble up from the bottom. Hit the matching key while a bubble is still on screen — golden bubbles are worth triple.',
    durationSec: 45,
    lives: 3,
    targetScore: 250,
    rules: [
      'Press the letter on a bubble to pop it before it escapes the top.',
      'The lowest bubble pops first when two share a letter.',
      'Golden bubbles award triple points and a small time bonus.',
      'A bubble that escapes costs one life.',
    ],
    accent: 'lime',
    preview: 'J',
  },
};

export const GAME_IDS: GameId[] = ['word-rain', 'key-pop'];

export function gameMeta(id: GameId): GameMeta {
  return GAME_META[id];
}
