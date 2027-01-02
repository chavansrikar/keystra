import { useEffect, useRef, useState } from 'react';
import type { Metrics, TestCategory, TestResultSummary } from '../types';
import {
  TEST_CATEGORIES,
  TEST_DURATIONS,
  createTestStream,
  durationLabel,
  getCharHint,
  isTestCategory,
  scrollToTop,
  testCategoryMeta,
} from '../lib/typing';
import type { TestStream } from '../lib/typing';
import { computeMetrics, liveMetrics } from '../lib/metrics';
import { useTypingInput } from '../lib/useTypingInput';
import { useIntroStartKey } from '../lib/useIntroStartKey';
import { soundError, soundKey, soundSuccess } from '../lib/sound';
import { personalBest } from '../lib/stats';
import { useApp } from '../state';
import { Icon } from '../components/Icon';
import { StartHint } from '../components/StartHint';
import { ThemeToggle } from '../components/Shell';
import { TypingPrompt } from '../components/TypingPrompt';
import { VirtualKeyboard } from '../components/VirtualKeyboard';

type Phase = 'intro' | 'running' | 'paused' | 'result';

interface TestCounters {
  startedAt: number | null;
  pausedMs: number;
  pauseStartedAt: number | null;
  finished: boolean;
  correctChars: number;
  correctKeys: number;
  totalKeys: number;
  problemMap: Map<string, number>;
}

interface TestOutcome {
  metrics: Metrics;
  summary: TestResultSummary;
}

function freshCounters(): TestCounters {
  return {
    startedAt: null,
    pausedMs: 0,
    pauseStartedAt: null,
    finished: false,
    correctChars: 0,
    correctKeys: 0,
    totalKeys: 0,
    problemMap: new Map(),
  };
}

function fillStream(stream: TestStream, minLength: number): string {
  let out = stream.next();
  let guard = 0;
  while (out.length < minLength && guard < 40) {
    out += ` ${stream.next()}`;
    guard += 1;
  }
  return out;
}

