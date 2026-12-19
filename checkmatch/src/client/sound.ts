let audio: AudioContext | undefined;

/** Browsers allow sound only after a click, so call this on the first one. */
export function allowSound() {
  // Without this, an iPhone in silent mode stays silent.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
  audio ??= new AudioContext();
  void audio.resume();
}

type Note = [frequency: number, start: number, length: number];
export type Sound = "red" | "amber" | "green";
/** Red must be heard in a loud shop. */
const sounds: Record<Sound, { wave: OscillatorType; volume: number; notes: Note[] }> = {
  red: { wave: "square", volume: 0.9, notes: [[880, 0, 0.22], [622, 0.26, 0.22], [880, 0.52, 0.22], [622, 0.78, 0.45]] },
  amber: { wave: "triangle", volume: 0.8, notes: [[587, 0, 0.2], [587, 0.28, 0.2]] },
  green: { wave: "triangle", volume: 0.6, notes: [[523, 0, 0.14], [659, 0.13, 0.14], [784, 0.26, 0.4]] },
};

export function play(sound: Sound) {
  const { wave, volume, notes } = sounds[sound];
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
