import { KeyPop } from './games/KeyPop';
import { WordRain } from './games/WordRain';

export function GamePlayerView({ gameId }: { gameId: string }) {
  if (gameId === 'word-rain') return <WordRain />;
  if (gameId === 'key-pop') return <KeyPop />;
  return (
    <div className="notfound card">
      <p className="eyebrow">Game not found</p>
      <h1>That arcade cabinet is empty.</h1>
      <p>Choose Word Rain or Key Pop from the arcade.</p>
      <a href="#/games" className="btn btn--primary">Back to arcade</a>
    </div>
  );
}
