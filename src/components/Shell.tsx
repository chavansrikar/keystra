import { useEffect } from 'react';
import type { ReactNode } from 'react';
import type { Route } from '../types';
import { useApp } from '../state';
import { streakDays } from '../lib/stats';
import { Logo } from './Logo';
import { Icon } from './Icon';
import type { IconName } from './Icon';

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  match: string[];
}

export const NAV_ITEMS: NavItem[] = [
  { href: '#/lessons', label: 'Lessons', icon: 'keyboard', match: ['lessons', 'lesson'] },
  { href: '#/tests', label: 'Tests', icon: 'bolt', match: ['tests', 'test'] },
  { href: '#/games', label: 'Games', icon: 'gamepad', match: ['games', 'game'] },
  { href: '#/progress', label: 'Progress', icon: 'chart', match: ['progress'] },
  { href: '#/setup', label: 'Setup', icon: 'sliders', match: ['setup'] },
];

export function activeNav(route: Route): string {
  return NAV_ITEMS.find((item) => item.match.includes(route.name))?.href ?? '#/lessons';
}

export function ThemeToggle() {
  const { state, updateSettings } = useApp();
  const isDark = state.settings.theme === 'dark';
  return (
    <button
      type="button"
      className="icon-btn theme-toggle"
      onClick={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Light theme' : 'Dark theme'}
    >
      <Icon name={isDark ? 'sun' : 'moon'} size={18} />
    </button>
  );
}

interface ShellProps {
  route: Route;
  children: ReactNode;
}

export function Shell({ route, children }: ShellProps) {
  const { state, user } = useApp();
  const active = activeNav(route);
  const immersive = route.name === 'lesson' || route.name === 'test' || route.name === 'game';
  const streak = streakDays(state);
  const displayName = user?.name || state.profile.name.trim() || user?.email || 'K';
  const initial = (displayName.trim().charAt(0) || 'K').toUpperCase();
  const accountActive = route.name === 'account' || route.name === 'admin';

  useEffect(() => {
    document.body.classList.toggle('is-immersive', immersive);
    return () => document.body.classList.remove('is-immersive');
  }, [immersive]);

  if (immersive) {
    return <div className="shell shell--immersive">{children}</div>;
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-header__inner">
          <Logo />
          <nav className="desktop-nav" aria-label="Primary">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={`desktop-nav__link${active === item.href ? ' is-active' : ''}`}
                aria-current={active === item.href ? 'page' : undefined}
              >
                <Icon name={item.icon} size={17} />
                <span>{item.label}</span>
              </a>
            ))}
          </nav>
          <div className="site-header__actions">
            <span className="streak-chip" title="Practice streak">
              <Icon name="flame" size={15} />
              <span>{streak}</span>
              <span className="streak-chip__label">day streak</span>
            </span>
            <ThemeToggle />
            <a
              href="#/account"
              className={`avatar${accountActive ? ' is-active' : ''}`}
              aria-label="Account and settings"
              aria-current={accountActive ? 'page' : undefined}
              title={user ? `Account — ${user.email}` : 'Account and settings'}
              data-testid="account-link"
            >
              {initial}
            </a>
          </div>
        </div>
      </header>

      <main id="main-content" className="site-main" tabIndex={-1}>
        {children}
      </main>

      <footer className="site-footer">
        <div className="site-footer__inner">
          <span>Keystra — a calmer way to learn your keyboard.</span>
          <span className="site-footer__meta">Local-first · Optional private cloud sync · Works with USB OTG keyboards</span>
        </div>
      </footer>

      <nav className="bottom-nav" aria-label="Primary mobile">
        {NAV_ITEMS.map((item) => {
          const isActive = active === item.href;
          return (
            <a
              key={item.href}
              href={item.href}
              className={`bottom-nav__item${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="bottom-nav__icon">
                <Icon name={item.icon} size={21} />
              </span>
              <span className="bottom-nav__label">{item.label}</span>
            </a>
          );
        })}
      </nav>
    </div>
  );
}
