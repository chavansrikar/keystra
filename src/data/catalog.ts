import type { Course, CourseId, Lesson } from '../types';

/* ------------------------------------------------------------------ */
/*  Deterministic helpers                                              */
/* ------------------------------------------------------------------ */

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pick<T>(items: T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)];
}

/* ------------------------------------------------------------------ */
/*  Word bank — everyday English, lowercase only                       */
/* ------------------------------------------------------------------ */

const COMMON_WORDS = `
a able about above across act add after again against age ago agree air all almost alone along already also
always among amount and animal another answer any apple area arm around arrive art as ask at away back bad bag
ball bank base be beach bear beat because become bed been before begin behind being believe bell below best
better between big bird bit black block blow blue board boat body book born both bottom box boy branch bread
break bright bring broad brother brown build burn busy but buy call calm came camp can candle cap capital car
card care carry case cat catch cause cent certain chair chance change chart check chief child choice choose
city class clean clear climb clock close cloth cloud coast coat cold collect color come common company compare
complete cook cool copy corn corner cost could count country course cover craft cross crowd cry cup current cut
dad dance danger dark date daughter day dead deal dear death decide deep deer depend describe design detail
did die differ difficult dinner direct discover dish do doctor dog door double doubt down draw dream dress
drink drive drop dry duck during dust duty each ear early earth ease east easy eat edge effect egg eight either
else end enemy energy engine enjoy enough enter equal escape even evening ever every exact example except excite
exercise expect explain eye face fact fair fall family famous far farm fast father favor fear feed feel feet
fell felt few field fight figure fill final find fine finger finish fire first fish fit five fix flag flame
flash flat flew float floor flow flower fly focus fold follow food foot for force forest forget fork form
forward found four free fresh friend from front fruit full fun funny game garden gas gate gather gave general
gentle get giant gift girl give glad glass go gold gone good got govern grand grass gray great green grew
ground group grow guard guess guide gun had hair half hand hang happen happy hard hat have he head hear heart
heat heavy held help her here hero high hill him his history hit hold hole home hope horse hot hour house how
huge human hundred hunt hurry hurt ice idea if imagine inch include indicate industry insect instead invent iron
is island it item join joy jump just keep kept key kick kid kill kind king kitchen knew know known lady lake
lamp land language large last late laugh law lay lead leaf learn least leave led left leg length less let letter
level lie life lift light like line list listen little live load local lock long look lose lot loud love low
machine made magic main major make man many map march mark market master match material may maybe me mean
measure meat meet melody member men metal method middle might mile milk million mind mine minute miss mix model
modern moment money month moon more morning most mother motionmount mountain move much music must my name narrow
nation natural nature near neck need never new next nice night nine no noise none noon nor north nose not note
nothing notice noun now number object ocean of off offer office often oh oil old on once one only open opposite
or orange order other our out over own page paint pair paper parent part party pass past path pattern pay peace
people per perhaps person pick picture piece place plain plan plane plant play please plural poem point poor
position possible power practice prepare present press pretty print probably problem produce product proper
protect prove provide pull push put question quick quiet quite race radio rain raise ran reach read ready real
reason receive record red remain remember repeat reply rest result return rice rich ride right ring rise river
road rock roll room root rope round row rule run sad safe said sail salt same sand sat save saw say scale school
science sea search season seat second see seed seem seen self sell send sense sent sentence serve set seven
several shall shape share sharp she shell shine ship shoe shop short should shoulder shout show side sight sign
silent simple since sing single sister sit six size skill sky sleep slow small smell smile snow so soft soil
sold soldier solve some son song soon sort sound south space speak special speed spell spend spoke spot spread
spring square stand star start state station stay steam steel step stick still stone stood stop store story
straight strange street stretch strong student study subject success such sudden suffer sugar suggest summer
sun supply sure surface surprise sweet swim syllable symbol system table tail take talk tall teach team tell
temperature ten term test than thank that the their them then there these they thick thin thing think third
this those though thought thousand three through throw thus tie time tiny tire title today together told tone
too took tool top total touch toward town track trade train travel tree triangle trip trouble truck true try
turn twelve twenty twice two type under unit until up upon us use usual valley value vary verb very view
village visit voice vowel wait walk wall want war warm was wash watch water wave way we wear weather week weight
well went were west what wheel when where whether which while white who whole why wide wife wild will win wind
window wing winter wire wise wish with within without woman wonder wood word work world would write wrong wrote
yard year yellow yes yet you young your
`
  .trim()
  .split(/\s+/);

const UNIQUE_WORDS = Array.from(new Set(COMMON_WORDS));

function wordsFor(allowed: string): string[] {
  const set = new Set(Array.from(allowed.replace(/[^a-z]/g, '')));
  return UNIQUE_WORDS.filter((w) => Array.from(w).every((c) => set.has(c)));
}

function patternTokens(keys: string[], rng: () => number, count: number): string[] {
  const clean = Array.from(new Set(keys.filter((k) => k !== ' ' && k !== '\t')));
  if (clean.length === 0) return [];
  let candidates: string[] = [];
  if (clean.length === 1) {
    candidates = [clean[0].repeat(3)];
  } else if (clean.length === 2) {
    const [a, b] = clean;
    candidates = [a.repeat(3), b.repeat(3), a + b + a, b + a + b, a + b + b, b + a + a, a + a + b, b + b + a];
  } else {
    // Build short pseudo-words from the focus keys, mixing repeats and neighbours.
    const spaced = shuffle(clean, rng);
    for (let i = 0; i < 14; i += 1) {
      const a = spaced[i % spaced.length];
      const b = spaced[(i * 3 + 1) % spaced.length];
      const c = spaced[(i * 5 + 2) % spaced.length];
      candidates.push(a + b + c);
    }
    for (const k of clean.slice(0, 4)) candidates.push(k.repeat(3));
  }
  const unique = Array.from(new Set(candidates));
  const result: string[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(unique[i % unique.length]);
  }
  return shuffle(result, rng);
}

