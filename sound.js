// Lightweight Web Audio API sound effects (zero external assets, iOS-safe)
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.tap();
    return this.enabled;
  }

  playTone(freq, duration, type = 'sine', gainVal = 0.12, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  tap() {
    this.playTone(520, 0.055, 'triangle', 0.07);
  }

  handoff() {
    this.playTone(392, 0.11, 'sine', 0.09, 0);
    this.playTone(523.25, 0.16, 'sine', 0.1, 0.07);
  }

  tick(urgent = false) {
    this.playTone(urgent ? 880 : 660, 0.04, 'triangle', urgent ? 0.08 : 0.045);
  }

  correct(streak = 1) {
    const base = streak >= 3 ? 587.33 : 523.25;
    this.playTone(base, 0.14, 'triangle', 0.11, 0);
    this.playTone(base * 1.25, 0.16, 'triangle', 0.11, 0.08);
    this.playTone(base * 1.5, 0.26, 'sine', 0.12, 0.16);
  }

  wrong() {
    this.playTone(240, 0.18, 'sawtooth', 0.06, 0);
    this.playTone(185, 0.26, 'triangle', 0.09, 0.1);
  }

  lifeline() {
    this.playTone(440, 0.08, 'sine', 0.08, 0);
    this.playTone(659.25, 0.14, 'sine', 0.09, 0.06);
  }

  fanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, i === 3 ? 0.45 : 0.14, 'triangle', 0.11, i * 0.09);
    });
  }
}

export const sound = new SoundEngine();

export function triggerHaptic(pattern = 12) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    // Ignore on unsupported browsers (e.g. iOS Safari)
  }
}
