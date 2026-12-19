import type { Result } from "../shared/decide.ts";

let audio: AudioContext | undefined;

/** iPhones allow sound only after a tap, so call this when the person taps "Open camera". */
export function allowSound() {
  // Without this, an iPhone in silent mode stays silent.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
  audio ??= new AudioContext();
  void audio.resume();
}

type Note = [frequency: number, start: number, length: number];
/** "seen" is a short click for each tick, so nobody has to look at the phone while packing. */
const sounds: Record<Result | "seen", { wave: OscillatorType; volume: number; notes: Note[]; vibrate: number[] }> = {
  seen: { wave: "sine", volume: 0.35, notes: [[880, 0, 0.07], [1319, 0.07, 0.1]], vibrate: [30] },
  good: { wave: "triangle", volume: 0.6, notes: [[523, 0, 0.14], [659, 0.13, 0.14], [784, 0.26, 0.4]], vibrate: [80] },
  missing: { wave: "square", volume: 0.5, notes: [[440, 0, 0.22], [330, 0.26, 0.22], [440, 0.52, 0.22], [330, 0.78, 0.4]], vibrate: [300, 100, 300, 100, 300] },
  check: { wave: "triangle", volume: 0.6, notes: [[587, 0, 0.2]], vibrate: [150] },
  unseen: { wave: "triangle", volume: 0.5, notes: [[294, 0, 0.25]], vibrate: [150] },
};

export function play(result: Result | "seen") {
  const { wave, volume, notes, vibrate } = sounds[result];
  navigator.vibrate?.(vibrate);
  if (!audio) return;
  void audio.resume();
  for (const [frequency, start, length] of notes) {
    const from = audio.currentTime + start;
    const tone = new OscillatorNode(audio, { type: wave, frequency });
    const gain = new GainNode(audio, { gain: 0 });
    gain.gain.setValueAtTime(0, from);
    gain.gain.linearRampToValueAtTime(volume, from + 0.01);
    gain.gain.setValueAtTime(volume, from + length - 0.05);
    gain.gain.linearRampToValueAtTime(0, from + length);
    tone.connect(gain).connect(audio.destination);
    tone.start(from);
    tone.stop(from + length);
  }
}
