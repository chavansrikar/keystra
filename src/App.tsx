import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { AppProvider, useApp } from './state';
import { useHashRoute } from './lib/router';
import { scrollToTop } from './lib/typing';
import { Shell } from './components/Shell';
import { Onboarding } from './components/Onboarding';
import { LessonsView } from './views/LessonsView';
import { PlayerView } from './views/PlayerView';
import { TestsView } from './views/TestsView';
import { TestPlayerView } from './views/TestPlayerView';
import { GamesView } from './views/GamesView';
import { GamePlayerView } from './views/GamePlayerView';
import { ProgressView } from './views/ProgressView';
import { SetupView } from './views/SetupView';
import { AccountView } from './views/AccountView';
import { AdminView } from './views/AdminView';
import { NotFoundView } from './views/NotFoundView';

function routeKey(route: ReturnType<typeof useHashRoute>): string {
  switch (route.name) {
    case 'lesson':
      return `lesson/${route.lessonId}`;
    case 'test':
      return `test/${route.durationSec}/${route.category}`;
    case 'game':
      return `game/${route.gameId}`;
    default:
      return route.name;
  }
}

function RoutedApp() {
  const route = useHashRoute();
  const { state } = useApp();
  const key = routeKey(route);

  useEffect(() => {
    scrollToTop();
  }, [key]);

  let view: ReactNode;
  switch (route.name) {
    case 'lessons':
      view = <LessonsView />;
      break;
    case 'lesson':
      view = <PlayerView lessonId={route.lessonId} />;
      break;
    case 'tests':
      view = <TestsView />;
      break;
    case 'test':
      view = <TestPlayerView durationSec={route.durationSec} category={route.category} />;
      break;
    case 'games':
      view = <GamesView />;
      break;
    case 'game':
      view = <GamePlayerView gameId={route.gameId} />;
      break;
    case 'progress':
      view = <ProgressView />;
      break;
    case 'setup':
      view = <SetupView />;
      break;
    case 'account':
      view = <AccountView />;
      break;
    case 'admin':
      view = <AdminView />;
      break;
    default:
      view = <NotFoundView />;
  }

  return (
    <>
      <Shell route={route}>{view}</Shell>
      {!state.profile.onboarded && <Onboarding />}
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <RoutedApp />
    </AppProvider>
  );
}
