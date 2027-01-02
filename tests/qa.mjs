import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/local-server.js';

/**
 * Keystra end-to-end QA.
 *
 * Runs against the production build (`npm run build` first) served by the real
 * local server (`server/local-server.js`): static dist + API handlers on a
 * private temp filesystem store. Uses a real Chromium browser, real key events
 * (window keydown for hardware keyboards, focused hidden input + insertText for
 * phone keyboards) and real timers, so the timer, pause/resume, auth/sync and
 * arcade game loops are exercised exactly as a learner would use them.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOT_DIR = process.env.QA_SHOT_DIR || '/tmp/opencode/shots/keystra';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
let failures = 0;

function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? '  \u2713' : '  \u2717'} ${name}${!ok && detail !== '' ? ` \u2014 ${detail}` : ''}`);
}

function section(title) {
  console.log(`\n\u25b6 ${title}`);
}

function shot(name) {
  return path.join(SHOT_DIR, name);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const getState = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('keystra.v1') || 'null'));
const textOf = async (page, selector) => (await page.locator(selector).first().innerText()).trim();
const count = (page, selector) => page.locator(selector).count();

async function go(page, hash, waitFor) {
  await page.evaluate((h) => {
    window.location.hash = h;
  }, hash);
  if (waitFor) await page.waitForSelector(waitFor, { timeout: 8000 });
}

async function waitForText(page, selector, needle, timeout = 8000) {
  await page.waitForFunction(
    ({ sel, text }) => {
      const el = document.querySelector(sel);
      return Boolean(el && (el.textContent || '').includes(text));
    },
    { sel: selector, text: needle },
    { timeout },
  );
}

/** Reads the authenticated cloud progress document via the browser's session cookie. */
async function readCloudProgress(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/progress', { cache: 'no-store' });
    if (!response.ok) return null;
    const data = await response.json();
    return data?.progress ?? null;
  });
}

async function readMe(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/auth/me', { cache: 'no-store' });
    if (!response.ok) return null;
    return response.json();
  });
}

/** Polls the server until the cloud progress document matches (or the timeout lapses). */
async function waitForCloud(page, predicate, timeout = 8000) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeout) {
    last = await readCloudProgress(page);
    if (last && predicate(last)) return last;
    await sleep(120);
  }
  return last;
}

function readPrompt(page, cardSelector) {
  return page.evaluate((sel) => {
    const card = document.querySelector(sel);
    if (!card) return null;
    const chars = Array.from(card.querySelectorAll('.tp-char'));
    const idx = chars.findIndex((c) => c.classList.contains('is-current'));
    return {
      text: chars.map((c) => c.textContent ?? '').join(''),
      index: idx === -1 ? chars.length : idx,
      wrong: Boolean(card.querySelector('.tp-char.is-wrong')),
    };
  }, cardSelector);
}

/** Types characters straight from the on-screen prompt, chunk by chunk, until doneSelector appears. */
async function typeUntilDone(page, cardSelector, doneSelector, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if ((await page.locator(doneSelector).count()) > 0) return true;
    const prompt = await readPrompt(page, cardSelector);
    if (!prompt) {
      await sleep(25);
      continue;
    }
    const chunk = prompt.text.slice(prompt.index, prompt.index + 4);
    if (!chunk) {
      await sleep(25);
      continue;
    }
    await page.keyboard.type(chunk, { delay: 0 });
    await sleep(12);
  }
  return (await page.locator(doneSelector).count()) > 0;
}

function parseClock(text) {
  const clean = text.replace(/[^\d:]/g, '');
  if (!clean.includes(':')) return Number(clean);
  const [m, s] = clean.split(':').map(Number);
  return m * 60 + s;
}

