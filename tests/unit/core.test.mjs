import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

/**
 * Unit tests run against the real TypeScript modules through Vite's SSR module
 * loader, so there is no second copy of the logic to drift out of date.
 * Modules load at top level so `describe` bodies can destructure them.
 */
const server = await createServer({
  logLevel: 'silent',
  server: { middlewareMode: true },
  appType: 'custom',
});
const load = async (path) => server.ssrLoadModule(path);
const [catalog, metrics, scoring, games, storage, router, stats, typing, cloud, intro] = await Promise.all([
  load('/src/data/catalog.ts'),
  load('/src/lib/metrics.ts'),
  load('/src/lib/scoring.ts'),
  load('/src/lib/games.ts'),
  load('/src/lib/storage.ts'),
  load('/src/lib/router.ts'),
  load('/src/lib/stats.ts'),
  load('/src/lib/typing.ts'),
  load('/src/lib/cloud.ts'),
  load('/src/lib/useIntroStartKey.ts'),
]);
const mods = { catalog, metrics, scoring, games, storage, router, stats, typing, cloud, intro };

after(async () => {
  await server?.close();
});

const DAY = 24 * 60 * 60 * 1000;

function freshState(now = Date.now()) {
  const state = mods.storage.defaultState();
  // Pin joinedAt so equality checks are deterministic.
  state.profile.joinedAt = now;
  return state;
}

function makeSession(overrides) {
  return {
    id: `s-${Math.random().toString(36).slice(2)}`,
    kind: 'lesson',
    title: 'Test session',
    wpm: 40,
    accuracy: 96,
    durationSec: 60,
    timestamp: Date.now(),
    xp: 20,
    errors: 2,
    totalKeys: 100,
    ...overrides,
  };
}

describe('catalog', () => {
  test('has four courses with unique lessons and consistent counts', () => {
    const { COURSES, LESSONS, TOTAL_LESSONS, LESSON_BY_ID, COURSE_IDS } = mods.catalog;
    assert.deepEqual(
      COURSES.map((c) => c.id),
      COURSE_IDS,
    );
    assert.equal(COURSES.length, 4);
    assert.equal(LESSONS.length, TOTAL_LESSONS);
    assert.equal(new Set(LESSONS.map((l) => l.id)).size, LESSONS.length);
    assert.ok(TOTAL_LESSONS >= 40, `expected a full curriculum, got ${TOTAL_LESSONS}`);

    for (const course of COURSES) {
      assert.equal(course.lessonIds.length > 0, true, `${course.id} has lessons`);
      assert.equal(course.lessonIds.length, course.units.reduce((n, u) => n + u.lessonIds.length, 0));
      assert.equal(course.chars, course.lessonIds.reduce((n, id) => n + LESSON_BY_ID[id].chars, 0));
      assert.ok(course.description.length > 10);
      for (const unit of course.units) {
        assert.ok(unit.title && unit.description);
        for (const id of unit.lessonIds) {
          const lesson = LESSON_BY_ID[id];
          assert.ok(lesson, `unit ${unit.id} references ${id}`);
          assert.equal(lesson.courseId, course.id);
          assert.equal(lesson.unitId, unit.id);
        }
      }
    }
  });

  test('every lesson has three typable ASCII steps and sane targets', () => {
    const { LESSONS } = mods.catalog;
    const { KEY_BY_CODE, getCharHint } = mods.typing;

    const typable = (ch) => {
      if (ch === ' ') return getCharHint(ch).code === 'Space';
      const hint = getCharHint(ch);
      const def = KEY_BY_CODE[hint.code];
      if (!def) return false;
      if (hint.shift) return (def.shifted ?? def.base?.toUpperCase()) === ch;
      return def.base === ch;
    };

    for (const lesson of LESSONS) {
      assert.ok(Array.isArray(lesson.steps) && lesson.steps.length >= 1, `${lesson.id} steps`);
      for (const step of lesson.steps) {
        assert.ok(step.length > 0, `${lesson.id} step non-empty`);
        assert.ok(step.length <= 240, `${lesson.id} step too long (${step.length})`);
        assert.equal(/^\S/.test(step) && /\S$/.test(step), true, `${lesson.id} step trimmed`);
        assert.equal(/[^\x20-\x7e]/.test(step), false, `${lesson.id} has non-ASCII`);
        assert.equal(/\s{2,}| \n|\n/.test(step), false, `${lesson.id} has odd whitespace`);
        for (const ch of step) {
          assert.ok(typable(ch), `${lesson.id}: "${ch}" is not on the keyboard`);
        }
      }
      assert.ok(lesson.focus.length > 0, `${lesson.id} focus`);
      for (const focus of lesson.focus) {
        // Focus chips are short display labels ("Home row", "( )", "'"), not necessarily single keys.
        assert.equal(typeof focus, 'string', `${lesson.id} focus string`);
        assert.ok(focus.length > 0 && focus.length <= 16, `${lesson.id} focus "${focus}" length`);
      }
      assert.ok(lesson.targetWpm >= 10 && lesson.targetWpm <= 120, `${lesson.id} targetWpm`);
      assert.ok(lesson.targetAccuracy >= 80 && lesson.targetAccuracy <= 100, `${lesson.id} targetAccuracy`);
      assert.ok(lesson.xp > 0 && lesson.xp < 200, `${lesson.id} xp`);
      assert.ok(lesson.minutes > 0 && lesson.minutes < 20, `${lesson.id} minutes`);
      assert.ok(lesson.tip.length > 10, `${lesson.id} tip`);
      assert.equal(lesson.chars, lesson.steps.reduce((sum, s) => sum + s.length, 0));
    }

    const orders = LESSONS.map((l) => l.order);
    assert.deepEqual(orders, [...orders].sort((a, b) => a - b));
    assert.equal(new Set(orders).size, orders.length);
  });

  test('lessons chain across courses', () => {
    const { COURSES, LESSONS, getNextLesson, getPreviousLesson, isUnitEnd, isCourseEnd, nextCourseAfter, formatFocus } =
      mods.catalog;
    assert.equal(getNextLesson(LESSONS[LESSONS.length - 1].id), null);
    assert.equal(getPreviousLesson(LESSONS[0].id), null);

    for (let i = 0; i < LESSONS.length - 1; i += 1) {
      assert.equal(getNextLesson(LESSONS[i].id).id, LESSONS[i + 1].id);
      assert.equal(getPreviousLesson(LESSONS[i + 1].id).id, LESSONS[i].id);
    }

    for (const course of COURSES) {
      const last = course.lessonIds[course.lessonIds.length - 1];
      assert.equal(isCourseEnd(last), true);
      const first = course.lessonIds[0];
      assert.equal(isCourseEnd(first), course.lessonIds.length === 1);
    }

    const touch = COURSES[0];
    const unitEnd = touch.units[0].lessonIds.at(-1);
    assert.equal(isUnitEnd(unitEnd), true);
    assert.equal(isUnitEnd(touch.units[0].lessonIds[0]), touch.units[0].lessonIds.length === 1);

    assert.equal(nextCourseAfter('touch').id, 'flow');
    assert.equal(nextCourseAfter('code'), null);
    assert.equal(formatFocus(' '), 'Space');
    assert.equal(formatFocus('f'), 'f');
  });
});

