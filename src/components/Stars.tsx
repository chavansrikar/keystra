import { Icon } from './Icon';

interface StarsProps {
  value: number;
  max?: number;
  size?: number;
  className?: string;
  label?: string;
}

export function Stars({ value, max = 3, size = 16, className, label }: StarsProps) {
  return (
    <span
      className={`stars${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={label ?? `${value} of ${max} stars`}
    >
      {Array.from({ length: max }, (_, i) => (
        <Icon key={i} name="star" size={size} className={i < value ? 'star is-on' : 'star is-off'} />
      ))}
    </span>
  );
}
