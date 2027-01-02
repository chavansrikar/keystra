import { useEffect, useRef, useState } from 'react';
import type { GameResultSummary, Metrics } from '../../types';
import { GAME_META } from '../../lib/games';
import { computeMetrics } from '../../lib/metrics';
import { soundError, soundKey, soundLifeLost, soundPop, soundSuccess } from '../../lib/sound';
import { scrollToTop } from '../../lib/typing';
import { useTypingInput } from '../../lib/useTypingInput';
import { useIntroStartKey } from '../../lib/useIntroStartKey';
import { useApp } from '../../state';
import { Icon } from '../../components/Icon';
import { StartHint } from '../../components/StartHint';
import { ThemeToggle } from '../../components/Shell';

type Phase = 'intro' | 'running' | 'paused' | 'result';
type EndReason = 'time' | 'lives';

interface FallingWord {
  id: number;
  text: string;
  x: number;
  y: number;
  speed: number;
}

interface Popup {
  id: number;
  x: number;
  y: number;
  text: string;
  kind: 'pop' | 'golden' | 'miss';
  ts: number;
}

interface HudState {
  score: number;
  lives: number;
  combo: number;
  timeLeft: number;
  wpm: number;
  accuracy: number;
}

interface RainStats {
  score: number;
  lives: number;
  combo: number;
  bestCombo: number;
  cleared: number;
  correctChars: number;
  correctKeys: number;
  totalKeys: number;
}

interface RainOutcome {
  metrics: Metrics;
  summary: GameResultSummary;
  score: number;
  bestCombo: number;
  cleared: number;
  reason: EndReason;
}

const SHORT_WORDS = [
  'cat', 'dog', 'sun', 'map', 'cup', 'red', 'run', 'fly', 'key', 'joy', 'sky', 'tea', 'top', 'box', 'fox', 'hat',
  'ice', 'jam', 'kite', 'leaf', 'log', 'net', 'oak', 'pen', 'pie', 'pot', 'rain', 'road', 'rock', 'rose', 'ship', 'snow',
  'star', 'tree', 'wind', 'book', 'bird', 'blue', 'calm', 'code', 'cool', 'desk', 'fast', 'fire', 'fish', 'glow', 'gold',
  'hand', 'home', 'kind', 'lake', 'lamp', 'line', 'lion', 'mint', 'moon', 'note', 'open', 'page', 'park', 'play', 'plum',
  'pond', 'read', 'ring', 'safe', 'sand', 'seed', 'sing', 'song', 'soup', 'swim', 'tide', 'time', 'type', 'warm', 'wave',
  'wish', 'word', 'work', 'yard', 'zero', 'focus', 'garden', 'palace', 'pencil', 'planet', 'quiet', 'river', 'silver',
  'summer', 'travel', 'window', 'winter', 'forest', 'orange', 'school', 'simple', 'steady', 'bright', 'breeze', 'copper',
];

const POPUP_LIFETIME = 820;

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function comboMultiplier(combo: number): number {
  return Math.min(3, 1 + Math.floor(combo / 5) * 0.5);
}

function formatMult(combo: number): string {
  const mult = comboMultiplier(combo);
  return Number.isInteger(mult) ? `×${mult}` : `×${mult.toFixed(1)}`;
}

function freshStats(lives: number): RainStats {
  return { score: 0, lives, combo: 0, bestCombo: 0, cleared: 0, correctChars: 0, correctKeys: 0, totalKeys: 0 };
}

