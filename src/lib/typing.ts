import type { TestCategory } from '../types';

/* ------------------------------------------------------------------ */
/*  Fingers                                                            */
/* ------------------------------------------------------------------ */

export type FingerId =
  | 'l-pinky'
  | 'l-ring'
  | 'l-middle'
  | 'l-index'
  | 'r-index'
  | 'r-middle'
  | 'r-ring'
  | 'r-pinky'
  | 'thumb';

export interface FingerInfo {
  label: string;
  short: string;
  hand: 'left' | 'right' | 'both';
  color: string;
  home: string;
}

const FINGER_COLOR: Record<string, string> = {
  pinky: 'var(--finger-pinky)',
  ring: 'var(--finger-ring)',
  middle: 'var(--finger-middle)',
  index: 'var(--finger-index)',
  thumb: 'var(--finger-thumb)',
};

export const FINGERS: Record<FingerId, FingerInfo> = {
  'l-pinky': { label: 'Left pinky', short: 'L pinky', hand: 'left', color: FINGER_COLOR.pinky, home: 'A' },
  'l-ring': { label: 'Left ring finger', short: 'L ring', hand: 'left', color: FINGER_COLOR.ring, home: 'S' },
  'l-middle': { label: 'Left middle finger', short: 'L middle', hand: 'left', color: FINGER_COLOR.middle, home: 'D' },
  'l-index': { label: 'Left index finger', short: 'L index', hand: 'left', color: FINGER_COLOR.index, home: 'F' },
  'r-index': { label: 'Right index finger', short: 'R index', hand: 'right', color: FINGER_COLOR.index, home: 'J' },
  'r-middle': { label: 'Right middle finger', short: 'R middle', hand: 'right', color: FINGER_COLOR.middle, home: 'K' },
  'r-ring': { label: 'Right ring finger', short: 'R ring', hand: 'right', color: FINGER_COLOR.ring, home: 'L' },
  'r-pinky': { label: 'Right pinky', short: 'R pinky', hand: 'right', color: FINGER_COLOR.pinky, home: ';' },
  thumb: { label: 'Either thumb', short: 'Thumb', hand: 'both', color: FINGER_COLOR.thumb, home: 'Space' },
};

/* ------------------------------------------------------------------ */
/*  Keyboard layout                                                    */
/* ------------------------------------------------------------------ */

export interface KeyDef {
  id: string;
  code: string;
  base?: string;
  shifted?: string;
  label?: string;
  width: number;
  finger?: FingerId;
  home?: boolean;
  mod?: boolean;
  cls?: string;
}

const key = (
  code: string,
  base: string | undefined,
  finger: FingerId,
  options: Partial<KeyDef> & { label?: string; width?: number; shifted?: string; home?: boolean; mod?: boolean } = {},
): KeyDef => ({
  id: code,
  code,
  base,
  finger,
  width: options.width ?? 1,
  shifted: options.shifted,
  label: options.label,
  home: options.home,
  mod: options.mod,
});

