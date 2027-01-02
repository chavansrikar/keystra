import { useState } from 'react';
import type { FormEvent } from 'react';
import { useApp } from '../state';
import { Icon } from '../components/Icon';
import { completedLessonCount, formatDateShort, totalStars } from '../lib/stats';

const VERCEL_APP = 'https://keystra-typing.vercel.app';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Mode = 'signin' | 'signup';

function formatSyncTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function AuthForm() {
  const { signIn, signUp } = useApp();
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function switchMode(next: Mode) {
    if (busy || next === mode) return;
    setMode(next);
    setError('');
    setPassword('');
    setConfirm('');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const cleanEmail = email.trim();
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (mode === 'signup') {
      if (password.length < 8) {
        setError('Choose a password with at least 8 characters.');
        return;
      }
      if (password !== confirm) {
        setError('The two passwords do not match.');
        return;
      }
    } else if (!password) {
      setError('Enter your password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (mode === 'signup') {
        await signUp({ name, email: cleanEmail, password });
      } else {
        await signIn(cleanEmail, password);
      }
      setPassword('');
      setConfirm('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card account-card" aria-labelledby="account-form-title">
      <div className="account-card__head">
        <span className="account-card__icon">
          <Icon name={mode === 'signin' ? 'user' : 'spark'} size={20} />
        </span>
        <div>
          <p className="eyebrow">{mode === 'signin' ? 'Welcome back' : 'Join Keystra'}</p>
          <h2 id="account-form-title">{mode === 'signin' ? 'Sign in to sync your progress.' : 'Create your private account.'}</h2>
        </div>
      </div>

      <form className="account-form" onSubmit={handleSubmit} noValidate>
        {mode === 'signup' && (
          <label className="field" htmlFor="auth-name">
            <span className="field__label">Name (optional)</span>
            <span className="field__control">
              <Icon name="user" size={17} />
              <input
                id="auth-name"
                data-testid="auth-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                placeholder="What should we call you?"
                autoComplete="name"
                autoCapitalize="words"
              />
            </span>
          </label>
        )}

        <label className="field" htmlFor="auth-email">
          <span className="field__label">Email</span>
          <span className="field__control">
            <Icon name="user" size={17} />
            <input
              id="auth-email"
              data-testid="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </span>
        </label>

        <label className="field" htmlFor="auth-password">
          <span className="field__label">Password</span>
          <span className="field__control">
            <Icon name="lock" size={17} />
            <input
              id="auth-password"
              data-testid="auth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              minLength={mode === 'signup' ? 8 : undefined}
            />
          </span>
        </label>

        {mode === 'signup' && (
          <label className="field" htmlFor="auth-confirm">
            <span className="field__label">Confirm password</span>
            <span className="field__control">
              <Icon name="lock" size={17} />
              <input
                id="auth-confirm"
                data-testid="auth-confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Type it once more"
                autoComplete="new-password"
              />
            </span>
          </label>
        )}

        {error && (
          <p className="form-error" role="alert" data-testid="account-error">
            <Icon name="alert" size={16} />
            <span>{error}</span>
          </p>
        )}

        <button
          type="submit"
          className="btn btn--primary btn--lg account-form__submit"
          data-testid={mode === 'signup' ? 'auth-signup' : 'auth-signin'}
          disabled={busy}
        >
          {busy ? (mode === 'signup' ? 'Creating account…' : 'Signing in…') : mode === 'signup' ? 'Create account' : 'Sign in'}
          {!busy && <Icon name="arrow-right" size={17} />}
        </button>
      </form>

      <p className="account-form__switch">
        {mode === 'signin' ? 'New to Keystra accounts?' : 'Already have an account?'}{' '}
        <button
          type="button"
          className="text-btn"
          data-testid={mode === 'signin' ? 'auth-switch-signup' : 'auth-switch-signin'}
          onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
        >
          {mode === 'signin' ? 'Create one' : 'Sign in instead'}
        </button>
      </p>
    </section>
  );
}

function SignedInPanel() {
  const { state, user, syncStatus, lastSyncedAt, syncError, signOut, syncNow } = useApp();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  if (!user) return null;

  const lessonsDone = completedLessonCount(state);
  const stars = totalStars(state);
  const displayName = user.name || user.email;
  const initial = displayName.charAt(0).toUpperCase();

  const syncLabel =
    syncStatus === 'syncing'
      ? 'Syncing…'
      : syncStatus === 'synced'
        ? 'All progress synced'
        : syncStatus === 'error'
          ? 'Sync needs attention'
          : 'Waiting to sync';
  const syncDetail =
    syncStatus === 'synced' && lastSyncedAt
      ? `Last synced at ${formatSyncTime(lastSyncedAt)}. New practice uploads automatically.`
      : syncStatus === 'error'
        ? syncError || 'Could not sync your progress right now.'
        : syncStatus === 'syncing'
          ? 'Uploading your latest practice to your private cloud history…'
          : 'Finish a lesson, test or game and it syncs a moment later.';

  async function handleSyncNow() {
    setActionError('');
    try {
      await syncNow();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not sync right now.');
    }
  }

  async function handleSignOut() {
    if (busy) return;
    setBusy(true);
    setActionError('');
    try {
      await signOut();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not sign out. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="account-grid">
      <section className="card account-card" data-testid="account-signed-in">
        <div className="account-identity">
          <span className="account-avatar" aria-hidden="true">{initial}</span>
          <div className="account-identity__text">
            <h2>{displayName}</h2>
            <p>{user.email}</p>
          </div>
          {user.isAdmin && (
            <span className="pill account-admin-pill">
              <Icon name="lock" size={13} />
              Admin
            </span>
          )}
        </div>

        <div className={`account-sync account-sync--${syncStatus}`}>
          <div className="account-sync__text">
            <span className="eyebrow">Cloud history</span>
            <strong data-testid="sync-status" role="status">{syncLabel}</strong>
            <p>{syncDetail}</p>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={handleSyncNow}
            disabled={syncStatus === 'syncing'}
            data-testid="sync-now"
          >
            <Icon name="refresh" size={15} />
            Sync now
          </button>
        </div>

        {actionError && (
          <p className="form-error" role="alert" data-testid="account-action-error">
            <Icon name="alert" size={16} />
            <span>{actionError}</span>
          </p>
        )}

        <div className="account-stats" aria-label="Synced progress summary">
          <div>
            <span>XP</span>
            <strong>{state.xp.toLocaleString()}</strong>
          </div>
          <div>
            <span>Lessons done</span>
            <strong>{lessonsDone}</strong>
          </div>
          <div>
            <span>Stars</span>
            <strong>{stars}</strong>
          </div>
          <div>
            <span>Sessions</span>
            <strong>{state.sessions.length}</strong>
          </div>
        </div>

        <div className="account-actions">
          {user.isAdmin && (
            <a href="#/admin" className="btn btn--dark" data-testid="admin-link">
              <Icon name="sliders" size={16} />
              Admin console
            </a>
          )}
          <a href="#/setup" className="btn btn--ghost">
            <Icon name="sliders" size={16} />
            Preferences
          </a>
          <button type="button" className="btn btn--ghost" onClick={handleSignOut} disabled={busy} data-testid="auth-signout">
            <Icon name="arrow-left" size={16} />
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>

        <p className="account-note">
          Member since {formatDateShort(user.createdAt)}. Signing out removes the local practice history from this browser;
          it stays safe in your account for next time. Resetting from Setup also clears your cloud history while signed in.
        </p>
      </section>

      <aside className="account-side">
        <section className="card account-benefits" aria-labelledby="account-privacy-title">
          <h2 id="account-privacy-title">Privacy, plainly</h2>
          <ul>
            <li>
              <span className="account-benefits__icon"><Icon name="lock" size={17} /></span>
              <div>
                <strong>Private history</strong>
                <p>Your learning record lives in Keystra’s private cloud store. Only you — and the site admin — can see it.</p>
              </div>
            </li>
            <li>
              <span className="account-benefits__icon"><Icon name="sliders" size={17} /></span>
              <div>
                <strong>Preferences stay local</strong>
                <p>Theme, sounds, keyboard guide, daily goal and onboarding never leave this device.</p>
              </div>
            </li>
            <li>
              <span className="account-benefits__icon"><Icon name="refresh" size={17} /></span>
              <div>
                <strong>Local-first, always</strong>
                <p>Practice works without an account. When signed in, new sessions sync a moment after you finish.</p>
              </div>
            </li>
            <li>
              <span className="account-benefits__icon"><Icon name="reset" size={17} /></span>
              <div>
                <strong>Erase anytime</strong>
                <p>Reset in Setup clears local and cloud history together while you’re signed in.</p>
              </div>
            </li>
          </ul>
        </section>
      </aside>
    </div>
  );
}

export function AccountView() {
  const { authStatus } = useApp();

  return (
    <div className="account-page page" data-testid="account-page">
      <header className="page-heading">
        <p className="eyebrow">Account &amp; private sync</p>
        <h1>{authStatus === 'authenticated' ? 'Your progress, privately synced.' : 'Take your progress with you.'}</h1>
        <p className="page-heading__sub">
          Keystra works fully on this device without an account. Sign in to back up your learning history privately and
          continue on another device — only you and the site admin can see it.
        </p>
      </header>

      {authStatus === 'checking' && (
        <section className="card account-card account-state" aria-busy="true" aria-live="polite">
          <span className="account-card__icon"><Icon name="refresh" size={20} /></span>
          <div>
            <h2>Checking your session…</h2>
            <p>Looking for a signed-in Keystra account on this browser.</p>
          </div>
        </section>
      )}

      {authStatus === 'unavailable' && (
        <section className="card account-card account-unavailable" data-testid="account-unavailable">
          <span className="account-card__icon"><Icon name="lock" size={20} /></span>
          <h2>Accounts aren’t available on this address.</h2>
          <p>
            This copy of Keystra is the static build, so everything stays private on this device. To create an account or
            sync your history across devices, open the hosted app:
          </p>
          <a className="btn btn--primary" href={`${VERCEL_APP}/#/account`}>
            Open Keystra with accounts
            <Icon name="arrow-up-right" size={16} />
          </a>
          <p className="account-note">Your local progress stays exactly where it is. Nothing has been uploaded.</p>
        </section>
      )}

      {authStatus === 'anonymous' && (
        <div className="account-grid">
          <AuthForm />
          <aside className="account-side">
            <section className="card account-benefits" aria-labelledby="account-benefits-title">
              <h2 id="account-benefits-title">What sync gives you</h2>
              <ul>
                <li>
                  <span className="account-benefits__icon"><Icon name="lock" size={17} /></span>
                  <div>
                    <strong>Private by design</strong>
                    <p>Your history is tied to your account. Other learners can’t see it — only you and the site admin.</p>
                  </div>
                </li>
                <li>
                  <span className="account-benefits__icon"><Icon name="chart" size={17} /></span>
                  <div>
                    <strong>Pick up on any device</strong>
                    <p>Sign in on another browser and your lessons, tests, games, XP and trouble keys are waiting.</p>
                  </div>
                </li>
                <li>
                  <span className="account-benefits__icon"><Icon name="refresh" size={17} /></span>
                  <div>
                    <strong>Local-first, always</strong>
                    <p>Keep practicing offline. Anything saved before you sign up merges into your account automatically.</p>
                  </div>
                </li>
                <li>
                  <span className="account-benefits__icon"><Icon name="sliders" size={17} /></span>
                  <div>
                    <strong>Settings stay yours</strong>
                    <p>Theme, sounds, keyboard guide and daily goal remain on this device and are never uploaded.</p>
                  </div>
                </li>
              </ul>
            </section>
          </aside>
        </div>
      )}

      {authStatus === 'authenticated' && <SignedInPanel />}
    </div>
  );
}
