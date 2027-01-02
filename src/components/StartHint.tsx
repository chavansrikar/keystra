/** Visible keyboard-first hint shown on lesson, test and game intro screens. */
export function StartHint() {
  return (
    <p className="start-hint" data-testid="start-hint">
      Press <kbd>Enter</kbd>, or just start typing — no click needed.
    </p>
  );
}