export const KEYBOARD_ROWS: KeyDef[][] = [
  [
    key('Backquote', '`', 'l-pinky', { shifted: '~' }),
    key('Digit1', '1', 'l-pinky', { shifted: '!' }),
    key('Digit2', '2', 'l-ring', { shifted: '@' }),
    key('Digit3', '3', 'l-middle', { shifted: '#' }),
    key('Digit4', '4', 'l-index', { shifted: '$' }),
    key('Digit5', '5', 'l-index', { shifted: '%' }),
    key('Digit6', '6', 'r-index', { shifted: '^' }),
    key('Digit7', '7', 'r-index', { shifted: '&' }),
    key('Digit8', '8', 'r-middle', { shifted: '*' }),
    key('Digit9', '9', 'r-ring', { shifted: '(' }),
    key('Digit0', '0', 'r-pinky', { shifted: ')' }),
    key('Minus', '-', 'r-pinky', { shifted: '_' }),
    key('Equal', '=', 'r-pinky', { shifted: '+' }),
    key('Backspace', undefined, 'r-pinky', { label: 'delete', width: 2, mod: true, cls: 'kb-key--backspace' }),
  ],
  [
    key('Tab', undefined, 'l-pinky', { label: 'tab', width: 1.5, mod: true, cls: 'kb-key--mod' }),
    key('KeyQ', 'q', 'l-pinky'),
    key('KeyW', 'w', 'l-ring'),
    key('KeyE', 'e', 'l-middle'),
    key('KeyR', 'r', 'l-index'),
    key('KeyT', 't', 'l-index'),
    key('KeyY', 'y', 'r-index'),
    key('KeyU', 'u', 'r-index'),
    key('KeyI', 'i', 'r-middle'),
    key('KeyO', 'o', 'r-ring'),
    key('KeyP', 'p', 'r-pinky'),
    key('BracketLeft', '[', 'r-pinky', { shifted: '{' }),
    key('BracketRight', ']', 'r-pinky', { shifted: '}' }),
    key('Backslash', '\\', 'r-pinky', { shifted: '|', width: 1.5 }),
  ],
  [
    key('CapsLock', undefined, 'l-pinky', { label: 'caps', width: 1.75, mod: true, cls: 'kb-key--mod' }),
    key('KeyA', 'a', 'l-pinky', { home: true }),
    key('KeyS', 's', 'l-ring', { home: true }),
    key('KeyD', 'd', 'l-middle', { home: true }),
    key('KeyF', 'f', 'l-index', { home: true }),
    key('KeyG', 'g', 'l-index'),
    key('KeyH', 'h', 'r-index'),
    key('KeyJ', 'j', 'r-index', { home: true }),
    key('KeyK', 'k', 'r-middle', { home: true }),
    key('KeyL', 'l', 'r-ring', { home: true }),
    key('Semicolon', ';', 'r-pinky', { shifted: ':', home: true }),
    key('Quote', "'", 'r-pinky', { shifted: '"' }),
    key('Enter', undefined, 'r-pinky', { label: 'enter', width: 2.25, mod: true, cls: 'kb-key--mod' }),
  ],
  [
    key('ShiftLeft', undefined, 'l-pinky', { label: 'shift', width: 2.25, mod: true, cls: 'kb-key--mod' }),
    key('KeyZ', 'z', 'l-pinky'),
    key('KeyX', 'x', 'l-ring'),
    key('KeyC', 'c', 'l-middle'),
    key('KeyV', 'v', 'l-index'),
    key('KeyB', 'b', 'l-index'),
    key('KeyN', 'n', 'r-index'),
    key('KeyM', 'm', 'r-index'),
    key('Comma', ',', 'r-middle', { shifted: '<' }),
    key('Period', '.', 'r-ring', { shifted: '>' }),
    key('Slash', '/', 'r-pinky', { shifted: '?' }),
    key('ShiftRight', undefined, 'r-pinky', { label: 'shift', width: 2.75, mod: true, cls: 'kb-key--mod' }),
  ],
  [
    key('ControlLeft', undefined, 'l-pinky', { label: 'ctrl', width: 1.25, mod: true, cls: 'kb-key--mod' }),
    key('MetaLeft', undefined, 'l-pinky', { label: 'cmd', width: 1.25, mod: true, cls: 'kb-key--mod' }),
    key('AltLeft', undefined, 'thumb', { label: 'alt', width: 1.25, mod: true, cls: 'kb-key--mod' }),
    key('Space', ' ', 'thumb', { label: '', width: 6.25, home: false }),
    key('AltRight', undefined, 'thumb', { label: 'alt', width: 1.25, mod: true, cls: 'kb-key--mod' }),
    key('MetaRight', undefined, 'thumb', { label: 'cmd', width: 1.25, mod: true, cls: 'kb-key--mod' }),
    key('ContextMenu', undefined, 'r-pinky', { label: 'ctrl', width: 1.25, mod: true, cls: 'kb-key--mod' }),
  ],
];

export const ALL_KEYS: KeyDef[] = KEYBOARD_ROWS.flat();
export const KEY_BY_CODE: Record<string, KeyDef> = Object.fromEntries(ALL_KEYS.map((k) => [k.code, k]));

const CHAR_MAP: Record<string, { code: string; shift: boolean }> = {};
for (const k of ALL_KEYS) {
  if (k.mod || k.base === undefined) continue;
  if (k.base !== ' ') CHAR_MAP[k.base] = { code: k.code, shift: false };
  if (/^[a-z]$/.test(k.base)) {
    CHAR_MAP[k.base.toUpperCase()] = { code: k.code, shift: true };
  }
  if (k.shifted) CHAR_MAP[k.shifted] = { code: k.code, shift: true };
}
CHAR_MAP[' '] = { code: 'Space', shift: false };