function accumulatedTokens(allowed: string, rng: () => number, count: number, minLen = 3, maxLen = 4): string[] {
  const chars = Array.from(new Set(allowed.replace(/[^a-z]/g, '')));
  const tokens: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const len = minLen + Math.floor(rng() * (maxLen - minLen + 1));
    let tok = '';
    for (let j = 0; j < len; j += 1) tok += pick(chars, rng);
    tokens.push(tok);
  }
  return tokens;
}

function extendWithWords(start: string[], words: string[], rng: () => number, targetLen: number): string[] {
  const parts = [...start];
  let last = parts[parts.length - 1] ?? '';
  let length = parts.join(' ').length;
  let guard = 0;
  while (length < targetLen && guard < 80) {
    const word = pick(words, rng);
    if (word === last && words.length > 1) {
      guard += 1;
      continue;
    }
    parts.push(word);
    length += word.length + (parts.length > 1 ? 1 : 0);
    last = word;
    guard += 1;
  }
  return parts;
}

function letterSteps(patternKeys: string[], allowed: string, rng: () => number, targetLen: number): string[] {
  const words = wordsFor(allowed);
  const tokenCount = Math.max(8, Math.min(13, Math.round(targetLen / 5.6)));

  // Round 1 — pure key-pair rhythm drill.
  const step1 = patternTokens(patternKeys, rng, tokenCount).join(' ');

  // Round 2 — drill keys, then blend into real words (or more combos early on).
  const head = patternTokens(patternKeys, rng, 3);
  let step2Parts: string[];
  if (words.length >= 4) {
    step2Parts = extendWithWords(head, words, rng, targetLen + 8);
  } else {
    const extras = [...patternTokens(patternKeys, rng, 4), ...accumulatedTokens(allowed, rng, 4, 2, 3)];
    step2Parts = [...head, ...extras];
  }
  const step2 = step2Parts.join(' ');

  // Round 3 — real words if the learner knows enough letters; otherwise flowing letter chunks.
  let step3: string;
  if (words.length >= 6) {
    const first = patternTokens(patternKeys, rng, 1);
    // Step 3 is word-only and calm; start from an empty line.
    step3 = extendWithWords([], words, rng, targetLen + 14).join(' ');
    void first;
  } else {
    const combos = accumulatedTokens(allowed, rng, Math.max(6, Math.round((targetLen + 10) / 4.5)), 2, 4);
    step3 = combos.join(' ');
  }
  return [step1, step2, step3];
}

/* ------------------------------------------------------------------ */
/*  Curated steps for real-world, symbol, speed and code lessons       */
/* ------------------------------------------------------------------ */

interface LessonSeed {
  id: string;
  unitId: string;
  title: string;
  blurb: string;
  focus: string[];
  kind: Lesson['kind'];
  targetWpm: number;
  targetAccuracy?: number;
  tip: string;
  steps: string[];
}

interface LetterSeed extends Omit<LessonSeed, 'steps'> {
  add: string;
  patternKeys: string[];
  targetLen: number;
}

const TOUCH_UNITS = [
  { id: 'starting-out', title: 'Starting Out', description: 'Home row anchors: J, F, D, K, S, L, A and ;.' },
  { id: 'reaching-up', title: 'Reaching Up', description: 'Top row reach: E, I, R, U, T, Y, W, O, Q and P.' },
  { id: 'down-below', title: 'Down Below', description: 'Bottom row control: V, N, C, M, X, Z, B and punctuation.' },
  { id: 'real-world', title: 'Real World', description: 'Capitals, punctuation, numbers and everyday words.' },
  { id: 'finish-line', title: 'Your Finish Line', description: 'Put every key together and earn your Touch Typing check.' },
];