describe('metrics', () => {
  const { computeMetrics, liveMetrics, round1, accuracyRounded } = mods.metrics;

  test('computes WPM, raw WPM and accuracy from keys and elapsed time', () => {
    const m = computeMetrics({
      correctChars: 250,
      correctKeys: 270,
      totalKeys: 300,
      startedAt: 1_000,
      endedAt: 61_000,
      problemKeys: [
        { key: 'x', count: 2 },
        { key: 'a', count: 5 },
        { key: 'z', count: 0 },
        { key: 'b', count: 5 },
      ],
    });
    assert.equal(m.wpm, 50);
    assert.equal(m.rawWpm, 60);
    assert.equal(m.accuracy, 90);
    assert.equal(m.durationSec, 60);
    assert.equal(m.errors, 30);
    assert.equal(m.totalKeys, 300);
    assert.equal(m.correctKeys, 270);
    assert.equal(m.correctChars, 250);
    assert.equal(m.typedChars, 280);
    assert.deepEqual(
      m.problemKeys.map((k) => k.key),
      ['a', 'b', 'x'],
    );
  });

  test('clamps wild inputs and avoids division by zero', () => {
    const instant = computeMetrics({ correctChars: 10_000, correctKeys: 100, totalKeys: 10, startedAt: 0, endedAt: 0 });
    assert.equal(instant.wpm, 320);
    assert.equal(instant.rawWpm, 360);
    assert.equal(instant.correctKeys, 10);
    assert.equal(instant.accuracy, 100);
    assert.equal(instant.errors, 0);

    const empty = computeMetrics({ correctChars: 0, correctKeys: 0, totalKeys: 0, startedAt: 100, endedAt: 5_100 });
    assert.equal(empty.wpm, 0);
    assert.equal(empty.rawWpm, 0);
    assert.equal(empty.accuracy, 100);
    assert.equal(empty.errors, 0);
    assert.deepEqual(empty.problemKeys, []);
  });

  test('rounds to one decimal and prefers smaller char counts when typedChars omitted', () => {
    const m = computeMetrics({ correctChars: 33, correctKeys: 31, totalKeys: 35, startedAt: 0, endedAt: 15_000 });
    assert.equal(m.wpm, 26.4);
    assert.equal(m.rawWpm, 28);
    assert.equal(m.accuracy, round1((31 / 35) * 100));
    assert.equal(m.typedChars, 37);
    assert.equal(round1(1.25), 1.3);
    assert.equal(accuracyRounded(94.6), 95);
  });

  test('liveMetrics handles idle, live and sub-second readings', () => {
    assert.deepEqual(liveMetrics({ correctChars: 0, correctKeys: 0, totalKeys: 0, startedAt: null }, 5000), {
      wpm: 0,
      accuracy: 100,
      elapsedSec: 0,
      errors: 0,
    });
    const live = liveMetrics({ correctChars: 75, correctKeys: 78, totalKeys: 80, startedAt: 10_000 }, 40_000);
    assert.equal(live.elapsedSec, 30);
    assert.equal(live.wpm, 30);
    assert.equal(live.accuracy, 98);
    assert.equal(live.errors, 2);

    const burst = liveMetrics({ correctChars: 5, correctKeys: 5, totalKeys: 5, startedAt: 1000 }, 1050);
    assert.equal(burst.wpm, 80); // 0.75s floor keeps early numbers finite
    assert.equal(burst.accuracy, 100);
  });
});

describe('scoring', () => {
  const scoring = mods.scoring;

  test('lesson stars reward finish, accuracy and speed', () => {
    const lesson = { targetWpm: 30, targetAccuracy: 95 };
    assert.equal(scoring.computeStars(lesson, { wpm: 10, accuracy: 80, totalKeys: 50 }), 1);
    assert.equal(scoring.computeStars(lesson, { wpm: 10, accuracy: 95, totalKeys: 50 }), 2);
    assert.equal(scoring.computeStars(lesson, { wpm: 30, accuracy: 80, totalKeys: 50 }), 2);
    assert.equal(scoring.computeStars(lesson, { wpm: 30, accuracy: 95, totalKeys: 50 }), 3);
    assert.equal(scoring.computeStars(lesson, { wpm: 99, accuracy: 100, totalKeys: 1 }), 3);

    const perfect = scoring.lessonXp({ xp: 40 }, 3);
    assert.deepEqual(perfect, { xpGain: 65, goalBonus: 25, goalReached: true });
    const ok = scoring.lessonXp({ xp: 40 }, 2);
    assert.deepEqual(ok, { xpGain: 40, goalBonus: 0, goalReached: false });
  });

  test('test XP adds accuracy bonus only after enough keys', () => {
    const good = scoring.testXp({ wpm: 40, accuracy: 96, totalKeys: 100 });
    assert.equal(good.goalReached, true);
    assert.equal(good.goalBonus, 20);
    assert.equal(good.xpGain, Math.round(12 + 40 * 0.45) + 20);

    const tiny = scoring.testXp({ wpm: 40, accuracy: 100, totalKeys: 10 });
    assert.equal(tiny.goalReached, false);
    assert.equal(tiny.goalBonus, 0);

    const slow = scoring.testXp({ wpm: 0, accuracy: 50, totalKeys: 50 });
    assert.equal(slow.xpGain, 12);

    const fast = scoring.testXp({ wpm: 200, accuracy: 100, totalKeys: 500 });
    // WPM is capped at 80 for the base (12 + 80 * 0.45 = 48), then +20 goal bonus.
    assert.equal(fast.xpGain, Math.round(12 + 80 * 0.45) + 20);
  });

  test('game XP and ratings scale with target score', () => {
    assert.equal(scoring.gameXp(0, 300).goalReached, false);
    assert.equal(scoring.gameXp(299, 300).goalBonus, 0);
    const cleared = scoring.gameXp(300, 300);
    assert.deepEqual(cleared, { xpGain: 12 + 15 + 20, goalBonus: 20, goalReached: true });
    const huge = scoring.gameXp(100_000, 300);
    assert.equal(huge.xpGain, 80 + 20);
    assert.equal(scoring.GAME_PERSONAL_BEST_BONUS, 15);

    assert.equal(scoring.gameRating(0, 300), 'Warming up');
    assert.equal(scoring.gameRating(200, 300), 'Getting the hang of it');
    assert.equal(scoring.gameRating(290, 300), 'So close');
    assert.equal(scoring.gameRating(300, 300), 'Target cleared');
    assert.equal(scoring.gameRating(500, 300), 'Arcade ace');
  });

  test('test summary ratings', () => {
    assert.equal(scoring.testSummaryRating(45, 40), 'New personal best');
    assert.equal(scoring.testSummaryRating(45, 45), 'Solid pace');
    assert.equal(scoring.testSummaryRating(70, 0), 'Fast fingers');
    assert.equal(scoring.testSummaryRating(35, 50), 'Finding your rhythm');
    assert.equal(scoring.testSummaryRating(20, 50), 'Warming up');
  });
});