export function keyCapLabel(k: KeyDef): string {
  if (k.label !== undefined) return k.label;
  if (!k.base) return '';
  if (/^[a-z]$/.test(k.base)) return k.base.toUpperCase();
  return k.base;
}

export interface CharHint {
  char: string;
  shown: string;
  code: string;
  shiftCode: string | null;
  shift: boolean;
  finger: FingerId;
  fingerLabel: string;
  fingerShort: string;
  color: string;
  hand: 'left' | 'right' | 'both';
  keyLabel: string;
  comboLabel: string;
  fingerHome: string;
}

export function getCharHint(char: string): CharHint {
  const ch = char === '\n' ? ' ' : char;
  const mapped = CHAR_MAP[ch] ?? CHAR_MAP[ch.toLowerCase()] ?? { code: 'Space', shift: false };
  const def = KEY_BY_CODE[mapped.code] ?? KEY_BY_CODE.Space;
  const finger = def.finger ?? 'thumb';
  const info = FINGERS[finger];
  const shift = Boolean(mapped.shift);
  let shiftCode: string | null = null;
  if (shift) {
    shiftCode = info.hand === 'left' ? 'ShiftRight' : info.hand === 'right' ? 'ShiftLeft' : null;
  }
  const keyLabel = ch === ' ' ? 'Space' : ch;
  const baseLabel = keyCapLabel(def) || (ch === ' ' ? 'Space' : ch);
  const comboLabel = ch === ' '
    ? 'Space'
    : shift
      ? `Shift + ${/^[a-z]$/i.test(ch) ? ch.toUpperCase() : baseLabel}`
      : /^[a-z]$/i.test(ch)
        ? ch.toUpperCase()
        : ch;
  const fingerLabel = info.label;
  return {
    char: ch,
    shown: ch === ' ' ? 'Space' : ch,
    code: mapped.code,
    shiftCode,
    shift,
    finger,
    fingerLabel,
    fingerShort: info.short,
    color: info.color,
    hand: info.hand,
    keyLabel,
    comboLabel,
    fingerHome: info.home,
  };
}

export const FINGER_LEGEND: { id: FingerId; label: string; color: string }[] = [
  { id: 'l-pinky', label: 'Pinkies', color: FINGER_COLOR.pinky },
  { id: 'l-ring', label: 'Ring', color: FINGER_COLOR.ring },
  { id: 'l-middle', label: 'Middle', color: FINGER_COLOR.middle },
  { id: 'l-index', label: 'Index', color: FINGER_COLOR.index },
  { id: 'thumb', label: 'Thumb', color: FINGER_COLOR.thumb },
];

/* ------------------------------------------------------------------ */
/*  Test configuration + content streams                               */
/* ------------------------------------------------------------------ */

export const TEST_DURATIONS = [
  { sec: 30, label: '30 sec', hint: 'Quick burst' },
  { sec: 60, label: '1 min', hint: 'Classic test' },
  { sec: 120, label: '2 min', hint: 'Find your rhythm' },
  { sec: 180, label: '3 min', hint: 'Stamina run' },
] as const;

export const TEST_CATEGORIES: {
  id: TestCategory;
  title: string;
  description: string;
  sample: string;
}[] = [
  {
    id: 'everyday',
    title: 'Everyday words',
    description: 'The most common English words, lightly punctuated.',
    sample: 'the and for that with have this from they know what when make time good',
  },
  {
    id: 'passages',
    title: 'Passages',
    description: 'Original sentences with a natural, varied rhythm.',
    sample: 'Small steps every morning turn into big results by the end of the year.',
  },
  {
    id: 'numbers',
    title: 'Numbers & symbols',
    description: 'Digits, prices, dates and symbols used in real life.',
    sample: 'Order 24 shipped on 03/14 for $58.40, with a 12% discount applied at checkout.',
  },
];

export function isTestCategory(value: string): value is TestCategory {
  return TEST_CATEGORIES.some((c) => c.id === value);
}

export function testCategoryMeta(category: TestCategory) {
  return TEST_CATEGORIES.find((c) => c.id === category) ?? TEST_CATEGORIES[0];
}

