import type { CSSProperties } from 'react';
import { KEYBOARD_ROWS, keyCapLabel } from '../lib/typing';
import type { CharHint } from '../lib/typing';

interface VirtualKeyboardProps {
  hint?: CharHint | null;
  pressedCodes?: ReadonlySet<string> | null;
  flashCodes?: ReadonlySet<string> | null;
  variant?: 'player' | 'mini' | 'tester';
  className?: string;
}

function isLetterKey(base: string | undefined): boolean {
  return Boolean(base && /^[a-z]$/.test(base));
}

function keyLabel(code: string, base?: string, label?: string): string {
  if (code === 'Space') return 'space';
  if (label !== undefined) return label;
  if (base === undefined) return '';
  return isLetterKey(base) ? base.toUpperCase() : base;
}

export function VirtualKeyboard({ hint, pressedCodes, flashCodes, variant = 'player', className }: VirtualKeyboardProps) {
  return (
    <div
      className={`vk vk--${variant}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      data-testid="virtual-keyboard"
    >
      {KEYBOARD_ROWS.map((row, rowIndex) => {
        const total = row.reduce((sum, k) => sum + k.width, 0);
        return (
          <div className="vk__row" key={rowIndex} style={{ '--row-units': total } as CSSProperties}>
            {row.map((k) => {
              const isTarget = hint?.code === k.code;
              const isShiftTarget = hint?.shiftCode === k.code;
              const isPressed = Boolean(pressedCodes?.has(k.code));
              const isFlash = Boolean(flashCodes?.has(k.code));
              const isLetter = isLetterKey(k.base);
              const showShifted = Boolean(k.shifted) && !isLetter;
              const baseLabel = keyCapLabel(k) || (k.code === 'Space' ? 'space' : '');
              const classes = [
                'vk__key',
                k.mod ? 'vk__key--mod' : '',
                k.home ? 'vk__key--home' : '',
                k.code === 'Space' ? 'vk__key--space' : '',
                k.code === 'Backspace' ? 'vk__key--backspace' : '',
                isTarget ? 'is-target' : '',
                isShiftTarget ? 'is-shift-target' : '',
                isPressed ? 'is-pressed' : '',
                isFlash ? 'is-flash' : '',
              ]
                .filter(Boolean)
                .join(' ');
              const style: CSSProperties & Record<string, string | number> = {
                '--key-units': k.width,
                flexGrow: k.width,
                flexBasis: 0,
              };
              if (isTarget && hint) style['--key-accent'] = hint.color;
              return (
                <span key={k.code} className={classes} style={style} data-key={k.code}>
                  {showShifted ? (
                    <span className="vk__shifted">{k.shifted}</span>
                  ) : null}
                  <span className="vk__base">{k.code === 'Space' ? keyLabel(k.code, k.base, k.label) : baseLabel}</span>
                  {isShiftTarget && hint ? (
                    <span className="vk__key-tag">shift</span>
                  ) : null}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
