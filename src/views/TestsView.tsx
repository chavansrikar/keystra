import { useState } from 'react';
import type { TestCategory } from '../types';
import { useApp } from '../state';
import { TEST_CATEGORIES, TEST_DURATIONS, testCategoryMeta } from '../lib/typing';
import { formatRelativeDay, personalBest, sessionsOfKind } from '../lib/stats';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';

const CATEGORY_ICON: Record<TestCategory, IconName> = {
  everyday: 'book',
  passages: 'layers',
  numbers: 'hash',
};

export function TestsView() {
  const { state } = useApp();
  const [durationSec, setDurationSec] = useState(60);
  const [category, setCategory] = useState<TestCategory>('everyday');

  const meta = testCategoryMeta(category);
  const bestForPick = personalBest(state, category, durationSec);
  const categoryBest = personalBest(state, category);
  const recentTests = sessionsOfKind(state, 'test', 8);
  const totalTests = state.sessions.filter((s) => s.kind === 'test').length;
  const bestEver = personalBest(state);
  const duration = TEST_DURATIONS.find((d) => d.sec === durationSec) ?? TEST_DURATIONS[1];
  const attemptsForPick = state.sessions.filter(
    (s) => s.kind === 'test' && s.testMode === category && s.testDuration === durationSec,
  ).length;

  return (
    <div className="tests-page page">
      <section className="page-hero page-hero--tests">
        <div className="page-hero__copy">
          <p className="eyebrow eyebrow--lime">Speed tests</p>
          <h1>
            Find your true
            <br />
            <span>typing speed.</span>
          </h1>
          <p className="page-hero__sub">
            Pick a length and a text style, then type until the clock runs out. Every attempt is saved on this device, so you
            can watch your personal best climb.
          </p>
          <div className="page-hero__actions">
            <a href={`#/test/${durationSec}/${category}`} className="btn btn--lime btn--lg" data-testid="tests-hero-start">
              <Icon name="bolt" size={18} />
              Start {duration.label} test
              <Icon name="arrow-right" size={18} />
            </a>
            <a href="#/progress" className="btn btn--hero-quiet">
              <Icon name="chart" size={17} />
              View progress
            </a>
          </div>
          <dl className="page-hero__stats">
            <div>
              <dt>Personal best</dt>
              <dd>{bestEver > 0 ? `${bestEver} WPM` : '—'}</dd>
            </div>
            <div>
              <dt>Tests taken</dt>
              <dd>{totalTests}</dd>
            </div>
            <div>
              <dt>Longest run</dt>
              <dd>3 min</dd>
            </div>
          </dl>
        </div>
        <div className="page-hero__art page-hero__art--tests" aria-hidden="true">
          <div className="speedo">
            <div className="speedo__dial">
              <svg viewBox="0 0 200 120">
                <path d="M20 110a80 80 0 0 1 160 0" className="speedo__track" />
                <path d="M20 110a80 80 0 0 1 160 0" className="speedo__value" pathLength={100} strokeDasharray="72 100" />
                <circle cx="100" cy="110" r="7" className="speedo__hub" />
                <line x1="100" y1="110" x2="154" y2="56" className="speedo__needle" />
              </svg>
              <div className="speedo__readout">
                <strong>{bestEver || 62}</strong>
                <span>WPM</span>
              </div>
            </div>
            <div className="speedo__chips">
              {TEST_DURATIONS.map((d) => (
                <span key={d.sec} className={d.sec === durationSec ? 'is-on' : ''}>
                  {d.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="tests-layout">
        <section className="card test-builder" aria-labelledby="builder-title">
          <header className="card-heading">
            <div>
              <span className="eyebrow">Test builder</span>
              <h2 id="builder-title">Build your next run</h2>
            </div>
            <span className="muted-pill">{duration.label} · {meta.title}</span>
          </header>

          <div className="builder-block">
            <span className="field__label">1 · Choose a length</span>
            <div className="duration-grid" role="group" aria-label="Test length">
              {TEST_DURATIONS.map((d) => (
                <button
                  key={d.sec}
                  type="button"
                  className={`duration-card${durationSec === d.sec ? ' is-selected' : ''}`}
                  aria-pressed={durationSec === d.sec}
                  onClick={() => setDurationSec(d.sec)}
                  data-testid={`duration-${d.sec}`}
                >
                  <strong>{d.label}</strong>
                  <span>{d.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="builder-block">
            <span className="field__label">2 · Choose a text style</span>
            <div className="category-grid" role="group" aria-label="Text style">
              {TEST_CATEGORIES.map((c) => {
                const selected = category === c.id;
                const best = personalBest(state, c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`category-card category-card--${c.id}${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setCategory(c.id)}
                    data-testid={`category-${c.id}`}
                  >
                    <span className="category-card__top">
                      <span className="category-card__icon">
                        <Icon name={CATEGORY_ICON[c.id]} size={18} />
                      </span>
                      <span className="category-card__best">{best > 0 ? `${best} WPM best` : 'No best yet'}</span>
                      <span className="category-card__radio" aria-hidden="true">
                        {selected && <Icon name="check" size={13} />}
                      </span>
                    </span>
                    <strong>{c.title}</strong>
                    <span className="category-card__desc">{c.description}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="builder-summary">
            <div className="builder-summary__sample">
              <span className="field__label">Sample text</span>
              <p>{meta.sample}</p>
            </div>
            <div className="builder-summary__best">
              <div>
                <span>{duration.label} · {meta.title}</span>
                <strong>{bestForPick > 0 ? `${bestForPick} WPM` : 'First attempt'}</strong>
                <em>
                  {bestForPick > 0
                    ? `${attemptsForPick} ${attemptsForPick === 1 ? 'attempt' : 'attempts'} · category best ${categoryBest} WPM`
                    : 'Your first run sets the mark.'}
                </em>
              </div>
              <a href={`#/test/${durationSec}/${category}`} className="btn btn--primary btn--lg" data-testid="builder-start">
                <Icon name="play" size={18} />
                Start test
                <Icon name="arrow-right" size={18} />
              </a>
            </div>
          </div>
        </section>

        <aside className="tests-side">
          <section className="card best-card" aria-labelledby="best-title">
            <div className="card-heading">
              <h2 id="best-title">Category bests</h2>
              <span className="muted">WPM</span>
            </div>
            <ul className="best-list">
              {TEST_CATEGORIES.map((c) => {
                const best = personalBest(state, c.id);
                const attempts = state.sessions.filter((s) => s.kind === 'test' && s.testMode === c.id).length;
                const isActive = category === c.id;
                return (
                  <li key={c.id} className={isActive ? 'is-active' : ''}>
                    <span className={`best-list__icon best-list__icon--${c.id}`}>
                      <Icon name={CATEGORY_ICON[c.id]} size={17} />
                    </span>
                    <div className="best-list__main">
                      <strong>{c.title}</strong>
                      <span>{attempts > 0 ? `${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}` : 'Not tried yet'}</span>
                    </div>
                    <span className="best-list__score">{best > 0 ? best : '—'}</span>
                    <a
                      href={`#/test/60/${c.id}`}
                      className="best-list__go"
                      aria-label={`Start a ${c.title} test`}
                      onClick={() => setCategory(c.id)}
                    >
                      <Icon name="arrow-up-right" size={15} />
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="card test-scoring" aria-labelledby="scoring-title">
            <h2 id="scoring-title">How scoring works</h2>
            <ul className="scoring-list">
              <li>
                <span className="scoring-list__num">1</span>
                <div>
                  <strong>WPM = correct characters ÷ 5 ÷ minutes</strong>
                  <p>Only characters you get right count toward your speed.</p>
                </div>
              </li>
              <li>
                <span className="scoring-list__num">2</span>
                <div>
                  <strong>Accuracy = correct keys ÷ all keys</strong>
                  <p>Mistakes never stop the clock in a test, so keep your rhythm.</p>
                </div>
              </li>
              <li>
                <span className="scoring-list__num">3</span>
                <div>
                  <strong>Bonuses: +20 XP for 95% accuracy</strong>
                  <p>Beat your category best for another +20 XP. Pause with Esc whenever you need.</p>
                </div>
              </li>
            </ul>
          </section>

          <div className="intro-otg">
            <Icon name="usb" size={18} />
            <p>
              Tests work with any keyboard — laptop, USB OTG on your phone, or your phone’s on-screen keyboard. Tap the text
              once the test starts to bring up phone keys.
            </p>
          </div>
        </aside>
      </div>

      <section className="card recent-card" aria-labelledby="recent-tests-title">
        <div className="card-heading">
          <div>
            <span className="eyebrow">History</span>
            <h2 id="recent-tests-title">Recent test runs</h2>
          </div>
          {recentTests.length > 0 && (
            <a href="#/progress" className="text-link">
              Full progress <Icon name="arrow-up-right" size={13} />
            </a>
          )}
        </div>
        {recentTests.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state__icon">
              <Icon name="bolt" size={24} />
            </span>
            <div>
              <strong>No tests yet.</strong>
              <p>Your first run sets your baseline. A 30-second burst is a great place to start.</p>
            </div>
            <a href="#/test/30/everyday" className="btn btn--dark btn--sm">
              Try a 30-second test
              <Icon name="arrow-right" size={15} />
            </a>
          </div>
        ) : (
          <ul className="session-list">
            {recentTests.map((session) => (
              <li key={session.id} className="session-row">
                <span className="session-row__icon session-row__icon--test">
                  <Icon name="bolt" size={17} />
                </span>
                <div className="session-row__main">
                  <strong>{session.title}</strong>
                  <span>
                    {session.subtitle ?? 'Timed test'} · {formatRelativeDay(session.timestamp)}
                  </span>
                </div>
                <div className="session-row__metric">
                  <strong>{Math.round(session.wpm)}</strong>
                  <span>WPM</span>
                </div>
                <div className="session-row__metric">
                  <strong>{Math.round(session.accuracy)}%</strong>
                  <span>accuracy</span>
                </div>
                <div className="session-row__xp">+{session.xp} XP</div>
                <a
                  href={`#/test/${session.testDuration ?? 60}/${session.testMode ?? 'everyday'}`}
                  className="session-row__go"
                  aria-label={`Retry ${session.title}`}
                >
                  <Icon name="refresh" size={16} />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
