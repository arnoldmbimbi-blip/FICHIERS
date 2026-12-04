export type EntranceSoundOutcome = 'granted' | 'already' | 'denied' | 'invalid';

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

export function ensureAudioUnlocked(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    freq: number;
    endFreq?: number;
    startOffset: number;
    duration: number;
    type?: OscillatorType;
    gain?: number;
  },
) {
  const now = ctx.currentTime + opts.startOffset;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = opts.type || 'sine';
  osc.frequency.setValueAtTime(opts.freq, now);
  if (opts.endFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), now + opts.duration);
  }

  const peak = opts.gain ?? 0.14;
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(peak, now + 0.015);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

  osc.connect(amp);
  amp.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + opts.duration + 0.02);
}

/**
 * Plays a pleasant notification chime when a new RSVP submission arrives.
 * - 'yes': joyful ascending 4-note chime (C5 -> E5 -> G5 -> C6)
 * - 'no': calm two-note notification chime (G4 -> D4)
 */
export function playRsvpNotificationSound(answer: 'yes' | 'no' = 'yes'): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (answer === 'yes') {
      scheduleTone(ctx, { freq: 523.25, startOffset: 0.0, duration: 0.16, type: 'triangle', gain: 0.13 });
      scheduleTone(ctx, { freq: 659.25, startOffset: 0.09, duration: 0.18, type: 'triangle', gain: 0.14 });
      scheduleTone(ctx, { freq: 783.99, startOffset: 0.18, duration: 0.22, type: 'triangle', gain: 0.14 });
      scheduleTone(ctx, { freq: 1046.5, startOffset: 0.28, duration: 0.38, type: 'sine', gain: 0.16 });
    } else {
      scheduleTone(ctx, { freq: 440, startOffset: 0.0, duration: 0.18, type: 'sine', gain: 0.11 });
      scheduleTone(ctx, { freq: 329.63, startOffset: 0.14, duration: 0.28, type: 'sine', gain: 0.11 });
    }
  } catch {
    // ignore Web Audio failures on restricted environments
  }
}

/**
 * Plays an unmistakable distinct sound for each Entrance check-in outcome:
 * - 'granted': bright ascending triumph fanfare (E5 -> G#5 -> B5 -> E6)
 * - 'already': double mid-tone pulse (F4 -> F4)
 * - 'denied': descending alert two-tone (A3 -> E3)
 * - 'invalid': rapid triple error buzz (250Hz -> 185Hz -> 140Hz)
 */
export function playEntranceSound(outcome: EntranceSoundOutcome): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (outcome) {
      case 'granted':
        scheduleTone(ctx, { freq: 659.25, startOffset: 0.0, duration: 0.12, type: 'triangle', gain: 0.15 });
        scheduleTone(ctx, { freq: 830.61, startOffset: 0.08, duration: 0.14, type: 'triangle', gain: 0.15 });
        scheduleTone(ctx, { freq: 987.77, startOffset: 0.16, duration: 0.16, type: 'sine', gain: 0.15 });
        scheduleTone(ctx, { freq: 1318.51, startOffset: 0.24, duration: 0.34, type: 'sine', gain: 0.17 });
        break;

      case 'already':
        scheduleTone(ctx, { freq: 523.25, startOffset: 0.0, duration: 0.11, type: 'triangle', gain: 0.15 });
        scheduleTone(ctx, { freq: 523.25, startOffset: 0.16, duration: 0.18, type: 'triangle', gain: 0.15 });
        break;

      case 'denied':
        scheduleTone(ctx, { freq: 349.23, endFreq: 293.66, startOffset: 0.0, duration: 0.19, type: 'sawtooth', gain: 0.1 });
        scheduleTone(ctx, { freq: 246.94, endFreq: 196.0, startOffset: 0.2, duration: 0.32, type: 'sawtooth', gain: 0.11 });
        break;

      case 'invalid':
        scheduleTone(ctx, { freq: 250, startOffset: 0.0, duration: 0.09, type: 'square', gain: 0.09 });
        scheduleTone(ctx, { freq: 185, startOffset: 0.11, duration: 0.09, type: 'square', gain: 0.09 });
        scheduleTone(ctx, { freq: 140, startOffset: 0.22, duration: 0.2, type: 'square', gain: 0.1 });
        break;
    }
  } catch {
    // ignore Web Audio failures
  }
}
