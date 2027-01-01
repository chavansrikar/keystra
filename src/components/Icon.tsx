import type { ReactNode, SVGProps } from 'react';

export type IconName =
  | 'keyboard'
  | 'bolt'
  | 'gamepad'
  | 'chart'
  | 'sliders'
  | 'sun'
  | 'moon'
  | 'arrow-right'
  | 'arrow-left'
  | 'arrow-up-right'
  | 'play'
  | 'pause'
  | 'check'
  | 'star'
  | 'flame'
  | 'clock'
  | 'target'
  | 'trophy'
  | 'book'
  | 'code'
  | 'hash'
  | 'layers'
  | 'anchor'
  | 'spark'
  | 'speed'
  | 'usb'
  | 'phone'
  | 'volume'
  | 'reset'
  | 'close'
  | 'info'
  | 'lightbulb'
  | 'lock'
  | 'refresh'
  | 'menu'
  | 'rain'
  | 'bubble'
  | 'user'
  | 'chevron-right'
  | 'alert'
  | 'heart';

const ICONS: Record<IconName, ReactNode> = {
  keyboard: (
    <>
      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
      <path d="M6 9.5h.01M9.2 9.5h.01M12.4 9.5h.01M15.6 9.5h.01M18 9.5h.01M6 12.6h.01M9.2 12.6h.01M12.4 12.6h.01M15.6 12.6h.01M18 12.6h.01M8 15.6h8" />
    </>
  ),
  bolt: <path d="M13 2.5 4.5 13.8h6.2L10 21.5l8.8-11.6h-6.3L13 2.5Z" />,
  gamepad: (
    <>
      <path d="M6.5 8.5h11a4.5 4.5 0 0 1 4.3 5.8l-1 3.5a2.7 2.7 0 0 1-4.7 1L14 16.5h-4l-2.1 2.3a2.7 2.7 0 0 1-4.7-1l-1-3.5A4.5 4.5 0 0 1 6.5 8.5Z" />
      <path d="M7.5 11.5v3M6 13h3M15.5 12h.01M18 14h.01" />
    </>
  ),
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  sliders: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2.2" />
      <circle cx="9" cy="17" r="2.2" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6" />
    </>
  ),
  moon: <path d="M20.5 14.2A8.6 8.6 0 0 1 9.8 3.5a8.6 8.6 0 1 0 10.7 10.7Z" />,
  'arrow-right': <path d="M4 12h16M14 6l6 6-6 6" />,
  'arrow-left': <path d="M20 12H4M10 6l-6 6 6 6" />,
  'arrow-up-right': <path d="M7 17 17 7M8 7h9v9" />,
  play: <path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" />,
  pause: (
    <>
      <rect x="6.5" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.9" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  check: <path d="m4.5 12.5 5 5 10-11" />,
  star: <path d="m12 3 2.7 5.6 6.2.8-4.6 4.2 1.2 6.1L12 16.8 6.5 19.7l1.2-6.1L3.1 9.4l6.2-.8L12 3Z" fill="currentColor" />,
  flame: <path d="M12 21c3.9 0 6.8-2.6 6.8-6.4 0-2.8-1.8-4.9-3.4-6.7-.5 1.3-1.3 2.2-2.3 2.7.2-2.8-1-5.7-3.7-7.6.2 2.5-.8 4.4-2.5 6.5-1.4 1.7-2.5 3.3-2.5 5.3C4.4 18.3 7.8 21 12 21Z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.2l3.4 2" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4h8v5.5a4 4 0 0 1-8 0V4Z" />
      <path d="M8 6H4.5v1.5A3 3 0 0 0 7.5 10.5M16 6h3.5v1.5a3 3 0 0 1-3 3M12 13.5V17M8.5 20.5h7M10 17h4" />
    </>
  ),
  book: <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21V5.5ZM4 18.5A2.5 2.5 0 0 1 6.5 16H20" />,
  code: <path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15" />,
  hash: <path d="M5 9h15M4 15h15M10 3.5 8 20.5M16 3.5l-2 17" />,
  layers: <path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" />,
  anchor: (
    <>
      <circle cx="12" cy="5" r="2.3" />
      <path d="M12 7.3V21M5 12H2.8a9.2 9.2 0 0 0 18.4 0H19M8 11h8" />
    </>
  ),
  spark: <path d="M12 2.5c.6 5.2 2.8 7.4 8 8-5.2.6-7.4 2.8-8 8-.6-5.2-2.8-7.4-8-8 5.2-.6 7.4-2.8 8-8ZM19 16.5c.2 1.8.9 2.5 2.7 2.7-1.8.2-2.5.9-2.7 2.7-.2-1.8-.9-2.5-2.7-2.7 1.8-.2 2.5-.9 2.7-2.7Z" />,
  speed: (
    <>
      <path d="M4.2 17.5a9 9 0 1 1 15.6 0" />
      <path d="m12 14 4-4.5" />
      <circle cx="12" cy="14.5" r="1.5" fill="currentColor" />
    </>
  ),
  usb: (
    <>
      <path d="M12 21V4M12 4l-2.2 2.4M12 4l2.2 2.4M12 15l-4-2.5V9M12 17l4-2.5V11" />
      <circle cx="8" cy="8" r="1.2" fill="currentColor" />
      <rect x="14.2" y="9" width="3.6" height="3.6" rx="0.6" />
      <circle cx="12" cy="21" r="1.4" fill="currentColor" />
    </>
  ),
  phone: (
    <>
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.6" />
      <path d="M10.5 18.5h3" />
    </>
  ),
  volume: <path d="M4 9.5v5h3.5l4.5 4V5.5l-4.5 4H4ZM16 9a4.2 4.2 0 0 1 0 6M18.8 6.2a8.2 8.2 0 0 1 0 11.6" />,
  reset: <path d="M4 5v5h5M4.6 10A8.5 8.5 0 1 1 6 17.2" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.5h.01" />
    </>
  ),
  lightbulb: (
    <>
      <path d="M9 18h6M10 21h4M8.2 14.8a6 6 0 1 1 7.6 0c-.8.7-1.3 1.4-1.3 2.2h-5c0-.8-.5-1.5-1.3-2.2Z" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5" />
    </>
  ),
  refresh: <path d="M20 5v5h-5M20 10a8.5 8.5 0 0 0-15.4-2.4M4 19v-5h5M4 14a8.5 8.5 0 0 0 15.4 2.4" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  rain: <path d="M7 15.5a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17 8.6a3.6 3.6 0 0 1 .4 7.1M8.5 18.5l-.8 2M12.5 18.5l-.8 2M16.5 18.5l-.8 2" />,
  bubble: (
    <>
      <circle cx="9.5" cy="14.5" r="5" />
      <circle cx="17.5" cy="6.5" r="2.8" />
      <path d="M8 12.5a2 2 0 0 1 2-1.3" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  'chevron-right': <path d="m9 5 7 7-7 7" />,
  alert: (
    <>
      <path d="M12 3.5 2.8 19.5h18.4L12 3.5Z" />
      <path d="M12 9.5v4.5M12 16.8h.01" />
    </>
  ),
  heart: <path d="M12 20.5S3.5 15.2 3.5 8.7A4.7 4.7 0 0 1 12 5.9a4.7 4.7 0 0 1 8.5 2.8c0 6.5-8.5 11.8-8.5 11.8Z" />,
};

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 20, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `icon ${className}` : 'icon'}
      {...rest}
    >
      {ICONS[name]}
    </svg>
  );
}
