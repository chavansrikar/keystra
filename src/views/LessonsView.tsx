import { COURSES, COURSE_BY_ID, LESSON_BY_ID, TOTAL_LESSONS, formatFocus, nextCourseAfter } from '../data/catalog';
import type { CourseId } from '../types';
import { useApp } from '../state';
import {
  activitySeconds,
  averageAccuracy,
  bestWpmEver,
  completedLessonCount,
  courseProgress,
  currentLesson,
  dayGreeting,
  formatMinutes,
  goalPercent,
  goalSeconds,
  isLessonComplete,
  recentAverageWpm,
  sortedSessions,
  streakDays,
  topProblemKeys,
  todayQuests,
  weeklyActivity,
} from '../lib/stats';
import { Icon } from '../components/Icon';
import { Stars } from '../components/Stars';
import { WeekBars } from '../components/WeekBars';

function displayKeyChar(key: string): string {
  if (key === 'Space') return 'Space';
  if (key.length === 1 && /[a-z]/i.test(key)) return key.toUpperCase();
  return key;
}

export function LessonsView() {
  const { state, setActiveCourse } = useApp();
  const active = state.profile.activeCourse;
  const activeCourse = COURSE_BY_ID[active];
  const activeInfo = courseProgress(state, active);
  const activeNext = activeInfo.nextLesson;
  const recommended = currentLesson(state);
  const allDone = !recommended;

  const goalPct = goalPercent(state);
  const today = activitySeconds(state);
  const goal = goalSeconds(state);
  const streak = streakDays(state);
  const recentTyping = sortedSessions(state).filter((s) => s.kind !== 'game' && s.totalKeys > 0).slice(0, 10);
  const avgWpm = recentAverageWpm(state, 5);
  const avgAcc = averageAccuracy(recentTyping);
  const completed = completedLessonCount(state);
  const quests = todayQuests(state);
  const questsDone = quests.filter((q) => q.done).length;
  const week = weeklyActivity(state);
  const problems = topProblemKeys(state, 5);
  const name = state.profile.name.trim();
  const greeting = dayGreeting();
  const nextCourse = nextCourseAfter(active);

  const heroSub = allDone
    ? 'You’ve completed every lesson path. Replay a favourite, chase a faster speed test, or keep your streak alive with a game.'
    : today >= goal
      ? `Daily goal complete — ${formatMinutes(today)} practiced today. Keep going if you’re in the flow.`
      : today > 0
        ? `You’ve practiced ${formatMinutes(today)} today. About ${Math.max(1, Math.ceil((goal - today) / 60))} more ${Math.ceil((goal - today) / 60) === 1 ? 'minute' : 'minutes'} to hit your daily goal.`
        : `Begin with ${recommended?.title ?? 'your first lesson'} — just ${Math.max(1, recommended?.minutes ?? 1)} ${(recommended?.minutes ?? 1) > 1 ? 'minutes' : 'minute'} and one clear next step.`;

  const ringRadius = 50;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.min(100, goalPct) / 100);

  return (
    <div className="lessons-page">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero__decor" aria-hidden="true">
          <span className="hero__key hero__key--1">K</span>
          <span className="hero__key hero__key--2">E</span>
          <span className="hero__key hero__key--3">Y</span>
          <span className="hero__key hero__key--4">↵</span>
        </div>
        <div className="hero__copy">
          <p className="eyebrow eyebrow--lime">{greeting}{name ? `, ${name}` : ''}</p>
          <h1 id="hero-title">
            Small steps.
            <br />
            <span>Faster fingers.</span>
          </h1>
          <p className="hero__sub">{heroSub}</p>
          <div className="hero__actions">
            {allDone ? (
              <a href="#/tests" className="btn btn--lime btn--lg hero__cta" data-testid="hero-cta">
                <Icon name="bolt" size={18} />
                Take a speed test
                <Icon name="arrow-right" size={18} />
              </a>
            ) : (
              <a
                href={`#/lesson/${recommended!.id}`}
                className="btn btn--lime btn--lg hero__cta"
                onClick={() => setActiveCourse(recommended!.courseId)}
                data-testid="hero-cta"
              >
                <Icon name="play" size={17} />
                Continue learning
                <Icon name="arrow-right" size={18} />
              </a>
            )}
            <a href="#/setup" className="btn btn--hero-quiet">
              <Icon name="usb" size={17} />
              Keyboard setup
            </a>
          </div>
          {!allDone && recommended && (
            <p className="hero__upnext">
              Up next <span /> {COURSE_BY_ID[recommended.courseId].title} · {recommended.title}
            </p>
          )}
        </div>

        <div className="hero__goal-wrap">
          <div className="hero-goal">
            <div className="goal-ring">
              <svg viewBox="0 0 120 120" role="img" aria-label={`Daily goal ${goalPct}% complete`}>
                <circle className="goal-ring__bg" cx="60" cy="60" r={ringRadius} />
                <circle
                  className="goal-ring__value"
                  cx="60"
                  cy="60"
                  r={ringRadius}
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="goal-ring__center" aria-hidden="true">
                <strong>{goalPct}<small>%</small></strong>
                <span>daily goal</span>
              </div>
            </div>
            <div className="hero-goal__copy">
              <span className="eyebrow eyebrow--lime">Today’s practice</span>
              <strong>
                {formatMinutes(today)} <small>/ {state.settings.dailyGoalMin} min</small>
              </strong>
              <p>
                {goalPct >= 100
                  ? 'Goal complete. Anything else today is a bonus.'
                  : `${Math.max(1, Math.ceil((goal - today) / 60))} ${Math.ceil((goal - today) / 60) === 1 ? 'minute' : 'minutes'} to go — a lesson or a quick test counts.`}
              </p>
            </div>
          </div>

          <div className="hero-stats">
            <div className="hero-stat">
              <span>Day streak</span>
              <strong><Icon name="flame" size={17} /> {streak}</strong>
            </div>
            <div className="hero-stat">
              <span>Avg WPM · last 5</span>
              <strong>{avgWpm || '—'}</strong>
            </div>
            <div className="hero-stat">
              <span>Accuracy · last 10</span>
              <strong>{avgAcc ? `${avgAcc}%` : '—'}</strong>
            </div>
            <div className="hero-stat">
              <span>Lessons done</span>
              <strong>{completed}<small> / {TOTAL_LESSONS}</small></strong>
            </div>
          </div>
        </div>
      </section>

      <div className="workspace">
        <nav className="course-rail" aria-label="Learning paths">
          <div className="course-rail__heading">
            <span className="eyebrow">Learning paths</span>
            <span className="course-rail__count">{COURSES.length} paths</span>
          </div>
          {COURSES.map((course) => {
            const info = courseProgress(state, course.id);
            const isActive = active === course.id;
            return (
              <button
                key={course.id}
                type="button"
                className={`course-card course-card--${course.accent}${isActive ? ' is-active' : ''}`}
                onClick={() => setActiveCourse(course.id)}
                aria-pressed={isActive}
                data-testid={`course-tab-${course.id}`}
              >
                <span className="course-card__top">
                  <span className="course-card__kicker">{course.kicker}</span>
                  <span className="course-card__level">{course.level}</span>
                </span>
                <strong className="course-card__title">{course.title}</strong>
                <span className="course-card__desc">{course.description}</span>
                <span className="course-card__progress">
                  <span className="progress-bar">
                    <span style={{ width: `${info.percent}%` }} />
                  </span>
                  <em>{info.completed}/{info.total}</em>
                </span>
                <span className="course-card__meta">
                  <span>{info.completed === info.total ? 'Path complete' : `${course.lessonIds.length} lessons · ~${Math.max(1, course.minutes)} min`}</span>
                  <span className="course-card__stars"><Icon name="star" size={12} /> {info.stars}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <section className="course-main card" aria-label={`${activeCourse.title} lessons`}>
          <header className="course-main__head">
            <div className="course-main__title">
              <span className="eyebrow">{activeCourse.kicker} · {activeCourse.level}</span>
              <h2>{activeCourse.title}</h2>
              <p>{activeCourse.description}</p>
            </div>
            <div className="course-main__progress">
              <strong>{activeInfo.percent}%</strong>
              <span>{activeInfo.completed} of {activeInfo.total} lessons</span>
              <span className="course-main__stars"><Icon name="star" size={13} /> {activeInfo.stars} / {activeInfo.maxStars} stars</span>
            </div>
          </header>
          <div className="progress-bar progress-bar--course">
            <span style={{ width: `${activeInfo.percent}%` }} />
          </div>

          {activeNext && (
            <div className="course-next">
              <span className="course-next__icon"><Icon name="spark" size={18} /></span>
              <div>
                <span>Up next in this path</span>
                <strong>{activeNext.title}</strong>
              </div>
              <a href={`#/lesson/${activeNext.id}`} className="btn btn--dark btn--sm" data-testid="course-next-link">
                Open
                <Icon name="arrow-right" size={15} />
              </a>
            </div>
          )}

          <div className="unit-list">
            {activeCourse.units.map((unit, unitIndex) => {
              const lessons = unit.lessonIds.map((id) => LESSON_BY_ID[id]).filter(Boolean);
              const doneCount = lessons.filter((l) => isLessonComplete(state, l.id)).length;
              const unitDone = lessons.length > 0 && doneCount === lessons.length;
              return (
                <section key={unit.id} className={`unit-block${unitDone ? ' is-complete' : ''}`} aria-label={unit.title}>
                  <header className="unit-block__head">
                    <span className="unit-index">{String(unitIndex + 1).padStart(2, '0')}</span>
                    <div className="unit-block__titles">
                      <h3>
                        {unit.title}
                        {unitDone && (
                          <span className="unit-done">
                            <Icon name="check" size={12} /> Complete
                          </span>
                        )}
                      </h3>
                      <p>{unit.description}</p>
                    </div>
                    <span className="unit-count">{doneCount}/{lessons.length}</span>
                  </header>

                  <div className="lesson-list">
                    {lessons.map((lesson) => {
                      const progress = state.lessons[lesson.id];
                      const done = Boolean(progress && progress.completions > 0);
                      const isNext = activeNext?.id === lesson.id;
                      const kindTag = lesson.kind === 'check' ? 'Check' : lesson.kind === 'review' ? 'Review' : null;
                      return (
                        <a
                          key={lesson.id}
                          href={`#/lesson/${lesson.id}`}
                          className={`lesson-row${done ? ' is-done' : ''}${isNext ? ' is-next' : ''}`}
                          data-testid={`lesson-row-${lesson.id}`}
                        >
                          <span className="lesson-row__status" aria-hidden="true">
                            {done ? <Icon name="check" size={16} /> : <span>{lesson.courseOrder}</span>}
                          </span>
                          <span className="lesson-row__body">
                            <span className="lesson-row__title">
                              {lesson.title}
                              {kindTag && <em className={`kind-tag kind-tag--${lesson.kind}`}>{kindTag}</em>}
                              {isNext && <em className="kind-tag kind-tag--next">Up next</em>}
                            </span>
                            <span className="lesson-row__blurb">{lesson.blurb}</span>
                            <span className="lesson-row__meta">
                              <span>{lesson.focus.slice(0, 3).map(formatFocus).join(' · ')}</span>
                              <span>~{Math.max(1, lesson.minutes)} min</span>
                            </span>
                          </span>
                          <span className="lesson-row__right">
                            {done && progress ? (
                              <>
                                <Stars value={progress.stars} size={14} />
                                <span className="lesson-row__best">{Math.round(progress.bestWpm)} WPM</span>
                              </>
                            ) : (
                              <span className="lesson-row__xp">+{lesson.xp} XP</span>
                            )}
                            <Icon name="chevron-right" size={17} className="lesson-row__chev" />
                          </span>
                        </a>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          {activeInfo.percent === 100 && (
            <div className="course-complete">
              <span className="course-complete__icon"><Icon name="trophy" size={22} /></span>
              <div>
                <strong>{activeCourse.title} complete.</strong>
                <p>
                  {nextCourse
                    ? `You’ve earned ${activeInfo.stars} of ${activeInfo.maxStars} stars. Ready for ${nextCourse.title}?`
                    : `You’ve earned ${activeInfo.stars} of ${activeInfo.maxStars} stars. Replay any lesson to chase three stars.`}
                </p>
              </div>
              {nextCourse && (
                <a
                  href={`#/lesson/${nextCourse.lessonIds[0]}`}
                  className="btn btn--dark btn--sm"
                  onClick={() => setActiveCourse(nextCourse.id as CourseId)}
                >
                  Start {nextCourse.title}
                  <Icon name="arrow-right" size={15} />
                </a>
              )}
            </div>
          )}
        </section>

        <aside className="insights" aria-label="Practice insights">
          <section className="card insight-card">
            <div className="card-heading">
              <h2>Today’s plan</h2>
              <span className="muted-pill">{questsDone}/3</span>
            </div>
            <ul className="quest-list">
              {quests.map((quest) => (
                <li key={quest.id} className={quest.done ? 'is-done' : ''}>
                  <span className="quest-check" aria-hidden="true">{quest.done && <Icon name="check" size={13} />}</span>
                  <div className="quest-body">
                    <strong>{quest.title}</strong>
                    <p>{quest.description}</p>
                    {quest.done ? (
                      <span className="quest-done-label">{quest.detail}</span>
                    ) : (
                      <div className="quest-progress">
                        <span className="progress-bar"><span style={{ width: `${quest.percent}%` }} /></span>
                        <em>{quest.detail}</em>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="card insight-card">
            <div className="card-heading">
              <h2>This week</h2>
              <span className="muted">{formatMinutes(week.reduce((sum, d) => sum + d.seconds, 0))}</span>
            </div>
            <WeekBars days={week} goalSec={goal} compact />
            <p className="insight-note">
              {streak > 0
                ? `${streak}-day streak — ${streak >= 3 ? 'keep it rolling.' : 'a few minutes today keeps it alive.'}`
                : 'One short session today starts a new streak.'}
            </p>
          </section>

          <section className="card insight-card">
            <div className="card-heading">
              <h2>Keys to watch</h2>
              <a href="#/progress" className="text-link">Progress <Icon name="arrow-up-right" size={13} /></a>
            </div>
            {problems.length > 0 ? (
              <ul className="problem-list">
                {problems.map((problem) => (
                  <li key={problem.key}>
                    <kbd>{displayKeyChar(problem.key)}</kbd>
                    <div>
                      <span className="problem-bar">
                        <span style={{ width: `${Math.max(10, Math.round((problem.count / problems[0].count) * 100))}%` }} />
                      </span>
                      <em>{problem.count} {problem.count === 1 ? 'miss' : 'misses'}</em>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-mini">
                <Icon name="info" size={17} />
                <p>No trouble keys yet. They’ll show up here once you’ve practiced a little.</p>
              </div>
            )}
          </section>

          <div className="best-note card">
            <span className="best-note__icon"><Icon name="speed" size={18} /></span>
            <div>
              <span>Personal best</span>
              <strong>{bestWpmEver(state) > 0 ? `${bestWpmEver(state)} WPM` : 'Not set yet'}</strong>
            </div>
            <a href="#/tests" className="text-link">Test <Icon name="arrow-up-right" size={13} /></a>
          </div>
        </aside>
      </div>
    </div>
  );
}