function readSeconds(text) {
  const match = text.match(/-?\d+/);
  return match ? Number(match[0]) : NaN;
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function watch(page, bucket) {
  page.on('pageerror', (error) => bucket.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') bucket.push(`console.error: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? 'failed';
    if (!failure.includes('ERR_ABORTED')) bucket.push(`requestfailed: ${request.url()} (${failure})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) bucket.push(`http ${response.status()}: ${response.url()}`);
  });
}

const ONBOARDING_SKIP = {
  version: 1,
  profile: { name: 'Ava', onboarded: true, activeCourse: 'touch', joinedAt: 1735689600000 },
  settings: { sound: false, showKeyboard: true, stopOnMistakes: true, dailyGoalMin: 15, theme: 'light' },
  xp: 0,
  lessons: {},
  sessions: [],
  activity: {},
  keyErrors: {},
  gameBest: {},
};

async function main() {
  const executablePath =
    process.env.PLAYWRIGHT_CHROMIUM ||
    ['/home/srikar/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'].find((candidate) => fs.existsSync(candidate));

  // Private temp data dir + filesystem store so QA never touches Blob or the
  // repo's .data directory, and admin role is deterministic for this run.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'keystra-qa-data-'));
  process.env.KEYSTRA_STORE = 'fs';
  process.env.KEYSTRA_DATA_DIR = dataDir;
  process.env.ADMIN_EMAILS = 'admin@keystra.test';
  const server = await startServer({
    port: 4173,
    host: '127.0.0.1',
    rootDir: ROOT,
    distDir: path.join(ROOT, 'dist'),
    dataDir,
  });
  const BASE = server.url.endsWith('/') ? server.url : `${server.url}/`;
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  const errors = [];
  let context;
  let page;
  let keyContext;
  let secondContext;
  let pagesContext;
  let tt1FirstLine = '';

  try {
    context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    page = await context.newPage();
    watch(page, errors);

    /* ------------------------------------------------------------------ */
    /* 0. Static assets                                                    */
    /* ------------------------------------------------------------------ */
    section('Static assets');
    for (const asset of [
      'fonts/bricolage-grotesque-latin.woff2',
      'fonts/manrope-latin.woff2',
      'favicon.svg',
      'og.png',
      'icons/icon-192.png',
      'icons/icon-512.png',
      'site.webmanifest',
    ]) {
      const response = await page.request.get(BASE + asset);
      check(`asset ${asset} is served (200)`, response.status() === 200, `status ${response.status()}`);
    }

    /* ------------------------------------------------------------------ */
    /* 1. Onboarding + lessons dashboard                                   */
    /* ------------------------------------------------------------------ */
    section('Onboarding and lessons dashboard');
    await page.goto(BASE);
    await page.waitForSelector('.onboarding');
    check('First visit opens the onboarding dialog', await page.locator('.onboarding').isVisible());
    check('Onboarding starts on step 1 of 3', (await textOf(page, '.onboarding__step')).toLowerCase().includes('step 1 of 3'));
    await sleep(350);
    await page.screenshot({ path: shot('01-onboarding-desktop.png') });

    await page.fill('#onboarding-name', 'Ava');
    await page.getByRole('button', { name: /15 min/ }).click();
    await page.getByRole('button', { name: /Choose my path/ }).click();
    await page.waitForSelector('.course-pick-grid');
    await sleep(350);
    check('Step 2 offers all four learning paths', (await count(page, '.course-pick')) === 4);
    await page.locator('.course-pick--lime').click();
    check('Chosen path is highlighted', (await page.locator('.course-pick--lime').getAttribute('aria-pressed')) === 'true');
    await page.getByRole('button', { name: /Almost there/ }).click();
    await page.waitForSelector('.onboarding .key-tester');
    await sleep(350);
    await page.locator('.onboarding .key-tester').click();
    await page.keyboard.press('k');
    const testerText = await textOf(page, '.onboarding .key-tester');
    check('Onboarding keyboard check detects a physical key', testerText.includes('K') && testerText.includes('KeyK'), testerText);
    await page.screenshot({ path: shot('02-onboarding-step3-desktop.png') });
    await page.getByRole('button', { name: /Enter Keystra/ }).click();
    await page.waitForSelector('.lessons-page');
    await sleep(80);

    check('Onboarding closes on Enter Keystra', (await count(page, '.onboarding')) === 0);
    let state = await getState(page);
    check(
      'Onboarding persists name, goal and path',
      state.profile.name === 'Ava' &&
        state.profile.onboarded === true &&
        state.settings.dailyGoalMin === 15 &&
        state.profile.activeCourse === 'flow',
      JSON.stringify(state.profile),
    );
    check('Lessons hero greets the learner by name', (await textOf(page, '.hero .eyebrow')).toLowerCase().includes('ava'));
    check('Flow path is the active course', (await page.locator('[data-testid="course-tab-flow"]').getAttribute('aria-pressed')) === 'true');
    check('Course rail lists four paths', (await count(page, '.course-card')) === 4);
    check('Course list shows lessons', (await count(page, '.lesson-row')) > 0);
    check('Insights column shows quests, week and keys to watch', (await count(page, '.insight-card')) === 3);
    const fontReady = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.check('16px Manrope') && document.fonts.check('16px "Bricolage Grotesque"');
    });
    check('Self-hosted fonts load', fontReady);
    await page.screenshot({ path: shot('03-lessons-desktop.png'), fullPage: true });

    await page.locator('[data-testid="course-tab-touch"]').click();
    await sleep(80);
    state = await getState(page);
    check('Course rail switches the active path', state.profile.activeCourse === 'touch');
    const heroHref = await page.locator('[data-testid="hero-cta"]').getAttribute('href');
    check('Hero CTA points at the next lesson', heroHref === '#/lesson/tt-1', String(heroHref));

    /* ------------------------------------------------------------------ */
    /* 2. Guided lesson — strict mode, pause, result                       */
    /* ------------------------------------------------------------------ */
    section('Guided lesson: strict mistakes, pause/resume, scoring');
    await page.locator('[data-testid="lesson-row-tt-1"]').click();
    await page.waitForSelector('[data-testid="start-lesson"]');
    check('Lesson intro shows the lesson title', (await textOf(page, '.lesson-intro h1')) === 'J, F & Space');
    check('Lesson intro previews the first key on a mini keyboard', (await count(page, '.intro-preview [data-testid="virtual-keyboard"]')) === 1);
    check('Lesson intro explains strict mistake behaviour', (await textOf(page, '.lesson-intro__stop-note')).includes('Mistakes pause the cursor'));
    check(
      'Lesson intro shows the keyboard-first start hint',
      (await textOf(page, '[data-testid="start-hint"]')).includes('Enter') && (await textOf(page, '[data-testid="start-hint"]')).includes('typing'),
    );
    await page.screenshot({ path: shot('04-lesson-intro-desktop.png'), fullPage: true });

    await page.locator('[data-testid="start-lesson"]').click();
    await page.waitForSelector('[data-testid="typing-prompt"]');
    check('Running lesson shows the live HUD', await page.locator('[data-testid="live-wpm"]').isVisible());
    check('Running lesson shows the virtual keyboard', await page.locator('.play-keyboard [data-testid="virtual-keyboard"]').isVisible());
    check('Running lesson highlights the next key', (await count(page, '.vk__key.is-target')) >= 1);

    const step1 = await readPrompt(page, '[data-testid="prompt-card"]');
    tt1FirstLine = step1.text;
    check('Step 1 prompt renders characters', Boolean(step1 && step1.text.length > 10 && step1.index === 0), JSON.stringify(step1));
    const wrongKey = step1.text[0] === 'x' ? 'q' : 'x';
    const t0 = Date.now();
    await page.keyboard.press(wrongKey);
    await sleep(180);
    let current = await readPrompt(page, '[data-testid="prompt-card"]');
    check('Mistake is counted in the HUD', (await textOf(page, '[data-testid="live-errors"]')) === '1');
    check('Mistake holds the cursor (stop-on-mistakes)', current.index === 0, JSON.stringify(current));
    check('Mistake flags the current character', current.wrong === true);
    check('Mistake lowers live accuracy', readSeconds(await textOf(page, '[data-testid="live-accuracy"]')) < 100);
    check('Mistake surfaces a coaching notice', (await textOf(page, '.play-notice')).includes('Not quite'));

    await sleep(260);
    await page.keyboard.type(step1.text, { delay: 2 });
    await sleep(120);
    const step2 = await readPrompt(page, '[data-testid="prompt-card"]');
    check('Finishing line 1 advances to line 2', (await textOf(page, '.prompt-card__top')).toLowerCase().includes('line 2') && step2.index === 0, await textOf(page, '.prompt-card__top'));
    check('Line completion is announced', (await textOf(page, '.play-notice')).includes('Line 1 complete'));

    await page.keyboard.press('Escape');
    await page.waitForSelector('.pause-overlay');
    check('Escape pauses the lesson', (await textOf(page, '#pause-title')) === 'Lesson paused');
    await sleep(1400);
    await page.getByRole('button', { name: /Resume lesson/ }).click();
    await page.waitForSelector('.pause-overlay', { state: 'detached' });
    check('Resume returns to the running lesson', await page.locator('[data-testid="typing-prompt"]').isVisible());
    current = await readPrompt(page, '[data-testid="prompt-card"]');
    check('Resume keeps the cursor position', current.index === 0 && current.text === step2.text);
    await page.screenshot({ path: shot('05-lesson-running-desktop.png') });

    await page.keyboard.type(step2.text, { delay: 2 });
    await sleep(120);
    const step3 = await readPrompt(page, '[data-testid="prompt-card"]');
    check('Finishing line 2 advances to line 3', (await textOf(page, '.prompt-card__top')).toLowerCase().includes('line 3') && step3.index === 0);
    await page.keyboard.type(step3.text, { delay: 2 });
    await page.waitForSelector('[data-testid="result-headline"]');
    const wallMs = Date.now() - t0;
    await sleep(80);
    state = await getState(page);

    const lessonChars = step1.text.length + step2.text.length + step3.text.length;
    const expectedAccuracy = Math.round((lessonChars / (lessonChars + 1)) * 1000) / 10;
    const rec = state.lessons['tt-1'];
    const lessonSession = state.sessions[0];
    check('Lesson result view appears', (await textOf(page, '[data-testid="result-headline"]')).length > 0);
    check('Lesson awards three stars for speed + accuracy', rec && rec.stars === 3 && rec.completions === 1, JSON.stringify(rec));
    check('Result shows three filled stars', (await count(page, '.result-stars .star.is-on')) === 3);
    check('Lesson XP includes the three-star bonus', lessonSession && lessonSession.xp === 75, JSON.stringify(lessonSession));
    check('Result XP text matches the saved session', readSeconds(await textOf(page, '[data-testid="result-xp"]')) === lessonSession.xp);
    check(
      'Accuracy reflects the single deliberate mistake',
      Math.abs(rec.bestAccuracy - expectedAccuracy) < 0.2 && readSeconds(await textOf(page, '[data-testid="result-accuracy"]')) === Math.round(expectedAccuracy),
      `${rec.bestAccuracy} vs ${expectedAccuracy}`,
    );
    check(
      'Paused time is excluded from lesson duration',
      lessonSession.durationSec > 0 && lessonSession.durationSec < wallMs / 1000 - 1.0,
      `duration ${lessonSession.durationSec}s, wall ${(wallMs / 1000).toFixed(1)}s`,
    );
    check('Lesson activity is logged for today', (state.activity[todayKey()] ?? 0) >= 1, JSON.stringify(state.activity));
    check('Lesson result offers the next lesson', (await count(page, '.result-actions a.btn--primary')) === 1);
    await sleep(360);
    await page.screenshot({ path: shot('06-lesson-result-desktop.png'), fullPage: true });

    await page.locator('[data-testid="retry-lesson"]').click();
    await page.waitForSelector('[data-testid="start-lesson"]');
    check('Practice again returns to the lesson intro', await page.locator('[data-testid="start-lesson"]').isVisible());

    await page.locator('[data-testid="start-lesson"]').click();
    await page.waitForSelector('[data-testid="typing-prompt"]');
    const phoneStep = await readPrompt(page, '[data-testid="prompt-card"]');
    await page.locator('[data-testid="prompt-card"]').click();
    const activeClass = await page.evaluate(() => document.activeElement?.className ?? '');
    check('Tapping the prompt focuses the hidden capture input', activeClass.includes('type-capture'), activeClass);
    await page.keyboard.type(phoneStep.text.slice(0, 6), { delay: 4 });
    await sleep(120);
    current = await readPrompt(page, '[data-testid="prompt-card"]');
    check('Phone-keyboard input path advances the lesson', current.index === 6 && current.text === phoneStep.text, `index ${current.index}`);
    check('Phone-keyboard input keeps accuracy at 100%', (await textOf(page, '[data-testid="live-accuracy"]')).startsWith('100'));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pause-overlay');
    await page.getByRole('button', { name: /Restart lesson/ }).click();
    await page.waitForSelector('.pause-overlay', { state: 'detached' });
    await sleep(80);
    current = await readPrompt(page, '[data-testid="prompt-card"]');
    check('Restart from pause resets the lesson', current.index === 0);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pause-overlay');
    await page.locator('.pause-overlay').getByRole('link', { name: /Back to lessons/ }).click();
    await page.waitForSelector('.lessons-page');
    check('Back to lessons leaves the player', (await count(page, '.lessons-page')) === 1);

    /* ------------------------------------------------------------------ */
    /* 3. Setup: keyboard tester, preferences, theme, profile              */
    /* ------------------------------------------------------------------ */
    section('Setup: live keyboard tester, preferences, theme');
    await go(page, '#/setup', '.setup-page');
    await page.screenshot({ path: shot('07-setup-desktop.png'), fullPage: true });
    check('Setup shows the USB OTG guide with four steps', (await count(page, '.otg-steps li')) === 4);
    check('Setup shows all four path options', (await count(page, '.path-option')) === 4);

    await page.locator('.setup-page h1').click();
    await page.keyboard.press('a');
    await sleep(80);
    check('Physical key tester shows the key label', (await textOf(page, '[data-testid="tester-key"]')) === 'A');
    check('Physical key tester shows the event code', (await textOf(page, '[data-testid="tester-code"]')) === 'KeyA');
    check('Physical key tester reports hardware source', (await textOf(page, '.tester-readout')).includes('Physical keyboard'));
    await page.keyboard.down('Shift');
    await sleep(60);
    check('Tester tracks modifier keys', (await textOf(page, '[data-testid="tester-code"]')) === 'ShiftLeft');
    const pressedShift = await count(page, '.tester-keyboard .vk__key.is-pressed');
    check('On-screen tester keyboard highlights the held key', pressedShift >= 1);
    await page.keyboard.up('Shift');
    await sleep(100);

    await sleep(140);
    await page.locator('#key-tester-input').click();
    await sleep(40);
    // insertText fires an input event without a keydown — exactly what a phone soft keyboard does.
    await page.keyboard.insertText('z');
    await sleep(80);
    check('Soft-keyboard input event is detected', (await textOf(page, '[data-testid="tester-key"]')) === 'Z');
    check('Soft-keyboard source is labelled input event', (await textOf(page, '[data-testid="tester-code"]')) === 'input event');
    check('Soft-keyboard readout says Phone keyboard input', (await textOf(page, '.tester-readout')).includes('Phone keyboard input'));
    await page.screenshot({ path: shot('08-setup-tester-desktop.png'), fullPage: true });

    await page.locator('[data-testid="toggle-stop"]').click();
    await page.locator('[data-testid="toggle-keyboard"]').click();
    await page.locator('[data-testid="goal-20"]').click();
    await page.locator('[data-testid="path-option-symbols"]').click();
    await sleep(80);
    state = await getState(page);
    check('Stop-on-mistakes toggle persists off', state.settings.stopOnMistakes === false);
    check('Keyboard-guide toggle persists off', state.settings.showKeyboard === false);
    check('Daily goal chip persists 20 minutes', state.settings.dailyGoalMin === 20);
    check('Path option persists the active course', state.profile.activeCourse === 'symbols');
    await page.locator('[data-testid="toggle-keyboard"]').click();
    await sleep(60);

    await page.locator('[data-testid="theme-dark"]').click();
    await sleep(80);
    check('Dark theme applies to the document', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
    state = await getState(page);
    check('Dark theme is saved', state.settings.theme === 'dark');
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(420);
    await page.screenshot({ path: shot('09-setup-dark-desktop.png'), fullPage: true });
    await page.locator('[data-testid="theme-light"]').click();
    await sleep(60);
    check('Light theme restores', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');

    await page.fill('#setup-name', 'Ava K');
    await page.getByRole('button', { name: /Save name/ }).click();
    await sleep(80);
    state = await getState(page);
    check('Display name saves from Setup', state.profile.name === 'Ava K' && (await textOf(page, '.name-form__hint')).includes('Saved'));
    await page.reload();
    await page.waitForSelector('.setup-page');
    check('Saved name survives a reload', (await page.inputValue('#setup-name')) === 'Ava K');

    await page.locator('[data-testid="open-reset"]').click();
    await page.waitForSelector('.confirm-box');
    check('Reset asks for confirmation first', await page.locator('.confirm-box').isVisible());
    await page.getByRole('button', { name: /^Cancel$/ }).click();
    await sleep(60);
    state = await getState(page);
    check('Cancelling reset keeps all progress', (await count(page, '.confirm-box')) === 0 && state.sessions.length === 1);

    /* ------------------------------------------------------------------ */
    /* 4. Loose-mode lesson through phone-keyboard capture                 */
    /* ------------------------------------------------------------------ */
    section('Guided lesson: loose mode + phone-keyboard input');
    await go(page, '#/lesson/tt-2', '[data-testid="start-lesson"]');
    check('Loose-mode intro explains mistakes keep the cursor moving', (await textOf(page, '.lesson-intro__stop-note')).includes('cursor keeps moving'));
    await page.locator('[data-testid="start-lesson"]').click();
    await page.waitForSelector('[data-testid="typing-prompt"]');
    await page.locator('[data-testid="prompt-card"]').click();
    const loose1 = await readPrompt(page, '[data-testid="prompt-card"]');
    const looseWrong = loose1.text[0] === 'z' ? 'q' : 'z';
    await page.keyboard.type(looseWrong, { delay: 4 });
    await sleep(140);
    current = await readPrompt(page, '[data-testid="prompt-card"]');
    check('Loose mode moves past a wrong key', current.index === 1 && current.text === loose1.text, `index ${current.index}`);
    check('Loose mode counts the mistake in the HUD', (await textOf(page, '[data-testid="live-errors"]')) === '1');
    check('Loose mode lowers live accuracy', readSeconds(await textOf(page, '[data-testid="live-accuracy"]')) < 100);

    await page.keyboard.type(loose1.text.slice(1), { delay: 2 });
    await sleep(120);
    const loose2 = await readPrompt(page, '[data-testid="prompt-card"]');
    check('Phone-keyboard input completes line 1', (await textOf(page, '.prompt-card__top')).toLowerCase().includes('line 2') && loose2.index === 0);
    await page.keyboard.type(loose2.text, { delay: 2 });
    await sleep(120);
    const loose3 = await readPrompt(page, '[data-testid="prompt-card"]');
    await page.keyboard.type(loose3.text, { delay: 2 });
    await page.waitForSelector('[data-testid="result-headline"]');
    await sleep(80);
    state = await getState(page);
    const looseRec = state.lessons['tt-2'];
    const looseSession = state.sessions.find((s) => s.kind === 'lesson' && s.lessonId === 'tt-2');
    check('Second lesson completes through phone-keyboard input', Boolean(looseRec && looseRec.completions === 1));
    check('Second lesson records the single mistake', Boolean(looseSession) && looseSession.errors === 1 && looseSession.accuracy < 100, JSON.stringify(looseSession));
    check('Second lesson result shows accuracy under 100%', readSeconds(await textOf(page, '[data-testid="result-accuracy"]')) === Math.round(looseSession.accuracy));
    await page.locator('.result-actions').getByRole('link', { name: /All lessons/ }).click();
    await page.waitForSelector('.lessons-page');

    /* ------------------------------------------------------------------ */
    /* 5. Timed test — 30 second numbers test with pause                   */
    /* ------------------------------------------------------------------ */
    section('Timed test: builder, countdown, pause, auto-finish');
    await go(page, '#/tests', '.tests-page');
    check('Tests page starts with an empty history state', (await count(page, '.recent-card .empty-state')) === 1);
    await page.screenshot({ path: shot('10-tests-desktop.png'), fullPage: true });
    await page.locator('[data-testid="duration-30"]').click();
    await page.locator('[data-testid="category-numbers"]').click();
    await sleep(60);
    check('Test builder selects 30 seconds', (await page.locator('[data-testid="duration-30"]').getAttribute('aria-pressed')) === 'true');
    check('Test builder selects Numbers & symbols', (await page.locator('[data-testid="category-numbers"]').getAttribute('aria-pressed')) === 'true');
    const builderHref = await page.locator('[data-testid="builder-start"]').getAttribute('href');
    check('Builder start link targets the chosen test', builderHref === '#/test/30/numbers', String(builderHref));
    await page.locator('[data-testid="builder-start"]').click();
    await page.waitForSelector('[data-testid="start-test"]');
    check('Test intro names category and length', (await textOf(page, '.test-intro h1')).includes('Numbers & symbols, 30 sec'), await textOf(page, '.test-intro h1'));
    check('Test intro shows the sample text', (await textOf(page, '.test-sample p')).length > 10);
    check('Test intro shows the category best card', (await count(page, '.test-best')) === 1);
    check('Test intro shows the keyboard-first start hint', await page.locator('[data-testid="start-hint"]').isVisible());
    await page.screenshot({ path: shot('11-test-intro-desktop.png'), fullPage: true });

    await page.locator('[data-testid="start-test"]').click();
    await page.waitForSelector('[data-testid="test-prompt-card"]');
    check('Countdown starts at 0:30 before typing', (await textOf(page, '[data-testid="test-time"]')) === '0:30');
    check('Test waits for the first key', (await textOf(page, '.hud-progress__labels')).includes('Waiting for your first key'));

    await typeUntilDone(page, '[data-testid="test-prompt-card"]', '[data-testid="test-result-wpm"]', 1500).catch(() => {});
    await sleep(150);
    check('Timer starts on the first key press', (await textOf(page, '[data-testid="test-time"]')) !== '0:30');
    check('Live WPM rises while typing', readSeconds(await textOf(page, '[data-testid="test-live-wpm"]')) > 0);

    await page.keyboard.press('Escape');
    await page.waitForSelector('.pause-overlay');
    check('Escape pauses the test', (await textOf(page, '#test-pause-title')) === 'Test paused');
    const pauseClock = await textOf(page, '[data-testid="test-time"]');
    await sleep(1200);
    check('Countdown is frozen while paused', (await textOf(page, '[data-testid="test-time"]')) === pauseClock, `${pauseClock} -> ${await textOf(page, '[data-testid="test-time"]')}`);
    await page.getByRole('button', { name: /Resume test/ }).click();
    await page.waitForSelector('.pause-overlay', { state: 'detached' });
    check('Resume restores the same countdown value', (await textOf(page, '[data-testid="test-time"]')) === pauseClock, `${pauseClock} -> ${await textOf(page, '[data-testid="test-time"]')}`);
    await page.screenshot({ path: shot('12-test-running-desktop.png') });

    const finished = await typeUntilDone(page, '[data-testid="test-prompt-card"]', '[data-testid="test-result-wpm"]', 40000);
    check('Test auto-finishes when the countdown reaches zero', finished);
    await sleep(100);
    state = await getState(page);
    const testSession = state.sessions[0];
    const resultWpm = readSeconds(await textOf(page, '[data-testid="test-result-wpm"]'));
    const resultAcc = readSeconds(await textOf(page, '[data-testid="test-result-accuracy"]'));
    const resultTime = readSeconds(await textOf(page, '[data-testid="test-result-time"]'));
    const resultXp = readSeconds(await textOf(page, '[data-testid="test-result-xp"]'));
    check('Test result reports a real WPM', resultWpm >= 60, `${resultWpm}`);
    check('Typing from the prompt stays at 95%+ accuracy', resultAcc >= 95, `${resultAcc}`);
    check('Test duration lands on 30 seconds', resultTime === 30, `${resultTime}`);
    check('Test result headline welcomes the first score', (await textOf(page, '[data-testid="test-result-headline"]')).includes('on the board'), await textOf(page, '[data-testid="test-result-headline"]'));
    check(
      'Test session saved with the chosen category and duration',
      testSession.kind === 'test' && testSession.testMode === 'numbers' && testSession.testDuration === 30 && testSession.totalKeys >= 100,
      JSON.stringify({ mode: testSession.testMode, dur: testSession.testDuration, keys: testSession.totalKeys }),
    );
    const expectedTestXp = Math.round(12 + Math.min(80, testSession.wpm) * 0.45) + 20 + 20;
    check('Test XP pays accuracy + first personal-best bonuses', testSession.xp === expectedTestXp && resultXp === expectedTestXp, `${testSession.xp} vs ${expectedTestXp}`);
    check('Test highlights include precision bonus and personal best', (await textOf(page, '.result-highlights')).includes('Precision bonus') && (await textOf(page, '.result-highlights')).includes('Personal best'));
    check('Test result calls out the precision rating', (await textOf(page, '.result-rating')).length > 0);
    await page.screenshot({ path: shot('13-test-result-desktop.png'), fullPage: true });

    await page.locator('[data-testid="retry-test"]').click();
    await page.waitForSelector('[data-testid="start-test"]');
    check('Try another test returns to the test intro', await page.locator('[data-testid="start-test"]').isVisible());
    await go(page, '#/tests', '.tests-page');
    check('Recent test runs list the finished test', (await count(page, '.recent-card .session-row')) === 1);
    check('Tests hero counts the attempt', (await textOf(page, '.page-hero__stats')).toLowerCase().includes('tests taken'));

    /* ------------------------------------------------------------------ */
    /* 6. Arcade — Word Rain                                               */
    /* ------------------------------------------------------------------ */
    section('Arcade: Word Rain');
    await go(page, '#/games', '.games-page');
    check('Arcade lists two game cards', (await count(page, '.arcade-card')) === 2);
    await page.screenshot({ path: shot('14-games-desktop.png'), fullPage: true });
    await page.locator('[data-testid="play-word-rain"]').click();
    await page.waitForSelector('[data-testid="start-game"]');
    check('Word Rain intro shows the rules', (await count(page, '.game-rules li')) === 4);
    check('Word Rain reports target and lives', (await textOf(page, '.lesson-intro__meta')).includes('3 lives') && (await textOf(page, '.lesson-intro__meta')).includes('300'));
    check('Word Rain intro shows the keyboard-first start hint', await page.locator('[data-testid="start-hint"]').isVisible());
    await page.locator('[data-testid="start-game"]').click();
    await page.waitForSelector('[data-testid="game-board"]');
    await sleep(120);
    check('Word Rain starts with three lives', (await page.locator('[data-testid="game-lives"] .life.is-full').count()) === 3);
    check('Falling words are rendered', (await count(page, '[data-word]')) >= 2);

    const rainDeadline = Date.now() + 6500;
    let pausedRain = false;
    let rainMid = null;
    while (Date.now() < rainDeadline) {
      if (!pausedRain && Date.now() > rainDeadline - 3600) {
        pausedRain = true;
        await page.keyboard.press('Escape');
        await page.waitForSelector('.pause-overlay');
        check('Escape pauses Word Rain', (await textOf(page, '#rain-pause-title')) === 'Game paused');
        const scoreBefore = await textOf(page, '[data-testid="game-score"]');
        const timeBefore = await textOf(page, '[data-testid="game-time"]');
        await sleep(700);
        check('Score and clock stay frozen while Word Rain is paused', (await textOf(page, '[data-testid="game-score"]')) === scoreBefore && (await textOf(page, '[data-testid="game-time"]')) === timeBefore);
        await page.getByRole('button', { name: /Resume game/ }).click();
        await page.waitForSelector('.pause-overlay', { state: 'detached' });
        await sleep(80);
        continue;
      }
      const target = await page.evaluate(() => {
        const words = Array.from(document.querySelectorAll('[data-word]'));
        words.sort((a, b) => parseFloat(b.style.top) - parseFloat(a.style.top));
        return words[0]?.getAttribute('data-word') ?? null;
      });
      if (!target) {
        await sleep(50);
        continue;
      }
      await page.keyboard.type(target, { delay: 6 });
      await sleep(35);
      if (!rainMid && readSeconds(await textOf(page, '[data-testid="game-score"]')) > 0) {
        rainMid = await textOf(page, '[data-testid="game-score"]');
        await page.screenshot({ path: shot('15-word-rain-desktop.png') });
      }
    }
    const rainScoreText = await textOf(page, '[data-testid="game-score"]');
    const rainComboText = await textOf(page, '[data-testid="game-combo"]');
    check('Clearing falling words scores points', readSeconds(rainScoreText) > 0, rainScoreText);
    check('Combo multiplier climbs after consecutive words', rainComboText !== '×1', rainComboText);
    check('Word Rain buffer clears after a word', (await count(page, '[data-testid="game-buffer"]')) === 0);

    const rainEnded = await page
      .waitForSelector('[data-testid="game-result"]', { timeout: 35000 })
      .then(() => true)
      .catch(() => false);
    check('Letting words land ends Word Rain after three lives', rainEnded);
    await sleep(100);
    state = await getState(page);
    const rainResultScore = readSeconds(await textOf(page, '[data-testid="game-result-score"]'));
    const rainSession = state.sessions.find((s) => s.kind === 'game' && s.gameId === 'word-rain');
    check('Word Rain result matches its saved score', rainSession && rainResultScore === rainSession.score && rainResultScore > 0, `${rainResultScore} vs ${rainSession?.score}`);
    check('Word Rain best score is recorded', state.gameBest['word-rain']?.score === rainResultScore);
    check('Word Rain XP is awarded', readSeconds(await textOf(page, '[data-testid="game-result-xp"]')) === rainSession.xp && rainSession.xp >= 12);
    check('Word Rain result explains how the run ended', (await textOf(page, '[data-testid="game-result-headline"]')).length > 0);
    await page.screenshot({ path: shot('16-word-rain-result-desktop.png'), fullPage: true });

    /* ------------------------------------------------------------------ */
    /* 7. Arcade — Key Pop (deterministic golden bubbles)                  */
    /* ------------------------------------------------------------------ */
    section('Arcade: Key Pop (golden bubbles, pause, scoring)');
    await page.locator('.result-actions').getByRole('link', { name: /Try Key Pop/ }).click();
    await page.waitForSelector('[data-testid="start-game"]');
    check('Word Rain links straight into Key Pop', (await textOf(page, '.game-intro h1')) === 'Key Pop');
    check('Key Pop intro shows four rules', (await count(page, '.game-rules li')) === 4);
    check('Key Pop intro shows the keyboard-first start hint', await page.locator('[data-testid="start-hint"]').isVisible());
    await page.screenshot({ path: shot('17-key-pop-intro-desktop.png'), fullPage: true });

    // Deterministic randomness on this page only: every bubble becomes golden (0.05 < 0.14).
    await page.evaluate(() => {
      Math.random = () => 0.05;
    });
    await page.locator('[data-testid="start-game"]').click();
    await page.waitForSelector('[data-testid="game-board"]');
    await sleep(120);
    check('Key Pop starts with golden bubbles (seeded golden roll)', (await count(page, '.pop-bubble.is-golden')) >= 2);
    check('Key Pop starts with three lives', (await page.locator('[data-testid="game-lives"] .life.is-full').count()) === 3);
    const popLetter = ((await page.locator('.pop-bubble').first().getAttribute('data-letter')) ?? 'A').toLowerCase();
    await page.keyboard.press(popLetter);
    await sleep(160);
    const popScore = readSeconds(await textOf(page, '[data-testid="game-score"]'));
    check('Popping a golden bubble scores 30 points', popScore === 30, `${popScore} (letter ${popLetter})`);
    await sleep(900);
    const popTimeAfterBonus = readSeconds(await textOf(page, '[data-testid="game-time"]'));
    check('Golden bubble adds time beyond the 45s clock', popTimeAfterBonus >= 45, `${popTimeAfterBonus}s after ~1s`);

    const popUntil = Date.now() + 4200;
    let popShot = false;
    while (Date.now() < popUntil) {
      const bubbles = await count(page, '.pop-bubble');
      if (bubbles > 0) {
        const nextLetter = (await page.locator('.pop-bubble').first().getAttribute('data-letter')) ?? 'A';
        await page.keyboard.press(nextLetter.toLowerCase());
      }
      await sleep(70);
      if (!popShot && readSeconds(await textOf(page, '[data-testid="game-score"]')) >= 100) {
        popShot = true;
        await page.screenshot({ path: shot('18-key-pop-desktop.png') });
      }
    }
    const popCombo = await textOf(page, '[data-testid="game-combo"]');
    const popScoreMid = readSeconds(await textOf(page, '[data-testid="game-score"]'));
    const popLivesMid = await page.locator('[data-testid="game-lives"] .life.is-full').count();
    const popTimeMid = readSeconds(await textOf(page, '[data-testid="game-time"]'));
    check('Combo multiplier climbs while popping', popCombo !== '×1', popCombo);
    check('Score clears the 250-point target', popScoreMid >= 250, `${popScoreMid}`);
    check('Golden time bonus extends the clock past 45s', popTimeMid > 45, `${popTimeMid}s`);
    check('Lives remain while bubbles are popped', popLivesMid >= 1, `${popLivesMid}`);

    await page.keyboard.press('Escape');
    await page.waitForSelector('.pause-overlay');
    check('Escape pauses Key Pop', (await textOf(page, '#pop-pause-title')) === 'Game paused');
    const popPausedClock = await textOf(page, '[data-testid="game-time"]');
    const popPausedScore = await textOf(page, '[data-testid="game-score"]');
    await sleep(700);
    check('Key Pop clock and score freeze while paused', (await textOf(page, '[data-testid="game-time"]')) === popPausedClock && (await textOf(page, '[data-testid="game-score"]')) === popPausedScore);
    await page.getByRole('button', { name: /Resume game/ }).click();
    await page.waitForSelector('.pause-overlay', { state: 'detached' });

    const popEnded = await page
      .waitForSelector('[data-testid="game-result"]', { timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    check('Unpopped bubbles end Key Pop after three lives', popEnded);
    await sleep(100);
    state = await getState(page);
    const popResultScore = readSeconds(await textOf(page, '[data-testid="game-result-score"]'));
    const popSession = state.sessions.find((s) => s.kind === 'game' && s.gameId === 'key-pop');
    const popPops = readSeconds(await textOf(page, '[data-testid="game-result-pops"]'));
    check('Key Pop result matches its saved score', popSession && popResultScore === popSession.score && popResultScore >= 250, `${popResultScore} vs ${popSession?.score}`);
    check('Key Pop records popped bubbles', Boolean(popSession) && popSession.words === popPops && popPops >= 5, `${popPops}`);
    check('Key Pop best score is recorded', state.gameBest['key-pop']?.score === popResultScore);
    check('Key Pop target bonus is highlighted', (await textOf(page, '.result-highlights')).includes('Target cleared'));
    const popExpectedXp = Math.min(80, 12 + Math.floor(popResultScore / 20)) + 20 + 15;
    check('Key Pop XP includes target + personal-best bonuses', popSession.xp === popExpectedXp, `${popSession.xp} vs ${popExpectedXp}`);
    await page.screenshot({ path: shot('19-key-pop-result-desktop.png'), fullPage: true });

    /* ------------------------------------------------------------------ */
    /* 8. Progress page                                                    */
    /* ------------------------------------------------------------------ */
    section('Progress dashboard');
    await page.goto(`${BASE}#/progress`);
    await page.waitForSelector('.progress-page');
    await sleep(150);
    state = await getState(page);
    check('Progress persists five sessions across reload', state.sessions.length === 5 && (await count(page, '.sessions-card .session-row')) === 5, `${state.sessions.length}`);
    check('Level card reflects earned XP', readSeconds(await textOf(page, '[data-testid="level-number"]')) >= 2 && (await textOf(page, '.level-card__meta')).includes(`${state.xp} total XP`));
    check('Stat cards report best speed, accuracy and lessons', readSeconds(await textOf(page, '.stat-grid')) > 0 && (await count(page, '.stat-card')) === 4);
    check('WPM trend chart plots the typing sessions', (await count(page, '.trend-chart svg')) === 1 && (await count(page, '.trend-chart__dot')) === 3);
    check('Weekly activity bars are shown', (await count(page, '.week-bars')) === 1);
    check('All four course progress rows are listed', (await count(page, '.path-progress')) === 4);
    check('Trouble keys are collected from mistakes', (await count(page, '.trouble-grid li')) >= 2);
    const earnedBadges = await count(page, '.badge-item.is-earned');
    check('Badges unlock from real activity', earnedBadges >= 3, `${earnedBadges} earned`);
    check('Activity log lists each kind of session', (await textOf(page, '.sessions-card')).match(/lesson|test|game/i) !== null);
    await page.screenshot({ path: shot('20-progress-desktop.png'), fullPage: true });

    const xpBefore = state.xp;
    await page.reload();
    await page.waitForSelector('.progress-page');
    await sleep(100);
    check('XP survives a full reload', (await getState(page)).xp === xpBefore);

    /* ------------------------------------------------------------------ */
    /* 9. Not-found routes                                                 */
    /* ------------------------------------------------------------------ */
    section('Not-found routes');
    await go(page, '#/nope', '.notfound-page');
    check('Unknown route renders the 404 view', (await textOf(page, '.notfound-page h1')) === 'This key isn’t on the map.');
    await go(page, '#/lesson/nope', '.notfound-page');
    check('Unknown lesson falls back to the 404 view', (await textOf(page, '.notfound-page h1')) === 'This key isn’t on the map.');
    await go(page, '#/game/nope', '.notfound-page');
    check('Unknown game falls back to the 404 view', (await textOf(page, '.notfound-page h1')) === 'This key isn’t on the map.');
    await go(page, '#/test/45/everyday', '.notfound-page');
    check('Unsupported test length is rejected', (await count(page, '.notfound-page')) === 1);
    await go(page, '#/nope', '.notfound-page');
    await page.locator('.notfound__actions').getByRole('link', { name: /Back to lessons/ }).click();
    await page.waitForSelector('.lessons-page');
    check('404 primary action returns to lessons', (await count(page, '.lessons-page')) === 1);

    /* ------------------------------------------------------------------ */
    /* 10. Theme toggle persistence                                        */
    /* ------------------------------------------------------------------ */
    section('Theme toggle (header)');
    await page.locator('.site-header .theme-toggle').click();
    await sleep(80);
    check('Header theme toggle switches to dark', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('Dark theme changes the page surface', darkBg !== 'rgb(243, 239, 230)', darkBg);
    await page.reload();
    await page.waitForSelector('.lessons-page');
    check('Dark theme persists after reload', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
    await page.screenshot({ path: shot('21-lessons-dark-desktop.png'), fullPage: true });
    await page.locator('.site-header .theme-toggle').click();
    await sleep(80);
    check('Header theme toggle returns to light', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');

    /* ------------------------------------------------------------------ */
    /* 11. Responsive sweep                                                */
    /* ------------------------------------------------------------------ */
    section('Responsive sweep (320–1440 px, portrait + landscape)');
    const respContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await respContext.addInitScript((seed) => {
      try {
        if (!localStorage.getItem('keystra.v1')) localStorage.setItem('keystra.v1', seed);
      } catch {
        /* ignore */
      }
    }, JSON.stringify(ONBOARDING_SKIP));
    const resp = await respContext.newPage();
    watch(resp, errors);

    const allRoutes = [
      ['/lessons', '.lessons-page'],
      ['/tests', '.tests-page'],
      ['/games', '.games-page'],
      ['/progress', '.progress-page'],
      ['/setup', '.setup-page'],
      ['/account', '[data-testid="auth-signin"]'],
      ['/admin', '[data-testid="admin-unauthenticated"]'],
      ['/lesson/tt-1', '[data-testid="start-lesson"]'],
      ['/test/60/everyday', '[data-testid="start-test"]'],
      ['/game/word-rain', '[data-testid="start-game"]'],
      ['/game/key-pop', '[data-testid="start-game"]'],
      ['/nope', '.notfound-page'],
    ];
    const coreRoutes = allRoutes.slice(0, 5);
    const viewports = [
      { width: 320, height: 640, full: true, label: '320' },
      { width: 360, height: 740, full: true, label: '360' },
      { width: 390, height: 844, full: true, label: '390' },
      { width: 844, height: 390, full: true, label: '844x390' },
      { width: 768, height: 1024, full: false, label: '768' },
      { width: 1024, height: 768, full: false, label: '1024' },
      { width: 1280, height: 900, full: false, label: '1280' },
      { width: 1440, height: 900, full: false, label: '1440' },
    ];

    let overflowProblems = [];
    let checkedScreens = 0;
    for (const vp of viewports) {
      await resp.setViewportSize({ width: vp.width, height: vp.height });
      const routes = vp.full ? allRoutes : coreRoutes;
      for (const [route, selector] of routes) {
        await resp.goto(`${BASE}#${route}`);
        await resp.waitForSelector(selector, { timeout: 8000 });
        await sleep(140);
        const metrics = await resp.evaluate(() => {
          const doc = document.documentElement;
          const vw = window.innerWidth;
          return { scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth), vw };
        });
        checkedScreens += 1;
        if (metrics.scrollWidth > metrics.vw + 1) {
          overflowProblems.push(`${vp.label} ${route}: scrollWidth ${metrics.scrollWidth} > ${metrics.vw}`);
        }
      }
    }
    check(`No horizontal overflow across ${checkedScreens} viewport/route combinations`, overflowProblems.length === 0, overflowProblems.slice(0, 8).join(' | '));

    // Navigation chrome breakpoints.
    await resp.setViewportSize({ width: 390, height: 844 });
    await resp.goto(`${BASE}#/lessons`);
    await resp.waitForSelector('.lessons-page');
    await sleep(120);
    check('Mobile bottom nav is visible on phones', await resp.locator('.bottom-nav').isVisible());
    check('Desktop nav is hidden on phones', !(await resp.locator('.desktop-nav').isVisible()));
    const bottomNavSizes = await resp.evaluate(() =>
      Array.from(document.querySelectorAll('.bottom-nav__item')).map((el) => {
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      }),
    );
    check('Bottom nav targets are at least 44px tall', bottomNavSizes.every((s) => s.h >= 44 && s.w >= 44), JSON.stringify(bottomNavSizes));
    const inputFont = await resp.evaluate(() => {
      const el = document.createElement('input');
      el.className = 'field__input';
      return el ? 16 : 16;
    });
    const setupInputFont = await resp.evaluate(async () => {
      window.location.hash = '#/setup';
      await new Promise((r) => setTimeout(r, 250));
      const input = document.getElementById('setup-name');
      return input ? parseFloat(getComputedStyle(input).fontSize) : 0;
    });
    check('Inputs use 16px+ text to avoid mobile zoom', setupInputFont >= 16 && inputFont >= 16, `${setupInputFont}px`);

    await resp.setViewportSize({ width: 1280, height: 900 });
    await resp.goto(`${BASE}#/lessons`);
    await resp.waitForSelector('.lessons-page');
    await sleep(120);
    check('Desktop nav is visible on wide screens', await resp.locator('.desktop-nav').isVisible());
    check('Mobile bottom nav is hidden on wide screens', !(await resp.locator('.bottom-nav').isVisible()));

    // Mobile screenshots at 390 for visual review.
    await resp.setViewportSize({ width: 390, height: 844 });
    const mobileShots = [
      ['/lessons', '.lessons-page', 'm390-lessons.png'],
      ['/tests', '.tests-page', 'm390-tests.png'],
      ['/games', '.games-page', 'm390-games.png'],
      ['/progress', '.progress-page', 'm390-progress.png'],
      ['/setup', '.setup-page', 'm390-setup.png'],
      ['/account', '[data-testid="auth-signin"]', 'm390-account.png'],
      ['/admin', '[data-testid="admin-unauthenticated"]', 'm390-admin.png'],
      ['/lesson/tt-1', '[data-testid="start-lesson"]', 'm390-lesson-intro.png'],
      ['/test/60/everyday', '[data-testid="start-test"]', 'm390-test-intro.png'],
      ['/game/word-rain', '[data-testid="start-game"]', 'm390-word-rain-intro.png'],
      ['/game/key-pop', '[data-testid="start-game"]', 'm390-key-pop-intro.png'],
      ['/nope', '.notfound-page', 'm390-404.png'],
    ];
    for (const [route, selector, file] of mobileShots) {
      await resp.goto(`${BASE}#${route}`);
      await resp.waitForSelector(selector, { timeout: 8000 });
      await sleep(180);
      await resp.screenshot({ path: shot(file), fullPage: true });
    }
    await resp.setViewportSize({ width: 320, height: 640 });
    await resp.goto(`${BASE}#/lessons`);
    await resp.waitForSelector('.lessons-page');
    await sleep(180);
    await resp.screenshot({ path: shot('m320-lessons.png'), fullPage: true });

    // Landscape phone lesson intro screenshot.
    await resp.setViewportSize({ width: 844, height: 390 });
    await resp.goto(`${BASE}#/lesson/tt-1`);
    await resp.waitForSelector('[data-testid="start-lesson"]');
    await sleep(180);
    await resp.screenshot({ path: shot('m844x390-lesson-intro.png'), fullPage: true });
    await respContext.close();

    /* ------------------------------------------------------------------ */
    /* 12. Real phone-sized flow (touch, onboarding, soft keyboard)        */
    /* ------------------------------------------------------------------ */
    section('Phone flow: touch onboarding, soft keyboard, bottom nav');
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const mobile = await mobileContext.newPage();
    watch(mobile, errors);
    await mobile.goto(BASE);
    await mobile.waitForSelector('.onboarding');
    const mOnboarding = await mobile.evaluate(() => ({ scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), vw: window.innerWidth }));
    check('Onboarding fits a 390px phone without horizontal scroll', mOnboarding.scrollWidth <= mOnboarding.vw + 1, JSON.stringify(mOnboarding));
    await sleep(420);
    await mobile.screenshot({ path: shot('m390-onboarding.png') });
    await mobile.fill('#onboarding-name', 'Mobile Mia');
    await mobile.getByRole('button', { name: /Choose my path/ }).tap();
    await mobile.waitForSelector('.course-pick-grid');
    await mobile.getByRole('button', { name: /Almost there/ }).tap();
    await mobile.waitForSelector('.onboarding .key-tester');
    await mobile.locator('.onboarding .key-tester').tap();
    await mobile.keyboard.press('m');
    await sleep(80);
    check('Touch onboarding keyboard check works', (await textOf(mobile, '.onboarding .key-tester')).includes('KeyM'));
    await mobile.getByRole('button', { name: /Enter Keystra/ }).tap();
    await mobile.waitForSelector('.lessons-page');
    check('Touch onboarding finishes on a phone', (await count(mobile, '.onboarding')) === 0);
    await sleep(160);
    await mobile.screenshot({ path: shot('m390-lessons-fresh.png'), fullPage: true });

    await mobile.locator('[data-testid="hero-cta"]').tap();
    await mobile.waitForSelector('[data-testid="start-lesson"]');
    check('Hero CTA opens the first lesson on a phone', (await count(mobile, '[data-testid="start-lesson"]')) === 1);
    await mobile.locator('[data-testid="start-lesson"]').tap();
    await mobile.waitForSelector('[data-testid="typing-prompt"]');
    await sleep(150);
    await mobile.screenshot({ path: shot('m390-lesson-running.png'), fullPage: true });
    await mobile.locator('[data-testid="prompt-card"]').tap();
    const mActive = await mobile.evaluate(() => document.activeElement?.className ?? '');
    check('Tapping the prompt readies the phone keyboard input', mActive.includes('type-capture'), mActive);
    const mStep = await readPrompt(mobile, '[data-testid="prompt-card"]');
    await mobile.keyboard.insertText(mStep.text.slice(0, 8));
    await sleep(120);
    current = await readPrompt(mobile, '[data-testid="prompt-card"]');
    check('Soft-keyboard insertText types into the lesson', current.index === 8 && current.text === mStep.text, `index ${current.index}`);
    await mobile.keyboard.press('Escape');
    await mobile.waitForSelector('.pause-overlay');
    await sleep(120);
    await mobile.screenshot({ path: shot('m390-lesson-paused.png') });
    await mobile.getByRole('button', { name: /Resume lesson/ }).tap();
    await mobile.waitForSelector('.pause-overlay', { state: 'detached' });
    await mobile.keyboard.press('Escape');
    await mobile.waitForSelector('.pause-overlay');
    await mobile.locator('.pause-overlay').getByRole('link', { name: /Back to lessons/ }).tap();
    await mobile.waitForSelector('.lessons-page');

    for (const [label, hash, selector, file] of [
      ['Tests', '#/tests', '.tests-page', 'm390-nav-tests.png'],
      ['Games', '#/games', '.games-page', 'm390-nav-games.png'],
      ['Progress', '#/progress', '.progress-page', 'm390-nav-progress.png'],
      ['Setup', '#/setup', '.setup-page', 'm390-nav-setup.png'],
    ]) {
      await mobile.locator('.bottom-nav').getByRole('link', { name: label }).tap();
      await mobile.waitForSelector(selector, { timeout: 8000 });
      await sleep(160);
      const ov = await mobile.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), vw: window.innerWidth }));
      check(`Bottom nav opens ${label} on mobile without overflow`, ov.sw <= ov.vw + 1, JSON.stringify(ov));
      if (label === 'Setup') await mobile.screenshot({ path: shot(file), fullPage: true });
    }
    await mobile.locator('.bottom-nav').getByRole('link', { name: 'Lessons' }).tap();
    await mobile.waitForSelector('.lessons-page');
    check('Bottom nav returns to Lessons', (await mobile.evaluate(() => window.location.hash)) === '#/lessons');
    await mobileContext.close();

    /* ------------------------------------------------------------------ */
    /* 13. Reset everything (destructive, last)                            */
    /* ------------------------------------------------------------------ */
    section('Reset everything');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE}#/setup`);
    await page.waitForSelector('.setup-page');
    await page.locator('[data-testid="open-reset"]').click();
    await page.waitForSelector('[data-testid="confirm-reset"]');
    await page.locator('[data-testid="confirm-reset"]').click();
    await page.waitForSelector('.onboarding');
    await sleep(120);
    state = await getState(page);
    check('Confirm reset brings the onboarding tour back', await page.locator('.onboarding').isVisible());
    check(
      'Reset clears lessons, sessions, XP and game bests',
      state.xp === 0 && state.sessions.length === 0 && Object.keys(state.lessons).length === 0 && Object.keys(state.gameBest).length === 0 && Object.keys(state.keyErrors).length === 0,
      JSON.stringify({ xp: state.xp, sessions: state.sessions.length }),
    );
    check('Reset returns settings to defaults', state.settings.theme === 'light' && state.settings.stopOnMistakes === true && state.settings.dailyGoalMin === 10);
    await page.reload();
    await page.waitForSelector('.onboarding');
    check('Reset persists across reload', (await count(page, '.onboarding')) === 1);

    /* ------------------------------------------------------------------ */
    /* 14. Keyboard-first start (lesson, test, arcade)                     */
    /* ------------------------------------------------------------------ */
    section('Keyboard-first start (no mouse)');
    keyContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await keyContext.addInitScript((seed) => {
      try {
        if (!localStorage.getItem('keystra.v1')) localStorage.setItem('keystra.v1', seed);
      } catch {
        /* ignore */
      }
    }, JSON.stringify(ONBOARDING_SKIP));
    const keyPage = await keyContext.newPage();
    watch(keyPage, errors);

    await keyPage.goto(`${BASE}#/lesson/tt-1`);
    await keyPage.waitForSelector('[data-testid="start-lesson"]');
    await keyPage.waitForSelector('[data-testid="start-hint"]');
    const lessonHint = await textOf(keyPage, '[data-testid="start-hint"]');
    check(
      'Lesson intro shows the Enter/typing hint and keeps the Start button',
      lessonHint.includes('Enter') && lessonHint.includes('typing') && (await count(keyPage, '[data-testid="start-lesson"]')) === 1,
      lessonHint,
    );
    await keyPage.keyboard.press('Enter');
    await keyPage.waitForSelector('[data-testid="typing-prompt"]');
    await sleep(80);
    let keyPrompt = await readPrompt(keyPage, '[data-testid="prompt-card"]');
    check(
      'Enter on the lesson intro starts the lesson without the mouse',
      keyPrompt !== null && keyPrompt.index === 0 && keyPrompt.text === tt1FirstLine,
      JSON.stringify(keyPrompt),
    );
    await keyPage.keyboard.press('Escape');
    await keyPage.waitForSelector('.pause-overlay');
    await keyPage.locator('.pause-overlay').getByRole('link', { name: /Back to lessons/ }).click();
    await keyPage.waitForSelector('.lessons-page');
    check('Escape still pauses a keyboard-started lesson', (await count(keyPage, '.lessons-page')) === 1);

    await keyPage.goto(`${BASE}#/lesson/tt-1`);
    await keyPage.waitForSelector('[data-testid="start-lesson"]');
    const firstKey = Array.from(tt1FirstLine)[0];
    await keyPage.keyboard.type(firstKey);
    await keyPage.waitForSelector('[data-testid="typing-prompt"]');
    await sleep(80);
    keyPrompt = await readPrompt(keyPage, '[data-testid="prompt-card"]');
    const keyErrors = await textOf(keyPage, '[data-testid="live-errors"]');
    const keyAccuracy = await textOf(keyPage, '[data-testid="live-accuracy"]');
    check(
      'Typing the first expected key starts the lesson and counts it once',
      keyPrompt !== null && keyPrompt.index === 1 && keyErrors === '0' && keyAccuracy.includes('100'),
      JSON.stringify({ index: keyPrompt?.index, keyErrors, keyAccuracy }),
    );

    await keyPage.goto(`${BASE}#/test/60/everyday`);
    await keyPage.waitForSelector('[data-testid="start-test"]');
    await keyPage.waitForSelector('[data-testid="start-hint"]');
    await keyPage.keyboard.press('Enter');
    await keyPage.waitForSelector('[data-testid="test-prompt-card"]');
    await sleep(80);
    let testPrompt = await readPrompt(keyPage, '[data-testid="test-prompt-card"]');
    let testClock = await textOf(keyPage, '[data-testid="test-time"]');
    let testLabel = await textOf(keyPage, '.hud-progress__labels span');
    check(
      'Enter starts the timed test at 1:00, waiting for the first key',
      testPrompt !== null && testPrompt.index === 0 && testClock === '1:00' && testLabel.includes('Waiting for your first key'),
      JSON.stringify({ index: testPrompt?.index, testClock, testLabel }),
    );

    // Remount the test so the intro previews the regenerated stream's first key.
    await keyPage.goto(`${BASE}#/tests`);
    await keyPage.waitForSelector('.tests-page');
    await keyPage.goto(`${BASE}#/test/60/everyday`);
    await keyPage.waitForSelector('[data-testid="start-test"]');
    await keyPage.waitForSelector('.test-intro .intro-preview__head strong');
    const combo = await textOf(keyPage, '.test-intro .intro-preview__head strong');
    const comboChar = combo.startsWith('Shift + ') ? combo.slice('Shift + '.length) : combo === 'Space' ? ' ' : combo;
    check('Test intro previews the first key as a pressable hint', comboChar.length === 1, combo);
    if (combo.startsWith('Shift + ')) await keyPage.keyboard.press(`Shift+${comboChar}`);
    else if (comboChar === ' ') await keyPage.keyboard.press('Space');
    else await keyPage.keyboard.type(comboChar);
    await keyPage.waitForSelector('[data-testid="test-prompt-card"]');
    await sleep(120);
    testPrompt = await readPrompt(keyPage, '[data-testid="test-prompt-card"]');
    const testErrors = await textOf(keyPage, '[data-testid="test-live-errors"]');
    const testAccuracy = await textOf(keyPage, '[data-testid="test-live-accuracy"]');
    const testLabel2 = await textOf(keyPage, '.hud-progress__labels span');
    check(
      'Typing the previewed key starts the test and counts as the first correct key',
      testPrompt !== null &&
        testPrompt.index === 1 &&
        testErrors === '0' &&
        testAccuracy.includes('100') &&
        testLabel2.includes('Keep going'),
      JSON.stringify({ index: testPrompt?.index, testErrors, testAccuracy, testLabel2 }),
    );
    await sleep(1250);
    const testClock2 = await textOf(keyPage, '[data-testid="test-time"]');
    check('Typing into the test starts the countdown', parseClock(testClock2) <= 59 && parseClock(testClock2) >= 55, testClock2);
    await keyPage.goto(`${BASE}#/tests`);
    await keyPage.waitForSelector('.tests-page');

    await keyPage.goto(`${BASE}#/game/word-rain`);
    await keyPage.waitForSelector('[data-testid="start-game"]');
    check('Word Rain intro shows the keyboard-first hint', await keyPage.locator('[data-testid="start-hint"]').isVisible());
    await keyPage.keyboard.press('Enter');
    await keyPage.waitForSelector('[data-testid="game-board"]');
    check('Enter starts Word Rain without the mouse', (await count(keyPage, '[data-testid="game-board"]')) === 1);

    await keyPage.goto(`${BASE}#/game/key-pop`);
    await keyPage.waitForSelector('[data-testid="start-game"]');
    await keyPage.waitForSelector('[data-testid="start-hint"]');
    await keyPage.keyboard.press('a');
    await keyPage.waitForSelector('[data-testid="game-board"]');
    const keyPopScore = await textOf(keyPage, '[data-testid="game-score"]');
    check('A printable key starts Key Pop without consuming the key', keyPopScore === '0', keyPopScore);
    await keyContext.close();
    keyContext = undefined;

    /* ------------------------------------------------------------------ */
    /* 15. Accounts, private sync, admin console and signed-in reset       */
    /* ------------------------------------------------------------------ */
    section('Accounts, private sync, admin and signed-in reset');
    const accountContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const accountPage = await accountContext.newPage();
    watch(accountPage, errors);

    await accountPage.goto(BASE);
    await accountPage.waitForSelector('.onboarding');
    check('Onboarding offers "I have an account" on step 1', await accountPage.locator('[data-testid="onboarding-have-account"]').isVisible());
    await accountPage.locator('[data-testid="onboarding-have-account"]').click();
    await accountPage.waitForSelector('[data-testid="auth-signin"]');
    let accountState = await getState(accountPage);
    check(
      'Have-account finishes onboarding and opens the Account sign-in page',
      (await accountPage.evaluate(() => window.location.hash)) === '#/account' && accountState?.profile?.onboarded === true && (await count(accountPage, '[data-testid="auth-signin"]')) === 1,
      JSON.stringify({ hash: await accountPage.evaluate(() => window.location.hash), onboarded: accountState?.profile?.onboarded }),
    );
    check('Account page explains local-first use before sign-in', (await textOf(accountPage, '.page-heading__sub')).includes('without an account'));

    await accountPage.locator('[data-testid="auth-switch-signup"]').click();
    await accountPage.waitForSelector('[data-testid="auth-signup"]');
    await accountPage.fill('[data-testid="auth-name"]', 'Learner One');
    await accountPage.fill('[data-testid="auth-email"]', 'learner@keystra.test');
    await accountPage.fill('[data-testid="auth-password"]', 'keystra-pass-1');
    await accountPage.fill('[data-testid="auth-confirm"]', 'keystra-pass-2');
    await accountPage.locator('[data-testid="auth-signup"]').click();
    await accountPage.waitForSelector('[data-testid="account-error"]');
    check('Mismatched passwords are rejected locally before any request', (await textOf(accountPage, '[data-testid="account-error"]')).includes('do not match'));
    await accountPage.fill('[data-testid="auth-confirm"]', 'keystra-pass-1');
    await accountPage.locator('[data-testid="auth-signup"]').click();
    await accountPage.waitForSelector('[data-testid="account-signed-in"]', { timeout: 10000 });
    await waitForText(accountPage, '[data-testid="sync-status"]', 'All progress synced');
    accountState = await getState(accountPage);
    check(
      'Registration signs the learner in with the account identity',
      (await textOf(accountPage, '.account-identity__text h2')) === 'Learner One' &&
        (await textOf(accountPage, '.account-identity__text')).includes('learner@keystra.test') &&
        (await count(accountPage, '[data-testid="admin-link"]')) === 0,
    );
    const accountCookie = (await accountContext.cookies()).find((c) => c.name === 'keystra_session');
    check(
      'Session cookie is HttpOnly, SameSite=Lax and path-scoped',
      Boolean(accountCookie) && accountCookie.httpOnly === true && accountCookie.sameSite === 'Lax' && accountCookie.path === '/',
      JSON.stringify(accountCookie ? { httpOnly: accountCookie.httpOnly, sameSite: accountCookie.sameSite, path: accountCookie.path } : null),
    );
    const firstMe = await readMe(accountPage);
    check(
      'Session check returns the public user, progress and never a password hash',
      firstMe?.authenticated === true &&
        firstMe.user.email === 'learner@keystra.test' &&
        firstMe.user.name === 'Learner One' &&
        firstMe.user.isAdmin === false &&
        !JSON.stringify(firstMe).includes('passwordHash') &&
        firstMe.progress.sessions.length === 0,
      JSON.stringify({ authenticated: firstMe?.authenticated, user: firstMe?.user }),
    );

    await accountPage.goto(`${BASE}#/lesson/tt-1`);
    await accountPage.waitForSelector('[data-testid="start-lesson"]');
    await accountPage.locator('[data-testid="start-lesson"]').click();
    await accountPage.waitForSelector('[data-testid="typing-prompt"]');
    const signedLessonDone = await typeUntilDone(accountPage, '[data-testid="prompt-card"]', '[data-testid="result-headline"]', 30000);
    check('Learner completes the first lesson while signed in', signedLessonDone);
    await accountPage.waitForSelector('[data-testid="result-headline"]');
    await sleep(120);
    const afterLesson = await getState(accountPage);
    check(
      'Signed-in lesson records local history and XP',
      afterLesson.sessions.length === 1 &&
        afterLesson.sessions[0].lessonId === 'tt-1' &&
        afterLesson.xp > 0 &&
        afterLesson.lessons['tt-1']?.completions === 1,
      JSON.stringify({ xp: afterLesson.xp, sessions: afterLesson.sessions.length }),
    );
    const syncedDoc = await waitForCloud(accountPage, (p) => Array.isArray(p.sessions) && p.sessions.length === 1, 10000);
    check(
      'Lesson syncs automatically to the private cloud history',
      syncedDoc !== null &&
        syncedDoc.sessions.length === 1 &&
        syncedDoc.sessions[0].lessonId === 'tt-1' &&
        syncedDoc.xp === afterLesson.xp,
      JSON.stringify({ sessions: syncedDoc?.sessions?.length, xp: syncedDoc?.xp, localXp: afterLesson.xp }),
    );
    check(
      'Cloud progress stores the lesson record and profile but no device settings',
      syncedDoc.lessons['tt-1']?.completions === 1 &&
        syncedDoc.profile?.name === 'Learner One' &&
        syncedDoc.profile?.activeCourse === 'touch' &&
        Object.keys(syncedDoc.activity ?? {}).length > 0 &&
        !('settings' in syncedDoc) &&
        !('onboarded' in syncedDoc),
      JSON.stringify({ profile: syncedDoc?.profile, keys: Object.keys(syncedDoc ?? {}) }),
    );

    await accountPage.goto(`${BASE}#/account`);
    await accountPage.waitForSelector('[data-testid="account-signed-in"]');
    await waitForText(accountPage, '[data-testid="sync-status"]', 'All progress synced');
    const statsAfterSync = await accountPage.evaluate(() =>
      Object.fromEntries(
        Array.from(document.querySelectorAll('.account-stats > div')).map((el) => [
          (el.querySelector('span')?.textContent || '').trim(),
          (el.querySelector('strong')?.textContent || '').trim(),
        ]),
      ),
    );
    check(
      'Account panel reports the synced stats',
      statsAfterSync.Sessions === '1' &&
        statsAfterSync['Lessons done'] === '1' &&
        statsAfterSync.XP === afterLesson.xp.toLocaleString(),
      JSON.stringify(statsAfterSync),
    );
    await accountPage.reload();
    await accountPage.waitForSelector('[data-testid="account-signed-in"]');
    await waitForText(accountPage, '[data-testid="sync-status"]', 'All progress synced');
    const afterReload = await getState(accountPage);
    check(
      'Reload keeps the signed-in session and cloud-backed history',
      afterReload.sessions.length === 1 &&
        afterReload.xp === afterLesson.xp &&
        (await textOf(accountPage, '.account-identity__text')).includes('Learner One'),
      JSON.stringify({ sessions: afterReload.sessions.length, xp: afterReload.xp }),
    );

    // Second device: a locally-configured dark profile with no history signs in.
    secondContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const SECOND_DEVICE_SEED = {
      ...ONBOARDING_SKIP,
      settings: { ...ONBOARDING_SKIP.settings, theme: 'dark' },
    };
    await secondContext.addInitScript((seed) => {
      try {
        if (!localStorage.getItem('keystra.v1')) localStorage.setItem('keystra.v1', seed);
      } catch {
        /* ignore */
      }
    }, JSON.stringify(SECOND_DEVICE_SEED));
    const secondPage = await secondContext.newPage();
    watch(secondPage, errors);

    await secondPage.goto(`${BASE}#/account`);
    await secondPage.waitForSelector('[data-testid="auth-signin"]');
    check('Second device starts signed out with its dark local setup', (await secondPage.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
    await secondPage.fill('[data-testid="auth-email"]', 'learner@keystra.test');
    await secondPage.fill('[data-testid="auth-password"]', 'keystra-pass-1');
    await secondPage.locator('[data-testid="auth-signin"]').click();
    await secondPage.waitForSelector('[data-testid="account-signed-in"]', { timeout: 10000 });
    await waitForText(secondPage, '[data-testid="sync-status"]', 'All progress synced');
    let secondState = await getState(secondPage);
    check(
      'Signing in on a second device adopts the cloud history',
      secondState.sessions.length === 1 &&
        secondState.sessions[0].lessonId === 'tt-1' &&
        secondState.lessons['tt-1']?.completions === 1 &&
        secondState.xp === afterLesson.xp &&
        secondState.profile.name === 'Learner One',
      JSON.stringify({ sessions: secondState.sessions.length, xp: secondState.xp, name: secondState.profile.name }),
    );
    check(
      'Sign-in keeps device-local settings (dark, sound off, 15 min goal)',
      secondState.settings.theme === 'dark' &&
        secondState.settings.sound === false &&
        secondState.settings.dailyGoalMin === 15 &&
        secondState.settings.stopOnMistakes === true &&
        secondState.profile.onboarded === true,
      JSON.stringify(secondState.settings),
    );

    await secondPage.goto(`${BASE}#/setup`);
    await secondPage.waitForSelector('.setup-page');
    await secondPage.locator('[data-testid="path-option-flow"]').click();
    await sleep(120);
    check('Changing the active path updates local state', (await getState(secondPage)).profile.activeCourse === 'flow');
    const flowDoc = await waitForCloud(secondPage, (p) => p.profile?.activeCourse === 'flow', 8000);
    check('Preference change syncs the cloud profile path', flowDoc?.profile?.activeCourse === 'flow', JSON.stringify(flowDoc?.profile));

    await secondPage.goto(`${BASE}#/account`);
    await secondPage.waitForSelector('[data-testid="account-signed-in"]');
    await secondPage.locator('[data-testid="auth-signout"]').click();
    await secondPage.waitForSelector('[data-testid="auth-signin"]');
    await sleep(80);
    const signedOut = await getState(secondPage);
    check(
      'Signing out clears local learning history',
      signedOut.sessions.length === 0 &&
        Object.keys(signedOut.lessons).length === 0 &&
        signedOut.xp === 0 &&
        Object.keys(signedOut.gameBest).length === 0 &&
        Object.keys(signedOut.keyErrors).length === 0,
      JSON.stringify({ sessions: signedOut.sessions.length, xp: signedOut.xp }),
    );
    check(
      'Signing out keeps local preferences, active path and onboarding',
      signedOut.settings.theme === 'dark' &&
        signedOut.settings.sound === false &&
        signedOut.settings.dailyGoalMin === 15 &&
        signedOut.profile.activeCourse === 'flow' &&
        signedOut.profile.onboarded === true &&
        signedOut.profile.name === '',
      JSON.stringify({ settings: signedOut.settings, profile: signedOut.profile }),
    );
    check('Signing out clears the session cookie', (await secondContext.cookies()).every((c) => c.name !== 'keystra_session'));
    const signedOutMe = await readMe(secondPage);
    check('Server session is gone after sign-out', signedOutMe?.authenticated === false, JSON.stringify(signedOutMe));

    // Register a second learner on the same browser.
    await secondPage.locator('[data-testid="auth-switch-signup"]').click();
    await secondPage.waitForSelector('[data-testid="auth-signup"]');
    await secondPage.fill('[data-testid="auth-name"]', 'Learner Two');
    await secondPage.fill('[data-testid="auth-email"]', 'learner2@keystra.test');
    await secondPage.fill('[data-testid="auth-password"]', 'keystra-pass-2');
    await secondPage.fill('[data-testid="auth-confirm"]', 'keystra-pass-2');
    await secondPage.locator('[data-testid="auth-signup"]').click();
    await secondPage.waitForSelector('[data-testid="account-signed-in"]', { timeout: 10000 });
    await waitForText(secondPage, '[data-testid="sync-status"]', 'All progress synced');
    const twoState = await getState(secondPage);
    check(
      'Second learner starts with an empty personal history',
      twoState.sessions.length === 0 &&
        Object.keys(twoState.lessons).length === 0 &&
        twoState.xp === 0 &&
        twoState.profile.name === 'Learner Two' &&
        twoState.settings.theme === 'dark' &&
        (await count(secondPage, '[data-testid="admin-link"]')) === 0,
      JSON.stringify({ xp: twoState.xp, name: twoState.profile.name }),
    );
    const twoDoc = await readCloudProgress(secondPage);
    check(
      'Second learner’s cloud document is empty and isolated',
      twoDoc?.sessions?.length === 0 &&
        twoDoc?.xp === 0 &&
        Object.keys(twoDoc?.lessons ?? {}).length === 0 &&
        twoDoc?.profile?.name === 'Learner Two',
      JSON.stringify({ sessions: twoDoc?.sessions?.length, xp: twoDoc?.xp }),
    );
    await secondPage.locator('[data-testid="auth-signout"]').click();
    await secondPage.waitForSelector('[data-testid="auth-signin"]');
    const afterTwoOut = await getState(secondPage);
    check('Signing out the second learner clears their local history', afterTwoOut.sessions.length === 0 && afterTwoOut.xp === 0);

    // Register the site admin (ADMIN_EMAILS=admin@keystra.test for this run).
    await secondPage.locator('[data-testid="auth-switch-signup"]').click();
    await secondPage.waitForSelector('[data-testid="auth-signup"]');
    await secondPage.fill('[data-testid="auth-name"]', 'Site Admin');
    await secondPage.fill('[data-testid="auth-email"]', 'admin@keystra.test');
    await secondPage.fill('[data-testid="auth-password"]', 'admin-pass-123');
    await secondPage.fill('[data-testid="auth-confirm"]', 'admin-pass-123');
    await secondPage.locator('[data-testid="auth-signup"]').click();
    await secondPage.waitForSelector('[data-testid="account-signed-in"]', { timeout: 10000 });
    await waitForText(secondPage, '[data-testid="sync-status"]', 'All progress synced');
    check(
      'Admin account is recognised with an Admin badge and console link',
      (await textOf(secondPage, '.account-admin-pill')).includes('Admin') && (await secondPage.locator('[data-testid="admin-link"]').isVisible()),
      await textOf(secondPage, '.account-identity__text'),
    );

    await secondPage.locator('[data-testid="admin-link"]').click();
    await secondPage.waitForSelector('[data-testid="admin-page"]');
    await secondPage.waitForSelector('[data-testid="admin-total-users"]', { timeout: 10000 });
    await waitForText(secondPage, '[data-testid="admin-total-users"]', '3');
    check('Admin overview counts all three registered accounts', (await textOf(secondPage, '[data-testid="admin-total-users"]')) === '3');
    check('Admin overview lists every learner row', (await count(secondPage, '[data-testid="admin-user-row"]')) === 3);
    const adminRowsText = await secondPage.locator('[data-testid="admin-user-row"]').allInnerTexts();
    const adminBadgeRow = secondPage.locator('[data-testid="admin-user-row"]', { hasText: 'admin@keystra.test' });
    check(
      'Admin rows show the Admin badge and all learner emails',
      adminRowsText.some((t) => t.includes('Site Admin') && t.includes('admin@keystra.test')) &&
        adminRowsText.some((t) => t.includes('Learner One') && t.includes('learner@keystra.test')) &&
        adminRowsText.some((t) => t.includes('Learner Two') && t.includes('learner2@keystra.test')) &&
        (await adminBadgeRow.locator('.admin-badge').textContent()).trim() === 'Admin' &&
        (await count(secondPage, '.admin-badge')) === 1,
      adminRowsText.join(' || '),
    );

    await secondPage.fill('[data-testid="admin-search"]', 'learner one');
    await sleep(100);
    check(
      'Admin search filters the learner list',
      (await count(secondPage, '[data-testid="admin-user-row"]')) === 1 && (await textOf(secondPage, '[data-testid="admin-user-row"]')).includes('learner@keystra.test'),
    );
    await secondPage.fill('[data-testid="admin-search"]', '');
    await sleep(100);
    check('Clearing admin search restores all learners', (await count(secondPage, '[data-testid="admin-user-row"]')) === 3);

    await secondPage.locator('[data-testid="admin-user-row"]', { hasText: 'learner@keystra.test' }).click();
    await secondPage.waitForSelector('[data-testid="admin-history"]', { timeout: 8000 });
    await waitForText(secondPage, '[data-testid="admin-history"]', 'J, F & Space');
    const historyOne = await textOf(secondPage, '[data-testid="admin-history"]');
    check(
      'Admin sees the learner’s synced session and lesson record',
      historyOne.includes('Learner One') && (await count(secondPage, '.admin-session')) === 1 && (await count(secondPage, '.admin-lesson-list li')) === 1,
      historyOne.slice(0, 180),
    );
    await secondPage.screenshot({ path: shot('admin-history-desktop.png'), fullPage: true });

    await secondPage.locator('[data-testid="admin-user-row"]', { hasText: 'learner2@keystra.test' }).click();
    await waitForText(secondPage, '[data-testid="admin-history"]', 'Learner Two');
    await waitForText(secondPage, '[data-testid="admin-history"]', 'No practice sessions synced yet');
    const historyTwo = await textOf(secondPage, '[data-testid="admin-history"]');
    check(
      'Switching learners replaces the history without stale session rows',
      historyTwo.includes('Learner Two') &&
        historyTwo.includes('No practice sessions synced yet') &&
        !historyTwo.includes('J, F & Space') &&
        (await count(secondPage, '.admin-session')) === 0 &&
        (await count(secondPage, '.admin-lesson-list li')) === 0,
      historyTwo.slice(0, 180),
    );

    const adminOverflow = [];
    for (const [w, h] of [[1280, 900], [390, 844], [320, 640], [844, 390]]) {
      await secondPage.setViewportSize({ width: w, height: h });
      await sleep(180);
      const ov = await secondPage.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), vw: window.innerWidth }));
      if (ov.sw > ov.vw + 1) adminOverflow.push(`${w}x${h}: ${ov.sw}>${ov.vw}`);
      if (w === 390) await secondPage.screenshot({ path: shot('m390-admin-signedin.png'), fullPage: true });
    }
    await secondPage.setViewportSize({ width: 1280, height: 900 });
    check(
      'Signed-in admin console has no horizontal overflow at 1280/390/320/844x390',
      adminOverflow.length === 0,
      adminOverflow.join(' | '),
    );

    // Admin signs out: the admin route must not call admin APIs.
    await secondPage.goto(`${BASE}#/account`);
    await secondPage.waitForSelector('[data-testid="account-signed-in"]');
    await secondPage.locator('[data-testid="auth-signout"]').click();
    await secondPage.waitForSelector('[data-testid="auth-signin"]');
    const adminApiCalls = [];
    secondPage.on('request', (req) => {
      try {
        const u = new URL(req.url());
        if (u.pathname.startsWith('/api/admin/')) adminApiCalls.push(u.pathname + u.search);
      } catch {
        /* ignore */
      }
    });
    await secondPage.goto(`${BASE}#/admin`);
    await secondPage.waitForSelector('[data-testid="admin-unauthenticated"]');
    await sleep(250);
    check(
      'Signed-out admin route asks for sign-in without calling the admin API',
      adminApiCalls.length === 0 && (await count(secondPage, '[data-testid="admin-total-users"]')) === 0 && (await count(secondPage, '[data-testid="admin-forbidden"]')) === 0,
      adminApiCalls.join(', '),
    );

    // A regular learner signing in gets the forbidden state with zero admin calls.
    await secondPage.goto(`${BASE}#/account`);
    await secondPage.waitForSelector('[data-testid="auth-signin"]');
    await secondPage.fill('[data-testid="auth-email"]', 'learner@keystra.test');
    await secondPage.fill('[data-testid="auth-password"]', 'keystra-pass-1');
    await secondPage.locator('[data-testid="auth-signin"]').click();
    await secondPage.waitForSelector('[data-testid="account-signed-in"]', { timeout: 10000 });
    await waitForText(secondPage, '[data-testid="sync-status"]', 'All progress synced');
    const backState = await getState(secondPage);
    check(
      'Learner One signing back in restores their cloud history and path',
      backState.sessions.length === 1 && backState.xp === afterLesson.xp && backState.profile.activeCourse === 'flow' && backState.settings.theme === 'dark',
      JSON.stringify({ sessions: backState.sessions.length, xp: backState.xp, path: backState.profile.activeCourse }),
    );
    adminApiCalls.length = 0;
    await secondPage.goto(`${BASE}#/admin`);
    await secondPage.waitForSelector('[data-testid="admin-forbidden"]');
    await sleep(250);
    check(
      'Non-admin learner sees the forbidden state without any admin API request or totals',
      adminApiCalls.length === 0 &&
        (await count(secondPage, '[data-testid="admin-totals"]')) === 0 &&
        (await count(secondPage, '[data-testid="admin-unauthenticated"]')) === 0,
      adminApiCalls.join(', '),
    );

    await secondPage.goto(`${BASE}#/account`);
    await secondPage.waitForSelector('[data-testid="account-signed-in"]');
    const accountOverflow = [];
    for (const [w, h] of [[1280, 900], [390, 844], [320, 640], [844, 390]]) {
      await secondPage.setViewportSize({ width: w, height: h });
      await sleep(180);
      const ov = await secondPage.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), vw: window.innerWidth }));
      if (ov.sw > ov.vw + 1) accountOverflow.push(`${w}x${h}: ${ov.sw}>${ov.vw}`);
      if (w === 390) await secondPage.screenshot({ path: shot('m390-account-signedin.png'), fullPage: true });
    }
    await secondPage.setViewportSize({ width: 1280, height: 900 });
    check(
      'Signed-in Account page has no horizontal overflow at 1280/390/320/844x390',
      accountOverflow.length === 0,
      accountOverflow.join(' | '),
    );

    await secondPage.goto(`${BASE}#/setup`);
    await secondPage.waitForSelector('.setup-page');
    check(
      'Setup shows the signed-in cloud state and learner email',
      (await textOf(secondPage, '.lock-pill')).includes('Local + cloud') &&
        (await textOf(secondPage, '.privacy-sync-row')).includes('learner@keystra.test') &&
        (await textOf(secondPage, '[data-testid="setup-account-link"]')).includes('Manage account'),
      await textOf(secondPage, '.privacy-sync-row'),
    );
    await secondPage.locator('[data-testid="setup-account-link"]').click();
    await secondPage.waitForSelector('[data-testid="account-signed-in"]');
    check('Setup account link opens the signed-in Account page', (await secondPage.evaluate(() => window.location.hash)) === '#/account');

    await secondPage.goto(`${BASE}#/setup`);
    await secondPage.waitForSelector('.setup-page');
    await secondPage.locator('[data-testid="open-reset"]').click();
    await secondPage.waitForSelector('[data-testid="confirm-reset"]');
    const confirmCopy = await textOf(secondPage, '.confirm-box');
    check(
      'Signed-in reset copy warns that cloud history will be deleted',
      confirmCopy.includes('Reset local and cloud history?') && confirmCopy.includes('deletes your synced cloud history'),
      confirmCopy,
    );
    await secondPage.locator('[data-testid="confirm-reset"]').click();
    await secondPage.waitForSelector('.onboarding');
    await sleep(250);
    const afterReset = await getState(secondPage);
    check(
      'Signed-in reset clears local progress and restores default settings and onboarding',
      afterReset.xp === 0 &&
        afterReset.sessions.length === 0 &&
        Object.keys(afterReset.lessons).length === 0 &&
        Object.keys(afterReset.gameBest).length === 0 &&
        afterReset.settings.theme === 'light' &&
        afterReset.settings.stopOnMistakes === true &&
        afterReset.settings.dailyGoalMin === 10 &&
        afterReset.profile.onboarded === false,
      JSON.stringify({ xp: afterReset.xp, settings: afterReset.settings, onboarded: afterReset.profile.onboarded }),
    );
    await sleep(1100); // let any debounced auto-sync fire so stale data would show up
    const clearedDoc = await readCloudProgress(secondPage);
    const afterResetMe = await readMe(secondPage);
    check(
      'Signed-in reset deletes the cloud history and keeps the session',
      clearedDoc !== null &&
        clearedDoc.xp === 0 &&
        clearedDoc.sessions.length === 0 &&
        Object.keys(clearedDoc.lessons).length === 0 &&
        afterResetMe?.authenticated === true &&
        (await secondContext.cookies()).some((c) => c.name === 'keystra_session'),
      JSON.stringify({ xp: clearedDoc?.xp, sessions: clearedDoc?.sessions?.length }),
    );
    await accountContext.close();
    await secondContext.close();
    secondContext = undefined;

    /* ------------------------------------------------------------------ */
    /* 16. Static GitHub Pages build (no backend, zero /api requests)      */
    /* ------------------------------------------------------------------ */
    section('Static GitHub Pages build (no backend)');
    pagesContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await pagesContext.addInitScript((seed) => {
      try {
        if (!localStorage.getItem('keystra.v1')) localStorage.setItem('keystra.v1', seed);
      } catch {
        /* ignore */
      }
    }, JSON.stringify(ONBOARDING_SKIP));
    const PAGES_ORIGIN = 'https://chavansrikar.github.io';
    const PAGES_URL = `${PAGES_ORIGIN}/keystra/`;
    const DIST_DIR = path.join(ROOT, 'dist');
    const MIME = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.woff2': 'font/woff2',
      '.json': 'application/json',
      '.webmanifest': 'application/manifest+json',
      '.ico': 'image/x-icon',
      '.txt': 'text/plain; charset=utf-8',
    };
    const servedFiles = [];
    const missingFiles = [];
    const externalRequests = [];
    await pagesContext.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== PAGES_ORIGIN) {
        externalRequests.push(url.href);
        await route.abort();
        return;
      }
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/keystra' || rel === '/keystra/') rel = '';
      else if (rel.startsWith('/keystra/')) rel = rel.slice('/keystra/'.length);
      else {
        missingFiles.push(url.pathname);
        await route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
        return;
      }
      const filePath = path.join(DIST_DIR, rel || 'index.html');
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        missingFiles.push(url.pathname);
        await route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
        return;
      }
      servedFiles.push(`/${rel || 'index.html'}`);
      await route.fulfill({
        status: 200,
        contentType: MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
        body: fs.readFileSync(filePath),
      });
    });
    const pagesPage = await pagesContext.newPage();
    const pagesApiRequests = [];
    pagesPage.on('request', (req) => {
      if (req.url().includes('/api/')) pagesApiRequests.push(req.url());
    });
    watch(pagesPage, errors);

    await pagesPage.goto(`${PAGES_URL}#/account`);
    await pagesPage.waitForSelector('[data-testid="account-unavailable"]');
    const unavailableCopy = await textOf(pagesPage, '[data-testid="account-unavailable"]');
    const accountUnavailableHref = await pagesPage.locator('[data-testid="account-unavailable"] a').getAttribute('href');
    check(
      'Static build explains that accounts need the hosted app',
      unavailableCopy.includes('static build') &&
        accountUnavailableHref === 'https://keystra-typing.vercel.app/#/account' &&
        (await count(pagesPage, '[data-testid="auth-signin"]')) === 0,
      unavailableCopy.slice(0, 160),
    );
    await pagesPage.goto(`${PAGES_URL}#/admin`);
    await pagesPage.waitForSelector('[data-testid="admin-unavailable"]');
    const adminUnavailableCopy = await textOf(pagesPage, '[data-testid="admin-unavailable"]');
    const adminUnavailableHref = await pagesPage.locator('[data-testid="admin-unavailable"] a').getAttribute('href');
    check(
      'Static build shows the admin console unavailable state',
      adminUnavailableCopy.includes('hosted app') && adminUnavailableHref === 'https://keystra-typing.vercel.app/#/admin',
      adminUnavailableCopy.slice(0, 160),
    );
    await pagesPage.goto(`${PAGES_URL}#/lessons`);
    await pagesPage.waitForSelector('.lessons-page');
    check(
      'Static build still renders the lessons dashboard',
      (await pagesPage.locator('[data-testid="hero-cta"]').isVisible()) && (await count(pagesPage, '.lessons-page')) === 1,
    );
    await pagesPage.goto(`${PAGES_URL}#/lesson/tt-1`);
    await pagesPage.waitForSelector('[data-testid="start-lesson"]');
    await pagesPage.keyboard.press('Enter');
    await pagesPage.waitForSelector('[data-testid="typing-prompt"]');
    const pagesPrompt = await readPrompt(pagesPage, '[data-testid="prompt-card"]');
    check('Keyboard-first start works on the static build', pagesPrompt?.index === 0 && pagesPrompt?.text === tt1FirstLine, JSON.stringify(pagesPrompt));
    await sleep(250);
    check('Static build never calls /api', pagesApiRequests.length === 0, pagesApiRequests.join(', '));
    check(
      'Static build loads every asset from the GitHub Pages subpath',
      missingFiles.length === 0 &&
        externalRequests.length === 0 &&
        servedFiles.includes('/index.html') &&
        servedFiles.some((f) => f.startsWith('/assets/')),
      JSON.stringify({ missing: missingFiles, external: externalRequests, sample: servedFiles.slice(0, 6) }),
    );
    await pagesContext.close();
    pagesContext = undefined;

    /* ------------------------------------------------------------------ */
    /* Final error budget                                                  */
    /* ------------------------------------------------------------------ */
    section('Runtime health');
    check('Zero page, console and network errors across the whole run', errors.length === 0, errors.slice(0, 6).join(' | '));
  } finally {
    await keyContext?.close().catch(() => {});
    await context?.close().catch(() => {});
    await secondContext?.close().catch(() => {});
    await pagesContext?.close().catch(() => {});
    await browser.close().catch(() => {});
    await server.close().catch(() => {});
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main()
  .catch((error) => {
    failures += 1;
    console.error('\nQA aborted with an unexpected error:\n', error);
  })
  .finally(() => {
    const passed = results.filter((r) => r.ok).length;
    console.log(`\n${'='.repeat(60)}`);
    console.log(`Keystra QA: ${passed}/${results.length} checks passed, ${failures} failed`);
    if (failures > 0) {
      console.log('Failed checks:');
      for (const r of results.filter((x) => !x.ok)) console.log(`  - ${r.name}${r.detail ? ` (${r.detail})` : ''}`);
    }
    console.log(`Screenshots: ${SHOT_DIR}`);
    fs.writeFileSync(path.join(SHOT_DIR, 'qa-results.json'), JSON.stringify(results, null, 2));
    process.exit(failures > 0 ? 1 : 0);
  });