const TOUCH_LETTERS: LetterSeed[] = [
  {
    id: 'tt-1', unitId: 'starting-out', title: 'J, F & Space', blurb: 'Meet your home row anchors and the space bar.',
    focus: ['j', 'f', ' '], add: 'fj ', patternKeys: ['j', 'f'], targetLen: 46, kind: 'lesson', targetWpm: 15,
    tip: 'Rest your index fingers on F and J — those little bumps are your anchors. Use either thumb for the space bar and keep your wrists light.',
  },
  {
    id: 'tt-2', unitId: 'starting-out', title: 'D & K', blurb: 'Add the middle fingers to your home position.',
    focus: ['d', 'k'], add: 'dk', patternKeys: ['d', 'k'], targetLen: 50, kind: 'lesson', targetWpm: 16,
    tip: 'From F and J, let your middle fingers drop naturally onto D and K. Keep the other fingers resting on their home keys.',
  },
  {
    id: 'tt-3', unitId: 'starting-out', title: 'S & L', blurb: 'Bring in the ring fingers without moving your hands.',
    focus: ['s', 'l'], add: 'sl', patternKeys: ['s', 'l'], targetLen: 54, kind: 'lesson', targetWpm: 16,
    tip: 'Reach for S and L with your ring fingers only. Your index fingers should stay parked on F and J the whole time.',
  },
  {
    id: 'tt-4', unitId: 'starting-out', title: 'A & ;', blurb: 'Complete the home row with the little fingers.',
    focus: ['a', ';'], add: 'a;', patternKeys: ['a', ';'], targetLen: 58, kind: 'lesson', targetWpm: 18,
    tip: 'Your pinkies stretch to A and ; while the rest of each hand stays anchored. Small reach, quick return.',
  },
  {
    id: 'tt-5', unitId: 'starting-out', title: 'Home Row Review', blurb: 'Blend all eight home keys into smooth words.',
    focus: ['Home row'], add: '', patternKeys: ['f', 'j', 'd', 'k', 's', 'l', 'a', ';'], targetLen: 68, kind: 'review', targetWpm: 20,
    tip: 'Eyes on the words, not your hands. If a key feels uncertain, let the finger return home before the next reach.',
  },
  {
    id: 'tt-6', unitId: 'reaching-up', title: 'E & I', blurb: 'Reach up with your middle fingers to start the top row.',
    focus: ['e', 'i'], add: 'ei', patternKeys: ['e', 'i'], targetLen: 62, kind: 'lesson', targetWpm: 20,
    tip: 'Reach up from D for E and from K for I. Return to the home row after every reach — no floating hands.',
  },
  {
    id: 'tt-7', unitId: 'reaching-up', title: 'R & U', blurb: 'Stretch your index fingers up to R and U.',
    focus: ['r', 'u'], add: 'ru', patternKeys: ['r', 'u'], targetLen: 64, kind: 'lesson', targetWpm: 20,
    tip: 'R sits just above F, and U sits just above J. Think “up and back” rather than reaching across the keyboard.',
  },
  {
    id: 'tt-8', unitId: 'reaching-up', title: 'T & Y', blurb: 'Extend the index fingers one more step for T and Y.',
    focus: ['t', 'y'], add: 'ty', patternKeys: ['t', 'y'], targetLen: 66, kind: 'lesson', targetWpm: 22,
    tip: 'T and Y are the longest reaches of the index fingers. Stretch from the knuckle, keep the wrist still and relaxed.',
  },
  {
    id: 'tt-9', unitId: 'reaching-up', title: 'W, O, Q & P', blurb: 'Finish the top row with ring and little fingers.',
    focus: ['w', 'o', 'q', 'p'], add: 'woqp', patternKeys: ['w', 'o', 'q', 'p'], targetLen: 72, kind: 'lesson', targetWpm: 22,
    tip: 'W and O come from the ring fingers; Q and P from the pinkies. Keep the motion small and let your fingers spring back.',
  },
  {
    id: 'tt-10', unitId: 'reaching-up', title: 'Top Row Review', blurb: 'Mix both rows with real words and quick reaches.',
    focus: ['Home + top'], add: '', patternKeys: ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'], targetLen: 86, kind: 'review', targetWpm: 24,
    tip: 'Look one word ahead. Your fingers can finish the current word while your eyes find the next one.',
  },
  {
    id: 'tt-11', unitId: 'down-below', title: 'V & N', blurb: 'Drop your index fingers down to V and N.',
    focus: ['v', 'n'], add: 'vn', patternKeys: ['v', 'n'], targetLen: 68, kind: 'lesson', targetWpm: 24,
    tip: 'Reach down from F for V and from J for N. Keep your wrists hovered — never rest them on the desk while reaching.',
  },
  {
    id: 'tt-12', unitId: 'down-below', title: 'C & M', blurb: 'Find the middle fingers’ bottom row keys.',
    focus: ['c', 'm'], add: 'cm', patternKeys: ['c', 'm'], targetLen: 70, kind: 'lesson', targetWpm: 24,
    tip: 'C lives under D and M lives under K. Curl your middle fingers down and let them return home immediately.',
  },
  {
    id: 'tt-13', unitId: 'down-below', title: 'X & Comma', blurb: 'Reach down with the ring fingers for X and ,.',
    focus: ['x', ','], add: 'x,', patternKeys: ['x', ','], targetLen: 72, kind: 'lesson', targetWpm: 24,
    tip: 'X is under S; the comma is under K, reached with the right ring finger. No need to look down — feel the home bumps.',
  },
  {
    id: 'tt-14', unitId: 'down-below', title: 'Z & Period', blurb: 'Stretch your pinkies to the last two letters.',
    focus: ['z', '.'], add: 'z.', patternKeys: ['z', '.'], targetLen: 74, kind: 'lesson', targetWpm: 25,
    tip: 'Z and the period are pinky reaches. Keep the rest of the hand still and let only that finger move.',
  },
  {
    id: 'tt-15', unitId: 'down-below', title: 'B & Slash', blurb: 'One more index reach and a handy slash.',
    focus: ['b', '/'], add: 'b/', patternKeys: ['b', '/'], targetLen: 76, kind: 'lesson', targetWpm: 25,
    tip: 'B sits below G — reach with either index finger, whichever feels natural. The slash belongs to the right pinky.',
  },
  {
    id: 'tt-16', unitId: 'down-below', title: 'Bottom Row Review', blurb: 'Bring all three letter rows together.',
    focus: ['Bottom row'], add: '', patternKeys: ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '/'], targetLen: 88, kind: 'review', targetWpm: 26,
    tip: 'Rhythm over rush. A relaxed hand finds the bottom row more reliably than a tense one.',
  },
];