describe('game metadata', () => {
  test('matches the documented rules', () => {
    const { GAME_META, GAME_IDS, gameMeta } = mods.games;
    assert.deepEqual(GAME_IDS, ['word-rain', 'key-pop']);
    assert.equal(gameMeta('word-rain'), GAME_META['word-rain']);
    assert.equal(GAME_META['word-rain'].durationSec, 60);
    assert.equal(GAME_META['word-rain'].targetScore, 300);
    assert.equal(GAME_META['word-rain'].lives, 3);
    assert.equal(GAME_META['key-pop'].durationSec, 45);
    assert.equal(GAME_META['key-pop'].targetScore, 250);
    assert.equal(GAME_META['key-pop'].lives, 3);
    for (const id of GAME_IDS) {
      assert.ok(GAME_META[id].rules.length >= 3);
      assert.ok(GAME_META[id].title && GAME_META[id].description);
    }
  });
});

describe('storage', () => {
  const { STORAGE_KEY, defaultState, hydrateState } = mods.storage;

  test('defaults are safe and use the v1 key', () => {
    assert.equal(STORAGE_KEY, 'keystra.v1');
    const s = defaultState();
    assert.equal(s.version, 1);
    assert.equal(s.profile.onboarded, false);
    assert.equal(s.profile.activeCourse, 'touch');
    assert.deepEqual(s.settings, {
      sound: true,
      showKeyboard: true,
      stopOnMistakes: true,
      dailyGoalMin: 10,
      theme: 'light',
    });
    assert.equal(s.xp, 0);
    assert.deepEqual(s.sessions, []);
    assert.deepEqual(s.gameBest, {});
  });

  test('garbage input hydrates to defaults', () => {
    for (const garbage of [null, undefined, 42, 'nope', [], true]) {
      const s = hydrateState(garbage);
      assert.equal(s.version, 1);
      assert.equal(s.profile.activeCourse, 'touch');
      assert.equal(s.settings.theme, 'light');
    }
  });

  test('sanitizes partially corrupt persisted state', () => {
    const s = hydrateState({
      version: 99,
      profile: { name: 42, onboarded: 'yes', activeCourse: 'nope', joinedAt: -5 },
      settings: { sound: false, showKeyboard: 'no', stopOnMistakes: 0, dailyGoalMin: 9999, theme: 'neon' },
      xp: -100,
      lessons: {
        'tt-1': { stars: 99, bestWpm: -4, bestAccuracy: 140, completions: 2.7, lastAt: 'x', lastWpm: 33 },
        broken: 'nope',
      },
      sessions: [
        { id: 'ok', kind: 'test', title: 'Test', wpm: 999, accuracy: 250, testMode: 'numbers', testDuration: 60, timestamp: 10 },
        { id: 'bad-kind', kind: 'other', title: 'Nope' },
        { id: 5, kind: 'lesson', title: 'No id' },
        'garbage',
      ],
      activity: { '2027-01-01': 120, bad: 50, '2027-01-02': -20, '2027-01-03': 'x' },
      keyErrors: { a: 4, b: -1, c: 'x', d: Infinity },
      gameBest: { 'word-rain': { score: 500, wpm: 40, accuracy: 92, at: 100 }, junk: 7 },
    });

    assert.equal(s.profile.name, '');
    assert.equal(s.profile.onboarded, false);
    assert.equal(s.profile.activeCourse, 'touch');
    assert.equal(s.profile.joinedAt, 0);

    assert.equal(s.settings.sound, false);
    assert.equal(s.settings.showKeyboard, true);
    assert.equal(s.settings.stopOnMistakes, true);
    assert.equal(s.settings.dailyGoalMin, 180);
    assert.equal(s.settings.theme, 'light');
    assert.equal(s.xp, 0);

    assert.deepEqual(s.lessons['tt-1'], {
      stars: 3,
      bestWpm: 0,
      bestAccuracy: 100,
      completions: 2.7,
      lastAt: 0,
      lastWpm: 33,
    });
    assert.equal(s.lessons.broken, undefined);

    assert.equal(s.sessions.length, 1);
    assert.equal(s.sessions[0].wpm, 400);
    assert.equal(s.sessions[0].accuracy, 100);
    assert.equal(s.sessions[0].testMode, 'numbers');
    assert.equal(s.sessions[0].testDuration, 60);
    assert.deepEqual(s.activity, { '2027-01-01': 120, '2027-01-02': 0 });
    assert.deepEqual(s.keyErrors, { a: 4 });
    assert.deepEqual(Object.keys(s.gameBest), ['word-rain']);
    assert.equal(s.gameBest['word-rain'].score, 500);
  });

  test('caps persisted session list and name length', () => {
    const sessions = Array.from({ length: 620 }, (_, i) =>
      makeSession({ id: `s-${i}`, kind: 'lesson', title: `Lesson ${i}`, wpm: 30, accuracy: 95, timestamp: i }),
    );
    const s = hydrateState({
      profile: { name: 'x'.repeat(80) },
      sessions,
    });
    assert.equal(s.sessions.length, 500);
    assert.equal(s.profile.name.length, 40);
  });

  test('round-trips a fully populated state without loss', () => {
    const state = freshState(1_700_000_000_000);
    state.profile = { name: 'Ava', onboarded: true, activeCourse: 'flow', joinedAt: 1_700_000_000_000 };
    state.settings = { sound: false, showKeyboard: false, stopOnMistakes: false, dailyGoalMin: 20, theme: 'dark' };
    state.xp = 1234;
    state.lessons['tt-1'] = { stars: 3, bestWpm: 42.5, bestAccuracy: 98.2, completions: 4, lastAt: 1_700_000_100_000, lastWpm: 41 };
    state.sessions = [
      makeSession({
        id: 's1',
        kind: 'test',
        title: '1 min numbers test',
        subtitle: 'Numbers & symbols',
        testMode: 'numbers',
        testDuration: 60,
        timestamp: 1_700_000_200_000,
        courseId: 'symbols',
        lessonId: 'sym-1',
        stars: 2,
        gameId: 'key-pop',
        score: 275,
        words: 18,
        problemKeys: [{ key: 'x', count: 2 }],
      }),
    ];
    state.activity = { '2027-01-01': 321 };
    state.keyErrors = { a: 3, Space: 1 };
    state.gameBest = { 'key-pop': { score: 275, wpm: 38, accuracy: 91, at: 1_700_000_300_000 } };

    const round = hydrateState(JSON.parse(JSON.stringify(state)));
    assert.deepEqual(round, state);
  });
});

