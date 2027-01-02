import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state';
import { Icon } from '../components/Icon';
import { LESSON_BY_ID } from '../data/catalog';
import { ApiError, apiAdminHistory, apiAdminOverview, apiAvailable } from '../lib/api';
import type { AdminHistory, AdminOverview } from '../lib/api';
import { formatLongMinutes } from '../lib/stats';

const VERCEL_APP = 'https://keystra-typing.vercel.app';

type OverviewState = 'idle' | 'loading' | 'ready' | 'error' | 'unauthenticated' | 'forbidden' | 'unavailable';

function formatDateTime(ts: number | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function initialOf(name: string, email: string): string {
  return ((name || email || '?').trim().charAt(0) || '?').toUpperCase();
}

function keyLabel(key: string): string {
  if (key === ' ') return 'Space';
  if (key.length === 1 && /[a-z]/i.test(key)) return key.toUpperCase();
  return key;
}

export function AdminView() {
  const { authStatus, user } = useApp();
  const [state, setState] = useState<OverviewState>('idle');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<AdminHistory | null>(null);
  const [historyState, setHistoryState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [historyError, setHistoryError] = useState('');
  const [historyTick, setHistoryTick] = useState(0);

  const isAdmin = authStatus === 'authenticated' && Boolean(user?.isAdmin);
  const adminId = user?.id ?? '';

  useEffect(() => {
    if (!isAdmin) return undefined;
    if (!apiAvailable()) {
      setState('unavailable');
      return undefined;
    }
    let cancelled = false;
    setState('loading');
    setError('');
    (async () => {
      try {
        const data = await apiAdminOverview();
        if (cancelled) return;
        setOverview(data);
        setState('ready');
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError) {
          if (err.status === 401) {
            setState('unauthenticated');
            return;
          }
          if (err.status === 403) {
            setState('forbidden');
            return;
          }
          if (err.unavailable) {
            setState('unavailable');
            return;
          }
          setError(err.message);
        } else {
          setError('Could not load the admin overview.');
        }
        setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, adminId, reloadTick]);

  useEffect(() => {
    if (!isAdmin || !selectedId) return undefined;
    let cancelled = false;
    setHistoryState('loading');
    setHistoryError('');
    (async () => {
      try {
        const data = await apiAdminHistory(selectedId);
        if (cancelled) return;
        setHistory(data);
        setHistoryState('ready');
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          setState('unauthenticated');
          return;
        }
        setHistoryError(err instanceof Error ? err.message : 'Could not load this learner’s history.');
        setHistoryState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, selectedId, historyTick]);

  const filtered = useMemo(() => {
    if (!overview) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return overview.users;
    return overview.users.filter((row) => `${row.name} ${row.email}`.toLowerCase().includes(needle));
  }, [overview, query]);

  function selectLearner(id: string) {
    if (id === selectedId) return;
    setSelectedId(id);
    setHistory(null);
    setHistoryState('loading');
    setHistoryError('');
  }

  const selectedSummary = overview?.users.find((row) => row.id === selectedId) ?? history?.user ?? null;

  const troubleKeys = useMemo(() => {
    if (!history) return [];
    return Object.entries(history.progress.keyErrors)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
  }, [history]);

  const lessonRows = useMemo(() => {
    if (!history) return [];
    return Object.entries(history.progress.lessons)
      .sort((a, b) => b[1].lastAt - a[1].lastAt)
      .slice(0, 12)
      .map(([id, record]) => ({ id, title: LESSON_BY_ID[id]?.title ?? id, record }));
  }, [history]);

  return (
    <div className="admin-page page" data-testid="admin-page">
      <header className="page-heading">
        <p className="eyebrow">Admin console</p>
        <h1>Everyone’s practice, at a glance.</h1>
        <p className="page-heading__sub">
          Signed-in learners and their synced typing history, read from the private cloud store. Only site admins can open
          this page.
        </p>
      </header>

      {(authStatus === 'checking' || (isAdmin && (state === 'idle' || state === 'loading'))) && (
        <section className="card admin-card admin-state" aria-busy="true" aria-live="polite">
          <span className="admin-spinner" aria-hidden="true" />
          <div>
            <h2>Loading learners…</h2>
            <p>Fetching the account overview from the private store.</p>
          </div>
        </section>
      )}

      {authStatus === 'unavailable' && (
        <section className="card admin-card admin-state" data-testid="admin-unavailable">
          <span className="admin-state__icon"><Icon name="lock" size={20} /></span>
          <div>
            <h2>The admin console needs the hosted app.</h2>
            <p>This static copy has no backend. Open the admin console on the Vercel-hosted Keystra to review synced accounts.</p>
            <a className="btn btn--primary" href={`${VERCEL_APP}/#/admin`}>
              Open hosted admin console
              <Icon name="arrow-up-right" size={16} />
            </a>
          </div>
        </section>
      )}

      {(authStatus === 'anonymous' || (isAdmin && state === 'unauthenticated')) && (
        <section className="card admin-card admin-state" data-testid="admin-unauthenticated">
          <span className="admin-state__icon"><Icon name="lock" size={20} /></span>
          <div>
            <h2>Admin sign-in required.</h2>
            <p>Sign in with an administrator account to review learners and their synced histories.</p>
            <a className="btn btn--primary" href="#/account">
              Go to Account
              <Icon name="arrow-right" size={16} />
            </a>
          </div>
        </section>
      )}

      {authStatus === 'authenticated' && user && !user.isAdmin && (
        <section className="card admin-card admin-state" data-testid="admin-forbidden">
          <span className="admin-state__icon"><Icon name="lock" size={20} /></span>
          <div>
            <h2>Admin access only.</h2>
            <p>Your account doesn’t have admin permissions. Your own progress and history are waiting for you in Progress.</p>
            <div className="admin-state__actions">
              <a className="btn btn--primary" href="#/progress">
                View my progress
              </a>
              <a className="btn btn--ghost" href="#/account">
                Account &amp; sync
              </a>
            </div>
          </div>
        </section>
      )}

      {isAdmin && state === 'forbidden' && (
        <section className="card admin-card admin-state" data-testid="admin-forbidden">
          <span className="admin-state__icon"><Icon name="lock" size={20} /></span>
          <div>
            <h2>Admin access only.</h2>
            <p>This account doesn’t have admin permissions.</p>
            <a className="btn btn--ghost" href="#/progress">
              Back to my progress
            </a>
          </div>
        </section>
      )}

      {isAdmin && state === 'unavailable' && (
        <section className="card admin-card admin-state" data-testid="admin-unavailable">
          <span className="admin-state__icon"><Icon name="lock" size={20} /></span>
          <div>
            <h2>Admin data isn’t available right now.</h2>
            <p>The cloud store could not be reached from this address.</p>
            <a className="btn btn--primary" href={`${VERCEL_APP}/#/admin`}>
              Open hosted admin console
              <Icon name="arrow-up-right" size={16} />
            </a>
          </div>
        </section>
      )}

      {isAdmin && state === 'error' && (
        <section className="card admin-card admin-state admin-state--error" data-testid="admin-error" role="alert">
          <span className="admin-state__icon"><Icon name="alert" size={20} /></span>
          <div>
            <h2>Couldn’t load the admin overview.</h2>
            <p>{error || 'Something went wrong while reading accounts.'}</p>
            <button type="button" className="btn btn--primary" onClick={() => setReloadTick((tick) => tick + 1)}>
              <Icon name="refresh" size={16} />
              Try again
            </button>
          </div>
        </section>
      )}

      {isAdmin && state === 'ready' && overview && (
        <>
          <div className="admin-totals" aria-label="Totals across all learners">
            <div className="admin-total">
              <span>Learners</span>
              <strong data-testid="admin-total-users">{overview.totals.users}</strong>
            </div>
            <div className="admin-total">
              <span>Sessions</span>
              <strong>{overview.totals.sessions}</strong>
            </div>
            <div className="admin-total">
              <span>Lessons completed</span>
              <strong>{overview.totals.lessonsCompleted}</strong>
            </div>
            <div className="admin-total">
              <span>Total XP</span>
              <strong>{overview.totals.totalXp.toLocaleString()}</strong>
            </div>
            <div className="admin-total">
              <span>Active learners</span>
              <strong>{overview.totals.activeLearners}</strong>
            </div>
          </div>

          <div className="admin-grid">
            <section className="card admin-users" aria-labelledby="admin-users-title">
              <div className="card-heading">
                <div>
                  <span className="eyebrow">Accounts</span>
                  <h2 id="admin-users-title">All learners</h2>
                </div>
                <span className="muted-pill">
                  {filtered.length} of {overview.users.length}
                </span>
              </div>

              <label className="field admin-search" htmlFor="admin-search">
                <span className="field__label">Search learners</span>
                <span className="field__control">
                  <Icon name="user" size={17} />
                  <input
                    id="admin-search"
                    data-testid="admin-search"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Name or email"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </span>
              </label>

              {overview.users.length === 0 ? (
                <p className="admin-empty">No learners have created accounts yet.</p>
              ) : filtered.length === 0 ? (
                <p className="admin-empty">No learners match “{query.trim()}”.</p>
              ) : (
                <ul className="admin-user-list">
                  {filtered.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        className={`admin-user-row${selectedId === row.id ? ' is-selected' : ''}`}
                        onClick={() => selectLearner(row.id)}
                        aria-pressed={selectedId === row.id}
                        data-testid="admin-user-row"
                      >
                        <span className="admin-user-row__avatar" aria-hidden="true">
                          {initialOf(row.name, row.email)}
                        </span>
                        <span className="admin-user-row__who">
                          <strong>
                            {row.name || row.email}
                            {row.isAdmin && <em className="admin-badge">Admin</em>}
                          </strong>
                          <span>{row.email}</span>
                        </span>
                        <span className="admin-user-row__stats">
                          <span><strong>{row.xp.toLocaleString()}</strong> XP</span>
                          <span><strong>{row.lessonsCompleted}</strong> lessons</span>
                          <span><strong>{row.bestWpm}</strong> best WPM</span>
                        </span>
                        <span className="admin-user-row__go" aria-hidden="true">
                          <Icon name="chevron-right" size={16} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card admin-history" aria-labelledby="admin-history-title" aria-live="polite">
              <div className="card-heading">
                <div>
                  <span className="eyebrow">Learner history</span>
                  <h2 id="admin-history-title">{selectedSummary ? selectedSummary.name || selectedSummary.email : 'Choose a learner'}</h2>
                </div>
                {selectedSummary && (
                  <span className="muted-pill">{selectedSummary.email}</span>
                )}
              </div>

              {!selectedId && (
                <div className="admin-history__empty">
                  <span className="admin-history__empty-icon"><Icon name="chart" size={22} /></span>
                  <p>Select a learner from the list to review their synced sessions, lesson records and trouble keys.</p>
                </div>
              )}

              {selectedId && historyState === 'loading' && (
                <div className="admin-history__empty" aria-busy="true">
                  <span className="admin-spinner admin-spinner--sm" aria-hidden="true" />
                  <p>Loading synced history…</p>
                </div>
              )}

              {selectedId && historyState === 'error' && (
                <div className="admin-history__error" role="alert">
                  <p>{historyError || 'Could not load this learner’s history.'}</p>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => setHistoryTick((tick) => tick + 1)}>
                    <Icon name="refresh" size={15} />
                    Try again
                  </button>
                </div>
              )}

              {selectedId && historyState === 'ready' && history && history.user.id === selectedId && (
                <div className="admin-history__body" data-testid="admin-history">
                  <div className="admin-history__meta">
                    <div className="admin-history__person">
                      <span className="admin-avatar admin-avatar--lg" aria-hidden="true">
                        {initialOf(history.user.name, history.user.email)}
                      </span>
                      <div>
                        <strong>
                          {history.user.name || history.user.email}
                          {history.user.isAdmin && <em className="admin-badge">Admin</em>}
                        </strong>
                        <span>{history.user.email}</span>
                        <small>Joined {formatDateTime(history.user.createdAt)} · Last synced {formatDateTime(history.progress.updatedAt)}</small>
                      </div>
                    </div>
                    <dl className="admin-history__stats">
                      <div><dt>XP</dt><dd>{history.progress.xp.toLocaleString()}</dd></div>
                      <div><dt>Lessons</dt><dd>{history.user.lessonsCompleted}</dd></div>
                      <div><dt>Stars</dt><dd>{history.user.totalStars}</dd></div>
                      <div><dt>Sessions</dt><dd>{history.user.sessions}</dd></div>
                      <div><dt>Best WPM</dt><dd>{history.user.bestWpm}</dd></div>
                      <div><dt>Practice</dt><dd>{formatLongMinutes(history.user.practiceSeconds)}</dd></div>
                    </dl>
                  </div>

                  <div className="admin-history__section">
                    <div className="admin-history__section-head">
                      <h3>Sessions</h3>
                      <span>{history.progress.sessions.length} synced</span>
                    </div>
                    {history.progress.sessions.length === 0 ? (
                      <p className="admin-empty">No practice sessions synced yet.</p>
                    ) : (
                      <ol className="admin-session-list">
                        {history.progress.sessions.slice(0, 25).map((session) => (
                          <li key={session.id} className="admin-session">
                            <span className={`admin-session__kind admin-session__kind--${session.kind}`}>{session.kind}</span>
                            <span className="admin-session__title">
                              <strong>{session.title}</strong>
                              <span>
                                {formatDateTime(session.timestamp)}
                                {session.subtitle ? ` · ${session.subtitle}` : ''}
                                {session.stars ? ` · ${'★'.repeat(Math.max(0, Math.min(3, session.stars)))}` : ''}
                              </span>
                            </span>
                            <span className="admin-session__metrics">
                              <span><strong>{session.wpm}</strong> WPM</span>
                              <span><strong>{session.accuracy}%</strong> acc</span>
                              <span>+{session.xp} XP</span>
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>

                  {lessonRows.length > 0 && (
                    <div className="admin-history__section">
                      <div className="admin-history__section-head">
                        <h3>Lesson records</h3>
                        <span>{Object.keys(history.progress.lessons).length} started</span>
                      </div>
                      <ul className="admin-lesson-list">
                        {lessonRows.map(({ id, title, record }) => (
                          <li key={id}>
                            <span className="admin-lesson-list__title">
                              <strong>{title}</strong>
                              <span>{record.completions} {record.completions === 1 ? 'completion' : 'completions'}</span>
                            </span>
                            <span className="admin-lesson-list__meta">
                              <span>{'★'.repeat(Math.max(0, Math.min(3, record.stars))) || '—'}</span>
                              <span>{record.bestWpm} WPM</span>
                              <span>{record.bestAccuracy}%</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {troubleKeys.length > 0 && (
                    <div className="admin-history__section">
                      <div className="admin-history__section-head">
                        <h3>Trouble keys</h3>
                        <span>Most missed</span>
                      </div>
                      <ul className="admin-trouble">
                        {troubleKeys.map(([key, count]) => (
                          <li key={key}>
                            <kbd>{keyLabel(key)}</kbd>
                            <span>{count}×</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