const TOUCH_CURATED: LessonSeed[] = [
  {
    id: 'tt-17', unitId: 'real-world', title: 'Capitals & Shift', blurb: 'Use the opposite Shift key for effortless capitals.',
    focus: ['Shift', 'A–Z'], kind: 'lesson', targetWpm: 26,
    tip: 'For a capital letter, hold Shift with the pinky of the opposite hand. Left hand letter → right Shift; right hand letter → left Shift.',
    steps: [
      'Jj Ff Dd Kk Ss Ll Aa Qq Pp Zz Xx Cc Vv Bb Nn Mm',
      'The quick brown fox jumps over the lazy dog.',
      'Ready. Set. Type! Practice makes progress, not perfection.',
    ],
  },
  {
    id: 'tt-18', unitId: 'real-world', title: 'Punctuation', blurb: 'Apostrophes, quotes and question marks in real sentences.',
    focus: ["'", '"', '?', '!', ':', '-'], kind: 'lesson', targetWpm: 24,
    tip: 'Punctuation keys sit under your pinkies. Let the pinky stretch while the rest of the hand stays on the home row.',
    steps: [
      "it's time to pause, then go; don't rush - you've got this!",
      '"Where are you?" she asked. "Right here," he said.',
      "Wait: what's the plan? Check lists, add notes, and finish strong!",
    ],
  },
  {
    id: 'tt-19', unitId: 'real-world', title: 'Numbers Row', blurb: 'Reach from the home row to every digit.',
    focus: ['1–0'], kind: 'lesson', targetWpm: 22,
    tip: 'Reach up to the number row from the home keys without looking. Return home after every digit and let the keyboard do the rest.',
    steps: [
      '11 22 33 44 55 66 77 88 99 00 12 34 56 78 90',
      'In 2027, 15 minutes a day adds up to 25 hours in 100 days.',
      'Save 20%, spend $45, and keep 3 receipts for 7 days.',
    ],
  },
  {
    id: 'tt-20', unitId: 'real-world', title: 'Everyday Words', blurb: 'Your first full-speed lap through common English.',
    focus: ['Common words'], kind: 'lesson', targetWpm: 30,
    tip: 'Look at whole words rather than single letters. Your hands already know the path — let them take it.',
    steps: [
      'The best way to get better is to practice a little every single day.',
      'Keep your hands calm, your eyes on the words, and your rhythm steady.',
      'When you make a mistake, slow down for one beat and start again.',
    ],
  },
  {
    id: 'tt-21', unitId: 'finish-line', title: 'Sentence Builder', blurb: 'Flow through capitals, punctuation and long words.',
    focus: ['Sentences'], kind: 'lesson', targetWpm: 32,
    tip: 'Think in phrases. Group three or four words at a time and keep an even pace from the first key to the period.',
    steps: [
      'Small steps every morning turn into big results by the end of the year.',
      'The rain stopped just before noon, so we walked to the market together.',
      'Clear focus is a skill: take a breath, find the next key, and keep going.',
    ],
  },
  {
    id: 'tt-22', unitId: 'finish-line', title: 'Touch Typing Check', blurb: 'A final three-part check to earn your Touch Typing badge.',
    focus: ['Everything'], kind: 'check', targetWpm: 32, targetAccuracy: 94,
    tip: 'Treat this like a calm conversation with the keyboard. Breathe, stay loose, and trust your training.',
    steps: [
      'A steady rhythm matters more than raw speed when you are building a new habit.',
      'Keep your wrists light and your fingers curved; let each key press be quick and clean.',
      'When the letters, numbers, and punctuation feel natural, you have unlocked real typing flow for everyday work.',
    ],
  },
];

/* ------------------------------- Speed & Flow ------------------------------ */

const FLOW_UNITS = [
  { id: 'rhythm', title: 'Find Your Rhythm', description: 'Loosen up with common words, double letters and natural phrases.' },
  { id: 'everyday', title: 'Everyday Speed', description: 'Messages, email, numbers and symbols you meet every day.' },
  { id: 'pace', title: 'Push Your Pace', description: 'Guided pace builders at 35 and 50 WPM, then a final flow check.' },
];

