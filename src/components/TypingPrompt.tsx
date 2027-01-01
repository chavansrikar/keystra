import { useEffect, useRef } from 'react';

interface TypingPromptProps {
  text: string;
  index: number;
  variant: 'lesson' | 'test';
  error?: boolean;
}

/**
 * Renders the text one character at a time. Words wrap naturally at spaces while
 * timed tests auto-scroll a rolling window so the active line stays in view.
 */
export function TypingPrompt({ text, index, variant, error = false }: TypingPromptProps) {
  const ref = useRef<HTMLDivElement>(null);
  const chars = Array.from(text);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    if (variant !== 'test') {
      container.scrollTop = 0;
      return;
    }
    const current = container.querySelector<HTMLElement>('[data-current="true"]');
    if (!current) return;
    const cRect = container.getBoundingClientRect();
    const eRect = current.getBoundingClientRect();
    const topLimit = cRect.top + cRect.height * 0.22;
    const bottomLimit = cRect.top + cRect.height * 0.66;
    if (eRect.bottom > bottomLimit) {
      container.scrollTop += eRect.bottom - bottomLimit;
    } else if (eRect.top < topLimit) {
      container.scrollTop -= topLimit - eRect.top;
    }
  }, [index, text, variant]);

  return (
    <div
      ref={ref}
      className={`tp tp--${variant}${error ? ' has-error' : ''}`}
      data-testid="typing-prompt"
      role="group"
      aria-label={`Type this text: ${text}`}
    >
      <div className="tp__inner" aria-hidden="true">
        {chars.map((ch, i) => {
          const state = i < index ? ' is-done' : i === index ? ' is-current' : '';
          const wrong = i === index && error ? ' is-wrong' : '';
          return (
            <span
              key={i}
              data-current={i === index ? 'true' : undefined}
              className={`tp-char${ch === ' ' ? ' tp-char--space' : ''}${state}${wrong}`}
            >
              {ch}
            </span>
          );
        })}
      </div>
    </div>
  );
}
