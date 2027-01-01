import { Icon } from '../components/Icon';

export function NotFoundView() {
  return (
    <div className="notfound-page">
      <div className="card notfound">
        <span className="notfound__code" aria-hidden="true">
          4<span>0</span>4
        </span>
        <p className="eyebrow">Page not found</p>
        <h1>This key isn’t on the map.</h1>
        <p className="notfound__copy">
          The page you were looking for may have moved. Head back to your lessons, try a speed test, or visit the arcade.
        </p>
        <div className="notfound__actions">
          <a href="#/lessons" className="btn btn--primary">
            <Icon name="arrow-left" size={17} />
            Back to lessons
          </a>
          <a href="#/tests" className="btn btn--ghost">Take a test</a>
          <a href="#/games" className="btn btn--quiet">Arcade</a>
        </div>
      </div>
    </div>
  );
}