describe('router', () => {
  const { parseHash, routeToHash, testPath, testTitle } = mods.router;

  test('parses every app route and tolerates slashes', () => {
    assert.deepEqual(parseHash(''), { name: 'lessons' });
    assert.deepEqual(parseHash('#'), { name: 'lessons' });
    assert.deepEqual(parseHash('#/'), { name: 'lessons' });
    assert.deepEqual(parseHash('#/lessons'), { name: 'lessons' });
    assert.deepEqual(parseHash('#/lessons/'), { name: 'lessons' });
    assert.deepEqual(parseHash('#/lesson/tt-1'), { name: 'lesson', lessonId: 'tt-1' });
    assert.deepEqual(parseHash('#/tests'), { name: 'tests' });
    assert.deepEqual(parseHash('#/test/60/everyday'), { name: 'test', durationSec: 60, category: 'everyday' });
    assert.deepEqual(parseHash('#/test/180/passages'), { name: 'test', durationSec: 180, category: 'passages' });
    assert.deepEqual(parseHash('#/games'), { name: 'games' });
    assert.deepEqual(parseHash('#/game/key-pop'), { name: 'game', gameId: 'key-pop' });
    assert.deepEqual(parseHash('#/progress'), { name: 'progress' });
    assert.deepEqual(parseHash('#/setup'), { name: 'setup' });
    assert.deepEqual(parseHash('#/account'), { name: 'account' });
    assert.deepEqual(parseHash('#/admin'), { name: 'admin' });
  });

  test('rejects unknown ids and malformed params', () => {
    for (const hash of [
      '#/nope',
      '#/lesson/nope',
      '#/lesson/',
      '#/test/45/everyday',
      '#/test/abc/everyday',
      '#/test/60/unknown',
      '#/test/60',
      '#/game/chess',
      '#/game/',
    ]) {
      assert.deepEqual(parseHash(hash), { name: 'notfound' }, hash);
    }
  });

  test('routeToHash round-trips all valid routes', () => {
    const routes = [
      { name: 'lessons' },
      { name: 'lesson', lessonId: 'tt-1' },
      { name: 'tests' },
      { name: 'test', durationSec: 30, category: 'everyday' },
      { name: 'games' },
      { name: 'game', gameId: 'word-rain' },
      { name: 'progress' },
      { name: 'setup' },
      { name: 'account' },
      { name: 'admin' },
    ];
    for (const route of routes) {
      assert.deepEqual(parseHash(routeToHash(route)), route);
    }
    assert.equal(routeToHash({ name: 'notfound' }), '#/lessons');
    assert.equal(testPath(30, 'everyday'), '/test/30/everyday');
    assert.match(testTitle(60, 'numbers'), /numbers/i);
    assert.match(testTitle(60, 'numbers'), /1 min/i);
  });
});

