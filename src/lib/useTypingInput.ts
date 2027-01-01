import { useEffect, useRef } from 'react';
import type { ComponentPropsWithRef, RefObject } from 'react';

export interface TypingInputOptions {
  enabled: boolean;
  onChar: (char: string) => void;
  onBackspace?: () => void;
  onEscape?: () => void;
}

export interface TypingInputApi {
  inputRef: RefObject<HTMLInputElement | null>;
  focusInput: () => void;
  inputProps: ComponentPropsWithRef<'input'>;
}

/**
 * One capture path for every kind of keyboard:
 *  - Physical / USB OTG / Bluetooth keyboards: keydown on the window (works even when
 *    nothing is focused) and native input events when the hidden input has focus.
 *  - Phone soft keyboards: input events on the hidden input (tap the prompt or the
 *    "Phone keyboard" button to focus it).
 *
 * Printable keys are only handled in one place at a time to avoid double input:
 * if the event target is the hidden input we let the input event deliver the text;
 * otherwise the window keydown handler delivers it directly.
 */
export function useTypingInput({ enabled, onChar, onBackspace, onEscape }: TypingInputOptions): TypingInputApi {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const handlers = useRef({ enabled, onChar, onBackspace, onEscape });
  handlers.current = { enabled, onChar, onBackspace, onEscape };

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const current = handlers.current;
      if (!current.enabled) return;
      const target = event.target as HTMLElement | null;
      const insideCapture = target === inputRef.current;
      const composing = event.isComposing || event.keyCode === 229 || event.key === 'Process';

      if (event.key === 'Escape') {
        if (current.onEscape) {
          event.preventDefault();
          current.onEscape();
        }
        return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        current.onBackspace?.();
        return;
      }
      // Leave browser/OS shortcuts alone (copy, reload, tab navigation, etc.).
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // Composition / soft keyboards are handled by the input event.
      if (composing) return;
      // The focused hidden input delivers printable text through its input event.
      if (insideCapture) return;
      if (event.key.length === 1) {
        event.preventDefault();
        current.onChar(event.key);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [enabled]);

  const onInput: ComponentPropsWithRef<'input'>['onInput'] = (event) => {
    const current = handlers.current;
    const el = event.currentTarget;
    const value = el.value;
    el.value = '';
    if (!current.enabled || !value) return;
    for (const ch of Array.from(value)) {
      current.onChar(ch);
    }
  };

  const focusInput = () => {
    const el = inputRef.current;
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  };

  return {
    inputRef,
    focusInput,
    inputProps: {
      ref: inputRef,
      className: 'type-capture',
      type: 'text',
      tabIndex: -1,
      inputMode: 'text',
      autoCapitalize: 'none',
      autoCorrect: 'off',
      autoComplete: 'off',
      spellCheck: false,
      enterKeyHint: 'done',
      'aria-label': 'Typing input',
      onInput,
      onPaste: (event) => event.preventDefault(),
      onDrop: (event) => event.preventDefault(),
      onBlur: (event) => {
        // Keep the caret from scrolling the page when the keyboard closes.
        event.currentTarget.scrollLeft = 0;
      },
    },
  };
}
