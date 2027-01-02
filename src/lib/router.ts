import { useEffect, useState } from 'react';
import type { Route } from '../types';
import { LESSON_BY_ID } from '../data/catalog';
import { durationLabel, isTestCategory, TEST_DURATIONS } from './typing';

const GAME_IDS = ['word-rain', 'key-pop'] as const;
const DURATIONS = TEST_DURATIONS.map((d) => d.sec as number);

export function parseHash(rawHash: string): Route {
  const hash = rawHash.replace(/^#/, '').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!hash) return { name: 'lessons' };
  const [head, a, b] = hash.split('/');
  switch (head) {
    case 'lessons':
      return { name: 'lessons' };
    case 'lesson':
      if (a && LESSON_BY_ID[a]) return { name: 'lesson', lessonId: a };
      return { name: 'notfound' };
    case 'tests':
      return { name: 'tests' };
    case 'test': {
      const sec = Number(a);
      if (DURATIONS.includes(sec) && b && isTestCategory(b)) {
        return { name: 'test', durationSec: sec, category: b };
      }
      return { name: 'notfound' };
    }
    case 'games':
      return { name: 'games' };
    case 'game':
      if (a && (GAME_IDS as readonly string[]).includes(a)) return { name: 'game', gameId: a as (typeof GAME_IDS)[number] };
      return { name: 'notfound' };
    case 'progress':
      return { name: 'progress' };
    case 'setup':
      return { name: 'setup' };
    case 'account':
      return { name: 'account' };
    case 'admin':
      return { name: 'admin' };
    default:
      return { name: 'notfound' };
  }
}

export function routeToHash(route: Route): string {
  switch (route.name) {
    case 'lessons':
      return '#/lessons';
    case 'lesson':
      return `#/lesson/${route.lessonId}`;
    case 'tests':
      return '#/tests';
    case 'test':
      return `#/test/${route.durationSec}/${route.category}`;
    case 'games':
      return '#/games';
    case 'game':
      return `#/game/${route.gameId}`;
    case 'progress':
      return '#/progress';
    case 'setup':
      return '#/setup';
    case 'account':
      return '#/account';
    case 'admin':
      return '#/admin';
    default:
      return '#/lessons';
  }
}

export function navigate(path: string): void {
  const target = path.startsWith('#') ? path : `#${path.startsWith('/') ? path : `/${path}`}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  window.location.hash = target;
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export function testPath(durationSec: number, category: string): string {
  return `/test/${durationSec}/${category}`;
}

export function testTitle(durationSec: number, category: string): string {
  return `${durationLabel(durationSec)} ${isTestCategory(category) ? category : ''} test`;
}