const FLOW_LESSONS: LessonSeed[] = [
  {
    id: 'sf-1', unitId: 'rhythm', title: 'Warm-Up Sprint', blurb: 'Wake up your fingers with the most common English words.',
    focus: ['Common words'], kind: 'lesson', targetWpm: 35,
    tip: 'Do not chase speed yet. Aim for smooth, even gaps between keys — speed is a side effect of rhythm.',
    steps: [
      'the and for that with have this from they know what when make time good',
      'come here just like long more only over take than them well were work year',
      'back call each find give hand high keep last left life live look made most move',
    ],
  },
  {
    id: 'sf-2', unitId: 'rhythm', title: 'Steady Hands', blurb: 'Tame double letters and look-alike words.',
    focus: ['Double letters'], kind: 'lesson', targetWpm: 34,
    tip: 'Double letters have a rhythm: press, release, press again. Do not let the second letter blur into the first.',
    steps: [
      'really happy little better yellow funny summer coffee succeed address letter',
      'The quiet committee discussed the common problems with committed effort.',
      'She sells seashells by the shore; he carefully checks each little letter.',
    ],
  },
  {
    id: 'sf-3', unitId: 'rhythm', title: 'Phrase Flow', blurb: 'Type the phrases you actually use, in smooth bursts.',
    focus: ['Phrases'], kind: 'lesson', targetWpm: 36,
    tip: 'Read each phrase as one chunk. Let your eyes jump from phrase to phrase instead of lingering on every word.',
    steps: [
      'on the other hand, as a result, in the first place, at the same time',
      'Thank you for your help. Let me know what you think when you have a moment.',
      'See you soon, and have a great rest of your day. Talk to you later!',
    ],
  },
  {
    id: 'sf-4', unitId: 'rhythm', title: 'Punctuation Rhythm', blurb: 'Keep your pace steady through commas, quotes and stops.',
    focus: ['Punctuation'], kind: 'lesson', targetWpm: 35,
    tip: 'A comma is not a stop sign. Keep your hands moving through punctuation and let the rhythm carry you.',
    steps: [
      "Well, that was easier than expected! Wasn't it? Let's try the next one.",
      '"Wait for me," she called. "I\'m almost ready to go," he replied.',
      'Plan first; then practice. Keep it simple: one key, one breath, one clean line.',
    ],
  },
  {
    id: 'sf-5', unitId: 'everyday', title: 'Chat & Messages', blurb: 'Casual texts with lowercase starts and quick punctuation.',
    focus: ['Messages'], kind: 'lesson', targetWpm: 36,
    tip: 'Relax your shoulders. Casual text is still typing — keep your fingers on the home row and your eyes on the screen.',
    steps: [
      'hey, are you free later? thinking of grabbing coffee around five if that works',
      "running ten minutes late, sorry! save me a seat and i'll be there soon",
      "just landed, heading over now. can't wait to catch up and hear everything!",
    ],
  },
  {
    id: 'sf-6', unitId: 'everyday', title: 'Email Essentials', blurb: 'Clear, polished lines for work and school email.',
    focus: ['Email'], kind: 'lesson', targetWpm: 38,
    tip: 'Keep a calm, even pace. Email is where a steady 40 WPM feels far better than a rushed 45 with mistakes.',
    steps: [
      'Hi Priya, thank you for sending the notes. I will review them this afternoon.',
      'Please find the updated schedule attached. Let me know if any details need changing.',
      'Best regards, and thanks again for your patience. I look forward to hearing from you.',
    ],
  },
  {
    id: 'sf-7', unitId: 'everyday', title: 'Numbers, Dates & Prices', blurb: 'Digits and symbols mixed into practical sentences.',
    focus: ['0–9', '$', '%', ':'], kind: 'lesson', targetWpm: 32,
    tip: 'Reach for numbers from the home row and come straight back. Say the number in your head as a single chunk.',
    steps: [
      'Order 24 shipped on 03/14 for $58.40, with a 12% discount applied at checkout.',
      'The 9:30 meeting moved to Room 305 on the 2nd floor, from 10:15 to 11:45.',
      'Save 15% on orders over $75 - offer ends 12/31 at 11:59 pm.',
    ],
  },
  {
    id: 'sf-8', unitId: 'everyday', title: 'Symbols at Work', blurb: 'Brackets, quotes and addresses without breaking stride.',
    focus: ['( )', '[ ]', '@', '&'], kind: 'lesson', targetWpm: 32,
    tip: 'Symbols live on the outer edges of the keyboard. Let the pinkies stretch while the rest of the hand stays anchored.',
    steps: [
      'Send to team@keystra.app or call (555) 014-2027 before 5:00 pm today.',
      'Use [brackets] for notes, (parentheses) for details, and "quotes" for titles.',
      'Path: /home/notes/2027 & budget: 50% of $1,200 + $300 for extras.',
    ],
  },
  {
    id: 'sf-9', unitId: 'pace', title: '35 WPM Pace Builder', blurb: 'Longer, calmer passages at a confident conversational pace.',
    focus: ['Pace 35'], kind: 'lesson', targetWpm: 35,
    tip: 'At 35 WPM you have time to look ahead. Keep your eyes a word or two in front of your fingers.',
    steps: [
      'Typing well is less about force and more about trust. When your fingers know the map, speed follows naturally.',
      'Keep your eyes on the screen and let your hands do the quiet work. A steady pace beats a burst of rushed keys.',
      'Every clean repetition teaches your fingers a little more. Breathe, relax your shoulders, and let the words flow.',
    ],
  },
  {
    id: 'sf-10', unitId: 'pace', title: '50 WPM Pace Builder', blurb: 'Push into fast territory while keeping accuracy intact.',
    focus: ['Pace 50'], kind: 'lesson', targetWpm: 50,
    tip: 'Speed comes from smaller motions, not harder key presses. Stay light, look ahead and trust your first instinct.',
    steps: [
      'At a comfortable pace, words begin to arrive as whole shapes instead of single letters. Let that rhythm carry you forward.',
      'Accuracy is the foundation of speed. A clean line typed with confidence will always beat a frantic one full of fixes.',
      'Stay light on the keys, keep the motion small, and look one word ahead. Before long, fast feels like your normal.',
    ],
  },
  {
    id: 'sf-11', unitId: 'pace', title: 'Flow Check', blurb: 'Your Speed & Flow assessment across three rich passages.',
    focus: ['Everything'], kind: 'check', targetWpm: 42, targetAccuracy: 94,
    tip: 'Settle in before the first key. Your only job is to keep a steady rhythm from the first word to the last.',
    steps: [
      'The best typists do not look faster; they simply move with less wasted motion. Their hands stay quiet and their eyes stay ahead.',
      'When a tricky word appears, keep your rhythm steady and let accuracy lead. A short pause costs less than a string of errors.',
      'Practice is most powerful when it is calm and consistent. Ten focused minutes today will outperform an hour of distracted effort next week.',
    ],
  },
];

/* ---------------------------- Numbers & Symbols ---------------------------- */

const SYMBOL_UNITS = [
  { id: 'number-row', title: 'Number Row', description: 'Climb the number row in friendly pairs, then mix all ten digits.' },
  { id: 'symbol-context', title: 'Symbols in Context', description: 'Brackets, money, math and punctuation inside real sentences.' },
];

