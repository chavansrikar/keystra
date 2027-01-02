import { useEffect, useRef } from 'react';

/**
 * Keyboard-first start for lesson / test / game intro screens.
 *
 * Pressing Enter, or simply starting to type, begins the activity without
 * touching the mouse. The decision logic is pure so it is unit-testable.
 */

export interface IntroKeyInput {
  key: string;
  code?: string;
  keyCode?: number;
  repeat?: boolean;
  isComposing?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  targetTag?: string | null;
  targetEditable?: boolean;
  targetInteractive?: boolean;
  blocked?: boolean;
  firstChar?: string | null;
}

export type IntroKeyDecision =
  | { type: 'ignore' }
  | { type: 'native' }
  | { type: 'start'; initialChar?: string };

export function decideIntroKey(input: IntroKeyInput): IntroKeyDecision {
  if (input.blocked) return { type: 'ignore' };
  if (input.repeat || input.isComposing || input.keyCode === 229) return { type: 'ignore' };
  if (input.ctrlKey || input.metaKey || input.altKey) return { type: 'ignore' };

  // Let form fields and editable text receive keys natively.
  if (input.targetEditable) return { type: 'ignore' };

  const key = typeof input.key === 'string' ? input.key : '';
  if (!key || key === 'Unidentified') return { type: 'ignore' };

  // Enter / Space on a focused link or button should activate that control natively.
  if (key === 'Enter' || key === ' ') {
    if (input.targetInteractive) return { type: 'native' };
    if (key === ' ' && input.firstChar === ' ') return { type: 'start', initialChar: ' ' };
    return { type: 'start' };
  }

  // Ignore Escape, Tab, arrows, modifier keys, function keys, etc.
  if (key.length !== 1) return { type: 'ignore' };

  // A printable key starts the activity. If it matches the very first prompt
  // character, the lesson player consumes it as the first keystroke.
  if (input.firstChar && key === input.firstChar) {
    return { type: 'start', initialChar: key };
  }
  return { type: 'start' };
}

export interface IntroStartOptions {
  /** Only listen while the intro screen is showing. */
  active: boolean;
  /** First character the lesson will expect, so a matching key can be consumed. */
  firstChar?: string | null;
  onStart: (initialChar?: string) => void;
}

const INTERACTIVE_SELECTOR = 'a, button, summary, [role="button"], [role="link"], [role="tab"], label';

export function useIntroStartKey({ active, firstChar = null, onStart }: IntroStartOptions): void {
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
    if (!active) return undefined;

    const onKeyDown = (event: KeyboardEvent) => {
      if (firedRef.current) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ? target.tagName.toUpperCase() : '';
      const editable = Boolean(
        target &&
          (target.isContentEditable ||
            tag === 'INPUT' ||
            tag === 'TEXTAREA' ||
            tag === 'SELECT'),
      );
      const interactive = Boolean(editable || target?.closest?.(INTERACTIVE_SELECTOR));
      const decision = decideIntroKey({
        key: event.key,
        code: event.code,
        keyCode: event.keyCode,
        repeat: event.repeat,
        isComposing: event.isComposing,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        targetTag: tag,
        targetEditable: editable,
        targetInteractive: interactive,
        blocked: Boolean(document.querySelector('.onboarding')),
        firstChar,
      });
      if (decision.type !== 'start') return;
      event.preventDefault();
      firedRef.current = true;
      onStartRef.current(decision.initialChar);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, firstChar]);
}
