export type InstrumentFamily =
  | 'piano'
  | 'chromatic'
  | 'organ'
  | 'guitar'
  | 'bass'
  | 'strings'
  | 'ensemble'
  | 'brass'
  | 'reed'
  | 'pipe'
  | 'synth-lead'
  | 'synth-pad'
  | 'percussion';

export interface ParsedMidiNote {
  id: string;
  midi: number; // 0..127
  name: string;
  time: number; // seconds at 1.0x speed
  duration: number; // seconds at 1.0x speed
  velocity: number; // 0..1
}

export interface MidiTrackData {
  id: string;
  trackIndex: number;
  channel: number; // 0..15 (display as channel + 1)
  programNumber: number; // 0..127
  isPercussion: boolean;
  originalProgramNumber: number;
  originalIsPercussion: boolean;
  instrumentName: string; // GM standard instrument name
  customName: string; // Raw MIDI track name if distinct
  family: InstrumentFamily;
  notes: ParsedMidiNote[];
  noteCount: number;
  color: string;
}

export interface TrackMixerState {
  muted: boolean;
  solo: boolean;
  visibleOnPiano: boolean;
  volume: number; // 0..1
}

export interface ParsedMidiSong {
  name: string;
  duration: number; // seconds at 1.0x
  baseBpm: number;
  timeSignature: [number, number];
  tracks: MidiTrackData[];
  totalNotes: number;
  rawBytes: Uint8Array;
}

export interface TrackInstrumentOverride {
  programNumber: number;
  isPercussion: boolean;
}

export interface SavedSongSettings {
  transpose: number; // -12..12
  speed: number; // 0.25..2.0
  visibleTrackIds: string[];
  mutedTrackIds: string[];
  soloTrackIds: string[];
  trackVolumes: Record<string, number>;
  trackInstruments?: Record<string, TrackInstrumentOverride>;
}

export interface SavedSongRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  duration: number;
  baseBpm: number;
  trackCount: number;
  totalNotes: number;
  midiBase64: string;
  settings: SavedSongSettings;
}

export interface PianoKeyDescriptor {
  midi: number;
  noteName: string; // e.g. "C4", "F#4"
  pitchClass: string; // e.g. "C", "F#"
  octave: number;
  isBlack: boolean;
  whiteIndex: number; // index among white keys (0..35) or preceding white key index for black keys
  leftPercent: number; // CSS percentage left offset
  widthPercent: number; // CSS percentage width
}

export interface ActiveNoteSignal {
  midi: number; // transposed MIDI note
  originalMidi: number;
  noteName: string;
  trackId: string;
  color: string;
  velocity: number;
  source: 'playback' | 'manual';
}

export interface ClassifiedPianoActivity {
  inRange: Map<number, ActiveNoteSignal[]>;
  belowRange: ActiveNoteSignal[]; // midi < 36 (C2)
  aboveRange: ActiveNoteSignal[]; // midi > 96 (C7)
}