const SYMBOL_LESSONS: LessonSeed[] = [
  {
    id: 'ns-1', unitId: 'number-row', title: '4, 5, 6 & 7', blurb: 'Left index and right index own the middle of the number row.',
    focus: ['4', '5', '6', '7'], kind: 'lesson', targetWpm: 22,
    tip: '4 and 5 belong to the left index finger; 6 and 7 to the right. Reach up from F and J, then snap straight back home.',
    steps: [
      '444 555 666 777 445 556 667 774 4567 7654 4756 5467',
      '45 54 46 64 47 74 56 65 57 75 67 76 456 567 674 745',
      'We met at 4:45 in Room 567 with 6 notes and 7 folders for the 47 guests.',
    ],
  },
  {
    id: 'ns-2', unitId: 'number-row', title: '3, 8, 2 & 9', blurb: 'Stretch the middle fingers into the number row.',
    focus: ['3', '8', '2', '9'], kind: 'lesson', targetWpm: 22,
    tip: '3 comes from the left middle finger and 8 from the right middle finger. 2 and 9 sit just outside them.',
    steps: [
      '333 888 222 999 338 883 229 992 3829 9238 2839 3982',
      '32 23 38 83 39 93 28 82 29 92 832 298 389 923 238 839',
      'She ordered 3 boxes of 28 markers for 9 teams and paid $83 on the 2nd.',
    ],
  },
  {
    id: 'ns-3', unitId: 'number-row', title: '1 & 0', blurb: 'Finish the row with the pinky reaches, 1 and 0.',
    focus: ['1', '0'], kind: 'lesson', targetWpm: 22,
    tip: '1 belongs to the left pinky and 0 to the right. These are the longest reaches — keep your wrists relaxed and return home.',
    steps: [
      '111 000 101 010 110 001 1001 0110 1010 0101',
      '10 01 12 21 13 31 14 41 15 51 16 61 17 71 18 81 19 91',
      'On 10/01 at 10:10, the 100 guests each received 1 map and 10 tokens.',
    ],
  },
  {
    id: 'ns-4', unitId: 'number-row', title: 'Number Row Review', blurb: 'All ten digits in drills and everyday details.',
    focus: ['1–0'], kind: 'review', targetWpm: 26,
    tip: 'Keep your eyes on the screen. When you trust the reach, the right digit shows up without a glance downward.',
    steps: [
      '12345 67890 09876 54321 10293 84756 19082 37465',
      'The 4 tallest buildings have 56 floors, 720 windows, and 18 entrances.',
      'At 7:40 pm, 3 friends shared 2 pizzas, 4 salads, and 5 drinks for $68.90.',
    ],
  },
  {
    id: 'ns-5', unitId: 'symbol-context', title: 'Brackets & Braces', blurb: 'Build tidy nests of (), [] and {}.',
    focus: ['( )', '[ ]', '{ }'], kind: 'lesson', targetWpm: 24,
    tip: 'Every bracket has a partner. Open with one pinky, close with the other, and keep the rest of your hands quiet on home row.',
    steps: [
      '[[ ]] {{ }} (( )) (()) [[]] {{}} ()[] {}[] ([{}])',
      'Use (parentheses) for asides, [brackets] for edits, and {braces} for groups.',
      'The final list {alpha, beta, gamma} sits in folder [03 - drafts] under section (B).',
    ],
  },
  {
    id: 'ns-6', unitId: 'symbol-context', title: 'Money & Math', blurb: 'Operators and currency without slowing down.',
    focus: ['$', '%', '+', '-', '*', '/', '='], kind: 'lesson', targetWpm: 24,
    tip: 'Operators are Shift-key combos on the right side. Hold Shift with the opposite pinky and use a light, quick press.',
    steps: [
      '$5 + $10 = $15 | 20% - 5% = 15% | 6 * 7 = 42 | 84 / 2 = 42',
      'Save $25 on orders over $100 - that is 20% off - plus free shipping!',
      'If x = 12 and y = 4, then x + y = 16, x - y = 8, and x / y = 3.',
    ],
  },
  {
    id: 'ns-7', unitId: 'symbol-context', title: 'Punctuation Power', blurb: 'Colons, semicolons, quotes and dashes in context.',
    focus: [':', ';', '"', "'", '?', '!', '-'], kind: 'lesson', targetWpm: 26,
    tip: 'Punctuation is part of the rhythm, not a pause. Let the pinky make a clean tap and keep moving.',
    steps: [
      'Stop! Look; listen: is that a question, a warning, or a surprise?',
      '"Absolutely," she said. "Let\'s double-check the details before we send it."',
      'Note: bring ID, proof of address, and a pen - the form takes 10-15 minutes.',
    ],
  },
  {
    id: 'ns-8', unitId: 'symbol-context', title: 'Numbers & Symbols Check', blurb: 'A practical final check for digits and symbols.',
    focus: ['Everything'], kind: 'check', targetWpm: 26, targetAccuracy: 94,
    tip: 'Take one line at a time. Accuracy on symbols is worth more than raw speed, so let each combo land cleanly.',
    steps: [
      'Please confirm order #4821: 3 items at $19.95 each, 10% off, and delivery by 04/12.',
      'The workshop runs from 9:30 to 11:45 (Room 204); bring a laptop, charger, and 2 notebooks.',
      'Tip: save 25% when you spend $60 or more - use code "KEYSTRA25" at checkout!',
    ],
  },
];

/* ------------------------------- Coding Keys ------------------------------- */

const CODE_UNITS = [
  { id: 'syntax-toolkit', title: 'Syntax Toolkit', description: 'Braces, quotes, operators, brackets and underscores.' },
  { id: 'real-code', title: 'Type Real Code', description: 'JavaScript, Python, terminal commands and a final sprint.' },
];