function seedNow(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

function formatCountdown(seconds: number): string {
  const total = Math.max(0, seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function TestPlayer({ durationSec, category }: { durationSec: number; category: TestCategory }) {
  const { state, updateSettings, completeTest } = useApp();
  const meta = testCategoryMeta(category);
  const bestBefore = personalBest(state, category);
  const attemptsBefore = state.sessions.filter((s) => s.kind === 'test' && s.testMode === category).length;

  const streamRef = useRef<TestStream | null>(null);
  if (!streamRef.current) streamRef.current = createTestStream(category, seedNow());
  const textRef = useRef<string>('');
  if (!textRef.current) textRef.current = fillStream(streamRef.current, 300);

  const [text, setText] = useState(textRef.current);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const countersRef = useRef<TestCounters>(freshCounters());
  const [phase, setPhaseState] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [live, setLive] = useState({ wpm: 0, accuracy: 100, elapsedSec: 0, errors: 0 });
  const [flash, setFlash] = useState<{ codes: Set<string>; id: number } | null>(null);
  const [outcome, setOutcome] = useState<TestOutcome | null>(null);
  const [notice, setNotice] = useState('');
  const flashSeq = useRef(0);
  const flashTimer = useRef<number | null>(null);
  const wasInputFocused = useRef(false);
  const resumeBtnRef = useRef<HTMLButtonElement>(null);

  function applyPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
  }

  function resetTest() {
    streamRef.current = createTestStream(category, seedNow());
    textRef.current = fillStream(streamRef.current, 300);
    setText(textRef.current);
    indexRef.current = 0;
    setIndex(0);
    countersRef.current = freshCounters();
    setElapsedMs(0);
    setLive({ wpm: 0, accuracy: 100, elapsedSec: 0, errors: 0 });
    setFlash(null);
    setOutcome(null);
    setNotice('');
    if (flashTimer.current !== null) {
      window.clearTimeout(flashTimer.current);
      flashTimer.current = null;
    }
  }

  function flashExpected(expected: string) {
    const hint = getCharHint(expected);
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    flashSeq.current += 1;
    const codes = new Set<string>([hint.code]);
    if (hint.shiftCode) codes.add(hint.shiftCode);
    setFlash({ codes, id: flashSeq.current });
    flashTimer.current = window.setTimeout(() => {
      setFlash(null);
      flashTimer.current = null;
    }, 110);
  }

  function ensureBuffer(nextIndex: number) {
    const current = textRef.current;
    if (current.length - nextIndex >= 180) return;
    let extra = '';
    const stream = streamRef.current;
    if (!stream) return;
    let guard = 0;
    while (current.length + extra.length - nextIndex < 360 && guard < 20) {
      extra += ` ${stream.next()}`;
      guard += 1;
    }
    if (extra) {
      textRef.current = current + extra;
      setText(textRef.current);
    }
  }

  function finishTest(finishNow: number) {
    const c = countersRef.current;
    if (c.finished || c.startedAt === null) return;
    c.finished = true;
    const metrics = computeMetrics({
      correctChars: c.correctChars,
      correctKeys: c.correctKeys,
      totalKeys: c.totalKeys,
      startedAt: c.startedAt + c.pausedMs,
      endedAt: finishNow,
      typedChars: indexRef.current,
      problemKeys: Array.from(c.problemMap.entries()).map(([key, count]) => ({ key, count })),
    });
    const summary = completeTest({ durationSec, category, metrics });
    setOutcome({ metrics, summary });
    applyPhase('result');
    soundSuccess(state.settings.sound);
    scrollToTop();
  }

  function handleChar(raw: string) {
    for (const ch of Array.from(raw)) {
      if (phaseRef.current !== 'running') return;
      const c = countersRef.current;
      if (c.finished) return;
      const nowMs = Date.now();
      if (c.startedAt !== null && nowMs - c.startedAt - c.pausedMs >= durationSec * 1000) {
        finishTest(nowMs);
        return;
      }
      const expected = textRef.current[indexRef.current];
      if (expected === undefined) return;
      if (c.startedAt === null) {
        c.startedAt = nowMs;
        setNotice('Timer started — keep going.');
      }
      c.totalKeys += 1;
      flashExpected(expected);
      if (ch === expected) {
        c.correctKeys += 1;
        c.correctChars += 1;
        soundKey(state.settings.sound);
      } else {
        const label = expected === ' ' ? 'Space' : expected;
        c.problemMap.set(label, (c.problemMap.get(label) ?? 0) + 1);
        soundError(state.settings.sound);
      }
      const nextIndex = indexRef.current + 1;
      indexRef.current = nextIndex;
      setIndex(nextIndex);
      ensureBuffer(nextIndex);
    }
  }

  function pauseTest() {
    if (phaseRef.current !== 'running') return;
    const c = countersRef.current;
    if (c.finished) return;
    c.pauseStartedAt = c.startedAt !== null ? Date.now() : null;
    wasInputFocused.current = document.activeElement === inputRef.current;
    applyPhase('paused');
  }

  function resumeTest() {
    if (phaseRef.current !== 'paused') return;
    const c = countersRef.current;
    if (c.pauseStartedAt !== null) {
      c.pausedMs += Date.now() - c.pauseStartedAt;
      c.pauseStartedAt = null;
    }
    applyPhase('running');
    if (wasInputFocused.current) window.requestAnimationFrame(() => focusInput());
  }

  // The intro previews the first character of the pre-generated stream, so
  // starting from the intro keeps that stream and can consume a matching first key.
  function startTest(initialChar?: string) {
    applyPhase('running');
    scrollToTop();
    if (initialChar) handleChar(initialChar);
  }

  function restartTest() {
    resetTest();
    applyPhase('running');
    scrollToTop();
  }

  function retryTest() {
    resetTest();
    applyPhase('intro');
    scrollToTop();
  }

  const { inputRef, focusInput, inputProps } = useTypingInput({
    enabled: phase === 'running',
    onChar: handleChar,
    onEscape: pauseTest,
  });

  // Countdown + live stats. Tests finish precisely when the clock reaches zero.
  useEffect(() => {
    if (phase !== 'running') return;
    const tick = () => {
      const c = countersRef.current;
      if (c.finished) return;
      if (c.startedAt === null) {
        setElapsedMs(0);
        return;
      }
      const nowMs = Date.now();
      const elapsed = nowMs - c.startedAt - c.pausedMs;
      if (elapsed >= durationSec * 1000) {
        setElapsedMs(durationSec * 1000);
        finishTest(nowMs);
        return;
      }
      setElapsedMs(elapsed);
      setLive(
        liveMetrics(
          { correctChars: c.correctChars, correctKeys: c.correctKeys, totalKeys: c.totalKeys, startedAt: c.startedAt },
          nowMs - c.pausedMs,
        ),
      );
    };
    tick();
    const id = window.setInterval(tick, 80);
    return () => window.clearInterval(id);
  }, [phase, durationSec]);

  useEffect(() => {
    if (phase !== 'running') return;
    const onVisibility = () => {
      if (document.hidden) pauseTest();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'paused') return;
    resumeBtnRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        resumeTest();
      }
    };
    // Defer binding until after this keydown finishes dispatching so the Escape
    // press that paused the test cannot resume it as the same event bubbles up.
    const timer = window.setTimeout(() => window.addEventListener('keydown', onKey), 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [phase]);

  useEffect(
    () => () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    },
    [],
  );

  const elapsedSec = Math.min(durationSec, elapsedMs / 1000);
  const remainingSec = Math.max(0, Math.ceil(durationSec - elapsedSec));
  const elapsedPct = Math.min(100, Math.round((elapsedSec / durationSec) * 100));
  const started = countersRef.current.startedAt !== null;
  const nextChar = text[Math.min(index, text.length - 1)] ?? ' ';
  const nextHint = getCharHint(nextChar);
  const firstChar = text.length > 0 ? text[0] : null;

  useIntroStartKey({
    active: phase === 'intro',
    firstChar,
    onStart: startTest,
  });

  return (
    <div className={`player test-player player--${phase}`}>
      <header className="player-top">
        <div className="player-top__left">
          {phase === 'running' || phase === 'paused' ? (
            <button type="button" className="icon-btn" onClick={pauseTest} aria-label="Pause test" title="Pause test">
              <Icon name="arrow-left" size={19} />
            </button>
          ) : (
            <a href="#/tests" className="icon-btn" aria-label="Back to tests" title="Back to tests">
              <Icon name="arrow-left" size={19} />
            </a>
          )}
          <div className="player-top__title">
            <span>Timed test · {durationLabel(durationSec)}</span>
            <strong>{meta.title}</strong>
          </div>
        </div>
        <div className="player-top__right">
          <button
            type="button"
            className={`icon-btn${state.settings.showKeyboard ? ' is-on' : ''}`}
            onClick={() => updateSettings({ showKeyboard: !state.settings.showKeyboard })}
            aria-label={state.settings.showKeyboard ? 'Hide keyboard guide' : 'Show keyboard guide'}
            aria-pressed={state.settings.showKeyboard}
            title={state.settings.showKeyboard ? 'Hide keyboard guide' : 'Show keyboard guide'}
          >
            <Icon name="keyboard" size={18} />
          </button>
          <ThemeToggle />
        </div>
      </header>

      {phase === 'intro' && (
        <div className="player-scroll">
          <div className="test-intro">
            <section className="card test-intro__main">
              <div className="lesson-intro__kicker">
                <span className="kind-pill kind-pill--test">
                  <Icon name="bolt" size={14} />
                  Speed test
                </span>
                <span className="lesson-intro__unit">Optional private sync · auto-saved on this device</span>
              </div>
              <h1>{meta.title}, {durationLabel(durationSec)}.</h1>
              <p className="lesson-intro__blurb">{meta.description}</p>

              <div className="test-sample" aria-hidden="true">
                <span>Sample</span>
                <p>{meta.sample}</p>
              </div>

              <div className="intro-switches">
                <div className="intro-switches__group">
                  <span className="field__label">Length</span>
                  <div className="seg-row">
                    {TEST_DURATIONS.map((d) => (
                      <a
                        key={d.sec}
                        href={`#/test/${d.sec}/${category}`}
                        className={`seg-chip${d.sec === durationSec ? ' is-active' : ''}`}
                      >
                        {d.label}
                      </a>
                    ))}
                  </div>
                </div>
                <div className="intro-switches__group">
                  <span className="field__label">Text style</span>
                  <div className="seg-row">
                    {TEST_CATEGORIES.map((c) => (
                      <a
                        key={c.id}
                        href={`#/test/${durationSec}/${c.id}`}
                        className={`seg-chip${c.id === category ? ' is-active' : ''}`}
                      >
                        {c.title}
                      </a>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lesson-intro__actions">
                <button type="button" className="btn btn--primary btn--lg" onClick={() => startTest()} data-testid="start-test">
                  <Icon name="play" size={18} />
                  Start test
                </button>
                <span className="lesson-intro__meta">The timer starts on your first key press.</span>
              </div>
              <StartHint />
              <p className="lesson-intro__stop-note">
                <Icon name="info" size={15} />
                Mistakes are counted in accuracy but never stop the timer. Keep moving until the clock runs out.
              </p>
            </section>

            <aside className="test-intro__side">
              <section className="card test-best">
                <span className="eyebrow">Your category best</span>
                <div className="test-best__number">
                  <strong>{bestBefore || '—'}</strong>
                  <span>WPM</span>
                </div>
                <p>
                  {attemptsBefore > 0
                    ? `${attemptsBefore} ${attemptsBefore === 1 ? 'attempt' : 'attempts'} so far. Beat your best and earn a +20 XP personal-best bonus.`
                    : 'Your first attempt sets the mark. Aim for 95%+ accuracy to earn the precision bonus.'}
                </p>
              </section>

              <section className="card test-how">
                <h2>How scoring works</h2>
                <ul>
                  <li><span>1</span>WPM = correct characters ÷ 5 ÷ minutes.</li>
                  <li><span>2</span>Accuracy = correct keys ÷ all keys pressed.</li>
                  <li><span>3</span>95%+ accuracy earns a +20 XP bonus.</li>
                  <li><span>4</span>Beat your category best for another +20 XP.</li>
                </ul>
              </section>

              {state.settings.showKeyboard && (
                <section className="card intro-preview">
                  <div className="intro-preview__head">
                    <span>Next key example</span>
                    <strong style={{ color: nextHint.color }}>{nextHint.comboLabel}</strong>
                  </div>
                  <VirtualKeyboard hint={nextHint} variant="mini" />
                </section>
              )}
            </aside>
          </div>
        </div>
      )}

      {(phase === 'running' || phase === 'paused') && (
        <div className="player-scroll play-scroll">
          <div className="play-stage test-stage">
            <div className="play-hud" aria-label="Live test stats">
              <div className="hud-stat">
                <span>WPM</span>
                <strong data-testid="test-live-wpm">{live.wpm}</strong>
              </div>
              <div className="hud-stat">
                <span>Accuracy</span>
                <strong data-testid="test-live-accuracy">{live.accuracy}<small>%</small></strong>
              </div>
              <div className="hud-stat hud-stat--time">
                <span>Time left</span>
                <strong data-testid="test-time" className={started && remainingSec <= 10 ? 'is-low' : ''}>{formatCountdown(remainingSec)}</strong>
              </div>
              <div className="hud-stat hud-stat--errors">
                <span>Errors</span>
                <strong data-testid="test-live-errors">{live.errors}</strong>
              </div>
              <div className="hud-progress">
                <div className="hud-progress__labels">
                  <span>{started ? 'Keep going — steady rhythm' : 'Waiting for your first key'}</span>
                  <span>{elapsedPct}%</span>
                </div>
                <div className="progress-bar" role="progressbar" aria-label="Test time elapsed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={elapsedPct}>
                  <span style={{ width: `${elapsedPct}%` }} />
                </div>
              </div>
            </div>

            <div className="prompt-card prompt-card--test" onClick={focusInput} data-testid="test-prompt-card">
              <div className="prompt-card__top">
                <span>{meta.title} · {durationLabel(durationSec)}</span>
                <span className="prompt-card__tap">
                  <Icon name="phone" size={14} />
                  Tap text for phone keyboard
                </span>
              </div>
              <TypingPrompt text={text} index={index} variant="test" />
              <div className="prompt-card__foot">
                <button
                  type="button"
                  className="soft-key-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    focusInput();
                  }}
                >
                  <Icon name="keyboard" size={16} />
                  Phone keyboard
                </button>
                <div className="play-notice" role="status" aria-live="polite">
                  {notice || (started ? 'Mistakes keep the clock running — let them go and stay smooth.' : 'Type the first character to start the countdown.')}
                </div>
              </div>
            </div>

            {state.settings.showKeyboard && (
              <div className="play-keyboard">
                <VirtualKeyboard flashCodes={flash?.codes} variant="player" />
                <p className="test-key-hint">Next key: <strong style={{ color: nextHint.color }}>{nextHint.comboLabel}</strong></p>
              </div>
            )}
          </div>
        </div>
      )}

      {phase === 'result' && outcome && (
        <div className="player-scroll result-scroll">
          <div className="result-card card">
            <div className="result-hero">
              <span className="result-badge">
                <Icon name={outcome.summary.isPersonalBest ? 'trophy' : 'bolt'} size={16} />
                {meta.title} · {durationLabel(durationSec)}
              </span>
              <h1 data-testid="test-result-headline">
                {outcome.summary.isPersonalBest
                  ? outcome.summary.previousBest > 0
                    ? 'New personal best.'
                    : 'You’re on the board.'
                  : outcome.summary.goalReached
                    ? 'Strong, accurate run.'
                    : 'Time! Nice effort.'}
              </h1>
              <p>
                {outcome.summary.isPersonalBest && outcome.summary.previousBest > 0
                  ? `You typed ${Math.round(outcome.metrics.wpm)} WPM at ${Math.round(outcome.metrics.accuracy)}% accuracy, beating your previous best of ${outcome.summary.previousBest} WPM.`
                  : outcome.summary.isPersonalBest
                    ? `You typed ${Math.round(outcome.metrics.wpm)} WPM at ${Math.round(outcome.metrics.accuracy)}% accuracy. That’s your number to beat next time.`
                    : outcome.summary.goalReached
                      ? '95%+ accuracy unlocked the precision bonus. Keep this rhythm and speed will follow naturally.'
                      : 'A test is just a snapshot. Check your accuracy, shake out your hands, and run it back.'}
              </p>
              <div className="result-rating">
                <span className="rating-dot" />
                {outcome.summary.rating}
              </div>
            </div>

            <div className="result-stats">
              <div className="result-stat">
                <span>Words per minute</span>
                <strong data-testid="test-result-wpm">{Math.round(outcome.metrics.wpm)}</strong>
                <em className={outcome.summary.isPersonalBest ? 'is-best' : ''}>
                  {outcome.summary.isPersonalBest ? 'New personal best' : `Raw ${Math.round(outcome.metrics.rawWpm)} WPM`}
                </em>
              </div>
              <div className="result-stat">
                <span>Accuracy</span>
                <strong data-testid="test-result-accuracy">{Math.round(outcome.metrics.accuracy)}<small>%</small></strong>
                <em>{outcome.metrics.errors} {outcome.metrics.errors === 1 ? 'error' : 'errors'}</em>
              </div>
              <div className="result-stat">
                <span>Time</span>
                <strong data-testid="test-result-time">{Math.round(outcome.metrics.durationSec)}<small>s</small></strong>
                <em>{outcome.metrics.correctChars} correct characters</em>
              </div>
              <div className="result-stat result-stat--xp">
                <span>Experience</span>
                <strong data-testid="test-result-xp">+{outcome.summary.xpGain}<small> XP</small></strong>
                <em>{outcome.summary.goalBonus > 0 ? `Includes +${outcome.summary.goalBonus} accuracy bonus` : '95%+ accuracy earns +20 XP'}</em>
              </div>
            </div>

            <div className="result-highlights">
              {outcome.summary.isPersonalBest && <span className="highlight-chip highlight-chip--lime"><Icon name="trophy" size={14} /> Personal best</span>}
              {outcome.summary.goalReached && <span className="highlight-chip"><Icon name="target" size={14} /> Precision bonus</span>}
              <span className="highlight-chip"><Icon name="hash" size={14} /> {outcome.metrics.totalKeys} keys pressed</span>
              <span className="highlight-chip"><Icon name="keyboard" size={14} /> {meta.title}</span>
            </div>

            <div className="result-actions">
              <button type="button" className="btn btn--primary btn--lg" onClick={retryTest} data-testid="retry-test">
                <Icon name="refresh" size={18} />
                Try another test
              </button>
              <a href="#/tests" className="btn btn--ghost">All tests</a>
              <a href="#/progress" className="btn btn--quiet">See my progress</a>
            </div>
          </div>
        </div>
      )}

      {phase === 'paused' && (
        <div className="pause-overlay" role="dialog" aria-modal="true" aria-labelledby="test-pause-title">
          <div className="pause-card">
            <span className="pause-card__icon"><Icon name="pause" size={24} /></span>
            <p className="eyebrow">Clock on hold</p>
            <h2 id="test-pause-title">Test paused</h2>
            <p>Your countdown is frozen. Resume when your hands are ready — the remaining time is exactly where you left it.</p>
            <div className="pause-card__actions">
              <button ref={resumeBtnRef} type="button" className="btn btn--primary" onClick={resumeTest}>
                <Icon name="play" size={17} />
                Resume test
              </button>
              <button type="button" className="btn btn--ghost" onClick={restartTest}>
                <Icon name="refresh" size={16} />
                Restart test
              </button>
              <a href="#/tests" className="btn btn--quiet">Back to tests</a>
            </div>
          </div>
        </div>
      )}

      <input {...inputProps} />
    </div>
  );
}

export function TestPlayerView({ durationSec, category }: { durationSec: number; category: string }) {
  if (!isTestCategory(category) || !TEST_DURATIONS.some((d) => d.sec === durationSec)) {
    return (
      <div className="notfound card">
        <p className="eyebrow">Test not found</p>
        <h1>That test setup isn’t available.</h1>
        <a href="#/tests" className="btn btn--primary">Browse tests</a>
      </div>
    );
  }
  return <TestPlayer key={`${durationSec}-${category}`} durationSec={durationSec} category={category} />;
}
