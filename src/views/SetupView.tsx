import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { COURSES } from '../data/catalog';
import { useApp } from '../state';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';
import { VirtualKeyboard } from '../components/VirtualKeyboard';

const GOAL_OPTIONS = [5, 10, 15, 20, 30, 45, 60];

const OTG_STEPS = [
  {
    title: 'Check your phone’s port',
    text: 'Most Android phones and USB-C iPhones support USB keyboards with an OTG adapter. Tablets with USB-C work the same way.',
  },
  {
    title: 'Plug in your keyboard',
    text: 'Connect a USB keyboard through a USB-C or micro-USB OTG adapter, or pair a Bluetooth keyboard in your phone’s settings.',
  },
  {
    title: 'Open a lesson and start typing',
    text: 'Keystra listens for physical key presses directly. Press Enter or just start typing to begin — your phone’s soft keyboard stays out of the way.',
  },
  {
    title: 'Prefer the on-screen keyboard?',
    text: 'Tap the typing area or the “Phone keyboard” button and the soft keyboard opens. Every keystroke lands in the same lesson.',
  },
];

const OTG_TIPS = [
  'A low-power keyboard with a simple OTG adapter is usually all you need — no app or driver required.',
  'If a keyboard does not respond, unplug it, restart the phone with the adapter connected, then open Keystra again.',
  'Lightning iPhones need Apple’s Camera Adapter; keyboards that draw a lot of power may need a powered USB hub.',
  'Press Enter or start typing on any lesson, test or game intro to begin — no mouse or tap needed. Key Pop and Word Rain work with USB keyboards too.',
];

interface KeyReading {
  label: string;
  code: string;
  keyCode: number | null;
  source: 'keyboard' | 'input';
}

