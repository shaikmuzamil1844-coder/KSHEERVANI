/**
 * Lightweight Web Audio earcon synthesizer & Web Speech TTS helper.
 * Zero external audio assets needed.
 */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function playTone(freq: number, startOffsetSec: number, durationSec: number, type: OscillatorType = 'sine', gainPeak = 0.16): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/** Crisp two-note confirmation when a milk entry is logged. */
export function playSuccessChime(): void {
  playTone(660, 0, 0.09, 'sine', 0.14);
  playTone(880, 0.08, 0.14, 'sine', 0.14);
}

/** Single distinct chime for voice overwrite ("Updated to 12 liters..."). */
export function playEditChime(): void {
  playTone(784, 0, 0.18, 'triangle', 0.16);
}

/** Urgent double-beep when fat is missing/out-of-range or farmer name is ambiguous. */
export function playDoubleBeep(): void {
  playTone(440, 0, 0.11, 'square', 0.1);
  playTone(440, 0.16, 0.11, 'square', 0.1);
}

/** Clean closing chime on "close shift". */
export function playShiftLockChime(): void {
  playTone(523.25, 0, 0.1, 'sine', 0.14);
  playTone(659.25, 0.09, 0.1, 'sine', 0.14);
  playTone(783.99, 0.18, 0.22, 'sine', 0.14);
}

/**
 * Speaks short confirmation replies (<3 seconds) through earpiece/speaker.
 * Cancels any queued utterance so the queue stays fast, and notifies callbacks
 * so continuous speech recognition can ignore acoustic echo while TTS plays.
 */
export function speakReply(
  text: string,
  lang = 'en-IN',
  enabled = true,
  onSpeakingChange?: (speaking: boolean) => void,
): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    const voices = window.speechSynthesis.getVoices();
    const prefix = lang.split('-')[0].toLowerCase();
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }
    utterance.rate = 1.05;
    utterance.pitch = 1.0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      onSpeakingChange?.(false);
    };
    utterance.onstart = () => onSpeakingChange?.(true);
    utterance.onend = finish;
    utterance.onerror = finish;
    onSpeakingChange?.(true);
    window.speechSynthesis.speak(utterance);
    // Safety timeout in case browser speechSynthesis does not fire onend
    setTimeout(finish, 4000);
  } catch {
    onSpeakingChange?.(false);
  }
}
