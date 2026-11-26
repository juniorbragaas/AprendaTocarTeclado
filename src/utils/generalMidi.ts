import type { InstrumentFamily } from '../types/midi';

/**
 * Complete General MIDI Level 1 Instrument Table (Programs 0–127)
 */
export const GM_INSTRUMENTS: readonly string[] = [
  // 0-7: Piano
  'Acoustic Grand Piano',
  'Bright Acoustic Piano',
  'Electric Grand Piano',
  'Honky-tonk Piano',
  'Electric Piano 1',
  'Electric Piano 2',
  'Harpsichord',
  'Clavi',
  // 8-15: Chromatic Percussion
  'Celesta',
  'Glockenspiel',
  'Music Box',
  'Vibraphone',
  'Marimba',
  'Xylophone',
  'Tubular Bells',
  'Dulcimer',
  // 16-23: Organ
  'Drawbar Organ',
  'Percussive Organ',
  'Rock Organ',
  'Church Organ',
  'Reed Organ',
  'Accordion',
  'Harmonica',
  'Tango Accordion',
  // 24-31: Guitar
  'Acoustic Guitar (nylon)',
  'Acoustic Guitar (steel)',
  'Electric Guitar (jazz)',
  'Electric Guitar (clean)',
  'Electric Guitar (muted)',
  'Overdriven Guitar',
  'Distortion Guitar',
  'Guitar Harmonics',
  // 32-39: Bass
  'Acoustic Bass',
  'Electric Bass (finger)',
  'Electric Bass (pick)',
  'Fretless Bass',
  'Slap Bass 1',
  'Slap Bass 2',
  'Synth Bass 1',
  'Synth Bass 2',
  // 40-47: Strings
  'Violin',
  'Viola',
  'Cello',
  'Contrabass',
  'Tremolo Strings',
  'Pizzicato Strings',
  'Orchestral Harp',
  'Timpani',
  // 48-55: Ensemble
  'String Ensemble 1',
  'String Ensemble 2',
  'SynthStrings 1',
  'SynthStrings 2',
  'Choir Aahs',
  'Voice Oohs',
  'Synth Voice',
  'Orchestra Hit',
  // 56-63: Brass
  'Trumpet',
  'Trombone',
  'Tuba',
  'Muted Trumpet',
  'French Horn',
  'Brass Section',
  'SynthBrass 1',
  'SynthBrass 2',
  // 64-71: Reed
  'Soprano Sax',
  'Alto Sax',
  'Tenor Sax',
  'Baritone Sax',
  'Oboe',
  'English Horn',
  'Bassoon',
  'Clarinet',
  // 72-79: Pipe
  'Piccolo',
  'Flute',
  'Recorder',
  'Pan Flute',
  'Blown Bottle',
  'Shakuhachi',
  'Whistle',
  'Ocarina',
  // 80-87: Synth Lead
  'Lead 1 (square)',
  'Lead 2 (sawtooth)',
  'Lead 3 (calliope)',
  'Lead 4 (chiff)',
  'Lead 5 (charang)',
  'Lead 6 (voice)',
  'Lead 7 (fifths)',
  'Lead 8 (bass + lead)',
  // 88-95: Synth Pad
  'Pad 1 (new age)',
  'Pad 2 (warm)',
  'Pad 3 (polysynth)',
  'Pad 4 (choir)',
  'Pad 5 (bowed)',
  'Pad 6 (metallic)',
  'Pad 7 (halo)',
  'Pad 8 (sweep)',
  // 96-103: Synth Effects
  'FX 1 (rain)',
  'FX 2 (soundtrack)',
  'FX 3 (crystal)',
  'FX 4 (atmosphere)',
  'FX 5 (brightness)',
  'FX 6 (goblins)',
  'FX 7 (echoes)',
  'FX 8 (sci-fi)',
  // 104-111: Ethnic
  'Sitar',
  'Banjo',
  'Shamisen',
  'Koto',
  'Kalimba',
  'Bag pipe',
  'Fiddle',
  'Shanai',
  // 112-119: Percussive
  'Tinkle Bell',
  'Agogo',
  'Steel Drums',
  'Woodblock',
  'Taiko Drum',
  'Melodic Tom',
  'Synth Drum',
  'Reverse Cymbal',
  // 120-127: Sound Effects
  'Guitar Fret Noise',
  'Breath Noise',
  'Seashore',
  'Bird Tweet',
  'Telephone Ring',
  'Helicopter',
  'Applause',
  'Gunshot',
];

