import * as ToneMidiPkg from '@tonejs/midi';

type MidiConstructor = typeof ToneMidiPkg.Midi;
const Midi: MidiConstructor =
  ToneMidiPkg.Midi ??
  (ToneMidiPkg as unknown as { default?: { Midi?: MidiConstructor } }).default?.Midi!;

/**
 * Generates a musical multi-instrument MIDI arrangement ("Noturno Urbano em Lá Menor")
 * completely programmatically via @tonejs/midi so users can test every feature immediately.
 *
 * Includes 5 tracks:
 * 1. Acoustic Grand Piano (Ch 1): Expressive melody & arpeggiated accompaniment
 * 2. Electric Piano 1 (Ch 2): Warm neo-soul/jazz chord voicings (Am9 - Fmaj7 - Dm9 - E7)
 * 3. Electric Bass (finger) (Ch 3): Groove bassline reaching down to E1/A1 (triggers left out-of-range when enabled)
 * 4. String Ensemble 1 (Ch 4): High soaring pads reaching up to A6 (triggers right out-of-range on transpose +)
 * 5. Lead 2 (sawtooth) (Ch 5): Counter-melody entering in the second half
 */
export function generateDemoMidiBytes(): Uint8Array {
  const midi = new Midi();
  midi.header.name = 'Noturno Urbano em Lá Menor';
  midi.header.setTempo(112);

  const beat = 60 / 112; // ~0.5357s per quarter note
  const bar = beat * 4;

  // Track 1: Acoustic Grand Piano (Ch 1, Program 0)
  const pianoTrack = midi.addTrack();
  pianoTrack.name = 'Piano Principal';
  pianoTrack.channel = 0;
  pianoTrack.instrument.number = 0;

  // Track 2: Electric Piano 1 (Ch 2, Program 4)
  const epTrack = midi.addTrack();
  epTrack.name = 'Rhodes Harmonia';
  epTrack.channel = 1;
  epTrack.instrument.number = 4;

  // Track 3: Electric Bass (finger) (Ch 3, Program 33)
  const bassTrack = midi.addTrack();
  bassTrack.name = 'Baixo Groove';
  bassTrack.channel = 2;
  bassTrack.instrument.number = 33;

  // Track 4: String Ensemble 1 (Ch 4, Program 48)
  const stringsTrack = midi.addTrack();
  stringsTrack.name = 'Cordas Sinfônicas';
  stringsTrack.channel = 3;
  stringsTrack.instrument.number = 48;

  // Track 5: Lead 2 (sawtooth) (Ch 5, Program 81)
  const synthTrack = midi.addTrack();
  synthTrack.name = 'Synth Lead';
  synthTrack.channel = 4;
  synthTrack.instrument.number = 81;

  // 8-bar progression played twice (16 bars total, ~34.3 seconds)
  // Am9 | Fmaj7 | Dm9 | E7sus4 -> E7 | Am9 | Fmaj7 | G6 | Em7 -> E7
  const chords: Array<{
    rootBass: number;
    deepBass: number;
    epNotes: number[];
    arpNotes: number[];
    stringPad: number[];
  }> = [
    // Bar 0: Am9
    {
      rootBass: 45, // A2
      deepBass: 33, // A1 (below C2!)
      epNotes: [57, 60, 64, 67, 71], // A3 C4 E4 G4 B4
      arpNotes: [57, 64, 67, 71, 72, 71, 67, 64],
      stringPad: [69, 76, 83], // A4 E5 B5
    },
    // Bar 1: Fmaj7
    {
      rootBass: 41, // F2
      deepBass: 29, // F1 (below C2!)
      epNotes: [53, 57, 60, 64, 69], // F3 A3 C4 E4 A4
      arpNotes: [53, 60, 64, 69, 72, 69, 64, 60],
      stringPad: [69, 76, 84], // A4 E5 C6
    },
    // Bar 2: Dm9
    {
      rootBass: 38, // D2
      deepBass: 38, // D2
      epNotes: [50, 57, 60, 64, 65], // D3 A3 C4 E4 F4
      arpNotes: [50, 57, 62, 64, 69, 65, 64, 60],
      stringPad: [69, 74, 81], // A4 D5 A5
    },
    // Bar 3: E7
    {
      rootBass: 40, // E2
      deepBass: 28, // E1 (below C2!)
      epNotes: [52, 56, 59, 62, 68], // E3 G#3 B3 D4 G#4
      arpNotes: [52, 59, 64, 68, 71, 68, 64, 59],
      stringPad: [68, 76, 83], // G#4 E5 B5
    },
    // Bar 4: Am9
    {
      rootBass: 45,
      deepBass: 33,
      epNotes: [57, 60, 64, 67, 71],
      arpNotes: [57, 64, 69, 72, 76, 72, 69, 64],
      stringPad: [72, 76, 88], // C5 E5 E6
    },
    // Bar 5: Fmaj7
    {
      rootBass: 41,
      deepBass: 29,
      epNotes: [53, 57, 60, 64, 69],
      arpNotes: [53, 60, 65, 69, 72, 69, 65, 60],
      stringPad: [72, 77, 89], // C5 F5 F6
    },
    // Bar 6: G6
    {
      rootBass: 43, // G2
      deepBass: 31, // G1 (below C2!)
      epNotes: [55, 59, 62, 64, 67], // G3 B3 D4 E4 G4
      arpNotes: [55, 62, 67, 71, 74, 71, 67, 62],
      stringPad: [71, 79, 91], // B4 G5 G6
    },
    // Bar 7: E7
    {
      rootBass: 40,
      deepBass: 28,
      epNotes: [52, 56, 59, 62, 68],
      arpNotes: [52, 59, 64, 68, 71, 76, 71, 68],
      stringPad: [71, 76, 92], // B4 E5 G#6
    },
  ];

  // Expressive piano top melody (relative to 8-bar phrase)
  const melodyPhrase: Array<{ barIdx: number; beatOffset: number; midi: number; dur: number; vel: number }> = [
    // Bar 0
    { barIdx: 0, beatOffset: 0, midi: 76, dur: 1.5, vel: 0.85 }, // E5
    { barIdx: 0, beatOffset: 1.5, midi: 79, dur: 0.5, vel: 0.78 }, // G5
    { barIdx: 0, beatOffset: 2.0, midi: 81, dur: 1.0, vel: 0.88 }, // A5
    { barIdx: 0, beatOffset: 3.0, midi: 79, dur: 0.5, vel: 0.76 }, // G5
    { barIdx: 0, beatOffset: 3.5, midi: 76, dur: 0.5, vel: 0.74 }, // E5
    // Bar 1
    { barIdx: 1, beatOffset: 0, midi: 72, dur: 1.5, vel: 0.82 }, // C5
    { barIdx: 1, beatOffset: 1.5, midi: 74, dur: 0.5, vel: 0.75 }, // D5
    { barIdx: 1, beatOffset: 2.0, midi: 76, dur: 1.5, vel: 0.86 }, // E5
    { barIdx: 1, beatOffset: 3.5, midi: 74, dur: 0.5, vel: 0.72 }, // D5
    // Bar 2
    { barIdx: 2, beatOffset: 0, midi: 74, dur: 1.0, vel: 0.84 }, // D5
    { barIdx: 2, beatOffset: 1.0, midi: 76, dur: 1.0, vel: 0.80 }, // E5
    { barIdx: 2, beatOffset: 2.0, midi: 77, dur: 1.0, vel: 0.86 }, // F5
    { barIdx: 2, beatOffset: 3.0, midi: 76, dur: 1.0, vel: 0.78 }, // E5
    // Bar 3
    { barIdx: 3, beatOffset: 0, midi: 71, dur: 1.5, vel: 0.82 }, // B4
    { barIdx: 3, beatOffset: 1.5, midi: 74, dur: 0.5, vel: 0.76 }, // D5
    { barIdx: 3, beatOffset: 2.0, midi: 76, dur: 1.0, vel: 0.85 }, // E5
    { barIdx: 3, beatOffset: 3.0, midi: 75, dur: 1.0, vel: 0.74 }, // D#5
    // Bar 4
    { barIdx: 4, beatOffset: 0, midi: 81, dur: 1.5, vel: 0.9 }, // A5
    { barIdx: 4, beatOffset: 1.5, midi: 83, dur: 0.5, vel: 0.82 }, // B5
    { barIdx: 4, beatOffset: 2.0, midi: 84, dur: 1.0, vel: 0.92 }, // C6
    { barIdx: 4, beatOffset: 3.0, midi: 83, dur: 0.5, vel: 0.8 }, // B5
    { barIdx: 4, beatOffset: 3.5, midi: 81, dur: 0.5, vel: 0.78 }, // A5
    // Bar 5
    { barIdx: 5, beatOffset: 0, midi: 79, dur: 1.5, vel: 0.84 }, // G5
    { barIdx: 5, beatOffset: 1.5, midi: 76, dur: 0.5, vel: 0.76 }, // E5
    { barIdx: 5, beatOffset: 2.0, midi: 77, dur: 1.5, vel: 0.86 }, // F5
    { barIdx: 5, beatOffset: 3.5, midi: 76, dur: 0.5, vel: 0.75 }, // E5
    // Bar 6
    { barIdx: 6, beatOffset: 0, midi: 74, dur: 1.0, vel: 0.83 }, // D5
    { barIdx: 6, beatOffset: 1.0, midi: 79, dur: 1.0, vel: 0.87 }, // G5
    { barIdx: 6, beatOffset: 2.0, midi: 83, dur: 1.5, vel: 0.89 }, // B5
    { barIdx: 6, beatOffset: 3.5, midi: 81, dur: 0.5, vel: 0.78 }, // A5
    // Bar 7
    { barIdx: 7, beatOffset: 0, midi: 80, dur: 2.0, vel: 0.88 }, // G#5
    { barIdx: 7, beatOffset: 2.0, midi: 76, dur: 1.0, vel: 0.82 }, // E5
    { barIdx: 7, beatOffset: 3.0, midi: 71, dur: 1.0, vel: 0.76 }, // B4
  ];

  // Build 2 passes (16 bars)
  for (let pass = 0; pass < 2; pass++) {
    const passStart = pass * 8 * bar;

    chords.forEach((chord, idx) => {
      const barStart = passStart + idx * bar;

      // Piano eighth-note accompaniment
      chord.arpNotes.forEach((noteMidi, step) => {
        pianoTrack.addNote({
          midi: noteMidi,
          time: barStart + step * (beat * 0.5),
          duration: beat * 0.45,
          velocity: step % 2 === 0 ? 0.62 : 0.48,
        });
      });

      // Electric Piano lush chords (hit on beat 1 and syncopated 2.5)
      chord.epNotes.forEach((noteMidi, voiceIdx) => {
        epTrack.addNote({
          midi: noteMidi,
          time: barStart + voiceIdx * 0.015,
          duration: beat * 2.2,
          velocity: 0.56,
        });
        epTrack.addNote({
          midi: noteMidi,
          time: barStart + beat * 2.5 + voiceIdx * 0.012,
          duration: beat * 1.4,
          velocity: 0.48,
        });
      });

      // Electric Bass groove (syncopated funk/soul line with deep octave drops)
      const bassPattern: Array<{ offset: number; midi: number; dur: number; vel: number }> = [
        { offset: 0, midi: chord.deepBass, dur: beat * 1.35, vel: 0.88 },
        { offset: 1.5, midi: chord.rootBass, dur: beat * 0.45, vel: 0.76 },
        { offset: 2.0, midi: chord.rootBass + 7, dur: beat * 0.85, vel: 0.8 },
        { offset: 3.0, midi: chord.rootBass + 5, dur: beat * 0.45, vel: 0.72 },
        { offset: 3.5, midi: chord.rootBass, dur: beat * 0.45, vel: 0.78 },
      ];
      bassPattern.forEach((b) => {
        bassTrack.addNote({
          midi: b.midi,
          time: barStart + b.offset * beat,
          duration: b.dur,
          velocity: b.vel,
        });
      });

      // Strings sustained pad
      chord.stringPad.forEach((noteMidi) => {
        stringsTrack.addNote({
          midi: noteMidi,
          time: barStart,
          duration: bar * 0.96,
          velocity: pass === 0 ? 0.42 : 0.54,
        });
      });
    });

    // Piano top melody
    melodyPhrase.forEach((m) => {
      pianoTrack.addNote({
        midi: m.midi,
        time: passStart + m.barIdx * bar + m.beatOffset * beat,
        duration: m.dur * beat * 0.92,
        velocity: m.vel,
      });
    });

    // Synth Lead counter-melody enters on pass 2 (bars 8..15)
    if (pass === 1) {
      melodyPhrase.forEach((m, i) => {
        if (i % 2 === 0) {
          synthTrack.addNote({
            midi: Math.min(98, m.midi + 12), // Octave higher bright synth highlight
            time: passStart + m.barIdx * bar + (m.beatOffset + 0.25) * beat,
            duration: m.dur * beat * 0.65,
            velocity: 0.62,
          });
        }
      });
    }
  }

  // Final resolving Am9 chord at bar 16
  const endStart = 16 * bar;
  [45, 57, 60, 64, 67, 71, 76].forEach((n, idx) => {
    pianoTrack.addNote({
      midi: n,
      time: endStart + idx * 0.03,
      duration: beat * 3.5,
      velocity: 0.72,
    });
  });
  bassTrack.addNote({
    midi: 33, // A1
    time: endStart,
    duration: beat * 3.5,
    velocity: 0.85,
  });

  return midi.toArray();
}
