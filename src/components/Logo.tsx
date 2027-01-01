interface LogoProps {
  compact?: boolean;
  light?: boolean;
}

export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-mark">
      <rect width="64" height="64" rx="17" fill="#15201D" />
      <rect x="11" y="13" width="42" height="38" rx="11" fill="#D9F26B" />
      <path
        d="M23 22v20M23 32l10-10M23 32l11 10M38 22h5M38 42h5"
        fill="none"
        stroke="#15201D"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="47" cy="49" r="7" fill="#FF6B4A" stroke="#15201D" strokeWidth="3" />
    </svg>
  );
}

export function Logo({ compact = false, light = false }: LogoProps) {
  return (
    <a href="#/lessons" className={`brand${light ? ' brand--light' : ''}`} aria-label="Keystra home">
      <LogoMark size={34} />
      {!compact && (
        <span className="brand__word">
          keystra<span className="brand__dot">.</span>
        </span>
      )}
    </a>
  );
}