const CODE_LESSONS: LessonSeed[] = [
  {
    id: 'ck-1', unitId: 'syntax-toolkit', title: 'Braces & Semicolons', blurb: 'The two characters every C-style language loves.',
    focus: ['{ }', ';'], kind: 'lesson', targetWpm: 20,
    tip: 'Braces sit on the right of P and the semicolon lives on home row. Use the right pinky for all three with a small, light reach.',
    steps: [
      '{ }; { }; {} {}; {{ }}; { { } }; { }; {};',
      'const total = 0; const count = 12; total = count * 2;',
      'function sum(a, b) { return a + b; } const result = sum(4, 5);',
    ],
  },
  {
    id: 'ck-2', unitId: 'syntax-toolkit', title: 'Parentheses & Quotes', blurb: 'Function calls, strings and quoted messages.',
    focus: ['( )', '"', "'"], kind: 'lesson', targetWpm: 20,
    tip: 'Parentheses come from Shift + 9 and Shift + 0. For double quotes, hold Shift and tap the apostrophe key with the right pinky.',
    steps: [
      '( ) ( ); (( )); ()(); (()); (( )); ( ); (());',
      `console.log("ready"); const name = 'Keystra'; alert("Let's go!");`,
      'if (score > 10) { status = "pro"; } else { status = "keep going"; }',
    ],
  },
  {
    id: 'ck-3', unitId: 'syntax-toolkit', title: 'Operators', blurb: 'Comparison and assignment operators in short lines.',
    focus: ['=', '+', '-', '*', '/', '<', '>', '!'], kind: 'lesson', targetWpm: 22,
    tip: 'Comparison operators like <= and >= combine Shift with the comma and period keys. Slow down just enough to hit both characters.',
    steps: [
      'a = b; a + b; a - b; a * b; a / b; a == b; a != b; a <= b; a >= b;',
      'let x = 10; x += 5; x -= 2; x *= 3; x /= 4; console.log(x > 0 && x < 100);',
      'const ok = (count >= 3) ? true : false; if (!ok || total === 0) { retry(); }',
    ],
  },
  {
    id: 'ck-4', unitId: 'syntax-toolkit', title: 'Brackets, Slashes & Underscores', blurb: 'Arrays, paths and snake_case names.',
    focus: ['[ ]', '/', '_', '\\'], kind: 'lesson', targetWpm: 22,
    tip: 'Underscore is Shift + minus, and the backslash lives above Enter. Keep your right pinky loose through the stretch.',
    steps: [
      '[] [] [[]] [][ ] [[[]]] [_] [__] [a_b] {[]} [(/)]',
      'const path = "C:\\dev\\user_01\\docs"; const item = list[0].name;',
      '// TODO: update file_name_02 [draft] and check api/v2/users/{id}.',
    ],
  },
  {
    id: 'ck-5', unitId: 'real-code', title: 'JavaScript Lines', blurb: 'Arrow functions, arrays and everyday JS syntax.',
    focus: ['JavaScript'], kind: 'lesson', targetWpm: 25,
    tip: 'Read code in small phrases: const, name, equals, value, semicolon. Chunking keeps symbol-heavy lines calm.',
    steps: [
      'const users = ["Ada", "Linus", "Grace"]; users.forEach((name) => console.log(name));',
      'function add(a, b) { return a + b; } const total = add(3, 4);',
      'if (items.length === 0) { return null; } else { render(items); }',
    ],
  },
  {
    id: 'ck-6', unitId: 'real-code', title: 'Python Lines', blurb: 'Colons, brackets and clean, readable Python.',
    focus: ['Python'], kind: 'lesson', targetWpm: 25,
    tip: 'Python uses colons and indentation, but on one line it is all about clean brackets and quotes. Stay relaxed and rhythmic.',
    steps: [
      'def greet(name): return f"Hello, {name}!"',
      'for item in items: print(item["name"], item["score"])',
      'result = [x * 2 for x in range(10) if x % 2 == 0]',
    ],
  },
  {
    id: 'ck-7', unitId: 'real-code', title: 'Terminal Commands', blurb: 'Git, npm and pipes — the commands you type every day.',
    focus: ['Terminal'], kind: 'lesson', targetWpm: 25,
    tip: 'Terminal syntax loves short flags and pipes. Keep your right pinky ready for -, |, > and quotes.',
    steps: [
      'git status && git add . && git commit -m "fix: update docs" && git push',
      'npm run build && npm test -- --watch=false',
      'ls -la ~/projects | grep "app" > output.txt 2>&1',
    ],
  },
  {
    id: 'ck-8', unitId: 'real-code', title: 'Coding Sprint Check', blurb: 'A final real-world check across three languages.',
    focus: ['Everything'], kind: 'check', targetWpm: 26, targetAccuracy: 94,
    tip: 'Symbols first, speed second. Read each line as a sentence and let your hands follow.',
    steps: [
      'const sum = (nums) => nums.reduce((acc, n) => acc + n, 0); console.log(sum([1, 2, 3]));',
      'export function isEven(n: number): boolean { return n % 2 === 0; }',
      'curl -s "https://api.example.com/v1/items?limit=10" | jq \'.items[] | .name\'',
    ],
  },
];

/* ------------------------------------------------------------------ */
/*  Assembly                                                           */
/* ------------------------------------------------------------------ */

const COURSE_META: Record<CourseId, { title: string; kicker: string; description: string; level: string; accent: string }> = {
  touch: {
    title: 'Touch Typing',
    kicker: 'Start here',
    description: 'Learn every key from the home row out — with clean technique and zero bad habits.',
    level: 'Beginner',
    accent: 'coral',
  },
  flow: {
    title: 'Speed & Flow',
    kicker: 'Build pace',
    description: 'Turn accuracy into effortless speed with everyday words, phrases and real-world texts.',
    level: 'Intermediate',
    accent: 'lime',
  },
  symbols: {
    title: 'Numbers & Symbols',
    kicker: 'Fill the gaps',
    description: 'Own the number row and the punctuation marks that slow most typists down.',
    level: 'Intermediate',
    accent: 'blue',
  },
  code: {
    title: 'Coding Keys',
    kicker: 'Type like a dev',
    description: 'Braces, brackets, operators and terminal commands until code syntax feels natural.',
    level: 'Advanced',
    accent: 'violet',
  },
};

const FOCUS_LABEL: Record<string, string> = {
  ' ': 'Space',
};

function displayFocus(focus: string[]): string[] {
  return focus.map((f) => FOCUS_LABEL[f] ?? f);
}

