import type { GameId } from '../types';
import { useApp } from '../state';
import { GAME_IDS, GAME_META } from '../lib/games';
import { sessionsOfKind } from '../lib/stats';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';

const GAME_ICON: Record<GameId, IconName> = {
  'word-rain': 'rain',
  'key-pop': 'bubble',
};

function formatScore(n: number): string {
  return n.toLocaleString('en-US');
}

function GameArt({ id }: { id: GameId }) {
  if (id === 'word-rain') {
    return (
      <div className="game-art game-art--rain game-art--card" aria-hidden="true">
        <span className="game-art__word" style={{ left: '8%', top: '16%' }}>garden</span>
        <span className="game-art__word is-active" style={{ left: '40%', top: '44%' }}>
          pl<span>ay</span>
        </span>
        <span className="game-art__word" style={{ left: '16%', top: '72%' }}>mint</span>
        <span className="game-art__word" style={{ left: '64%', top: '26%' }}>focus</span>
        <span className="game-art__drop" style={{ left: '26%', top: '36%' }} />
        <span className="game-art__drop" style={{ left: '70%', top: '60%' }} />
        <span className="game-art__drop" style={{ left: '86%', top: '22%' }} />
        <span className="game-art__drop" style={{ left: '52%', top: '76%' }} />
      </div>
    );
  }
  return (
    <div className="game-art game-art--pop game-art--card" aria-hidden="true">
      <span className="pop-art-bubble" style={{ left: '16%', top: '56%' }}>K</span>
      <span className="pop-art-bubble pop-art-bubble--lime" style={{ left: '48%', top: '26%' }}>E</span>
      <span className="pop-art-bubble pop-art-bubble--gold" style={{ left: '72%', top: '58%' }}>Y</span>
      <span className="pop-art-bubble pop-art-bubble--coral" style={{ left: '34%', top: '16%' }}>P</span>
      <span className="pop-art-bubble pop-art-bubble--ghost" style={{ left: '64%', top: '12%' }}>R</span>
    </div>
  );
}

export function GamesView() {
  const { state } = useApp();
  const gameSessions = sessionsOfKind(state, 'game');
  const bestScore = Math.max(0, ...Object.values(state.gameBest).map((g) => g.score));
  const bestGameWpm = gameSessions.reduce((best, s) => Math.max(best, s.wpm), 0);

  return (
    <div className="games-page page">
      <section className="page-hero page-hero--games">
        <div className="page-hero__copy">
          <p className="eyebrow eyebrow--lime">Keystra arcade</p>
          <h1>
            Play your way to
            <br />
            <span>faster fingers.</span>
          </h1>
          <p className="page-hero__sub">
            Two short keyboard games that train real typing skills: spotting words at a glance, keeping a combo alive, and
            finding keys without looking. Sixty seconds is all you need.
          </p>
          <div className="page-hero__actions">
            <a href="#/game/word-rain" className="btn btn--coral btn--lg" data-testid="games-hero-rain">
              <Icon name="rain" size={18} />
              Play Word Rain
            </a>
            <a href="#/game/key-pop" className="btn btn--hero-quiet">
              <Icon name="bubble" size={18} />
              Play Key Pop
            </a>
          </div>
          <dl className="page-hero__stats">
            <div>
              <dt>Games played</dt>
              <dd>{gameSessions.length}</dd>
            </div>
            <div>
              <dt>High score</dt>
              <dd>{bestScore > 0 ? formatScore(bestScore) : '—'}</dd>
            </div>
            <div>
              <dt>Best game WPM</dt>
              <dd>{bestGameWpm > 0 ? Math.round(bestGameWpm) : '—'}</dd>
            </div>
          </dl>
        </div>
        <div className="page-hero__art page-hero__art--games" aria-hidden="true">
          <div className="arcade-marquee">
            <span className="arcade-marquee__row arcade-marquee__row--1">
              <b>R</b><b>A</b><b>I</b><b>N</b>
            </span>
            <span className="arcade-marquee__row arcade-marquee__row--2">
              <b>P</b><b>O</b><b>P</b>
            </span>
            <span className="arcade-marquee__badge">PLAY</span>
          </div>
        </div>
      </section>

      <div className="arcade-grid">
        {GAME_IDS.map((id) => {
          const meta = GAME_META[id];
          const best = state.gameBest[id];
          const played = gameSessions.filter((s) => s.gameId === id).length;
          const cleared = Boolean(best && best.score >= meta.targetScore);
          return (
            <article key={id} className={`card arcade-card arcade-card--${id}`} aria-labelledby={`arcade-${id}-title`}>
              <div className="arcade-card__visual">
                <GameArt id={id} />
                <span className="arcade-card__tag">
                  <Icon name={GAME_ICON[id]} size={14} />
                  {meta.kicker}
                </span>
              </div>
              <div className="arcade-card__body">
                <div className="arcade-card__head">
                  <div>
                    <span className="eyebrow">{meta.kicker}</span>
                    <h2 id={`arcade-${id}-title`}>{meta.title}</h2>
                  </div>
                  <span className={`arcade-card__status${cleared ? ' is-cleared' : ''}`}>
                    <Icon name={cleared ? 'trophy' : 'target'} size={14} />
                    {cleared ? 'Target cleared' : `Target ${meta.targetScore}`}
                  </span>
                </div>
                <p className="arcade-card__tagline">{meta.tagline}</p>
                <p className="arcade-card__desc">{meta.description}</p>

                <ul className="arcade-card__rules">
                  {meta.rules.slice(0, 3).map((rule) => (
                    <li key={rule}>
                      <Icon name="check" size={14} />
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>

                <div className="arcade-card__foot">
                  <div className="arcade-card__best">
                    <span>Your best</span>
                    <strong>{best ? formatScore(best.score) : '—'}</strong>
                    <em>{played > 0 ? `${played} ${played === 1 ? 'run' : 'runs'} played` : 'Not played yet'}</em>
                  </div>
                  <a href={`#/game/${id}`} className="btn btn--primary btn--lg" data-testid={`play-${id}`}>
                    <Icon name="play" size={17} />
                    Play {meta.title}
                    <Icon name="arrow-right" size={18} />
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <div className="arcade-notes">
        <section className="card arcade-note">
          <span className="arcade-note__icon arcade-note__icon--lime">
            <Icon name="flame" size={20} />
          </span>
          <div>
            <strong>Combos multiply everything</strong>
            <p>Every five clean hits in a row raises your multiplier, up to ×3. One wrong key resets it, so accuracy pays.</p>
          </div>
        </section>
        <section className="card arcade-note">
          <span className="arcade-note__icon arcade-note__icon--coral">
            <Icon name="spark" size={20} />
          </span>
          <div>
            <strong>Bonus XP for targets and bests</strong>
            <p>Reach the target score for +20 XP and set a new personal best for another +15 XP. Every game counts toward your daily goal.</p>
          </div>
        </section>
        <section className="card arcade-note">
          <span className="arcade-note__icon arcade-note__icon--blue">
            <Icon name="usb" size={20} />
          </span>
          <div>
            <strong>Any keyboard plays</strong>
            <p>Type on a laptop, plug a USB OTG keyboard into your phone, or tap the board once to use your phone’s own keyboard.</p>
          </div>
        </section>
      </div>
    </div>
  );
}