function Toggle({
  checked,
  onChange,
  title,
  description,
  icon,
  testId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  title: string;
  description: string;
  icon: IconName;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`switch-row${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
      data-testid={testId}
    >
      <span className="switch-row__icon">
        <Icon name={icon} size={18} />
      </span>
      <span className="switch-row__text">
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
      <span className="switch" aria-hidden="true">
        <span className="switch__thumb" />
      </span>
    </button>
  );
}

function keyLabel(key: string, fallback: string): string {
  if (key === ' ') return 'Space';
  if (key && key !== 'Unidentified') return key;
  return fallback;
}

export function SetupView() {
  const { state, updateProfile, updateSettings, setActiveCourse, resetAll, user } = useApp();
  const [name, setName] = useState(state.profile.name);
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');

  const [keyInfo, setKeyInfo] = useState<KeyReading | null>(null);
  const [pressed, setPressed] = useState<Set<string>>(() => new Set());
  const [recent, setRecent] = useState<string[]>([]);
  const lastPhysicalRef = useRef(0);

  // Global listener so the tester responds wherever the keyboard is used on this page.
  useEffect(() => {
    const isEditable = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.id === 'key-tester-input') return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const onTesterInput = target instanceof HTMLElement && target.id === 'key-tester-input';
      if (isEditable(target)) return;
      const raw = event.key;
      const code = event.code || '';
      if (raw === 'Unidentified' || !raw) return;

      lastPhysicalRef.current = performance.now();
      if (code && code !== 'Unidentified') {
        setPressed((prev) => {
          if (prev.has(code)) return prev;
          const next = new Set(prev);
          next.add(code);
          return next;
        });
      }
      const label = keyLabel(raw, code || 'Key');
      setKeyInfo({ label, code: code || '—', keyCode: event.keyCode || null, source: 'keyboard' });
      if (raw !== 'Shift' && raw !== 'Control' && raw !== 'Alt' && raw !== 'Meta') {
        setRecent((prev) => [label, ...prev.filter((item) => item !== label)].slice(0, 6));
      }
      // Stop Space from scrolling the page when the tester (not a button) has focus.
      if ((raw === ' ' || raw === 'Tab') && !onTesterInput) {
        const interactive = target instanceof HTMLElement && target.closest('button, a, input, textarea, select, [role="switch"]');
        if (!interactive && raw === ' ') event.preventDefault();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const code = event.code || '';
      if (!code) return;
      setPressed((prev) => {
        if (!prev.has(code)) return prev;
        const next = new Set(prev);
        next.delete(code);
        return next;
      });
    };

    const onWindowBlur = () => setPressed(new Set());

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, []);

  const handleSoftInput = (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    // The input is a capture pad only; clear it so every phone keystroke arrives fresh.
    event.target.value = '';
    if (!value) return;
    // Physical keys are already reported by keydown; input events fill in phone keyboards.
    if (performance.now() - lastPhysicalRef.current < 90) return;
    const chars = Array.from(value);
    const last = chars[chars.length - 1] ?? '';
    if (!last) return;
    const label = last === ' ' ? 'Space' : last;
    setKeyInfo({ label, code: 'input event', keyCode: null, source: 'input' });
    setRecent((prev) => [label, ...prev.filter((item) => item !== label)].slice(0, 6));
  };

  const saveName = (event?: FormEvent) => {
    event?.preventDefault();
    updateProfile({ name: name.trim().slice(0, 24) });
    setName(name.trim().slice(0, 24));
    setSaved(true);
  };

  const confirmReset = async () => {
    if (resetting) return;
    setResetting(true);
    setResetError('');
    try {
      await resetAll();
      setConfirming(false);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Could not reset right now. Please try again.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="setup-page page">
      <header className="page-heading">
        <p className="eyebrow">Keyboard lab &amp; preferences</p>
        <h1>Make Keystra feel like yours.</h1>
        <p className="page-heading__sub">
          Test your keyboard, follow the USB OTG guide, and tune how practice works. Everything is stored privately on this
          device — no account needed, with optional private cloud sync when you sign in.
        </p>
      </header>

      <div className="setup-grid">
        <div className="setup-main">
          <section className="card tester-card" aria-labelledby="tester-title">
            <div className="card-heading">
              <div>
                <span className="eyebrow">Live keyboard tester</span>
                <h2 id="tester-title">Press any key to see it detected</h2>
              </div>
              <span className={`status-pill${keyInfo ? ' is-live' : ''}`}>
                <span className="status-pill__dot" />
                {keyInfo ? 'Listening' : 'Waiting for a key'}
              </span>
            </div>

            <div
              className={`tester-stage${keyInfo ? ' has-key' : ''}`}
              onClick={() => document.getElementById('key-tester-input')?.focus({ preventScroll: true })}
              data-testid="key-tester"
            >
              <div className="tester-readout">
                <div className="tester-readout__key" aria-live="polite">
                  {keyInfo ? (
                    <>
                      <kbd data-testid="tester-key">{keyInfo.label.length === 1 ? keyInfo.label.toUpperCase() : keyInfo.label}</kbd>
                      <div>
                        <span>Detected key</span>
                        <strong>
                          {keyInfo.source === 'input' ? 'Phone keyboard input' : 'Physical keyboard'}
                        </strong>
                      </div>
                    </>
                  ) : (
                    <div className="tester-readout__empty">
                      <Icon name="keyboard" size={22} />
                      <div>
                        <strong>Tap this pad, then press any key</strong>
                        <span>Physical USB, Bluetooth and phone keyboards all show up here.</span>
                      </div>
                    </div>
                  )}
                </div>
                <dl className="tester-meta">
                  <div>
                    <dt>Event code</dt>
                    <dd data-testid="tester-code">{keyInfo?.code ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Key code</dt>
                    <dd>{keyInfo?.keyCode ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Source</dt>
                    <dd>{keyInfo ? (keyInfo.source === 'input' ? 'Soft keyboard' : 'Hardware') : '—'}</dd>
                  </div>
                </dl>
              </div>

              <div className="tester-input-row">
                <label htmlFor="key-tester-input" className="tester-input-row__label">
                  <Icon name="phone" size={15} />
                  Phone keyboard test
                </label>
                <input
                  id="key-tester-input"
                  className="tester-input"
                  type="text"
                  value=""
                  onChange={handleSoftInput}
                  placeholder="Tap here and type on your phone keyboard…"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  aria-label="Phone keyboard test input"
                />
              </div>

              {recent.length > 0 && (
                <div className="tester-recent" aria-label="Recently detected keys">
                  <span>Recent</span>
                  {recent.map((item) => (
                    <kbd key={item}>{item.length === 1 ? item.toUpperCase() : item}</kbd>
                  ))}
                </div>
              )}
            </div>

            <VirtualKeyboard variant="tester" pressedCodes={pressed} className="tester-keyboard" />
            <p className="tester-note">
              <Icon name="info" size={15} />
              Phone keyboards often send a single input event instead of a key name — the pad above catches both. On a phone,
              tap the pad or the phone keyboard field first.
            </p>
          </section>

          <section className="card otg-card" aria-labelledby="otg-title">
            <div className="card-heading">
              <div>
                <span className="eyebrow">USB OTG guide</span>
                <h2 id="otg-title">Type on your phone with a real keyboard</h2>
              </div>
              <span className="muted-pill">4 steps</span>
            </div>

            <div className="otg-diagram" aria-hidden="true">
              <svg viewBox="0 0 640 150" role="img" aria-label="Phone connected through an OTG adapter to a USB keyboard">
                <rect x="18" y="18" width="118" height="114" rx="18" className="otg-diagram__body" />
                <rect x="34" y="34" width="86" height="76" rx="8" className="otg-diagram__screen" />
                <rect x="58" y="116" width="38" height="6" rx="3" className="otg-diagram__detail" />
                <text x="77" y="68" textAnchor="middle" className="otg-diagram__brand">keystra</text>
                <text x="77" y="86" textAnchor="middle" className="otg-diagram__tiny">lesson ready</text>

                <rect x="136" y="67" width="76" height="22" rx="8" className="otg-diagram__adapter" />
                <rect x="212" y="72" width="22" height="12" rx="3" className="otg-diagram__detail" />
                <text x="174" y="56" textAnchor="middle" className="otg-diagram__label">OTG adapter</text>

                <rect x="234" y="70" width="200" height="16" rx="7" className="otg-diagram__cable" />

                <rect x="434" y="30" width="190" height="96" rx="16" className="otg-diagram__keyboard" />
                {[0, 1, 2].map((row) =>
                  Array.from({ length: row === 2 ? 6 : 8 }, (_, col) => (
                    <rect
                      key={`${row}-${col}`}
                      x={446 + col * 20 + (row === 1 ? 8 : 0)}
                      y={44 + row * 23}
                      width="15"
                      height="16"
                      rx="4"
                      className="otg-diagram__key"
                    />
                  )),
                )}
                <text x="529" y="144" textAnchor="middle" className="otg-diagram__label">USB keyboard</text>
              </svg>
            </div>

            <ol className="otg-steps">
              {OTG_STEPS.map((step, i) => (
                <li key={step.title}>
                  <span className="otg-steps__num">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <strong>{step.title}</strong>
                    <p>{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="otg-tips">
              <h3>
                <Icon name="lightbulb" size={17} />
                Good to know
              </h3>
              <ul>
                {OTG_TIPS.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
          </section>
        </div>

        <aside className="setup-side">
          <section className="card prefs-card" aria-labelledby="profile-title">
            <div className="card-heading">
              <div>
                <span className="eyebrow">You</span>
                <h2 id="profile-title">Profile &amp; practice</h2>
              </div>
            </div>

            <form className="name-form" onSubmit={saveName}>
              <label className="field" htmlFor="setup-name">
                <span className="field__label">Display name</span>
                <span className="field__control">
                  <Icon name="user" size={18} />
                  <input
                    id="setup-name"
                    type="text"
                    value={name}
                    maxLength={24}
                    placeholder="What should we call you?"
                    autoComplete="off"
                    onChange={(e) => {
                      setName(e.target.value);
                      setSaved(false);
                    }}
                    onBlur={() => {
                      if (name.trim().slice(0, 24) !== state.profile.name) saveName();
                    }}
                  />
                </span>
              </label>
              <div className="name-form__foot">
                <span className="name-form__hint" role="status">
                  {saved ? 'Saved — greetings updated.' : 'Used in your daily greeting on the Lessons page.'}
                </span>
                <button type="submit" className="btn btn--dark btn--sm">
                  Save name
                </button>
              </div>
            </form>

            <div className="prefs-block">
              <span className="field__label">Appearance</span>
              <div className="seg-row seg-row--pills" role="group" aria-label="Theme">
                <button
                  type="button"
                  className={`seg-chip${state.settings.theme === 'light' ? ' is-active' : ''}`}
                  aria-pressed={state.settings.theme === 'light'}
                  onClick={() => updateSettings({ theme: 'light' })}
                  data-testid="theme-light"
                >
                  <Icon name="sun" size={15} />
                  Light
                </button>
                <button
                  type="button"
                  className={`seg-chip${state.settings.theme === 'dark' ? ' is-active' : ''}`}
                  aria-pressed={state.settings.theme === 'dark'}
                  onClick={() => updateSettings({ theme: 'dark' })}
                  data-testid="theme-dark"
                >
                  <Icon name="moon" size={15} />
                  Dark
                </button>
              </div>
            </div>

            <div className="prefs-block">
              <span className="field__label">Daily practice goal</span>
              <div className="goal-chip-row" role="group" aria-label="Daily practice goal in minutes">
                {GOAL_OPTIONS.map((min) => (
                  <button
                    key={min}
                    type="button"
                    className={`goal-chip${state.settings.dailyGoalMin === min ? ' is-active' : ''}`}
                    aria-pressed={state.settings.dailyGoalMin === min}
                    onClick={() => updateSettings({ dailyGoalMin: min })}
                    data-testid={`goal-${min}`}
                  >
                    {min}
                    <small>min</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="prefs-block">
              <span className="field__label">Practice behaviour</span>
              <div className="switch-list">
                <Toggle
                  checked={state.settings.sound}
                  onChange={(next) => updateSettings({ sound: next })}
                  title="Key sounds"
                  description="Soft clicks and chimes while you type and play."
                  icon="volume"
                  testId="toggle-sound"
                />
                <Toggle
                  checked={state.settings.showKeyboard}
                  onChange={(next) => updateSettings({ showKeyboard: next })}
                  title="On-screen keyboard guide"
                  description="Show the virtual keyboard, finger colours and next-key hints."
                  icon="keyboard"
                  testId="toggle-keyboard"
                />
                <Toggle
                  checked={state.settings.stopOnMistakes}
                  onChange={(next) => updateSettings({ stopOnMistakes: next })}
                  title="Stop on mistakes in lessons"
                  description="On: the cursor waits for the right key. Off: mistakes are counted and the cursor moves on."
                  icon="target"
                  testId="toggle-stop"
                />
              </div>
            </div>

            <div className="prefs-block">
              <span className="field__label">Active learning path</span>
              <div className="path-options" role="group" aria-label="Active learning path">
                {COURSES.map((course) => {
                  const selected = state.profile.activeCourse === course.id;
                  return (
                    <button
                      key={course.id}
                      type="button"
                      className={`path-option path-option--${course.accent}${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      onClick={() => setActiveCourse(course.id)}
                      data-testid={`path-option-${course.id}`}
                    >
                      <span className="path-option__dot" />
                      <span className="path-option__text">
                        <strong>{course.title}</strong>
                        <span>{course.kicker} · {course.level}</span>
                      </span>
                      <span className="path-option__check" aria-hidden="true">
                        {selected && <Icon name="check" size={13} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="card danger-card" aria-labelledby="data-title">
            <div className="card-heading">
              <div>
                <span className="eyebrow">Local data</span>
                <h2 id="data-title">Privacy &amp; reset</h2>
              </div>
              <span className="lock-pill">
                <Icon name="lock" size={13} />
                {user ? 'Local + cloud' : 'On this device'}
              </span>
            </div>
            <p className="danger-card__copy">
              Keystra keeps your lessons, test results, XP and settings in this browser’s local storage. Practice works without an
              account; sign in from Account to add private cloud sync across devices. Clearing browser data removes local progress,
              and resetting clears both copies while you’re signed in.
            </p>
            <div className="privacy-sync-row">
              <Icon name="lock" size={15} />
              <span>{user ? `Signed in as ${user.email}. New sessions sync privately.` : 'Want private sync across devices?'}</span>
              <a href="#/account" className="text-btn" data-testid="setup-account-link">
                {user ? 'Manage account' : 'Set up sync'}
              </a>
            </div>
            {confirming ? (
              <div className="confirm-box" role="alertdialog" aria-labelledby="confirm-title">
                <strong id="confirm-title">{user ? 'Reset local and cloud history?' : 'Reset everything?'}</strong>
                <p>
                  {user
                    ? 'This permanently clears all lessons, scores, XP, badges and settings on this device, deletes your synced cloud history, and restarts the welcome tour.'
                    : 'This permanently clears all lessons, scores, XP, badges and settings, and restarts the welcome tour.'}
                </p>
                {resetError && (
                  <p className="form-error" role="alert" data-testid="reset-error">
                    <Icon name="alert" size={16} />
                    <span>{resetError}</span>
                  </p>
                )}
                <div className="confirm-box__actions">
                  <button
                    type="button"
                    className="btn btn--danger"
                    onClick={confirmReset}
                    disabled={resetting}
                    data-testid="confirm-reset"
                  >
                    {resetting ? 'Resetting…' : 'Yes, reset everything'}
                  </button>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => setConfirming(false)} disabled={resetting}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn--danger-ghost"
                onClick={() => {
                  setResetError('');
                  setConfirming(true);
                }}
                data-testid="open-reset"
              >
                <Icon name="reset" size={16} />
                Reset all progress
              </button>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