function buildTouchSeeds(): LessonSeed[] {
  let allowed = '';
  const generated: LessonSeed[] = TOUCH_LETTERS.map((seed) => {
    allowed += seed.add;
    const rng = mulberry32(hashString(seed.id));
    const steps = letterSteps(seed.patternKeys, allowed, rng, seed.targetLen);
    return {
      id: seed.id,
      unitId: seed.unitId,
      title: seed.title,
      blurb: seed.blurb,
      focus: displayFocus(seed.focus),
      kind: seed.kind,
      targetWpm: seed.targetWpm,
      targetAccuracy: seed.kind === 'review' ? 94 : 92,
      tip: seed.tip,
      steps,
    };
  });
  // Insert the curated real-world lessons before the finish-line lessons.
  const realWorld = TOUCH_CURATED.filter((l) => l.unitId === 'real-world');
  const finish = TOUCH_CURATED.filter((l) => l.unitId === 'finish-line');
  return [...generated, ...realWorld, ...finish];
}

function finalizeCourse(courseId: CourseId, units: { id: string; title: string; description: string }[], seeds: LessonSeed[], startOrder: number): { course: Course; lessons: Lesson[] } {
  const meta = COURSE_META[courseId];
  const builtUnits = units.map((u) => ({ ...u, lessonIds: [] as string[] }));
  const lessons: Lesson[] = seeds.map((seed, idx) => {
    const steps = seed.steps.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const chars = steps.reduce((sum, s) => sum + s.length, 0);
    const kind = seed.kind;
    const xp = kind === 'check' ? 110 : kind === 'review' ? 70 : 50;
    const lesson: Lesson = {
      id: seed.id,
      courseId,
      unitId: seed.unitId,
      title: seed.title,
      blurb: seed.blurb,
      focus: seed.focus,
      kind,
      steps,
      targetWpm: seed.targetWpm,
      targetAccuracy: seed.targetAccuracy ?? (kind === 'check' ? 94 : 92),
      xp,
      tip: seed.tip,
      order: startOrder + idx,
      courseOrder: idx + 1,
      chars,
      minutes: Math.max(1, Math.round(chars / (seed.targetWpm * 5))),
    };
    const unit = builtUnits.find((u) => u.id === seed.unitId);
    if (unit) unit.lessonIds.push(lesson.id);
    return lesson;
  });
  const allChars = lessons.reduce((sum, l) => sum + l.chars, 0);
  const course: Course = {
    id: courseId,
    title: meta.title,
    kicker: meta.kicker,
    description: meta.description,
    level: meta.level,
    accent: meta.accent,
    units: builtUnits,
    lessonIds: lessons.map((l) => l.id),
    chars: allChars,
    minutes: lessons.reduce((sum, l) => sum + l.minutes, 0),
  };
  return { course, lessons };
}

const touchSeeds = buildTouchSeeds();
const touchBuilt = finalizeCourse('touch', TOUCH_UNITS, touchSeeds, 1);
const flowBuilt = finalizeCourse('flow', FLOW_UNITS, FLOW_LESSONS, touchBuilt.lessons.length + 1);
const symbolsBuilt = finalizeCourse('symbols', SYMBOL_UNITS, SYMBOL_LESSONS, touchBuilt.lessons.length + flowBuilt.lessons.length + 1);
const codeBuilt = finalizeCourse('code', CODE_UNITS, CODE_LESSONS, touchBuilt.lessons.length + flowBuilt.lessons.length + symbolsBuilt.lessons.length + 1);

export const COURSES: Course[] = [touchBuilt.course, flowBuilt.course, symbolsBuilt.course, codeBuilt.course];
export const LESSONS: Lesson[] = [...touchBuilt.lessons, ...flowBuilt.lessons, ...symbolsBuilt.lessons, ...codeBuilt.lessons];
export const LESSON_BY_ID: Record<string, Lesson> = Object.fromEntries(LESSONS.map((l) => [l.id, l]));
export const COURSE_BY_ID: Record<CourseId, Course> = Object.fromEntries(COURSES.map((c) => [c.id, c])) as Record<CourseId, Course>;
export const TOTAL_LESSONS = LESSONS.length;

export function getNextLesson(lessonId: string): Lesson | null {
  const current = LESSON_BY_ID[lessonId];
  if (!current) return null;
  const nextInCourse = COURSES.find((c) => c.id === current.courseId)?.lessonIds;
  if (nextInCourse) {
    const i = nextInCourse.indexOf(lessonId);
    if (i >= 0 && i + 1 < nextInCourse.length) return LESSON_BY_ID[nextInCourse[i + 1]];
  }
  return LESSONS.find((l) => l.order === current.order + 1) ?? null;
}

export function getPreviousLesson(lessonId: string): Lesson | null {
  const current = LESSON_BY_ID[lessonId];
  if (!current) return null;
  return LESSONS.find((l) => l.order === current.order - 1) ?? null;
}

export function isUnitEnd(lessonId: string): boolean {
  const lesson = LESSON_BY_ID[lessonId];
  if (!lesson) return false;
  const unit = COURSE_BY_ID[lesson.courseId].units.find((u) => u.id === lesson.unitId);
  return Boolean(unit && unit.lessonIds[unit.lessonIds.length - 1] === lessonId);
}

export function isCourseEnd(lessonId: string): boolean {
  const lesson = LESSON_BY_ID[lessonId];
  if (!lesson) return false;
  const course = COURSE_BY_ID[lesson.courseId];
  return course.lessonIds[course.lessonIds.length - 1] === lessonId;
}

export function nextCourseAfter(courseId: CourseId): Course | null {
  const idx = COURSES.findIndex((c) => c.id === courseId);
  return idx >= 0 ? COURSES[idx + 1] ?? null : null;
}

export function formatFocus(focus: string): string {
  return focus === ' ' ? 'Space' : focus;
}

export const COURSE_IDS: CourseId[] = ['touch', 'flow', 'symbols', 'code'];