export function durationLabel(sec: number): string {
  if (sec < 60) return `${sec} sec`;
  return `${sec / 60} min`;
}

const EVERYDAY_TEST_WORDS = `
the be to of and a in that have it for not on with he as you do at this but his by from they we say her she
or an will my one all would there their what so up out if about who get which go me when make can like time no
just him know take people into year your good some could them see other than then now look only come over think
also back after use two how our work first well way even new want because any these give day most us is are was
were been has had said did get may much find here thing many those own still last long great little world life
hand high keep kind light line live look made mean more morning most mother move music name near need never next
night number often once open order other paper part pass past pattern people perhaps person pick picture place
plain plan plant play please point power practice prepare present press pretty print probably problem produce
proper protect prove provide pull push question quick quiet quite race radio rain raise reach read ready real
reason receive record red remain remember repeat reply rest result return rich ride right ring rise river road
rock roll room root round rule safe said sail salt same sand save saw scale school science sea search season
seat second seed seem seen self sell send sense sent sentence serve set seven several shape share sharp shine
ship shoe shop short should show side sight sign silent simple since sing single sister sit six size skill sky
sleep slow small smell smile snow soft soil soldier solve some son song soon sort sound south speak special
speed spell spend spoke spot spread spring square stand star start state station stay steam steel step stick
still stone stood stop store story straight strange street stretch strong student study subject success such
sudden sugar suggest summer sun supply sure surface surprise sweet swim symbol system table tail take talk
teach team tell temperature term test than thank that their them then there these they thick thin thing think
third those though thought thousand three through throw thus time tiny tire title today together told tone took
tool top total touch toward town track trade train travel tree triangle trip trouble truck true try turn
twelve twenty twice two type under unit until upon usual valley value vary verb very view village visit voice
wait walk wall want warm wash watch water wave wear weather week weight well went were west what wheel when
where whether which while white whole why wide wife wild will win wind window wing winter wire wise wish with
within without woman wonder wood word work world would write wrong wrote yard year yellow yes yet you young
your
`
  .trim()
  .split(/\s+/);

const PASSAGE_LINES = [
  'Small steps every morning turn into big results by the end of the year.',
  'The rain stopped just before noon, so we walked to the market together.',
  'A calm mind notices more than a hurried one ever will.',
  'Every clean repetition teaches your fingers a little more about the map.',
  'Keep your eyes on the screen and let your hands do the quiet work.',
  'The best way to learn a new skill is to give it a few focused minutes each day.',
  'Good rhythm feels like a conversation: steady, patient, and unhurried.',
  'When a tricky word appears, keep moving and let accuracy lead the way.',
  'A short pause costs far less than a long string of hurried mistakes.',
  'The library closes at seven, but the reading room stays open until nine.',
  'We packed water, sandwiches, and a map before setting off along the ridge.',
  'Clear focus is a skill: take a breath, find the next step, and keep going.',
  'Nothing makes a keyboard feel smaller than knowing exactly where each key lives.',
  'She wrote three letters, sealed them carefully, and walked to the post office.',
  'In the quiet hour before sunrise, the city feels full of possibility.',
  'Practice is most powerful when it is calm, deliberate, and consistent.',
  'The workshop begins on Monday at nine, and the first session is open to everyone.',
  'A good habit is built one ordinary day at a time.',
  'He tuned the old radio until a soft jazz station drifted through the room.',
  'Keep your wrists light, your shoulders low, and your breathing easy.',
  'The trail curved past the orchard and opened onto a wide green valley.',
  'After dinner we sat on the porch and watched the storm move across the hills.',
  'Trust the hours you have already practiced, and let the next sentence arrive.',
  'A steady pace will carry you further than a fast start ever could.',
];