/**
 * Distinct, high-contrast vibrant track colors calibrated for both white and black piano keys.
 */
export const TRACK_COLORS: readonly string[] = [
  '#F59E0B', // Studio Amber
  '#38BDF8', // Electric Sky
  '#10B981', // Emerald Pulse
  '#FB7185', // Coral Rose
  '#A78BFA', // Soft Violet
  '#FB923C', // Warm Tangerine
  '#2DD4BF', // Crisp Teal
  '#FACC15', // Signal Gold
];

export function getGmInstrumentName(programNumber: number, isPercussion: boolean): string {
  if (isPercussion) {
    return 'Standard Drum Kit (Percussão)';
  }
  const idx = Math.max(0, Math.min(127, Math.floor(programNumber)));
  return GM_INSTRUMENTS[idx] ?? 'Acoustic Grand Piano';
}

export function getInstrumentFamily(programNumber: number, isPercussion: boolean): InstrumentFamily {
  if (isPercussion) return 'percussion';
  const p = Math.max(0, Math.min(127, Math.floor(programNumber)));
  if (p <= 7) return 'piano';
  if (p <= 15) return 'chromatic';
  if (p <= 23) return 'organ';
  if (p <= 31) return 'guitar';
  if (p <= 39) return 'bass';
  if (p <= 47) return 'strings';
  if (p <= 55) return 'ensemble';
  if (p <= 63) return 'brass';
  if (p <= 71) return 'reed';
  if (p <= 79) return 'pipe';
  if (p <= 87) return 'synth-lead';
  if (p <= 103) return 'synth-pad';
  if (p >= 112 && p <= 119) return 'percussion';
  return 'piano';
}

export function getTrackColor(index: number): string {
  return TRACK_COLORS[Math.abs(index) % TRACK_COLORS.length];
}

export interface GmInstrumentOption {
  program: number;
  name: string;
}

export interface GmInstrumentGroup {
  label: string;
  items: GmInstrumentOption[];
}

const GM_FAMILY_RANGES: ReadonlyArray<{ label: string; start: number; end: number }> = [
  { label: 'Piano', start: 0, end: 7 },
  { label: 'Percussão Cromática', start: 8, end: 15 },
  { label: 'Órgão', start: 16, end: 23 },
  { label: 'Guitarra e Violão', start: 24, end: 31 },
  { label: 'Baixo', start: 32, end: 39 },
  { label: 'Cordas', start: 40, end: 47 },
  { label: 'Conjunto (Ensemble)', start: 48, end: 55 },
  { label: 'Metais (Brass)', start: 56, end: 63 },
  { label: 'Palhetas (Reed)', start: 64, end: 71 },
  { label: 'Sopros (Pipe)', start: 72, end: 79 },
  { label: 'Synth Lead', start: 80, end: 87 },
  { label: 'Synth Pad', start: 88, end: 95 },
  { label: 'Synth Efeitos', start: 96, end: 103 },
  { label: 'Étnicos', start: 104, end: 111 },
  { label: 'Percussivos', start: 112, end: 119 },
  { label: 'Efeitos Sonoros', start: 120, end: 127 },
];

export const GM_INSTRUMENT_GROUPS: readonly GmInstrumentGroup[] = GM_FAMILY_RANGES.map(
  ({ label, start, end }) => ({
    label,
    items: Array.from({ length: end - start + 1 }, (_, offset) => {
      const program = start + offset;
      return {
        program,
        name: GM_INSTRUMENTS[program],
      };
    }),
  })
);

