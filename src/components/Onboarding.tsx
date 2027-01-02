import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { CourseId } from '../types';
import { COURSES } from '../data/catalog';
import { useApp } from '../state';
import { navigate } from '../lib/router';
import { Icon } from './Icon';
import { LogoMark } from './Logo';

const GOALS = [
  { min: 5, label: '5 min', note: 'A quick daily rep' },
  { min: 10, label: '10 min', note: 'Steady progress' },
  { min: 15, label: '15 min', note: 'Build real fluency' },
  { min: 20, label: '20 min', note: 'Serious practice' },
];

const COURSE_BLURB: Record<CourseId, string> = {
  touch: 'Every key, from F and J outwards. The best place to begin or rebuild technique.',
  flow: 'Real words and sentences that turn accuracy into natural, easy speed.',
  symbols: 'Numbers, brackets and punctuation — the keys most people avoid.',
  code: 'Braces, slashes and terminal commands for developers and technical work.',
};

function keyDisplay(key: string): string {
  if (key === ' ') return 'Space';
  if (key.length === 1) return key.toUpperCase();
  return key;
}

export function Onboarding() {
  const { completeOnboarding } = useApp();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [goalMin, setGoalMin] = useState(10);
  const [courseId, setCourseId] = useState<CourseId>('touch');
  const [tested, setTested] = useState<{ label: string; code: string } | null>(null);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Keep the screen reader/keyboard focus near the dialog heading on each step.
  useEffect(() => {
    const el = document.getElementById('onboarding-title');
    if (el) {
      el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: true });
    }
  }, [step]);

  const finish = () => {
    completeOnboarding({ name, activeCourse: courseId, dailyGoalMin: goalMin });
  };

  const goToAccount = () => {
    finish();
    navigate('/account');
  };

  const handleTesterKey = (event: KeyboardEvent<HTMLDivElement>) => {
    // Never trap Tab navigation; modifiers are still reported below.
    if (event.key === 'Tab') return;
    if (event.key === ' ' || event.key === 'Enter') event.preventDefault();
    if (!event.key || event.key === 'Unidentified') return;
    setTested({ label: keyDisplay(event.key), code: event.code || '—' });
  };

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding__shell">
        <aside className="onboarding__aside">
          <div className="onboarding__glow" aria-hidden="true" />
          <a className="onboarding__brand" href="#/lessons" aria-label="Keystra">
            <LogoMark size={38} />
            <span>keystra.</span>
          </a>
          <div className="onboarding__pitch">
            <p className="eyebrow eyebrow--lime">Your typing studio</p>
            <h2>
              Type with
              <br />
              intention.
            </h2>
            <p className="onboarding__lede">
              Calm, structured practice that meets your fingers where they are — on a laptop, a tablet, or a phone with a
              USB keyboard plugged in.
            </p>
          </div>
          <ul className="onboarding__points">
            <li>
              <span className="onboarding__point-icon"><Icon name="layers" size={16} /></span>
              <span><strong>49 guided lessons</strong> across four learning paths</span>
            </li>
            <li>
              <span className="onboarding__point-icon"><Icon name="usb" size={16} /></span>
              <span><strong>USB OTG ready</strong> — physical keys work on your phone</span>
            </li>
            <li>
              <span className="onboarding__point-icon"><Icon name="chart" size={16} /></span>
              <span><strong>Progress that stays</strong> — saved privately on this device, with optional cloud sync</span>
            </li>
          </ul>
          <div className="onboarding__keyrow" aria-hidden="true">
            {['K', 'E', 'Y', 'S', 'T', 'R', 'A'].map((letter, i) => (
              <span key={letter} className={`onboarding__key onboarding__key--${i % 4}`}>{letter}</span>
            ))}
          </div>
        </aside>

        <section className="onboarding__panel">
          <header className="onboarding__top">
            <span className="onboarding__step">Step {step + 1} of 3</span>
            <button type="button" className="text-btn" onClick={finish}>
              Skip for now
            </button>
          </header>

          <div className="onboarding__progress" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className={i <= step ? 'is-on' : ''} />
            ))}
          </div>

          <div className="onboarding__body">
            {step === 0 && (
              <div className="onboarding__step-panel">
                <p className="eyebrow">Welcome to Keystra</p>
                <h1 id="onboarding-title">Let’s make typing feel effortless.</h1>
                <p className="onboarding__copy">
                  Two quick choices and we’ll shape the studio around you. Everything works on this device — no account needed
                  to start, and you can add private sync whenever you like.
                </p>

                <label className="field" htmlFor="onboarding-name">
                  <span className="field__label">What should we call you?</span>
                  <span className="field__control">
                    <Icon name="user" size={18} />
                    <input
                      id="onboarding-name"
                      type="text"
                      value={name}
                      maxLength={24}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="First name (optional)"
                      autoComplete="off"
                      autoCapitalize="words"
                      enterKeyHint="next"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setStep(1);
                        }
                      }}
                    />
                  </span>
                </label>

                <fieldset className="onboarding__goal">
                  <legend className="field__label">Pick a daily practice goal</legend>
                  <div className="goal-grid">
                    {GOALS.map((goal) => (
                      <button
                        key={goal.min}
                        type="button"
                        className={`goal-card${goalMin === goal.min ? ' is-selected' : ''}`}
                        aria-pressed={goalMin === goal.min}
                        onClick={() => setGoalMin(goal.min)}
                      >
                        <strong>{goal.label}</strong>
                        <span>{goal.note}</span>
                      </button>
                    ))}
                  </div>
                  <p className="onboarding__hint">You can change this anytime in Setup. Ten focused minutes a day is plenty to see progress.</p>
                </fieldset>
              </div>
            )}

            {step === 1 && (
              <div className="onboarding__step-panel">
                <p className="eyebrow">Choose your path</p>
                <h1 id="onboarding-title">Where would you like to start?</h1>
                <p className="onboarding__copy">
                  Pick the path that fits today. You can explore every lesson, test and game — switching later takes one tap.
                </p>
                <div className="course-pick-grid" role="group" aria-label="Starting path">
                  {COURSES.map((course) => {
                    const selected = courseId === course.id;
                    return (
                      <button
                        key={course.id}
                        type="button"
                        className={`course-pick course-pick--${course.accent}${selected ? ' is-selected' : ''}`}
                        aria-pressed={selected}
                        onClick={() => setCourseId(course.id)}
                      >
                        <span className="course-pick__top">
                          <span className="course-pick__kicker">
                            {course.kicker}
                            {course.id === 'touch' && <em>Recommended</em>}
                          </span>
                          <span className="course-pick__radio" aria-hidden="true">{selected && <Icon name="check" size={13} />}</span>
                        </span>
                        <strong>{course.title}</strong>
                        <span className="course-pick__desc">{COURSE_BLURB[course.id]}</span>
                        <span className="course-pick__meta">
                          {course.lessonIds.length} lessons · about {Math.max(1, Math.round(course.minutes))} min · {course.level}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="onboarding__step-panel">
                <p className="eyebrow">Keyboard check</p>
                <h1 id="onboarding-title">Works with the keyboard you have.</h1>
                <p className="onboarding__copy">
                  Keystra listens directly to physical key presses. Plug a USB or Bluetooth keyboard into your phone with an OTG
                  adapter and type along on the same lessons as your laptop.
                </p>

                <div className="onboarding__duo">
                  <div className="mini-info">
                    <span className="mini-info__icon mini-info__icon--lime"><Icon name="usb" size={19} /></span>
                    <div>
                      <strong>USB OTG or desktop</strong>
                      <p>Plug in, then press Enter or just start typing. The soft keyboard stays out of your way.</p>
                    </div>
                  </div>
                  <div className="mini-info">
                    <span className="mini-info__icon mini-info__icon--coral"><Icon name="phone" size={19} /></span>
                    <div>
                      <strong>Phone keyboard only</strong>
                      <p>No hardware keyboard? Tap the typing area and use your phone’s keyboard.</p>
                    </div>
                  </div>
                </div>

                <div
                  className={`key-tester${tested ? ' has-key' : ''}`}
                  tabIndex={0}
                  role="group"
                  aria-label="Keyboard tester. Press any key to see it detected."
                  onKeyDown={handleTesterKey}
                >
                  <div className="key-tester__label">
                    <Icon name="keyboard" size={16} />
                    <span>{tested ? 'Key detected' : 'Try it — press any key'}</span>
                  </div>
                  <div className="key-tester__output">
                    {tested ? (
                      <>
                        <kbd>{tested.label}</kbd>
                        <span>{tested.code}</span>
                      </>
                    ) : (
                      <span className="key-tester__waiting">Tap here, then press a key on your keyboard</span>
                    )}
                  </div>
                </div>

                <p className="onboarding__hint">
                  You’re all set{name.trim() ? `, ${name.trim()}` : ''}. Your {goalMin}-minute daily goal starts on your first session.
                </p>
              </div>
            )}
          </div>

          <footer className="onboarding__footer">
            {step > 0 ? (
              <button type="button" className="btn btn--ghost" onClick={() => setStep((s) => Math.max(0, s - 1))}>
                <Icon name="arrow-left" size={17} />
                Back
              </button>
            ) : (
              <div className="onboarding__footer-start">
                <span className="onboarding__footer-note">Free · Private · No sign-up required</span>
                <button
                  type="button"
                  className="text-btn onboarding__account-link"
                  onClick={goToAccount}
                  data-testid="onboarding-have-account"
                >
                  I have an account
                </button>
              </div>
            )}
            {step < 2 ? (
              <button type="button" className="btn btn--primary" onClick={() => setStep((s) => s + 1)}>
                {step === 0 ? 'Choose my path' : 'Almost there'}
                <Icon name="arrow-right" size={17} />
              </button>
            ) : (
              <button type="button" className="btn btn--primary" onClick={finish}>
                Enter Keystra
                <Icon name="check" size={17} />
              </button>
            )}
          </footer>
        </section>
      </div>
    </div>
  );
}
