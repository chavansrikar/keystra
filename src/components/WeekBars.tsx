import type { DayActivity } from '../lib/stats';
import { formatMinutes } from '../lib/stats';

interface WeekBarsProps {
  days: DayActivity[];
  goalSec?: number;
  compact?: boolean;
}

export function WeekBars({ days, goalSec, compact = false }: WeekBarsProps) {
  const maxSec = Math.max(goalSec ?? 0, 60, ...days.map((d) => d.seconds));
  return (
    <div className={`week-bars${compact ? ' week-bars--compact' : ''}`} role="group" aria-label="Practice minutes over the last seven days">
      {days.map((day) => {
        const pct = Math.max(day.seconds > 0 ? 9 : 3, Math.round((day.seconds / maxSec) * 100));
        const hitGoal = Boolean(goalSec && day.seconds >= goalSec);
        return (
          <div
            key={day.key}
            className={`week-bar${day.isToday ? ' is-today' : ''}${hitGoal ? ' is-goal' : ''}`}
            role="img"
            aria-label={`${day.weekday}: ${formatMinutes(day.seconds)}`}
            title={`${day.weekday}: ${formatMinutes(day.seconds)}`}
          >
            <div className="week-bar__track">
              <span className="week-bar__fill" style={{ height: `${pct}%` }} />
            </div>
            <span className="week-bar__label" aria-hidden="true">{compact ? day.weekday.slice(0, 1) : day.weekday.slice(0, 2)}</span>
          </div>
        );
      })}
    </div>
  );
}