describe('typing helpers', () => {
  const typing = mods.typing;

  test('keyboard rows cover a full QWERTY layout with unique codes', () => {
    assert.equal(typing.KEYBOARD_ROWS.length, 5);
    const codes = typing.ALL_KEYS.map((k) => k.code);
    assert.equal(new Set(codes).size, codes.length);
    for (const code of ['KeyA', 'KeyF', 'KeyJ', 'Semicolon', 'Space', 'Enter', 'ShiftLeft', 'ShiftRight']) {
      assert.ok(typing.KEY_BY_CODE[code], `${code} present`);
    }
    for (const row of typing.KEYBOARD_ROWS) {
      for (const key of row) {
        assert.ok(key.width > 0);
        if (key.code === 'Space') {
          assert.equal(typing.keyCapLabel(key), '');
        } else {
          assert.ok(typing.keyCapLabel(key).length > 0, `${key.code} label`);
        }
      }
    }
    assert.equal(typing.keyCapLabel(typing.KEY_BY_CODE.KeyA), 'A');
    assert.equal(typing.keyCapLabel(typing.KEY_BY_CODE.Space), '');
    assert.equal(typing.keyCapLabel(typing.KEY_BY_CODE.ShiftLeft), 'shift');
  });

  test('every printable ASCII character maps to a physical key with the right shift', () => {
    for (let code = 32; code <= 126; code += 1) {
      const ch = String.fromCharCode(code);
      const hint = typing.getCharHint(ch);
      const def = typing.KEY_BY_CODE[hint.code];
      assert.ok(def, `${ch} maps to ${hint.code}`);
      if (ch === ' ') {
        assert.equal(hint.code, 'Space');
        assert.equal(hint.shift, false);
        assert.equal(hint.finger, 'thumb');
      } else if (hint.shift) {
        assert.equal(def.shifted ?? def.base?.toUpperCase(), ch, `shifted ${ch}`);
        assert.ok(hint.shiftCode === 'ShiftLeft' || hint.shiftCode === 'ShiftRight', `${ch} shift code`);
      } else {
        assert.equal(def.base, ch, `unshifted ${ch}`);
        assert.equal(hint.shiftCode, null);
      }
    }
  });

  test('char hints include finger + combo labels', () => {
    const a = typing.getCharHint('a');
    assert.equal(a.code, 'KeyA');
    assert.equal(a.finger, 'l-pinky');
    assert.equal(a.comboLabel, 'A');
    assert.equal(a.fingerLabel, 'Left pinky');

    const bigA = typing.getCharHint('A');
    assert.equal(bigA.shift, true);
    assert.equal(bigA.shiftCode, 'ShiftRight');
    assert.equal(bigA.comboLabel, 'Shift + A');
    assert.equal(bigA.keyLabel, 'A');

    const bang = typing.getCharHint('!');
    assert.equal(bang.code, 'Digit1');
    assert.equal(bang.shiftCode, 'ShiftRight');

    const space = typing.getCharHint(' ');
    assert.equal(space.shown, 'Space');
    assert.equal(space.comboLabel, 'Space');
    assert.equal(space.finger, 'thumb');

    const newline = typing.getCharHint('\n');
    assert.equal(newline.code, 'Space');

    const semi = typing.getCharHint(';');
    assert.equal(semi.code, 'Semicolon');
    assert.equal(semi.finger, 'r-pinky');

    const unknown = typing.getCharHint('é');
    assert.equal(unknown.code, 'Space');

    assert.ok(typing.FINGER_LEGEND.length >= 5);
  });

  test('test streams are deterministic, non-empty and category-flavoured', () => {
    for (const category of ['everyday', 'passages', 'numbers']) {
      const a = typing.createTestStream(category, 1234);
      const b = typing.createTestStream(category, 1234);
      const c = typing.createTestStream(category, 9999);
      const seqA = Array.from({ length: 12 }, () => a.next());
      const seqB = Array.from({ length: 12 }, () => b.next());
      const seqC = Array.from({ length: 12 }, () => c.next());
      assert.deepEqual(seqA, seqB, `${category} deterministic`);
      assert.notDeepEqual(seqA, seqC, `${category} seed matters`);
      for (const line of seqA) {
        assert.ok(line.length > 0);
        assert.equal(/[^\x20-\x7e]/.test(line), false);
        assert.equal(line, line.trim());
        for (const ch of line) {
          const hint = typing.getCharHint(ch);
          assert.ok(typing.KEY_BY_CODE[hint.code], `${category}: "${ch}" typable`);
        }
      }
      if (category === 'everyday') {
        assert.ok(seqA.some((line) => /^[A-Z]/.test(line)), 'everyday lines start capitalised');
        assert.ok(seqA.every((line) => /[.!]$/.test(line)), 'everyday lines end in punctuation');
      }
      if (category === 'numbers') {
        assert.ok(seqA.some((line) => /\d/.test(line)), 'numbers contain digits');
        assert.ok(seqA.some((line) => /[$,:%/]/.test(line)), 'numbers contain symbols');
      }
    }
    assert.equal(typing.isTestCategory('numbers'), true);
    assert.equal(typing.isTestCategory('nope'), false);
    assert.equal(typing.testCategoryMeta('passages').id, 'passages');
    assert.equal(typing.testCategoryMeta('missing').id, 'everyday');
    assert.equal(typing.durationLabel(30), '30 sec');
    assert.equal(typing.durationLabel(120), '2 min');
  });

  test('formatting helpers', () => {
    assert.equal(typing.formatClock(0), '0:00');
    assert.equal(typing.formatClock(61_000), '1:01');
    assert.equal(typing.formatClock(7_000, { tenths: true }), '7.0s');
    assert.equal(typing.formatClock(65_000, { tenths: true }), '1:05');
    assert.equal(typing.formatMinutes(45), '45s');
    assert.equal(typing.formatMinutes(125), '2 min');
    assert.equal(typing.formatMinutes(3_660_000 / 1000), '1h 1m');
    assert.equal(typing.average([]), 0);
    assert.equal(typing.average([2, 4, 6]), 4);
    assert.equal(typing.clamp(12, 0, 10), 10);
    assert.equal(typing.clamp(-3, 0, 10), 0);
  });
});

