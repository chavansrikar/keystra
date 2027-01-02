import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Lesson, LessonResultSummary, Metrics } from '../types';
import {
  COURSE_BY_ID,
  LESSON_BY_ID,
  formatFocus,
  getNextLesson,
  nextCourseAfter,
} from '../data/catalog';
import { FINGER_LEGEND, getCharHint, scrollToTop } from '../lib/typing';
import type { FingerId } from '../lib/typing';
import { computeMetrics, liveMetrics } from '../lib/metrics';
import { useTypingInput } from '../lib/useTypingInput';
import { useIntroStartKey } from '../lib/useIntroStartKey';
import { soundError, soundKey, soundSuccess, soundTick } from '../lib/sound';
import { isLessonComplete } from '../lib/stats';
import { useApp } from '../state';
import { Icon } from '../components/Icon';
import { Stars } from '../components/Stars';
import { StartHint } from '../components/StartHint';
import { ThemeToggle } from '../components/Shell';
import { TypingPrompt } from '../components/TypingPrompt';
import { VirtualKeyboard } from '../components/VirtualKeyboard';

type Phase = 'intro' | 'running' | 'paused' | 'result';

interface Tracker {
  stepIndex: number;
  charIndex: number;
  correctChars: number;
  correctKeys: number;
  totalKeys: number;
  startedAt: number | null;
  finished: boolean;
  pausedMs: number;
  pauseStartedAt: number | null;
  problemMap: Map<string, number>;
}

interface LessonOutcome {
  metrics: Metrics;
  summary: LessonResultSummary;
}

function freshTracker(): Tracker {
  return {
    stepIndex: 0,
    charIndex: 0,
    correctChars: 0,
    correctKeys: 0,
    totalKeys: 0,
    startedAt: null,
    finished: false,
    pausedMs: 0,
    pauseStartedAt: null,
    problemMap: new Map(),
  };
}

