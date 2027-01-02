import { useEffect, useRef, useState } from 'react';
import type { GameResultSummary, Metrics } from '../../types';
import { GAME_META } from '../../lib/games';
import { computeMetrics } from '../../lib/metrics';
import { soundError, soundLifeLost, soundPop, soundSuccess } from '../../lib/sound';
import { scrollToTop } from '../../lib/typing';
import { useTypingInput } from '../../lib/useTypingInput';
import { useIntroStartKey } from '../../lib/useIntroStartKey';
import { useApp } from '../../state';
import { Icon } from '../../components/Icon';
import { StartHint } from '../../components/StartHint';
import { ThemeToggle } from '../../components/Shell';

type Phase = 'intro' | 'running' | 'paused' | 'result';
type EndReason = 'time' | 'lives';

interface Bubble {
  id: number;
  letter: string;
  x: number;
  y: number;
  speed: number;
  golden: boolean;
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

interface PopStats {
  score: number;
  lives: number;
  combo: number;
  bestCombo: number;
  pops: number;
  goldenPops: number;
  correctChars: number;
  correctKeys: number;
  totalKeys: number;
}

interface PopOutcome {
  metrics: Metrics;
  summary: GameResultSummary;
  score: number;
  pops: number;
  goldenPops: number;
  bestCombo: number;
  reason: EndReason;
}

const LETTER_BAG = 'EEEEAAAAIIIIOOOOUUUNNNRRRSSSTTTLLLCCCMMMPPPHHHGGGBBBFFFDDDWWWYYYKKKVVVXXXJJJQQQZZZ';
const POPUP_LIFETIME = 820;

function comboMultiplier(combo: number): number {
  return Math.min(3, 1 + Math.floor(combo / 5) * 0.5);
}

function formatMult(combo: number): string {
  const mult = comboMultiplier(combo);
  return Number.isInteger(mult) ? `×${mult}` : `×${mult.toFixed(1)}`;
}

function freshStats(lives: number): PopStats {
  return {
    score: 0,
    lives,
    combo: 0,
    bestCombo: 0,
    pops: 0,
    goldenPops: 0,
    correctChars: 0,
    correctKeys: 0,
    totalKeys: 0,
  };
}

function formatElapsed(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function KeyPop() {
  const { state, completeGame, updateSettings } = useApp();
  const meta = GAME_META['key-pop'];
  const bestBefore = state.gameBest['key-pop']?.score ?? 0;

  const [phase, setPhaseState] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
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
  const [outcome, setOutcome] = useState<PopOutcome | null>(null);

  const bubblesRef = useRef<Bubble[]>([]);
  const statsRef = useRef<PopStats>(freshStats(meta.lives));
  const elapsedRef = useRef(0);
  const bonusSecRef = useRef(0);
  const spawnTimerRef = useRef(0.9);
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

  function totalTime(): number {
    return meta.durationSec + bonusSecRef.current;
  }

  function makeBubble(progress: number, startY?: number): Bubble {
    seqRef.current += 1;
    return {
      id: seqRef.current,
      letter: LETTER_BAG[Math.floor(Math.random() * LETTER_BAG.length)],
      x: 11 + Math.random() * 78,
      y: startY ?? 106,
      speed: 19 + progress * 8.5 + Math.random() * 4.5,
      golden: Math.random() < 0.14,
    };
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
      timeLeft: Math.max(0, Math.ceil(totalTime() - elapsed)),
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
    bonusSecRef.current = 0;
    spawnTimerRef.current = 0.85;
    popupsRef.current = [];
    setPopups([]);
    setOutcome(null);
    setErrorPulse(false);
    setHitPulse(false);
    bubblesRef.current = [];
    const first = makeBubble(0, 94);
    const second = makeBubble(0, 68);
    const third = makeBubble(0, 40);
    bubblesRef.current = [first, second, third];
    setBubbles(bubblesRef.current);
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
    const elapsed = Math.max(0.5, Math.min(totalTime(), elapsedRef.current));
    const metrics = computeMetrics({
      correctChars: s.correctChars,
      correctKeys: s.correctKeys,
      totalKeys: s.totalKeys,
      startedAt: 0,
      endedAt: elapsed * 1000,
      problemKeys: [],
    });
    const summary = completeGame({ gameId: 'key-pop', metrics, score: s.score, words: s.pops });
    bubblesRef.current = [];
    setBubbles([]);
    setOutcome({
      metrics,
      summary,
      score: s.score,
      pops: s.pops,
      goldenPops: s.goldenPops,
      bestCombo: s.bestCombo,
      reason,
    });
    pushHud(true);
    applyPhase('result');
    soundSuccess(state.settings.sound);
    scrollToTop();
  }

  function handleChar(raw: string) {
    for (const rawChar of Array.from(raw)) {
      if (phaseRef.current !== 'running') return;
      const ch = rawChar.toUpperCase();
      if (ch.length !== 1 || ch < 'A' || ch > 'Z') continue;
      if (finishedRef.current) return;
      const s = statsRef.current;
      s.totalKeys += 1;
      const matching = bubblesRef.current.filter((b) => b.letter === ch);
      if (!matching.length) {
        s.combo = 0;
        pulseError();
        soundError(state.settings.sound);
        pushHud(true);
        continue;
      }
      matching.sort((a, b) => a.y - b.y);
      const target = matching[0];
      bubblesRef.current = bubblesRef.current.filter((b) => b.id !== target.id);
      setBubbles(bubblesRef.current);
      s.correctKeys += 1;
      s.correctChars += 5;
      s.combo += 1;
      s.bestCombo = Math.max(s.bestCombo, s.combo);
      s.pops += 1;
      s.goldenPops += target.golden ? 1 : 0;
      if (target.golden) bonusSecRef.current = Math.min(12, bonusSecRef.current + 1.5);
      const points = Math.round((target.golden ? 30 : 10) * comboMultiplier(s.combo));
      s.score += points;
      soundPop(state.settings.sound, target.golden);
      addPopup(
        Math.min(82, Math.max(16, target.x)),
        Math.max(10, target.y),
        target.golden ? `+${points} · +1.5s` : `+${points}`,
        target.golden ? 'golden' : 'pop',
      );
      pushHud(true);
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

  useEffect(() => {
    if (phase !== 'running') return;
    let raf = 0;
    let last = performance.now();
    const frame = (ts: number) => {
      if (phaseRef.current !== 'running') return;
      const dt = Math.min(0.05, Math.max(0, (ts - last) / 1000));
      last = ts;
      elapsedRef.current += dt;

      if (elapsedRef.current >= totalTime()) {
        elapsedRef.current = totalTime();
        finishGame('time');
        return;
      }

      const progress = Math.min(1, elapsedRef.current / meta.durationSec);
      const s = statsRef.current;
      let escaped = 0;
      let escapedX = 50;
      const moved: Bubble[] = [];
      for (const bubble of bubblesRef.current) {
        const nextY = bubble.y - bubble.speed * dt;
        if (nextY <= -6) {
          escaped += 1;
          escapedX = bubble.x;
        } else {
          moved.push({ ...bubble, y: nextY });
        }
      }

      if (escaped > 0) {
        s.lives = Math.max(0, s.lives - escaped);
        s.combo = 0;
        addPopup(Math.min(80, Math.max(20, escapedX)), 8, 'Missed!', 'miss');
        pulseHit();
        soundLifeLost(state.settings.sound);
        if (s.lives <= 0) {
          bubblesRef.current = moved;
          setBubbles(moved);
          pushHud(true);
          finishGame('lives');
          return;
        }
      }

      spawnTimerRef.current -= dt;
      if (spawnTimerRef.current <= 0) {
        moved.push(makeBubble(progress));
        spawnTimerRef.current = Math.max(0.5, 0.92 - progress * 0.4) + (Math.random() * 0.22 - 0.11);
      }
      bubblesRef.current = moved;
      setBubbles(moved);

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
    <div className={`player game-player game-player--pop player--${phase}`}>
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
                  <Icon name="bubble" size={14} />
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
                <span className="lesson-intro__meta">45 seconds + golden time · 3 lives · score target {meta.targetScore}</span>
              </div>
              <StartHint />
              <p className="lesson-intro__stop-note">
                <Icon name="gamepad" size={15} />
                Physical or USB keyboard? Just press the matching letter. Phone keyboard? Tap the board once. Press Esc to pause.
              </p>
            </section>

            <aside className="game-intro__side">
              <div className="game-art game-art--pop" aria-hidden="true">
                <span className="pop-art-bubble" style={{ left: '20%', top: '58%' }}>K</span>
                <span className="pop-art-bubble pop-art-bubble--lime" style={{ left: '52%', top: '30%' }}>E</span>
                <span className="pop-art-bubble pop-art-bubble--gold" style={{ left: '76%', top: '62%' }}>Y</span>
                <span className="pop-art-bubble pop-art-bubble--coral" style={{ left: '36%', top: '18%' }}>P</span>
              </div>
              <section className="card game-best-card">
                <span className="eyebrow">Your best</span>
                <div className="test-best__number">
                  <strong>{bestBefore || '—'}</strong>
                  <span>points</span>
                </div>
                <p>
                  {bestBefore >= meta.targetScore
                    ? 'Target cleared. Golden bubbles are the secret to a monster score.'
                    : 'Pop every bubble before it floats away, and chase the golden ones for triple points.'}
                </p>
              </section>
              <div className="intro-otg">
                <Icon name="usb" size={18} />
                <p>No mouse or touch tapping needed — every bubble is popped straight from your keyboard.</p>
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
            aria-label="Key Pop game board. Press the letter on a rising bubble. Tap to use your phone keyboard."
            tabIndex={-1}
          >
            <div className="game-board game-board--pop">
              {bubbles.map((bubble) => (
                <span
                  key={bubble.id}
                  className={`pop-bubble${bubble.golden ? ' is-golden' : ''}`}
                  data-letter={bubble.letter}
                  style={{ left: `${bubble.x}%`, top: `${bubble.y}%` }}
                >
                  {bubble.letter}
                </span>
              ))}
              {popups.map((popup) => (
                <span
                  key={popup.id}
                  className={`game-popup game-popup--${popup.kind}`}
                  style={{ left: `${popup.x}%`, top: `${popup.y}%` }}
                >
                  {popup.text}
                </span>
              ))}
              <div className="game-buffer game-buffer--pop" aria-live="polite">
                <span className="game-buffer__empty">Pop the letters before they float away…</span>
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
                <Icon name={outcome.summary.isPersonalBest ? 'trophy' : 'bubble'} size={16} />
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
                      ? 'They floated away.'
                      : 'Time! Nice popping.'}
              </h1>
              <p>
                {outcome.summary.isPersonalBest && outcome.summary.previousBest > 0
                  ? `You scored ${outcome.score} points, beating your previous best of ${outcome.summary.previousBest}.`
                  : outcome.summary.isPersonalBest
                    ? `You scored ${outcome.score} points on your first run. That’s the number to beat.`
                    : outcome.reason === 'lives'
                      ? 'Three bubbles escaped past the top. Scan the whole board and pop the highest bubble first.'
                      : outcome.summary.goalReached
                        ? `You cleared the ${meta.targetScore}-point target, popping ${outcome.pops} bubbles. Lovely rhythm.`
                        : `You popped ${outcome.pops} bubbles. Golden bubbles are worth triple — chase them and keep your accuracy high.`}
              </p>
              <div className="game-result-score">
                <span>Final score</span>
                <strong data-testid="game-result-score">{outcome.score}</strong>
                <em>{outcome.summary.goalReached ? `Target ${meta.targetScore} cleared` : `Target ${meta.targetScore} points`}</em>
              </div>
            </div>

            <div className="result-stats">
              <div className="result-stat">
                <span>Bubbles popped</span>
                <strong data-testid="game-result-pops">{outcome.pops}</strong>
                <em>{outcome.goldenPops} golden {outcome.goldenPops === 1 ? 'bubble' : 'bubbles'}</em>
              </div>
              <div className="result-stat">
                <span>Words per minute</span>
                <strong data-testid="game-result-wpm">{Math.round(outcome.metrics.wpm)}</strong>
                <em>{Math.round(outcome.metrics.accuracy)}% accuracy</em>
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
              <span className="highlight-chip"><Icon name="bubble" size={14} /> {Math.round(outcome.metrics.accuracy)}% accuracy</span>
            </div>

            <div className="result-actions">
              <button type="button" className="btn btn--primary btn--lg" onClick={startGame} data-testid="play-again">
                <Icon name="refresh" size={18} />
                Play again
              </button>
              <a href="#/games" className="btn btn--ghost">Back to arcade</a>
              <a href="#/game/word-rain" className="btn btn--quiet">Try Word Rain</a>
            </div>
          </div>
        </div>
      )}

      {phase === 'paused' && (
        <div className="pause-overlay" role="dialog" aria-modal="true" aria-labelledby="pop-pause-title">
          <div className="pause-card">
            <span className="pause-card__icon"><Icon name="pause" size={24} /></span>
            <p className="eyebrow">Bubbles on hold</p>
            <h2 id="pop-pause-title">Game paused</h2>
            <p>Everything is frozen right where you left it. Take a breath, then get back to popping.</p>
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