describe('cloud helpers', () => {
  const { cloudSnapshot, hasMeaningfulProgress, cloudHasHistory, adoptCloudProgress } = mods.cloud;

  function cloudDoc(overrides = {}) {
    return {
      userId: 'user-1',
      createdAt: 1000,
      updatedAt: 2000,
      xp: 120,
      lessons: { 'tt-1': { stars: 2, bestWpm: 31, bestAccuracy: 97, completions: 1, lastAt: 1500, lastWpm: 31 } },
      sessions: [
        makeSession({ id: 'old', timestamp: 1000 }),
        makeSession({ id: 'new', timestamp: 2000 }),
      ],
      activity: { '2027-01-01': 90 },
      keyErrors: { f: 3 },
      gameBest: { 'key-pop': { score: 300, wpm: 40, accuracy: 92, at: 1900 } },
      profile: { name: 'Cloud Ava', activeCourse: 'flow', joinedAt: 500 },
      ...overrides,
    };
  }

  test('cloudSnapshot exports only the learning record', () => {
    const local = freshState(5000);
    local.profile = { name: '  Ava  ', onboarded: true, activeCourse: 'symbols', joinedAt: 5000 };
    local.settings = { sound: false, showKeyboard: false, stopOnMistakes: false, dailyGoalMin: 30, theme: 'dark' };
    local.xp = 123.4;
    local.lessons['tt-1'] = { stars: 3, bestWpm: 40, bestAccuracy: 99, completions: 2, lastAt: 1500, lastWpm: 38 };
    local.sessions = [makeSession({ id: 's1', timestamp: 1500 })];
    local.activity = { '2027-01-01': 60 };
    local.keyErrors = { a: 2 };
    local.gameBest = { 'word-rain': { score: 320, wpm: 35, accuracy: 94, at: 1600 } };

    const snap = cloudSnapshot(local);
    assert.equal(snap.xp, 123);
    assert.equal(snap.profile.name, 'Ava');
    assert.equal(snap.profile.activeCourse, 'symbols');
    assert.equal(snap.profile.joinedAt, 5000);
    assert.equal(snap.sessions.length, 1);
    assert.deepEqual(snap.keyErrors, { a: 2 });
    assert.equal(snap.settings, undefined);
    assert.equal(snap.onboarded, undefined);

    // Snapshot is detached from the live state object.
    local.lessons['tt-1'].stars = 0;
    assert.equal(snap.lessons['tt-1'].stars, 3);

    // Long names are trimmed to the 40-character server limit and negative XP clamps.
    const long = freshState(1);
    long.profile.name = 'x'.repeat(80);
    long.xp = -50;
    const clamped = cloudSnapshot(long);
    assert.equal(clamped.profile.name.length, 40);
    assert.equal(clamped.xp, 0);

    // The session list is capped at 500 like the store.
    const many = freshState(1);
    many.sessions = Array.from({ length: 540 }, (_, i) => makeSession({ id: `s-${i}`, timestamp: i }));
    assert.equal(cloudSnapshot(many).sessions.length, 500);
  });

  test('meaningful progress and cloud history detectors', () => {
    const local = freshState(1);
    assert.equal(hasMeaningfulProgress(local), false);
    assert.equal(cloudHasHistory(cloudDoc({ xp: 0, sessions: [], lessons: {}, gameBest: {} })), false);
    assert.equal(cloudHasHistory(cloudDoc()), true);

    for (const mutate of [
      (s) => (s.xp = 10),
      (s) => s.sessions.push(makeSession({})),
      (s) => (s.lessons['tt-1'] = { stars: 1, bestWpm: 10, bestAccuracy: 90, completions: 1, lastAt: 1, lastWpm: 10 }),
      (s) => (s.gameBest['key-pop'] = { score: 100, wpm: 20, accuracy: 90, at: 1 }),
      (s) => (s.activity['2027-01-01'] = 30),
    ]) {
      const s = freshState(1);
      mutate(s);
      assert.equal(hasMeaningfulProgress(s), true);
    }

    // Activity alone is not enough for "history" on the cloud doc (no sessions/games/lessons).
    assert.equal(cloudHasHistory(cloudDoc({ xp: 0, sessions: [], lessons: {}, gameBest: {}, activity: { '2027-01-01': 60 } })), false);
    assert.equal(cloudHasHistory(cloudDoc({ xp: 0, sessions: [], lessons: {}, activity: {}, gameBest: { 'word-rain': { score: 1, wpm: 1, accuracy: 1, at: 1 } } })), true);
  });

  test('adoptCloudProgress keeps device settings and cloud learning data', () => {
    const local = freshState(9999);
    local.profile = { name: 'Local Name', onboarded: false, activeCourse: 'code', joinedAt: 9999 };
    local.settings = { sound: false, showKeyboard: false, stopOnMistakes: false, dailyGoalMin: 30, theme: 'dark' };
    local.xp = 999;
    local.sessions = [makeSession({ id: 'local-only', timestamp: 8000 })];

    const cloud = cloudDoc();
    const adopted = adoptCloudProgress(cloud, { id: 'u1', email: 'a@b.test', name: 'Account Name', createdAt: 1, isAdmin: false }, local);

    assert.deepEqual(adopted.settings, local.settings);
    assert.equal(adopted.xp, 120);
    assert.deepEqual(adopted.lessons, cloud.lessons);
    assert.deepEqual(adopted.keyErrors, cloud.keyErrors);
    assert.deepEqual(adopted.gameBest, cloud.gameBest);
    assert.deepEqual(adopted.activity, cloud.activity);
    // Sessions arrive sorted newest-first and replace local-only history.
    assert.deepEqual(adopted.sessions.map((s) => s.id), ['new', 'old']);
    // Cloud profile wins, activeCourse is validated, cloud joinedAt is kept.
    assert.equal(adopted.profile.name, 'Cloud Ava');
    assert.equal(adopted.profile.activeCourse, 'flow');
    assert.equal(adopted.profile.joinedAt, 500);
    // Cloud history is enough to treat onboarding as done.
    assert.equal(adopted.profile.onboarded, true);
    // Returned document is detached from the cloud response.
    adopted.lessons['tt-1'].stars = 1;
    assert.equal(cloud.lessons['tt-1'].stars, 2);

    // Empty cloud doc: local settings/path/name/joinedAt fill in, onboarding stays false.
    const emptyCloud = cloudDoc({
      xp: 0,
      lessons: {},
      sessions: [],
      activity: {},
      keyErrors: {},
      gameBest: {},
      profile: { name: '', activeCourse: 'not-a-course', joinedAt: 0 },
    });
    const freshLocal = freshState(777);
    freshLocal.profile.name = 'Local';
    freshLocal.profile.activeCourse = 'symbols';
    const emptyAdopted = adoptCloudProgress(emptyCloud, { id: 'u1', email: 'a@b.test', name: 'Account Name', createdAt: 1, isAdmin: false }, freshLocal);
    assert.equal(emptyAdopted.profile.name, 'Local');
    assert.equal(emptyAdopted.profile.activeCourse, 'symbols');
    assert.equal(emptyAdopted.profile.joinedAt, 777);
    assert.equal(emptyAdopted.profile.onboarded, false);
    assert.equal(emptyAdopted.sessions.length, 0);

    // Account name is the last fallback, and the explicit onboarded option wins.
    freshLocal.profile.name = '';
    const named = adoptCloudProgress(emptyCloud, { id: 'u1', email: 'a@b.test', name: 'Account Name', createdAt: 1, isAdmin: false }, freshLocal, { onboarded: true });
    assert.equal(named.profile.name, 'Account Name');
    assert.equal(named.profile.onboarded, true);

    // Incoming sessions are capped at 500 and sorted.
    const many = Array.from({ length: 520 }, (_, i) => makeSession({ id: `c-${i}`, timestamp: i }));
    const capped = adoptCloudProgress(cloudDoc({ sessions: many }), { id: 'u1', email: 'a@b.test', name: '', createdAt: 1, isAdmin: false }, freshLocal);
    assert.equal(capped.sessions.length, 500);
    assert.equal(capped.sessions[0].id, 'c-519');
  });
});