function formatElapsed(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function displayKey(hintChar: string): string {
  if (hintChar === ' ') return 'space';
  if (/^[a-z]$/.test(hintChar)) return hintChar.toUpperCase();
  return hintChar;
}

function coachSentence(hint: ReturnType<typeof getCharHint>): string {
  if (hint.char === ' ') return 'Tap the space bar with either thumb and let both hands stay relaxed.';
  if (hint.shift) {
    const shiftSide = hint.hand === 'left' ? 'right' : 'left';
    return `Hold ${shiftSide} Shift with your pinky, then press ${displayKey(hint.char)} with your ${hint.fingerLabel.toLowerCase()}.`;
  }
  return `Use your ${hint.fingerLabel.toLowerCase()} to press ${displayKey(hint.char)}.`;
}

function fingerGroup(finger: FingerId): FingerId {
  if (finger === 'thumb') return 'thumb';
  return finger.replace('r-', 'l-') as FingerId;
}

function LessonPlayer({ lesson }: { lesson: Lesson }) {
  const { state, updateSettings, completeLesson, setActiveCourse } = useApp();
  const course = COURSE_BY_ID[lesson.courseId];
  const unit = course.units.find((u) => u.id === lesson.unitId);

  const [phase, setPhaseState] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const trackerRef = useRef<Tracker>(freshTracker());
  const [stepIndex, setStepIndex] = useState(0);
  const [charIndex, setCharIndex] = useState(0);
  const [live, setLive] = useState({ wpm: 0, accuracy: 100, elapsedSec: 0, errors: 0 });
  const [wrong, setWrong] = useState(false);
  const [notice, setNotice] = useState('');
  const [flash, setFlash] = useState<{ codes: Set<string>; id: number } | null>(null);
  const [outcome, setOutcome] = useState<LessonOutcome | null>(null);
  const flashSeq = useRef(0);
  const wrongTimer = useRef<number | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const flashTimer = useRef<number | null>(null);
  const wasInputFocused = useRef(false);
  const resumeBtnRef = useRef<HTMLButtonElement>(null);

  function applyPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
  }

  function clearTimer(timer: { current: number | null }) {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }

  function resetEngine() {
    trackerRef.current = freshTracker();
    setLive({ wpm: 0, accuracy: 100, elapsedSec: 0, errors: 0 });
    setStepIndex(0);
    setCharIndex(0);
    setWrong(false);
    setNotice('');
    setFlash(null);
    setOutcome(null);
    clearTimer(wrongTimer);
    clearTimer(noticeTimer);
    clearTimer(flashTimer);
  }

  function pulseWrong() {
    clearTimer(wrongTimer);
    setWrong(true);
    wrongTimer.current = window.setTimeout(() => {
      setWrong(false);
      wrongTimer.current = null;
    }, 230);
  }

  function flashHint(hint: ReturnType<typeof getCharHint>) {
    clearTimer(flashTimer);
    flashSeq.current += 1;
    const codes = new Set<string>([hint.code]);
    if (hint.shiftCode) codes.add(hint.shiftCode);
    setFlash({ codes, id: flashSeq.current });
    flashTimer.current = window.setTimeout(() => {
      setFlash(null);
      flashTimer.current = null;
    }, 120);
  }

  function finishLesson(finishNow: number) {
    const t = trackerRef.current;
    if (t.finished || t.startedAt === null) return;
    t.finished = true;
    const metrics = computeMetrics({
      correctChars: t.correctChars,
      correctKeys: t.correctKeys,
      totalKeys: t.totalKeys,
      startedAt: t.startedAt + t.pausedMs,
      endedAt: finishNow,
      typedChars: t.correctChars + (t.totalKeys - t.correctKeys),
      problemKeys: Array.from(t.problemMap.entries()).map(([key, count]) => ({ key, count })),
    });
    const summary = completeLesson({ lesson, metrics });
    setOutcome({ metrics, summary });
    setWrong(false);
    setNotice('');
    applyPhase('result');
    soundSuccess(state.settings.sound);
    scrollToTop();
  }

  function advanceLesson(t: Tracker, nowMs: number) {
    const currentText = lesson.steps[t.stepIndex] ?? '';
    const nextIndex = t.charIndex + 1;
    if (nextIndex < currentText.length) {
      t.charIndex = nextIndex;
      setCharIndex(nextIndex);
      return;
    }
    if (t.stepIndex + 1 < lesson.steps.length) {
      t.stepIndex += 1;
      t.charIndex = 0;
      setStepIndex(t.stepIndex);
      setCharIndex(0);
      setWrong(false);
      soundTick(state.settings.sound);
      setNotice(`Line ${t.stepIndex} complete. Line ${t.stepIndex + 1} of ${lesson.steps.length} is ready.`);
      clearTimer(noticeTimer);
      noticeTimer.current = window.setTimeout(() => {
        setNotice('');
        noticeTimer.current = null;
      }, 2400);
      return;
    }
    finishLesson(nowMs);
  }

  function handleChar(raw: string) {
    for (const ch of Array.from(raw)) {
      if (phaseRef.current !== 'running') return;
      const t = trackerRef.current;
      if (t.finished) return;
      const currentText = lesson.steps[t.stepIndex] ?? '';
      const expected = currentText[t.charIndex];
      if (expected === undefined) return;
      const nowMs = Date.now();
      if (t.startedAt === null) t.startedAt = nowMs;
      t.totalKeys += 1;
      const hint = getCharHint(expected);
      flashHint(hint);
      if (ch === expected) {
        t.correctKeys += 1;
        t.correctChars += 1;
        clearTimer(wrongTimer);
        setWrong(false);
        soundKey(state.settings.sound);
        advanceLesson(t, nowMs);
      } else {
        const label = expected === ' ' ? 'Space' : expected;
        t.problemMap.set(label, (t.problemMap.get(label) ?? 0) + 1);
        soundError(state.settings.sound);
        if (state.settings.stopOnMistakes) {
          pulseWrong();
        } else {
          advanceLesson(t, nowMs);
        }
      }
    }
  }

  function pauseLesson() {
    if (phaseRef.current !== 'running') return;
    const t = trackerRef.current;
    if (t.finished) return;
    t.pauseStartedAt = Date.now();
    wasInputFocused.current = document.activeElement === inputRef.current;
    applyPhase('paused');
  }

  function resumeLesson() {
    if (phaseRef.current !== 'paused') return;
    const t = trackerRef.current;
    if (t.pauseStartedAt !== null) {
      t.pausedMs += Date.now() - t.pauseStartedAt;
      t.pauseStartedAt = null;
    }
    applyPhase('running');
    if (wasInputFocused.current) {
      window.requestAnimationFrame(() => focusInput());
    }
  }

  function startLesson(initialChar?: string) {
    resetEngine();
    applyPhase('running');
    scrollToTop();
    // When the learner starts by typing the first expected key, count it as the
    // first keystroke instead of discarding it.
    if (initialChar) handleChar(initialChar);
  }

  function retryLesson() {
    resetEngine();
    applyPhase('intro');
    scrollToTop();
  }

  const { inputRef, focusInput, inputProps } = useTypingInput({
    enabled: phase === 'running',
    onChar: handleChar,
    onEscape: pauseLesson,
  });

  // Live timer. Runs only while actively typing so pauses never hurt WPM.
  useEffect(() => {
    if (phase !== 'running') return;
    const tick = () => {
      const t = trackerRef.current;
      if (!t.startedAt || t.finished) return;
      const effectiveNow = Date.now() - t.pausedMs;
      setLive(
        liveMetrics(
          { correctChars: t.correctChars, correctKeys: t.correctKeys, totalKeys: t.totalKeys, startedAt: t.startedAt },
          effectiveNow,
        ),
      );
    };
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [phase]);

  // Opening another tab / locking the phone pauses the lesson instead of wasting time.
  useEffect(() => {
    if (phase !== 'running') return;
    const onVisibility = () => {
      if (document.hidden) pauseLesson();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [phase]);

  // Pause dialog: focus Resume and allow Escape to continue.
  useEffect(() => {
    if (phase !== 'paused') return;
    resumeBtnRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        resumeLesson();
      }
    };
    // Defer binding until after this keydown finishes dispatching so the Escape
    // press that paused the lesson cannot resume it as the same event bubbles up.
    const timer = window.setTimeout(() => window.addEventListener('keydown', onKey), 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [phase]);

  useEffect(
    () => () => {
      if (wrongTimer.current !== null) window.clearTimeout(wrongTimer.current);
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    },
    [],
  );

  const safeStepIndex = Math.min(stepIndex, lesson.steps.length - 1);
  const stepText = lesson.steps[safeStepIndex] ?? '';
  const expectedChar = stepText[Math.min(charIndex, Math.max(0, stepText.length - 1))] ?? ' ';
  const hint = getCharHint(expectedChar);
  const previewHint = useMemo(() => getCharHint(Array.from(lesson.steps[0] ?? ' ')[0] ?? ' '), [lesson.id, lesson.steps]);
  const firstChar = useMemo(() => Array.from(lesson.steps[0] ?? '')[0] ?? null, [lesson.id, lesson.steps]);

  useIntroStartKey({
    active: phase === 'intro',
    firstChar,
    onStart: startLesson,
  });
  const charsBefore = lesson.steps.slice(0, safeStepIndex).reduce((sum, line) => sum + line.length, 0);
  const progressPct = Math.min(100, Math.round(((charsBefore + Math.min(charIndex, stepText.length)) / Math.max(1, lesson.chars)) * 100));
  const targetFinger = fingerGroup(hint.finger);
  const kindLabel = lesson.kind === 'check' ? 'Checkpoint' : lesson.kind === 'review' ? 'Review' : 'Guided lesson';
  const kindIcon = lesson.kind === 'check' ? 'trophy' : lesson.kind === 'review' ? 'layers' : 'book';

  const nextLesson = getNextLesson(lesson.id);
  const nextCourse = nextCourseAfter(lesson.courseId);
  const unitComplete = Boolean(unit && unit.lessonIds.every((id) => isLessonComplete(state, id)));
  const courseComplete = course.lessonIds.every((id) => isLessonComplete(state, id));

  return (
    <div className={`player player--${phase}`}>
      <header className="player-top">
        <div className="player-top__left">
          {phase === 'running' || phase === 'paused' ? (
            <button type="button" className="icon-btn" onClick={pauseLesson} aria-label="Pause lesson" title="Pause lesson">
              <Icon name="arrow-left" size={19} />
            </button>
          ) : (
            <a href="#/lessons" className="icon-btn" aria-label="Back to lessons" title="Back to lessons">
              <Icon name="arrow-left" size={19} />
            </a>
          )}
          <div className="player-top__title">
            <span>
              {course.title} · Lesson {lesson.courseOrder} of {course.lessonIds.length}
            </span>
            <strong>{lesson.title}</strong>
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
          <div className="lesson-intro">
            <section className="card lesson-intro__main">
              <div className="lesson-intro__kicker">
                <span className={`kind-pill kind-pill--${lesson.kind}`}>
                  <Icon name={kindIcon} size={14} />
                  {kindLabel}
                </span>
                <span className="lesson-intro__unit">
                  {unit?.title ?? 'Keystra path'} · {course.level}
                </span>
              </div>
              <h1>{lesson.title}</h1>
              <p className="lesson-intro__blurb">{lesson.blurb}</p>

              <div className="focus-row" aria-label="Keys in this lesson">
                <span className="focus-row__label">Focus keys</span>
                {lesson.focus.map((f) => (
                  <kbd key={f} className="focus-chip">{formatFocus(f)}</kbd>
                ))}
              </div>

              <div className="tip-card">
                <span className="tip-card__icon"><Icon name="lightbulb" size={19} /></span>
                <div>
                  <strong>Technique tip</strong>
                  <p>{lesson.tip}</p>
                </div>
              </div>

              <div className="lesson-intro__actions">
                <button type="button" className="btn btn--primary btn--lg" onClick={() => startLesson()} data-testid="start-lesson">
                  <Icon name="play" size={18} />
                  Start lesson
                </button>
                <span className="lesson-intro__meta">
                  {lesson.steps.length} lines · {lesson.chars} characters · about {Math.max(1, lesson.minutes)} min
                </span>
              </div>
              <StartHint />
              <p className="lesson-intro__stop-note">
                <Icon name="info" size={15} />
                {state.settings.stopOnMistakes
                  ? 'Mistakes pause the cursor until you press the right key.'
                  : 'Mistakes are counted, and the cursor keeps moving. You can change this in Setup.'}
              </p>
            </section>

            <aside className="lesson-intro__side">
              <section className="card intro-targets">
                <div className="card-heading">
                  <h2>Your targets</h2>
                  <span className="xp-chip">+{lesson.xp} XP</span>
                </div>
                <div className="target-grid">
                  <div>
                    <span>Pace</span>
                    <strong>{lesson.targetWpm}<small> WPM</small></strong>
                  </div>
                  <div>
                    <span>Accuracy</span>
                    <strong>{lesson.targetAccuracy}<small>%</small></strong>
                  </div>
                  <div>
                    <span>Lines</span>
                    <strong>{lesson.steps.length}</strong>
                  </div>
                </div>
                <p className="intro-note">
                  Finish for one star. Hit accuracy for two. Land both targets for three stars and a +25 XP bonus.
                </p>
              </section>

              {state.settings.showKeyboard && (
                <section className="card intro-preview">
                  <div className="intro-preview__head">
                    <span>First key</span>
                    <strong style={{ color: previewHint.color }}>{previewHint.comboLabel}</strong>
                  </div>
                  <VirtualKeyboard hint={previewHint} variant="mini" />
                  <p className="intro-preview__foot">
                    {previewHint.fingerLabel} · home row {previewHint.fingerHome}
                  </p>
                </section>
              )}

              <div className="intro-otg">
                <Icon name="usb" size={18} />
                <p>
                  On a phone? Plug in a USB OTG keyboard and type straight away, or tap the text once the lesson starts to
                  use your phone keyboard.
                </p>
              </div>
            </aside>
          </div>
        </div>
      )}

      {(phase === 'running' || phase === 'paused') && (
        <div className="player-scroll play-scroll">
          <div className="play-stage">
            <div className="play-hud" aria-label="Live lesson stats">
              <div className="hud-stat">
                <span>WPM</span>
                <strong data-testid="live-wpm">{live.wpm}</strong>
              </div>
              <div className="hud-stat">
                <span>Accuracy</span>
                <strong data-testid="live-accuracy">{live.accuracy}<small>%</small></strong>
              </div>
              <div className="hud-stat">
                <span>Time</span>
                <strong data-testid="live-time">{formatElapsed(live.elapsedSec)}</strong>
              </div>
              <div className="hud-stat hud-stat--errors">
                <span>Errors</span>
                <strong data-testid="live-errors">{live.errors}</strong>
              </div>
              <div className="hud-progress">
                <div className="hud-progress__labels">
                  <span>Line {safeStepIndex + 1} of {lesson.steps.length}</span>
                  <span>{progressPct}%</span>
                </div>
                <div className="progress-bar" role="progressbar" aria-label="Lesson progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPct}>
                  <span style={{ width: `${progressPct}%` }} />
                </div>
              </div>
            </div>

            <div className="coach-card">
              <div className="coach-key" style={{ '--key-accent': hint.color } as CSSProperties} aria-hidden="true">
                <span className={hint.char === ' ' ? 'is-space' : ''}>{displayKey(hint.char)}</span>
                {hint.shift && <em>Shift</em>}
              </div>
              <div className="coach-text">
                <span className="eyebrow">Next key</span>
                <p>{coachSentence(hint)}</p>
              </div>
            </div>

            <div className="prompt-card" onClick={focusInput} data-testid="prompt-card">
              <div className="prompt-card__top">
                <span>Line {safeStepIndex + 1} · {Math.min(charIndex, stepText.length)} / {stepText.length} characters</span>
                <span className="prompt-card__tap">
                  <Icon name="phone" size={14} />
                  Tap text for phone keyboard
                </span>
              </div>
              <TypingPrompt
                text={stepText}
                index={charIndex}
                variant="lesson"
                error={wrong && state.settings.stopOnMistakes}
              />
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
                <div className={`play-notice${wrong ? ' is-error' : ''}`} role="status" aria-live="polite">
                  {wrong
                    ? `Not quite — aim for ${hint.comboLabel} with your ${hint.fingerLabel.toLowerCase()}.`
                    : notice || (state.settings.stopOnMistakes
                      ? 'Tap anywhere in this card first if you are using a phone keyboard.'
                      : 'Keep an easy rhythm — accuracy comes first.')}
                </div>
              </div>
            </div>

            {state.settings.showKeyboard && (
              <div className="play-keyboard">
                <VirtualKeyboard hint={hint} flashCodes={flash?.codes} variant="player" />
                <div className="finger-legend" aria-label={`Target finger: ${hint.fingerLabel}`}>
                  <span className="finger-legend__title">Finger guide</span>
                  {FINGER_LEGEND.map((finger) => (
                    <span key={finger.id} className={`finger-legend__item${targetFinger === finger.id ? ' is-on' : ''}`}>
                      <i style={{ backgroundColor: finger.color }} />
                      {finger.label}
                    </span>
                  ))}
                </div>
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
                <Icon name={courseComplete ? 'trophy' : 'spark'} size={16} />
                {courseComplete ? 'Course complete' : 'Lesson complete'}
              </span>
              <h1 data-testid="result-headline">
                {courseComplete ? 'You finished the path!' : outcome.summary.stars === 3 ? 'Goal smashed.' : outcome.summary.stars === 2 ? 'Clean run.' : 'Lesson complete.'}
              </h1>
              <p>
                {courseComplete
                  ? `You’ve completed every lesson in ${course.title}. That’s ${course.lessonIds.length} lessons of deliberate, focused practice.`
                  : outcome.summary.stars === 3
                    ? 'Accuracy and pace both hit the target. That’s a three-star rep — exactly what progress looks like.'
                    : outcome.summary.stars === 2
                      ? outcome.metrics.wpm < lesson.targetWpm
                        ? 'Your accuracy is right on target. Pick up the pace just a little and the third star is yours.'
                        : 'Your pace is strong. Slow down for one beat, keep accuracy above target, and the third star unlocks.'
                      : 'Finished — that’s the hard part. Run it once more slowly and let accuracy lead the way.'}
              </p>
              <div className="result-stars">
                <Stars value={outcome.summary.stars} size={36} label={`${outcome.summary.stars} of 3 stars earned`} />
              </div>
            </div>

            <div className="result-stats">
              <div className="result-stat">
                <span>Words per minute</span>
                <strong data-testid="result-wpm">{Math.round(outcome.metrics.wpm)}</strong>
                <em className={outcome.summary.newBestWpm ? 'is-best' : ''}>
                  {outcome.summary.newBestWpm ? 'New personal best' : `Target ${lesson.targetWpm}`}
                </em>
              </div>
              <div className="result-stat">
                <span>Accuracy</span>
                <strong data-testid="result-accuracy">{Math.round(outcome.metrics.accuracy)}<small>%</small></strong>
                <em className={outcome.summary.newBestAccuracy ? 'is-best' : ''}>
                  {outcome.summary.newBestAccuracy ? 'New personal best' : `Target ${lesson.targetAccuracy}%`}
                </em>
              </div>
              <div className="result-stat">
                <span>Time on task</span>
                <strong data-testid="result-time">{formatElapsed(outcome.metrics.durationSec)}</strong>
                <em>{outcome.metrics.errors} {outcome.metrics.errors === 1 ? 'error' : 'errors'}</em>
              </div>
              <div className="result-stat result-stat--xp">
                <span>Experience</span>
                <strong data-testid="result-xp">+{outcome.summary.xpGain}<small> XP</small></strong>
                <em>{outcome.summary.goalBonus > 0 ? `Includes +${outcome.summary.goalBonus} three-star bonus` : 'Keep the streak alive'}</em>
              </div>
            </div>

            <div className="result-highlights">
              {outcome.summary.firstTime && <span className="highlight-chip"><Icon name="spark" size={14} /> First completion</span>}
              {outcome.summary.goalReached && <span className="highlight-chip highlight-chip--lime"><Icon name="check" size={14} /> Both targets met</span>}
              {outcome.summary.newBestWpm && <span className="highlight-chip"><Icon name="speed" size={14} /> Best WPM yet</span>}
              {outcome.summary.newBestAccuracy && <span className="highlight-chip"><Icon name="target" size={14} /> Best accuracy yet</span>}
              {unitComplete && !courseComplete && <span className="highlight-chip"><Icon name="layers" size={14} /> {unit?.title} unit complete</span>}
            </div>

            {(courseComplete || (nextLesson && nextLesson.courseId !== lesson.courseId)) && (
              <div className="result-ribbon">
                <span className="result-ribbon__icon"><Icon name={courseComplete ? 'trophy' : 'arrow-right'} size={20} /></span>
                <div>
                  {courseComplete && nextCourse ? (
                    <>
                      <strong>{course.title} is complete.</strong>
                      <p>Keep the momentum going — {nextCourse.title} picks up right where you left off.</p>
                    </>
                  ) : (
                    <>
                      <strong>Next path unlocked: {nextLesson ? COURSE_BY_ID[nextLesson.courseId].title : ''}.</strong>
                      <p>You can jump straight in whenever you’re ready.</p>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="result-actions">
              {nextLesson ? (
                <a
                  href={`#/lesson/${nextLesson.id}`}
                  className="btn btn--primary btn--lg"
                  onClick={() => {
                    setActiveCourse(nextLesson.courseId);
                    scrollToTop();
                  }}
                >
                  {nextLesson.courseId !== lesson.courseId ? `Start ${COURSE_BY_ID[nextLesson.courseId].title}` : `Next: ${nextLesson.title}`}
                  <Icon name="arrow-right" size={18} />
                </a>
              ) : (
                <a href="#/tests" className="btn btn--primary btn--lg">
                  Try a speed test
                  <Icon name="bolt" size={18} />
                </a>
              )}
              <button type="button" className="btn btn--ghost" onClick={retryLesson} data-testid="retry-lesson">
                <Icon name="refresh" size={17} />
                Practice again
              </button>
              <a href="#/lessons" className="btn btn--quiet">All lessons</a>
            </div>
          </div>
        </div>
      )}

      {phase === 'paused' && (
        <div className="pause-overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <div className="pause-card">
            <span className="pause-card__icon"><Icon name="pause" size={24} /></span>
            <p className="eyebrow">Take a breath</p>
            <h2 id="pause-title">Lesson paused</h2>
            <p>Your timer is on hold. Shake out your hands and come back when you’re ready.</p>
            <div className="pause-card__actions">
              <button ref={resumeBtnRef} type="button" className="btn btn--primary" onClick={resumeLesson}>
                <Icon name="play" size={17} />
                Resume lesson
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => startLesson()}>
                <Icon name="refresh" size={16} />
                Restart lesson
              </button>
              <a href="#/lessons" className="btn btn--quiet">Back to lessons</a>
            </div>
          </div>
        </div>
      )}

      <input {...inputProps} />
    </div>
  );
}

export function PlayerView({ lessonId }: { lessonId: string }) {
  const lesson = LESSON_BY_ID[lessonId];
  if (!lesson) {
    return (
      <div className="notfound card">
        <p className="eyebrow">Lesson not found</p>
        <h1>That lesson doesn’t exist.</h1>
        <a href="#/lessons" className="btn btn--primary">Back to lessons</a>
      </div>
    );
  }
  return <LessonPlayer key={lesson.id} lesson={lesson} />;
}
