import { useApp } from '../state';
import { COURSES, TOTAL_LESSONS } from '../data/catalog';
import {
  activitySeconds,
  averageAccuracy,
  bestWpmEver,
  completedLessonCount,
  courseProgress,
  earnedBadges,
  formatDateShort,
  formatLongMinutes,
  formatMinutes,
  formatRelativeDay,
  goalSeconds,
  levelInfo,
  recentAverageWpm,
  recentSessions,
  sortedSessions,
  streakDays,
  topProblemKeys,
  totalPracticeSeconds,
  totalStars,
  weeklyActivity,
  wpmTrend,
} from '../lib/stats';
import type { WpmPoint } from '../lib/stats';
import type { SessionEntry } from '../types';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';
import { WeekBars } from '../components/WeekBars';

function displayKeyChar(key: string): string {
  if (key === 'Space') return 'Space';
  if (key.length === 1 && /[a-z]/i.test(key)) return key.toUpperCase();
  return key;
}

const SESSION_ICON: Record<SessionEntry['kind'], IconName> = {
  lesson: 'book',
  test: 'bolt',
  game: 'gamepad',
};

function TrendChart({ points }: { points: WpmPoint[] }) {
  const W = 600;
  const H = 220;
  const PAD_X = 40;
  const PAD_TOP = 22;
  const PAD_BOTTOM = 34;
  const yMax = Math.max(20, Math.ceil((Math.max(...points.map((p) => p.wpm)) + 6) / 10) * 10);
  const innerW = W - PAD_X * 2;
  const innerH = H - PAD_TOP - PAD_BOTTOM;
  const xAt = (i: number) => (points.length === 1 ? PAD_X + innerW / 2 : PAD_X + (i * innerW) / (points.length - 1));
  const yAt = (v: number) => PAD_TOP + (1 - Math.min(1, Math.max(0, v / yMax))) * innerH;
  const coords = points.map((p, i) => ({ x: xAt(i), y: yAt(p.wpm), point: p }));
  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${PAD_TOP + innerH} L ${coords[0].x.toFixed(1)} ${PAD_TOP + innerH} Z`;
  const ticks = [0, 0.5, 1];
  const labelIndexes = points.length <= 2 ? points.map((_, i) => i) : [0, Math.floor((points.length - 1) / 2), points.length - 1];

  return (
    <div className="trend-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`WPM trend across your last ${points.length} sessions`}>
        <defs>
          <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--coral)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--coral)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => {
          const y = PAD_TOP + t * innerH;
          return (
            <g key={t}>
              <line x1={PAD_X} x2={W - PAD_X} y1={y} y2={y} className="trend-chart__grid" />
              <text x={PAD_X - 10} y={y + 4} textAnchor="end" className="trend-chart__tick">
                {Math.round(yMax * (1 - t))}
              </text>
            </g>
          );
        })}
        <path d={area} fill="url(#trend-fill)" />
        <path d={line} className="trend-chart__line" />
        {coords.map((c) => (
          <g key={c.point.id}>
            <circle cx={c.x} cy={c.y} r="5" className="trend-chart__dot" />
            <title>
              {c.point.title}: {c.point.wpm} WPM, {Math.round(c.point.accuracy)}% accuracy
            </title>
          </g>
        ))}
        {labelIndexes.map((i) => (
          <text key={i} x={xAt(i)} y={H - 8} textAnchor="middle" className="trend-chart__label">
            {formatDateShort(points[i].timestamp)}
          </text>
        ))}
      </svg>
    </div>
  );
}

export function ProgressView() {
  const { state } = useApp();
  const sessions = sortedSessions(state);
  const lessonSessions = sessions.filter((s) => s.kind === 'lesson');
  const testSessions = sessions.filter((s) => s.kind === 'test');
  const gameSessions = sessions.filter((s) => s.kind === 'game');
  const hasActivity = sessions.length > 0;

  const best = bestWpmEver(state);
  const recentAvg = recentAverageWpm(state, 5);
  const acc = averageAccuracy(sessions);
  const completed = completedLessonCount(state);
  const stars = totalStars(state);
  const maxStars = TOTAL_LESSONS * 3;
  const totalSeconds = totalPracticeSeconds(state);
  const streak = streakDays(state);
  const level = levelInfo(state.xp);
  const week = weeklyActivity(state);
  const goalSec = goalSeconds(state);
  const goal = state.settings.dailyGoalMin;
  const weekSeconds = week.reduce((sum, d) => sum + d.seconds, 0);
  const activeDays = week.filter((d) => d.seconds > 0).length;
  const today = activitySeconds(state);
  const trend = wpmTrend(state, 12);
  const problems = topProblemKeys(state, 12);
  const maxProblem = problems[0]?.count ?? 1;
  const badges = earnedBadges(state);
  const earnedCount = badges.filter((b) => b.earned).length;
  const recent = recentSessions(state, 12);

  return (
    <div className="progress-page page">
      <header className="page-heading progress-heading">
        <div className="page-heading__copy">
          <p className="eyebrow">Progress</p>
          <h1>Your typing story so far.</h1>
          <p className="page-heading__sub">
            Everything here is saved privately on this device. Practice a little each day and watch the line climb.
          </p>
          <div className="progress-heading__chips">
            <span className="pill">
              <Icon name="flame" size={15} />
              {streak} day streak
            </span>
            <span className="pill">
              <Icon name="clock" size={15} />
              {formatMinutes(today)} today · goal {goal} min
            </span>
            <span className="pill">
              <Icon name="spark" size={15} />
              {level.title}
            </span>
          </div>
        </div>
        <div className="card level-card" aria-label={`Level ${level.level}, ${level.title}`}>
          <div className="level-card__badge">
            <span>LVL</span>
            <strong data-testid="level-number">{level.level}</strong>
          </div>
          <div className="level-card__body">
            <span className="eyebrow">Keystra level</span>
            <strong>{level.title}</strong>
            <div className="progress-bar progress-bar--xp">
              <span style={{ width: `${level.percent}%` }} />
            </div>
            <div className="level-card__meta">
              <span>{level.into} / {level.need} XP to level {level.level + 1}</span>
              <span>{state.xp} total XP</span>
            </div>
          </div>
        </div>
      </header>

      <div className="stat-grid" aria-label="Key statistics">
        <div className="card stat-card">
          <span className="stat-card__icon stat-card__icon--coral">
            <Icon name="speed" size={19} />
          </span>
          <span>Best speed</span>
          <strong>{best > 0 ? best : '—'}<small>{best > 0 ? ' WPM' : ''}</small></strong>
          <em>{recentAvg > 0 ? `Recent average ${recentAvg} WPM` : 'Finish a lesson or test to set it'}</em>
        </div>
        <div className="card stat-card">
          <span className="stat-card__icon stat-card__icon--lime">
            <Icon name="target" size={19} />
          </span>
          <span>Average accuracy</span>
          <strong>{acc > 0 ? acc : '—'}<small>{acc > 0 ? '%' : ''}</small></strong>
          <em>{sessions.length > 0 ? `Across ${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'}` : 'No sessions yet'}</em>
        </div>
        <div className="card stat-card">
          <span className="stat-card__icon stat-card__icon--blue">
            <Icon name="book" size={19} />
          </span>
          <span>Lessons complete</span>
          <strong>{completed}<small> / {TOTAL_LESSONS}</small></strong>
          <em>{stars} of {maxStars} stars collected</em>
        </div>
        <div className="card stat-card">
          <span className="stat-card__icon stat-card__icon--violet">
            <Icon name="clock" size={19} />
          </span>
          <span>Practice time</span>
          <strong>{formatLongMinutes(totalSeconds)}</strong>
          <em>{lessonSessions.length} lessons · {testSessions.length} tests · {gameSessions.length} games</em>
        </div>
      </div>

      {!hasActivity && (
        <div className="card progress-empty">
          <span className="progress-empty__icon">
            <Icon name="chart" size={26} />
          </span>
          <div>
            <strong>Your charts are waiting for their first session.</strong>
            <p>A single lesson or a 30-second test is enough to start the trend line, set your baseline and earn your first badge.</p>
          </div>
          <div className="progress-empty__actions">
            <a href="#/lessons" className="btn btn--primary">
              <Icon name="play" size={16} />
              Start a lesson
            </a>
            <a href="#/test/30/everyday" className="btn btn--ghost">Take a 30-second test</a>
          </div>
        </div>
      )}

      <div className="progress-grid">
        <div className="progress-main">
          <section className="card chart-card" aria-labelledby="trend-title">
            <div className="card-heading">
              <div>
                <span className="eyebrow">Speed over time</span>
                <h2 id="trend-title">WPM trend</h2>
              </div>
              <div className="chart-card__legend">
                <span><i className="legend-dot legend-dot--coral" /> WPM per session</span>
                <span className="muted">Last {Math.min(12, trend.length) || 12} sessions</span>
              </div>
            </div>
            {trend.length > 0 ? (
              <>
                <TrendChart points={trend} />
                <div className="chart-summary">
                  <div>
                    <span>Latest</span>
                    <strong>{Math.round(trend[trend.length - 1].wpm)} WPM</strong>
                  </div>
                  <div>
                    <span>Recent average</span>
                    <strong>{recentAvg || Math.round(trend[trend.length - 1].wpm)} WPM</strong>
                  </div>
                  <div>
                    <span>Peak in view</span>
                    <strong>{Math.round(Math.max(...trend.map((p) => p.wpm)))} WPM</strong>
                  </div>
                  <div>
                    <span>Accuracy in view</span>
                    <strong>{Math.round(trend.reduce((sum, p) => sum + p.accuracy, 0) / trend.length)}%</strong>
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-mini empty-mini--tall">
                <Icon name="chart" size={20} />
                <p>Complete a lesson or speed test and your first WPM point will appear here.</p>
              </div>
            )}
          </section>

          <section className="card week-card" aria-labelledby="week-title">
            <div className="card-heading">
              <div>
                <span className="eyebrow">Last 7 days</span>
                <h2 id="week-title">Practice rhythm</h2>
              </div>
              <span className="muted-pill">{formatMinutes(weekSeconds)} total</span>
            </div>
            <div className="week-card__body">
              <WeekBars days={week} goalSec={goalSec} />
              <ul className="week-facts">
                <li>
                  <span>Active days</span>
                  <strong>{activeDays} of 7</strong>
                </li>
                <li>
                  <span>Daily goal</span>
                  <strong>{goal} min</strong>
                </li>
                <li>
                  <span>Today</span>
                  <strong>{formatMinutes(today)}</strong>
                </li>
                <li>
                  <span>Streak</span>
                  <strong>{streak} {streak === 1 ? 'day' : 'days'}</strong>
                </li>
              </ul>
            </div>
          </section>

          <section className="card sessions-card" aria-labelledby="sessions-title">
            <div className="card-heading">
              <div>
                <span className="eyebrow">Activity log</span>
                <h2 id="sessions-title">Recent sessions</h2>
              </div>
              <span className="muted">{sessions.length} saved</span>
            </div>
            {recent.length === 0 ? (
              <div className="empty-mini">
                <Icon name="info" size={18} />
                <p>No sessions yet. Lessons, tests and games will all be listed here.</p>
              </div>
            ) : (
              <ul className="session-list">
                {recent.map((session) => (
                  <li key={session.id} className="session-row">
                    <span className={`session-row__icon session-row__icon--${session.kind}`}>
                      <Icon name={SESSION_ICON[session.kind]} size={17} />
                    </span>
                    <div className="session-row__main">
                      <strong>{session.title}</strong>
                      <span>
                        {session.subtitle ?? session.kind} · {formatRelativeDay(session.timestamp)}
                      </span>
                    </div>
                    {session.kind === 'game' && typeof session.score === 'number' ? (
                      <div className="session-row__metric">
                        <strong>{session.score}</strong>
                        <span>score</span>
                      </div>
                    ) : (
                      <div className="session-row__metric">
                        <strong>{Math.round(session.wpm)}</strong>
                        <span>WPM</span>
                      </div>
                    )}
                    <div className="session-row__metric">
                      <strong>{Math.round(session.accuracy)}%</strong>
                      <span>accuracy</span>
                    </div>
                    <div className="session-row__xp">+{session.xp} XP</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="progress-side">
          <section className="card courses-card" aria-labelledby="paths-title">
            <div className="card-heading">
              <h2 id="paths-title">Learning paths</h2>
              <a href="#/lessons" className="text-link">Lessons <Icon name="arrow-up-right" size={13} /></a>
            </div>
            <ul className="path-progress-list">
              {COURSES.map((course) => {
                const info = courseProgress(state, course.id);
                return (
                  <li key={course.id} className={`path-progress path-progress--${course.accent}`}>
                    <div className="path-progress__top">
                      <span className="path-progress__dot" />
                      <strong>{course.title}</strong>
                      <span>{info.completed}/{info.total}</span>
                    </div>
                    <div className="progress-bar">
                      <span style={{ width: `${info.percent}%` }} />
                    </div>
                    <div className="path-progress__meta">
                      <span>{info.percent}% · {info.stars} stars</span>
                      {info.nextLesson ? (
                        <a href={`#/lesson/${info.nextLesson.id}`}>
                          {info.completed === 0 ? 'Start' : 'Continue'}: {info.nextLesson.title}
                          <Icon name="chevron-right" size={13} />
                        </a>
                      ) : (
                        <span className="path-progress__done"><Icon name="check" size={12} /> Complete</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="card problem-card" aria-labelledby="trouble-title">
            <div className="card-heading">
              <h2 id="trouble-title">Trouble keys</h2>
              <span className="muted">All time misses</span>
            </div>
            {problems.length > 0 ? (
              <>
                <ul className="trouble-grid">
                  {problems.map((problem) => (
                    <li key={problem.key}>
                      <kbd>{displayKeyChar(problem.key)}</kbd>
                      <div>
                        <strong>{problem.count}</strong>
                        <span className="trouble-bar">
                          <span style={{ width: `${Math.max(12, Math.round((problem.count / maxProblem) * 100))}%` }} />
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="insight-note">
                  Ease off the pace for a line or two when one of these keys comes up — clean repetitions retrain the finger
                  faster than speed does.
                </p>
              </>
            ) : (
              <div className="empty-mini">
                <Icon name="target" size={18} />
                <p>No trouble keys recorded yet. Misses from lessons, tests and games collect here so you know what to practice.</p>
              </div>
            )}
          </section>

          <section className="card badges-card" aria-labelledby="badges-title">
            <div className="card-heading">
              <h2 id="badges-title">Badges</h2>
              <span className="muted-pill">{earnedCount}/{badges.length} earned</span>
            </div>
            <ul className="badge-grid">
              {badges.map((badge) => (
                <li key={badge.id} className={`badge-item${badge.earned ? ' is-earned' : ''}`}>
                  <span className="badge-item__icon">
                    <Icon name={badge.icon as IconName} size={19} />
                  </span>
                  <div className="badge-item__body">
                    <strong>{badge.title}</strong>
                    <p>{badge.description}</p>
                    <div className="badge-item__progress">
                      <span className="progress-bar">
                        <span style={{ width: `${Math.round(badge.progress * 100)}%` }} />
                      </span>
                      <em>{badge.earned ? 'Earned' : badge.progressLabel}</em>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