const NUMBER_TEST_LINES = [
  'Order 24 shipped on 03/14 for $58.40, with a 12% discount applied at checkout.',
  'The 9:30 meeting moved to Room 305 on the 2nd floor, from 10:15 to 11:45.',
  'Save 15% on orders over $75 - offer ends 12/31 at 11:59 pm.',
  'In 2027, 15 minutes a day adds up to more than 90 hours over a full year.',
  'Call (555) 014-2027 before 5:00 pm to confirm your booking for 2 guests.',
  'The 4 tallest buildings have 56 floors, 720 windows, and 18 entrances.',
  'At 7:40 pm, 3 friends shared 2 pizzas, 4 salads, and 5 drinks for $68.90.',
  'Please confirm order #4821: 3 items at $19.95 each, 10% off, and delivery by 04/12.',
  'The workshop runs from 9:30 to 11:45 (Room 204); bring 2 notebooks and a laptop.',
  'If x = 12 and y = 4, then x + y = 16, x - y = 8, and x / y = 3.',
  'Path: /home/notes/2027 & budget: 50% of $1,200 + $300 for extras.',
  'Use [brackets] for notes, (parentheses) for details, and "quotes" for titles.',
  'Send to team@keystra.app or call (555) 014-2027 before 5:00 pm today.',
  'The 8:05 train leaves from Platform 3 and arrives at 10:42 with 1 stop.',
  'Mix 2 cups of flour, 1/2 cup of sugar, and 3 eggs; bake at 180 C for 25-30 minutes.',
  'Total: 14 items | Subtotal: $126.50 | Tax: $10.12 | Due: $136.62.',
  'On 10/01 at 10:10, the 100 guests each received 1 map and 10 tokens.',
  'The final list {alpha, beta, gamma} sits in folder [03 - drafts] under section (B).',
  'We met at 4:45 in Room 567 with 6 notes and 7 folders for the 47 guests.',
  'She ordered 3 boxes of 28 markers for 9 teams and paid $83 on the 2nd.',
  'Lift 20% lighter: 2 sets of 8 reps, 30 seconds rest, and 1 minute between rounds.',
  'The archive holds 4,812 photos dated 1998-2027 across 36 folders and 12 albums.',
];

function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickFrom<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

function makeEverydaySentence(rng: () => number): string {
  const length = 7 + Math.floor(rng() * 5);
  const words: string[] = [];
  for (let i = 0; i < length; i += 1) {
    let w = pickFrom(EVERYDAY_TEST_WORDS, rng);
    if (words.length && w === words[words.length - 1]) w = EVERYDAY_TEST_WORDS[(EVERYDAY_TEST_WORDS.indexOf(w) + 11) % EVERYDAY_TEST_WORDS.length];
    words.push(w);
  }
  const commaAt = 3 + Math.floor(rng() * 2);
  words[commaAt] = `${words[commaAt]},`;
  words[0] = words[0][0].toUpperCase() + words[0].slice(1);
  const end = rng() < 0.1 ? '!' : '.';
  words[length - 1] = `${words[length - 1]}${end}`;
  return words.join(' ');
}

export interface TestStream {
  next(): string;
}

export function createTestStream(category: TestCategory, seed = Date.now()): TestStream {
  const rng = seededRandom(seed);
  let last = '';
  const pickLine = (pool: string[]): string => {
    for (let i = 0; i < 12; i += 1) {
      const line = pickFrom(pool, rng);
      if (line !== last) {
        last = line;
        return line;
      }
    }
    return pickFrom(pool, rng);
  };

  return {
    next(): string {
      if (category === 'everyday') {
        const a = makeEverydaySentence(rng);
        const b = makeEverydaySentence(rng);
        last = `${a} ${b}`;
        return last;
      }
      if (category === 'passages') {
        const a = pickLine(PASSAGE_LINES);
        let b = pickLine(PASSAGE_LINES);
        if (a.length + b.length > 175) return a;
        return `${a} ${b}`;
      }
      // Numbers & symbols: 1–2 curated lines per chunk.
      let chunk = pickLine(NUMBER_TEST_LINES);
      if (chunk.length < 86) {
        const second = pickLine(NUMBER_TEST_LINES);
        if (chunk.length + second.length <= 165) chunk = `${chunk} ${second}`;
      }
      last = chunk;
      return chunk;
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Formatting helpers                                                 */
/* ------------------------------------------------------------------ */

export function formatClock(ms: number, options: { tenths?: boolean } = {}): string {
  const safe = Math.max(0, ms);
  if (options.tenths && safe < 60000) return `${(safe / 1000).toFixed(1)}s`;
  const total = Math.ceil(safe / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatMinutes(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function average(nums: number[]): number {
  if (!nums.length) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function scrollToTop(): void {
  try {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    window.scrollTo(0, 0);
  }
}