describe('keyboard-first intro start', () => {
  const { decideIntroKey } = mods.intro;

  test('ignores modifiers, repeats, composition, editable fields and non-printable keys', () => {
    assert.equal(decideIntroKey({ key: 'a', blocked: true }).type, 'ignore');
    assert.equal(decideIntroKey({ key: 'a', repeat: true }).type, 'ignore');
    assert.equal(decideIntroKey({ key: 'a', isComposing: true }).type, 'ignore');
    assert.equal(decideIntroKey({ key: 'a', keyCode: 229 }).type, 'ignore');
    assert.equal(decideIntroKey({ key: 'a', ctrlKey: true }).type, 'ignore');
    assert.equal(decideIntroKey({ key: 'a', metaKey: true }).type, 'ignore');
    assert.equal(decideIntroKey({ key: 'a', altKey: true }).type, 'ignore');
    assert.equal(decideIntroKey({ key: 'Enter', targetEditable: true }).type, 'ignore');
    assert.equal(decideIntroKey({ key: 'a', targetTag: 'INPUT', targetEditable: true }).type, 'ignore');
    for (const key of ['Escape', 'Tab', 'ArrowLeft', 'Backspace', 'Shift', 'F5', 'Unidentified', '', 'Dead']) {
      assert.equal(decideIntroKey({ key }).type, 'ignore', key);
    }
  });

  test('Enter and Space start from the page, but stay native on focused controls', () => {
    assert.deepEqual(decideIntroKey({ key: 'Enter' }), { type: 'start' });
    assert.deepEqual(decideIntroKey({ key: ' ' }), { type: 'start' });
    assert.deepEqual(decideIntroKey({ key: 'Enter', targetInteractive: true }), { type: 'native' });
    assert.deepEqual(decideIntroKey({ key: ' ', targetInteractive: true }), { type: 'native' });
    assert.deepEqual(decideIntroKey({ key: ' ', targetTag: 'BUTTON', targetInteractive: true }), { type: 'native' });
  });

  test('printable keys start the activity and consume a matching first character', () => {
    assert.deepEqual(decideIntroKey({ key: 'a' }), { type: 'start' });
    assert.deepEqual(decideIntroKey({ key: 'a', firstChar: 'a' }), { type: 'start', initialChar: 'a' });
    assert.deepEqual(decideIntroKey({ key: 'a', firstChar: 'f' }), { type: 'start' });
    assert.deepEqual(decideIntroKey({ key: 'A', shiftKey: true, firstChar: 'A' }), { type: 'start', initialChar: 'A' });
    assert.deepEqual(decideIntroKey({ key: 'A', shiftKey: true, firstChar: 'a' }), { type: 'start' });
    assert.deepEqual(decideIntroKey({ key: ' ', firstChar: ' ' }), { type: 'start', initialChar: ' ' });
    assert.deepEqual(decideIntroKey({ key: '{', firstChar: '{' }), { type: 'start', initialChar: '{' });
    assert.deepEqual(decideIntroKey({ key: 'a', firstChar: null }), { type: 'start' });
    // Printable typing still starts even when a button happens to have focus.
    assert.deepEqual(decideIntroKey({ key: 'f', targetTag: 'BUTTON', targetInteractive: true }), { type: 'start' });
  });
});

