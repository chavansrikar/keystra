let ctx: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) ctx = new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, startOffset: number, duration: number, type: OscillatorType, volume: number): void {
  const context = audioContext();
  if (!context) return;
  try {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + startOffset;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  } catch {
    // Sound is an enhancement only.
  }
}

export function soundKey(enabled: boolean): void {
  if (!enabled) return;
  tone(620, 0, 0.035, 'triangle', 0.035);
}

export function soundError(enabled: boolean): void {
  if (!enabled) return;
  tone(155, 0, 0.09, 'sawtooth', 0.045);
  tone(118, 0.035, 0.1, 'sawtooth', 0.035);
}

export function soundSuccess(enabled: boolean): void {
  if (!enabled) return;
  tone(523.25, 0, 0.16, 'sine', 0.07);
  tone(659.25, 0.1, 0.16, 'sine', 0.07);
  tone(783.99, 0.2, 0.2, 'sine', 0.08);
  tone(1046.5, 0.32, 0.34, 'sine', 0.08);
}

export function soundPop(enabled: boolean, golden = false): void {
  if (!enabled) return;
  if (golden) {
    tone(880, 0, 0.08, 'triangle', 0.06);
    tone(1318.5, 0.06, 0.14, 'triangle', 0.06);
  } else {
    tone(520 + Math.random() * 120, 0, 0.06, 'triangle', 0.045);
  }
}

export function soundLifeLost(enabled: boolean): void {
  if (!enabled) return;
  tone(260, 0, 0.14, 'square', 0.04);
  tone(180, 0.1, 0.2, 'square', 0.04);
}

export function soundTick(enabled: boolean): void {
  if (!enabled) return;
  tone(420, 0, 0.06, 'sine', 0.04);
}