function formatElapsed(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function WordRain() {
  const { state, completeGame, updateSettings } = useApp();
  const meta = GAME_META['word-rain'];
  const bestBefore = state.gameBest['word-rain']?.score ?? 0;

  const [phase, setPhaseState] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const [words, setWords] = useState<FallingWord[]>([]);
  const [buffer, setBuffer] = useState('');
  const [popups, setPopups] = useState<Popup[]>([]);
  const [hud, setHud] = useState<HudState>({
    score: 0,
    lives: meta.lives,
    combo: 0,
    timeLeft: meta.durationSec,
    wpm: 0,
    accuracy: 100,
  });
  const [errorPulse, setErrorPulse] = useState(false);
  const [hitPulse, setHitPulse] = useState(false);
  const [outcome, setOutcome] = useState<RainOutcome | null>(null);

  const wordsRef = useRef<FallingWord[]>([]);
  const bufferRef = useRef('');
  const statsRef = useRef<RainStats>(freshStats(meta.lives));
  const elapsedRef = useRef(0);
  const spawnTimerRef = useRef(1.25);
  const seqRef = useRef(0);
  const popupSeq = useRef(0);
  const popupsRef = useRef<Popup[]>([]);
  const finishedRef = useRef(false);
  const lastHudRef = useRef<HudState>({
    score: 0,
    lives: meta.lives,
    combo: 0,
    timeLeft: meta.durationSec,
    wpm: 0,
    accuracy: 100,
  });
  const errorTimer = useRef<number | null>(null);
  const hitTimer = useRef<number | null>(null);
  const wasInputFocused = useRef(false);
  const resumeBtnRef = useRef<HTMLButtonElement>(null);

  function applyPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
  }

  function makeWord(progress: number): FallingWord {
    const active = new Set(wordsRef.current.map((w) => w.text));
    let text = pick(SHORT_WORDS);
    for (let i = 0; i < 12 && active.has(text); i += 1) text = pick(SHORT_WORDS);
    const speed = 12.5 + progress * 7.5 + Math.random() * 3;
    const x = 4 + Math.random() * 67;
    seqRef.current += 1;
    return { id: seqRef.current, text, x, y: -7, speed };
  }

  function pulseError() {
    setErrorPulse(true);
    if (errorTimer.current !== null) window.clearTimeout(errorTimer.current);
    errorTimer.current = window.setTimeout(() => {
      setErrorPulse(false);
      errorTimer.current = null;
    }, 190);
  }

  function pulseHit() {
    setHitPulse(true);
    if (hitTimer.current !== null) window.clearTimeout(hitTimer.current);
    hitTimer.current = window.setTimeout(() => {
      setHitPulse(false);
      hitTimer.current = null;
    }, 280);
  }

  function addPopup(x: number, y: number, text: string, kind: Popup['kind']) {
    popupSeq.current += 1;
    const popup: Popup = { id: popupSeq.current, x, y, text, kind, ts: performance.now() };
    popupsRef.current = [...popupsRef.current, popup].slice(-8);
    setPopups(popupsRef.current);
  }

  function pushHud(force = false) {
    const s = statsRef.current;
    const elapsed = elapsedRef.current;
    const wpm = elapsed > 1.5 ? Math.round(s.correctChars / 5 / (elapsed / 60)) : 0;
    const accuracy = s.totalKeys > 0 ? Math.round((s.correctKeys / s.totalKeys) * 100) : 100;
    const next: HudState = {
      score: s.score,
      lives: s.lives,
      combo: s.combo,
      timeLeft: Math.max(0, Math.ceil(meta.durationSec - elapsed)),
      wpm,
      accuracy,
    };
    const prev = lastHudRef.current;
    if (
      force ||
      next.score !== prev.score ||
      next.lives !== prev.lives ||
      next.combo !== prev.combo ||
      next.timeLeft !== prev.timeLeft ||
      next.wpm !== prev.wpm ||
      next.accuracy !== prev.accuracy
    ) {
      lastHudRef.current = next;
      setHud(next);
    }
  }

  function resetGame() {
    if (errorTimer.current !== null) window.clearTimeout(errorTimer.current);
    if (hitTimer.current !== null) window.clearTimeout(hitTimer.current);
    errorTimer.current = null;
    hitTimer.current = null;
    finishedRef.current = false;
    statsRef.current = freshStats(meta.lives);
    elapsedRef.current = 0;
    spawnTimerRef.current = 1.3;
    bufferRef.current = '';
    setBuffer('');
    popupsRef.current = [];
    setPopups([]);
    setOutcome(null);
    setErrorPulse(false);
    setHitPulse(false);
    wordsRef.current = [];
    const first = makeWord(0);
    first.y = -4;
    wordsRef.current.push(first);
    const second = makeWord(0);
    second.y = -30;
    wordsRef.current.push(second);
    setWords(wordsRef.current);
    const initialHud: HudState = {
      score: 0,
      lives: meta.lives,
      combo: 0,
      timeLeft: meta.durationSec,
      wpm: 0,
      accuracy: 100,
    };
    lastHudRef.current = initialHud;
    setHud(initialHud);
  }

  function finishGame(reason: EndReason) {
    if (finishedRef.current || phaseRef.current !== 'running') return;
    finishedRef.current = true;
    const s = statsRef.current;
    const elapsed = Math.max(0.5, Math.min(meta.durationSec, elapsedRef.current));
    const metrics = computeMetrics({
      correctChars: s.correctChars,
      correctKeys: s.correctKeys,
      totalKeys: s.totalKeys,
      startedAt: 0,
      endedAt: elapsed * 1000,
      problemKeys: [],
    });
    const summary = completeGame({ gameId: 'word-rain', metrics, score: s.score, words: s.cleared });
    wordsRef.current = [];
    setWords([]);
    bufferRef.current = '';
    setBuffer('');
    setOutcome({ metrics, summary, score: s.score, bestCombo: s.bestCombo, cleared: s.cleared, reason });
    pushHud(true);
    applyPhase('result');
    soundSuccess(state.settings.sound);
    scrollToTop();
  }

  function handleChar(raw: string) {
    for (const rawChar of Array.from(raw)) {
      if (phaseRef.current !== 'running') return;
      const ch = rawChar.toLowerCase();
      if (ch.length !== 1 || ch < 'a' || ch > 'z') continue;
      const s = statsRef.current;
      if (finishedRef.current) return;
      s.totalKeys += 1;
      const candidate = bufferRef.current + ch;
      const matching = wordsRef.current.filter((w) => w.text.startsWith(candidate));
      if (!matching.length) {
        s.combo = 0;
        if (bufferRef.current) {
          bufferRef.current = '';
          setBuffer('');
        }
        pulseError();
        soundError(state.settings.sound);
        pushHud(true);
        continue;
      }
      matching.sort((a, b) => b.y - a.y);
      const target = matching[0];
      s.correctKeys += 1;
      s.correctChars += 1;
      if (candidate === target.text) {
        wordsRef.current = wordsRef.current.filter((w) => w.id !== target.id);
        setWords(wordsRef.current);
        s.combo += 1;
        s.bestCombo = Math.max(s.bestCombo, s.combo);
        s.cleared += 1;
        const base = 10 + Math.max(0, target.text.length - 3) * 4;
        const points = Math.round(base * comboMultiplier(s.combo));
        s.score += points;
        soundPop(state.settings.sound);
        addPopup(target.x, Math.max(6, target.y), `+${points}`, 'pop');
        bufferRef.current = '';
        setBuffer('');
        pushHud(true);
      } else {
        bufferRef.current = candidate;
        setBuffer(candidate);
        soundKey(state.settings.sound);
        pushHud(true);
      }
    }
  }

  function pauseGame() {
    if (phaseRef.current !== 'running' || finishedRef.current) return;
    wasInputFocused.current = document.activeElement === inputRef.current;
    applyPhase('paused');
  }

  function resumeGame() {
    if (phaseRef.current !== 'paused') return;
    applyPhase('running');
    if (wasInputFocused.current) window.requestAnimationFrame(() => focusInput());
  }

  function startGame() {
    resetGame();
    applyPhase('running');
    scrollToTop();
  }

  const { inputRef, focusInput, inputProps } = useTypingInput({
    enabled: phase === 'running',
    onChar: handleChar,
    onEscape: pauseGame,
  });

  useIntroStartKey({
    active: phase === 'intro',
    onStart: () => startGame(),
  });

  // Main game loop: moves words, spawns new ones, handles misses and the clock.
  useEffect(() => {
    if (phase !== 'running') return;
    let raf = 0;
    let last = performance.now();
    const frame = (ts: number) => {
      if (phaseRef.current !== 'running') return;
      const dt = Math.min(0.05, Math.max(0, (ts - last) / 1000));
      last = ts;
      elapsedRef.current += dt;

      if (elapsedRef.current >= meta.durationSec) {
        elapsedRef.current = meta.durationSec;
        finishGame('time');
        return;
      }

      const progress = elapsedRef.current / meta.durationSec;
      const s = statsRef.current;
      let missed = 0;
      const moved: FallingWord[] = [];
      for (const word of wordsRef.current) {
        const nextY = word.y + word.speed * dt;
        if (nextY >= 100) missed += 1;
        else moved.push({ ...word, y: nextY });
      }

      if (missed > 0) {
        s.lives = Math.max(0, s.lives - missed);
        s.combo = 0;
        if (bufferRef.current && !moved.some((w) => w.text.startsWith(bufferRef.current))) {
          bufferRef.current = '';
          setBuffer('');
        }
        addPopup(32 + Math.random() * 36, 88, `-${missed} ${missed === 1 ? 'life' : 'lives'}`, 'miss');
        pulseHit();
        soundLifeLost(state.settings.sound);
        if (s.lives <= 0) {
          wordsRef.current = moved;
          setWords(moved);
          pushHud(true);
          finishGame('lives');
          return;
        }
      }

      spawnTimerRef.current -= dt;
      if (spawnTimerRef.current <= 0) {
        moved.push(makeWord(progress));
        spawnTimerRef.current = Math.max(0.95, 1.65 - progress * 0.68) + (Math.random() * 0.3 - 0.15);
      }
      wordsRef.current = moved;
      setWords(moved);

      if (popupsRef.current.length) {
        const alive = popupsRef.current.filter((p) => ts - p.ts < POPUP_LIFETIME);
        if (alive.length !== popupsRef.current.length) {
          popupsRef.current = alive;
          setPopups(alive);
        }
      }
      pushHud();
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    if (phase !== 'running') return;
    const onVisibility = () => {
      if (document.hidden) pauseGame();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    if (phase !== 'paused') return;
    resumeBtnRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        resumeGame();
      }
    };
    // Defer binding until after this keydown finishes dispatching so the Escape
    // press that paused the game cannot resume it as the same event bubbles up.
    const timer = window.setTimeout(() => window.addEventListener('keydown', onKey), 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(
    () => () => {
      if (errorTimer.current !== null) window.clearTimeout(errorTimer.current);
      if (hitTimer.current !== null) window.clearTimeout(hitTimer.current);
    },
    [],
  );

  return (
    <div className={`player game-player game-player--rain player--${phase}`}>
      <header className="player-top">
        <div className="player-top__left">
          {phase === 'running' || phase === 'paused' ? (
            <button type="button" className="icon-btn" onClick={pauseGame} aria-label="Pause game" title="Pause game">
              <Icon name="arrow-left" size={19} />
            </button>
          ) : (
            <a href="#/games" className="icon-btn" aria-label="Back to arcade" title="Back to arcade">
              <Icon name="arrow-left" size={19} />
            </a>
          )}
          <div className="player-top__title">
            <span>Arcade · {meta.kicker}</span>
            <strong>{meta.title}</strong>
          </div>
        </div>
        <div className="player-top__right">
          <button
            type="button"
            className={`icon-btn${state.settings.sound ? ' is-on' : ''}`}
            onClick={() => updateSettings({ sound: !state.settings.sound })}
            aria-label={state.settings.sound ? 'Mute game sounds' : 'Unmute game sounds'}
            aria-pressed={state.settings.sound}
            title={state.settings.sound ? 'Sound on' : 'Sound off'}
          >
            <Icon name="volume" size={18} />
          </button>
          <ThemeToggle />
        </div>
      </header>

      {phase === 'intro' && (
        <div className="player-scroll">
          <div className="game-intro">
            <section className="card game-intro__main">
              <div className="lesson-intro__kicker">
                <span className="kind-pill kind-pill--game">
                  <Icon name="rain" size={14} />
                  Arcade game
                </span>
                <span className="lesson-intro__unit">{meta.kicker}</span>
              </div>
              <h1>{meta.title}</h1>
              <p className="lesson-intro__blurb">{meta.tagline} {meta.description}</p>

              <ol className="game-rules">
                {meta.rules.map((rule, i) => (
                  <li key={rule}>
                    <span>{i + 1}</span>
                    <p>{rule}</p>
                  </li>
                ))}
              </ol>

              <div className="lesson-intro__actions">
                <button type="button" className="btn btn--primary btn--lg" onClick={startGame} data-testid="start-game">
                  <Icon name="play" size={18} />
                  Play {meta.title}
                </button>
                <span className="lesson-intro__meta">60 seconds · 3 lives · score target {meta.targetScore}</span>
              </div>
              <StartHint />
              <p className="lesson-intro__stop-note">
                <Icon name="gamepad" size={15} />
                Physical or USB keyboard? Just start typing. Phone keyboard? Tap the board once to bring it up. Press Esc to pause.
              </p>
            </section>

            <aside className="game-intro__side">
              <div className="game-art game-art--rain" aria-hidden="true">
                <span className="game-art__word" style={{ left: '10%', top: '18%' }}>garden</span>
                <span className="game-art__word is-active" style={{ left: '42%', top: '45%' }}>pl<span>ay</span></span>
                <span className="game-art__word" style={{ left: '18%', top: '70%' }}>mint</span>
                <span className="game-art__drop" style={{ left: '24%', top: '38%' }} />
                <span className="game-art__drop" style={{ left: '68%', top: '62%' }} />
                <span className="game-art__drop" style={{ left: '84%', top: '24%' }} />
              </div>
              <section className="card game-best-card">
                <span className="eyebrow">Your best</span>
                <div className="test-best__number">
                  <strong>{bestBefore || '—'}</strong>
                  <span>points</span>
                </div>
                <p>
                  {bestBefore >= meta.targetScore
                    ? 'Target cleared. See how long you can keep the combo alive.'
                    : 'Clear words, build a combo, and keep three lives alive for the full minute.'}
                </p>
              </section>
              <div className="intro-otg">
                <Icon name="usb" size={18} />
                <p>Use any keyboard you like: laptop, USB OTG on your phone, or your phone’s on-screen keys.</p>
              </div>
            </aside>
          </div>
        </div>
      )}

      {(phase === 'running' || phase === 'paused') && (
        <div className="game-play">
          <div className="game-hud" aria-label="Game status">
            <div className="game-hud__stat">
              <span>Score</span>
              <strong data-testid="game-score">{hud.score}</strong>
            </div>
            <div className="game-hud__stat">
              <span>Time</span>
              <strong data-testid="game-time">{hud.timeLeft}<small>s</small></strong>
            </div>
            <div className="game-hud__stat">
              <span>Combo</span>
              <strong data-testid="game-combo">{formatMult(hud.combo)}</strong>
            </div>
            <div className="game-hud__stat game-hud__stat--lives">
              <span>Lives</span>
              <strong className="lives-row" data-testid="game-lives" aria-label={`${hud.lives} lives left`}>
                {Array.from({ length: meta.lives }, (_, i) => (
                  <Icon key={i} name="heart" size={19} className={i < hud.lives ? 'life is-full' : 'life is-empty'} />
                ))}
              </strong>
            </div>
          </div>

          <div
            className={`game-board-wrap${errorPulse ? ' is-error' : ''}${hitPulse ? ' is-hit' : ''}`}
            onClick={focusInput}
            data-testid="game-board"
            role="application"
            aria-label="Word Rain game board. Type the falling words. Tap to use your phone keyboard."
            tabIndex={-1}
          >
            <div className="game-board game-board--rain">
              {words.map((word) => {
                const typedLen = buffer && word.text.startsWith(buffer) ? buffer.length : 0;
                return (
                  <span
                    key={word.id}
                    className={`falling-word${typedLen > 0 ? ' is-typing' : ''}`}
                    data-word={word.text}
                    style={{ left: `${word.x}%`, top: `${word.y}%` }}
                  >
                    {typedLen > 0 ? (
                      <>
                        <b>{word.text.slice(0, typedLen)}</b>
                        {word.text.slice(typedLen)}
                      </>
                    ) : (
                      word.text
                    )}
                  </span>
                );
              })}
              {popups.map((popup) => (
                <span
                  key={popup.id}
                  className={`game-popup game-popup--${popup.kind}`}
                  style={{ left: `${popup.x}%`, top: `${popup.y}%` }}
                >
                  {popup.text}
                </span>
              ))}
              <div className="game-buffer" aria-live="polite">
                {buffer ? (
                  <>
                    <span>Typing</span>
                    <strong data-testid="game-buffer">{buffer}</strong>
                  </>
                ) : (
                  <span className="game-buffer__empty">Type the words as they fall…</span>
                )}
              </div>
              <span className="game-tap-hint">
                <Icon name="keyboard" size={14} />
                Tap board for phone keys
              </span>
            </div>
          </div>
          <p className="game-footnote">
            <span>{hud.wpm} WPM</span>
            <span>{hud.accuracy}% accuracy</span>
            <span className="game-footnote__esc">Esc to pause</span>
          </p>
        </div>
      )}

      {phase === 'result' && outcome && (
        <div className="player-scroll result-scroll">
          <div className="result-card result-card--game card" data-testid="game-result">
            <div className="result-hero">
              <span className="result-badge">
                <Icon name={outcome.summary.isPersonalBest ? 'trophy' : 'rain'} size={16} />
                {meta.title} · {meta.kicker}
              </span>
              <h1 data-testid="game-result-headline">
                {outcome.summary.isPersonalBest
                  ? outcome.summary.previousBest > 0
                    ? 'New high score!'
                    : 'First run on the board.'
                  : outcome.summary.goalReached
                    ? 'Target cleared!'
                    : outcome.reason === 'lives'
                      ? 'The rain got through.'
                      : 'Time! Nice run.'}
              </h1>
              <p>
                {outcome.summary.isPersonalBest && outcome.summary.previousBest > 0
                  ? `You scored ${outcome.score} points, beating your previous best of ${outcome.summary.previousBest}.`
                  : outcome.summary.isPersonalBest
                    ? `You scored ${outcome.score} points on your first run. That’s the number to beat.`
                    : outcome.reason === 'lives'
                      ? `Three words reached the ground. Keep your eyes on the lowest word and try to stay calm under pressure.`
                      : outcome.summary.goalReached
                        ? `You cleared the ${meta.targetScore}-point target with ${outcome.cleared} words. Beautiful rhythm.`
                        : `You cleared ${outcome.cleared} words. Stay with the lowest word and build longer combos for a bigger score.`}
              </p>
              <div className="game-result-score">
                <span>Final score</span>
                <strong data-testid="game-result-score">{outcome.score}</strong>
                <em>{outcome.summary.goalReached ? `Target ${meta.targetScore} cleared` : `Target ${meta.targetScore} points`}</em>
              </div>
            </div>

            <div className="result-stats">
              <div className="result-stat">
                <span>Words per minute</span>
                <strong data-testid="game-result-wpm">{Math.round(outcome.metrics.wpm)}</strong>
                <em>{Math.round(outcome.metrics.accuracy)}% accuracy</em>
              </div>
              <div className="result-stat">
                <span>Words cleared</span>
                <strong>{outcome.cleared}</strong>
                <em>{outcome.metrics.correctChars} correct characters</em>
              </div>
              <div className="result-stat">
                <span>Best combo</span>
                <strong>{outcome.bestCombo}<small>×</small></strong>
                <em>{formatMult(outcome.bestCombo)} multiplier peak</em>
              </div>
              <div className="result-stat result-stat--xp">
                <span>Experience</span>
                <strong data-testid="game-result-xp">+{outcome.summary.xpGain}<small> XP</small></strong>
                <em>{outcome.summary.goalBonus > 0 ? `Includes +${outcome.summary.goalBonus} target bonus` : 'Reach the target for +20 XP'}</em>
              </div>
            </div>

            <div className="result-highlights">
              {outcome.summary.isPersonalBest && <span className="highlight-chip highlight-chip--lime"><Icon name="trophy" size={14} /> Personal best</span>}
              {outcome.summary.goalReached && <span className="highlight-chip"><Icon name="target" size={14} /> Target cleared</span>}
              <span className="highlight-chip"><Icon name="clock" size={14} /> {formatElapsed(outcome.metrics.durationSec)} played</span>
              <span className="highlight-chip"><Icon name="rain" size={14} /> {Math.round(outcome.metrics.accuracy)}% accuracy</span>
            </div>

            <div className="result-actions">
              <button type="button" className="btn btn--primary btn--lg" onClick={startGame} data-testid="play-again">
                <Icon name="refresh" size={18} />
                Play again
              </button>
              <a href="#/games" className="btn btn--ghost">Back to arcade</a>
              <a href="#/game/key-pop" className="btn btn--quiet">Try Key Pop</a>
            </div>
          </div>
        </div>
      )}

      {phase === 'paused' && (
        <div className="pause-overlay" role="dialog" aria-modal="true" aria-labelledby="rain-pause-title">
          <div className="pause-card">
            <span className="pause-card__icon"><Icon name="pause" size={24} /></span>
            <p className="eyebrow">Rain on hold</p>
            <h2 id="rain-pause-title">Game paused</h2>
            <p>The words and clock are frozen. Take a breath, then jump back in.</p>
            <div className="pause-card__actions">
              <button ref={resumeBtnRef} type="button" className="btn btn--primary" onClick={resumeGame}>
                <Icon name="play" size={17} />
                Resume game
              </button>
              <button type="button" className="btn btn--ghost" onClick={startGame}>
                <Icon name="refresh" size={16} />
                Restart game
              </button>
              <a href="#/games" className="btn btn--quiet">Back to arcade</a>
            </div>
          </div>
        </div>
      )}

      <input {...inputProps} />
    </div>
  );
}