describe('stats', () => {
  const stats = mods.stats;
  const { defaultState } = mods.storage;

  test('level info advances every 300 XP', () => {
    const l1 = stats.levelInfo(0);
    assert.equal(l1.level, 1);
    assert.equal(l1.into, 0);
    assert.equal(l1.need, 300);
    assert.equal(l1.percent, 0);
    assert.equal(l1.title, 'Curious fingers');

    const l2 = stats.levelInfo(300);
    assert.equal(l2.level, 2);
    assert.equal(l2.into, 0);

    const l3 = stats.levelInfo(750);
    assert.equal(l3.level, 3);
    assert.equal(l3.into, 150);
    assert.equal(l3.percent, 50);
    assert.equal(l3.totalXp, 750);

    assert.equal(stats.levelInfo(-50).level, 1);
    assert.equal(stats.levelInfo(999_999).title, 'Keystra legend');
  });

  test('goal progress and streaks use local date keys', () => {
    const now = new Date(2027, 0, 15, 12, 0, 0);
    const state = defaultState();
    state.settings.dailyGoalMin = 10;
    state.activity[stats.dateKey(now)] = 300;
    assert.equal(stats.goalSeconds(state), 600);
    assert.equal(stats.goalPercent(state, now), 50);
    state.activity[stats.dateKey(now)] = 5000;
    assert.equal(stats.goalPercent(state, now), 100);

    const streakState = defaultState();
    const day = (offset) => stats.dateKey(stats.addDays(now, offset));
    streakState.activity[day(0)] = 60;
    streakState.activity[day(-1)] = 60;
    streakState.activity[day(-2)] = 60;
    streakState.activity[day(-4)] = 60;
    assert.equal(stats.streakDays(streakState, now), 3);

    // A streak stays alive until the end of "tomorrow" if today is still empty.
    const yesterdayOnly = defaultState();
    yesterdayOnly.activity[day(-1)] = 30;
    yesterdayOnly.activity[day(-2)] = 30;
    assert.equal(stats.streakDays(yesterdayOnly, now), 2);
    assert.equal(stats.streakDays(defaultState(), now), 0);
  });

  test('weekly activity returns seven ordered days ending today', () => {
    const now = new Date(2027, 0, 15, 12, 0, 0);
    const state = defaultState();
    state.activity[stats.dateKey(now)] = 120;
    state.activity[stats.dateKey(stats.addDays(now, -3))] = 60;
    state.activity['2000-01-01'] = 999;
    const week = stats.weeklyActivity(state, now);
    assert.equal(week.length, 7);
    assert.equal(week[6].isToday, true);
    assert.equal(week[6].key, stats.dateKey(now));
    assert.equal(week[6].seconds, 120);
    assert.equal(week[6].minutes, 2);
    assert.equal(week[3].seconds, 60);
    assert.equal(week.filter((d) => d.isToday).length, 1);
    assert.equal(week[0].key, stats.dateKey(stats.addDays(now, -6)));
  });

  test('session summaries compute bests, averages and trends', () => {
    const state = defaultState();
    const base = new Date(2027, 0, 15, 12, 0, 0).getTime();
    state.sessions = [
      makeSession({ id: 'a', kind: 'lesson', wpm: 30, accuracy: 96, timestamp: base - 3000, totalKeys: 100, durationSec: 60 }),
      makeSession({ id: 'b', kind: 'test', testMode: 'everyday', testDuration: 60, wpm: 55, accuracy: 98, timestamp: base - 2000, totalKeys: 200, durationSec: 60 }),
      makeSession({ id: 'c', kind: 'test', testMode: 'numbers', testDuration: 30, wpm: 42, accuracy: 90, timestamp: base - 1000, totalKeys: 80, durationSec: 30 }),
      makeSession({ id: 'd', kind: 'game', gameId: 'word-rain', wpm: 25, accuracy: 88, timestamp: base, totalKeys: 50, durationSec: 60 }),
      makeSession({ id: 'e', kind: 'lesson', wpm: 90, accuracy: 100, timestamp: base - 500, totalKeys: 0, durationSec: 0 }),
    ];
    state.lessons['tt-1'] = { stars: 3, bestWpm: 61.4, bestAccuracy: 99, completions: 2, lastAt: base, lastWpm: 55 };

    // Newest first: d (base), e (base-500), c (base-1000), b (base-2000), a (base-3000).
    assert.deepEqual(
      stats.sortedSessions(state).map((s) => s.id),
      ['d', 'e', 'c', 'b', 'a'],
    );
    assert.deepEqual(
      stats.recentSessions(state, 2).map((s) => s.id),
      ['d', 'e'],
    );
    assert.deepEqual(
      stats.sessionsOfKind(state, 'test').map((s) => s.id),
      ['c', 'b'],
    );

    // Games and zero-key sessions are excluded from typing averages.
    assert.equal(stats.averageWpm(state.sessions), Math.round((30 + 55 + 42) / 3));
    assert.equal(stats.recentAverageWpm(state, 5), 42);
    assert.equal(stats.averageAccuracy(state.sessions), Math.round((96 + 98 + 90 + 88) / 4));
    assert.equal(stats.bestWpmEver(state), 61);
    assert.equal(stats.personalBest(state), 55);
    assert.equal(stats.personalBest(state, 'everyday'), 55);
    assert.equal(stats.personalBest(state, 'everyday', 60), 55);
    assert.equal(stats.personalBest(state, 'numbers'), 42);
    assert.equal(stats.personalBest(state, 'passages'), 0);
    assert.equal(stats.personalBest(state, 'everyday', 120), 0);

    // Trend skips games and zero-key sessions, oldest → newest, capped by limit.
    assert.deepEqual(
      stats.wpmTrend(state).map((p) => p.id),
      ['a', 'b', 'c'],
    );
    assert.deepEqual(
      stats.wpmTrend(state, 2).map((p) => p.id),
      ['b', 'c'],
    );
  });

  test('lesson progress, course progress and next lesson recommendation', () => {
    const state = defaultState();
    const { COURSE_BY_ID } = mods.catalog;
    const touchIds = COURSE_BY_ID.touch.lessonIds;
    state.lessons[touchIds[0]] = { stars: 3, bestWpm: 32, bestAccuracy: 98, completions: 1, lastAt: 1, lastWpm: 32 };
    state.lessons[touchIds[1]] = { stars: 2, bestWpm: 28, bestAccuracy: 94, completions: 2, lastAt: 2, lastWpm: 28 };
    state.lessons.nonexistent = { stars: 3, bestWpm: 99, bestAccuracy: 100, completions: 1, lastAt: 3, lastWpm: 99 };

    assert.equal(stats.isLessonComplete(state, touchIds[0]), true);
    assert.equal(stats.isLessonComplete(state, touchIds[2]), false);
    assert.equal(stats.completedLessonCount(state), 2);
    assert.equal(stats.totalStars(state), 5);
    assert.equal(stats.bestLessonWpm(touchIds[0], state), 32);

    const info = stats.courseProgress(state, 'touch');
    assert.equal(info.completed, 2);
    assert.equal(info.total, touchIds.length);
    assert.equal(info.stars, 5);
    assert.equal(info.percent, Math.round((2 / touchIds.length) * 100));
    assert.equal(info.nextLesson.id, touchIds[2]);

    assert.equal(stats.currentLesson(state).id, touchIds[2]);
    state.profile.activeCourse = 'code';
    assert.equal(stats.currentLesson(state).id, COURSE_BY_ID.code.lessonIds[0]);
    // Finish the whole code course: recommendations flow into the next course if any.
    for (const id of COURSE_BY_ID.code.lessonIds) {
      state.lessons[id] = { stars: 1, bestWpm: 20, bestAccuracy: 90, completions: 1, lastAt: 1, lastWpm: 20 };
    }
    assert.equal(stats.currentLesson(state), null);
    assert.equal(stats.nextRecommendedLesson(state).id, touchIds[0]);
    assert.equal(stats.courseOrder('symbols'), 2);
  });

  test('problem keys, quests and badges', () => {
    const now = new Date(2027, 0, 15, 12, 0, 0);
    const state = defaultState();
    state.keyErrors = { a: 4, x: 9, b: 4, z: 0 };
    assert.deepEqual(stats.topProblemKeys(state, 2), [
      { key: 'x', count: 9 },
      { key: 'a', count: 4 },
    ]);
    assert.equal(stats.topProblemKeys(state, 10).length, 3);

    state.activity[stats.dateKey(now)] = 200;
    state.sessions = [
      makeSession({ id: 'q1', kind: 'test', accuracy: 97, wpm: 45, totalKeys: 50, timestamp: now.getTime() }),
    ];
    const quests = stats.todayQuests(state, now);
    assert.equal(quests.length, 3);
    const byId = Object.fromEntries(quests.map((q) => [q.id, q]));
    assert.equal(byId.warmup.done, true);
    assert.equal(byId.warmup.percent, 100);
    assert.equal(byId.precision.done, true);
    assert.equal(byId.double.done, false);
    assert.equal(byId.double.percent, 50);
    assert.equal(stats.sessionsToday(state, now).length, 1);

    const before = stats.earnedBadges(state, now);
    assert.ok(before.length >= 8);
    assert.ok(before.every((b) => typeof b.title === 'string' && b.progress >= 0 && b.progress <= 1));
    assert.equal(before.find((b) => b.id === 'first-keys').earned, false);
    const after = stats.earnedBadges(
      (() => {
        const s = structuredClone(state);
        s.lessons['tt-1'] = { stars: 3, bestWpm: 45, bestAccuracy: 99, completions: 1, lastAt: 1, lastWpm: 45 };
        s.sessions.push(makeSession({ id: 'q2', kind: 'lesson', accuracy: 99, wpm: 45, totalKeys: 60, timestamp: now.getTime() }));
        s.gameBest['word-rain'] = { score: 350, wpm: 40, accuracy: 92, at: 1 };
        return s;
      })(),
      now,
    );
    assert.equal(after.find((b) => b.id === 'first-keys').earned, true);
    assert.ok(after.filter((b) => b.earned).length > before.filter((b) => b.earned).length);
  });

  test('date helper edge cases', () => {
    const now = new Date(2027, 0, 1, 9, 0, 0);
    assert.equal(stats.formatRelativeDay(now.getTime(), now), 'Today');
    assert.equal(stats.formatRelativeDay(now.getTime() - DAY, now), 'Yesterday');
    assert.equal(stats.formatRelativeDay(now.getTime() + DAY, now).length > 0, true);
    assert.equal(stats.dateKey(new Date(2027, 0, 5)), '2027-01-05');
    assert.equal(stats.formatMinutes(0), '0s');
    assert.equal(stats.formatMinutes(90), '2 min');
    assert.equal(stats.formatLongMinutes(90), '2 min');
    assert.equal(stats.formatLongMinutes(3_700), '1h 2m');
    assert.equal(stats.totalPracticeSeconds(stateWithActivity()), 150);
  });
});

function stateWithActivity() {
  const s = freshState(0);
  s.activity = { '2027-01-01': 100, '2027-01-02': 50 };
  return s;
}
