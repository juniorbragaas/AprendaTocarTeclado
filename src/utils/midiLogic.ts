import * as ToneMidiPkg from '@tonejs/midi';

type MidiConstructor = typeof ToneMidiPkg.Midi;
const Midi: MidiConstructor =
  ToneMidiPkg.Midi ??
  (ToneMidiPkg as unknown as { default?: { Midi?: MidiConstructor } }).default?.Midi!;
import type {
  ActiveNoteSignal,
  ClassifiedPianoActivity,
  MidiTrackData,
  ParsedMidiNote,
  ParsedMidiSong,
  PianoKeyDescriptor,
  TrackMixerState,
} from '../types/midi';
import { getGmInstrumentName, getInstrumentFamily, getTrackColor } from './generalMidi';

export const PIANO_MIN_MIDI = 36; // C2
export const PIANO_MAX_MIDI = 96; // C7
export const PIANO_KEY_COUNT = 61; // C2..C7 inclusive
export const PIANO_WHITE_KEY_COUNT = 36; // 5 octaves (35) + top C7 (1)

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 2.0;
export const MIN_TRANSPOSE = -12;
export const MAX_TRANSPOSE = 12;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

/**
 * Fine horizontal alignment ratios for black keys relative to the boundary between adjacent white keys.
 * Produces realistic acoustic piano proportions.
 */
const BLACK_KEY_SHIFT_RATIO: Record<number, number> = {
  1: -0.06, // C# slightly left
  3: 0.06, // D# slightly right
  6: -0.08, // F# slightly left
  8: 0.0, // G# centered
  10: 0.08, // A# slightly right
};

export function midiToNoteName(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const pitchClass = NOTE_NAMES[clamped % 12];
  const octave = Math.floor(clamped / 12) - 1;
  return `${pitchClass}${octave}`;
}

export function isBlackKey(midi: number): boolean {
  return BLACK_PITCH_CLASSES.has(((midi % 12) + 12) % 12);
}

/**
 * Builds the exact 61-key layout from C2 (MIDI 36) to C7 (MIDI 96).
 */
export function buildFiveOctaveKeyboard(): PianoKeyDescriptor[] {
  const keys: PianoKeyDescriptor[] = [];
  const whiteWidthPercent = 100 / PIANO_WHITE_KEY_COUNT;
  const blackWidthPercent = whiteWidthPercent * 0.62;

  let whiteIndex = 0;

  for (let midi = PIANO_MIN_MIDI; midi <= PIANO_MAX_MIDI; midi++) {
    const mod = midi % 12;
    const black = BLACK_PITCH_CLASSES.has(mod);
    const pitchClass = NOTE_NAMES[mod];
    const octave = Math.floor(midi / 12) - 1;
    const noteName = `${pitchClass}${octave}`;

    if (!black) {
      keys.push({
        midi,
        noteName,
        pitchClass,
        octave,
        isBlack: false,
        whiteIndex,
        leftPercent: whiteIndex * whiteWidthPercent,
        widthPercent: whiteWidthPercent,
      });
      whiteIndex++;
    } else {
      const boundaryPercent = whiteIndex * whiteWidthPercent;
      const fineShift = (BLACK_KEY_SHIFT_RATIO[mod] ?? 0) * whiteWidthPercent;
      const leftPercent = boundaryPercent - blackWidthPercent / 2 + fineShift;

      keys.push({
        midi,
        noteName,
        pitchClass,
        octave,
        isBlack: true,
        whiteIndex: Math.max(0, whiteIndex - 1),
        leftPercent,
        widthPercent: blackWidthPercent,
      });
    }
  }

  return keys;
}

export const FIVE_OCTAVE_KEYS: readonly PianoKeyDescriptor[] = buildFiveOctaveKeyboard();

export function clampSpeed(speed: number): number {
  const rounded = Math.round(speed * 100) / 100;
  return Math.max(MIN_SPEED, Math.min(MAX_SPEED, rounded));
}

export function clampTranspose(semitones: number): number {
  return Math.max(MIN_TRANSPOSE, Math.min(MAX_TRANSPOSE, Math.round(semitones)));
}

export function computeEffectiveBpm(baseBpm: number, speed: number): number {
  const safeBase = Number.isFinite(baseBpm) && baseBpm > 0 ? baseBpm : 120;
  return Math.round(safeBase * clampSpeed(speed));
}

export function formatTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTransposeLabel(semitones: number): string {
  const clamped = clampTranspose(semitones);
  if (clamped === 0) return '0 st';
  return clamped > 0 ? `+${clamped} st` : `${clamped} st`;
}

/**
 * Formats semitone shift in Portuguese musical tones / half-tones (½ tom).
 * Examples: 0 -> "Original", 1 -> "+½ tom", -1 -> "-½ tom", 2 -> "+1 tom", 3 -> "+1½ tom", -4 -> "-2 tons"
 */
export function formatToneShift(semitones: number): string {
  const clamped = clampTranspose(semitones);
  if (clamped === 0) return 'Original';
  const sign = clamped > 0 ? '+' : '-';
  const abs = Math.abs(clamped);
  const whole = Math.floor(abs / 2);
  const hasHalf = abs % 2 === 1;

  if (whole === 0 && hasHalf) {
    return `${sign}½ tom`;
  }
  if (hasHalf) {
    return `${sign}${whole}½ ${whole === 1 ? 'tom' : 'tons'}`;
  }
  return `${sign}${whole} ${whole === 1 ? 'tom' : 'tons'}`;
}

/**
 * Transposes a MIDI note number. Percussion tracks (GM Channel 10 / index 9) keep their exact drum kit pitch.
 */
export function transposeMidiNote(midi: number, semitones: number, isPercussion: boolean): number {
  if (isPercussion) return midi;
  return Math.max(0, Math.min(127, midi + clampTranspose(semitones)));
}

/**
 * Standard DAW Solo/Mute audibility logic.
 * - If any track has Solo active: only tracks with solo === true and muted === false are audible.
 * - Otherwise: all tracks with muted === false are audible.
 */
export function isTrackAudible(
  trackId: string,
  mixerMap: Record<string, TrackMixerState>
): boolean {
  const state = mixerMap[trackId];
  if (!state) return true;
  if (state.muted) return false;
  const anySolo = Object.values(mixerMap).some((item) => item.solo);
  if (anySolo) {
    return state.solo;
  }
  return true;
}

/**
 * Computes active notes at a given playback timestamp (in original MIDI seconds)
 * for all tracks that are marked visibleOnPiano (and audible), plus any manual user-played notes.
 */
export function computeActiveNotesAtTime(
  tracks: MidiTrackData[],
  mixerMap: Record<string, TrackMixerState>,
  songTimeSeconds: number,
  transpose: number,
  manualNotes: ActiveNoteSignal[] = []
): ClassifiedPianoActivity {
  const inRange = new Map<number, ActiveNoteSignal[]>();
  const belowRange: ActiveNoteSignal[] = [];
  const aboveRange: ActiveNoteSignal[] = [];

  const pushSignal = (signal: ActiveNoteSignal) => {
    if (signal.midi < PIANO_MIN_MIDI) {
      belowRange.push(signal);
    } else if (signal.midi > PIANO_MAX_MIDI) {
      aboveRange.push(signal);
    } else {
      const existing = inRange.get(signal.midi);
      if (existing) {
        if (!existing.some((item) => item.trackId === signal.trackId && item.source === signal.source)) {
          existing.push(signal);
        }
      } else {
        inRange.set(signal.midi, [signal]);
      }
    }
  };

  for (const track of tracks) {
    const state = mixerMap[track.id];
    if (!state || !state.visibleOnPiano) continue;
    if (!isTrackAudible(track.id, mixerMap)) continue;

    // Binary search or fast scan since notes are sorted by start time
    const notes = track.notes;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (n.time > songTimeSeconds) {
        break;
      }
      if (n.time <= songTimeSeconds && n.time + Math.max(n.duration, 0.04) >= songTimeSeconds) {
        const transposed = transposeMidiNote(n.midi, transpose, track.isPercussion);
        pushSignal({
          midi: transposed,
          originalMidi: n.midi,
          noteName: midiToNoteName(transposed),
          trackId: track.id,
          color: track.color,
          velocity: n.velocity,
          source: 'playback',
        });
      }
    }
  }

  for (const manual of manualNotes) {
    pushSignal(manual);
  }

  belowRange.sort((a, b) => a.midi - b.midi);
  aboveRange.sort((a, b) => a.midi - b.midi);

  return { inRange, belowRange, aboveRange };
}

/**
 * Parses a raw MIDI Uint8Array via @tonejs/midi into clean, per-channel/per-track studio structures.
 */
export function parseMidiBytes(rawBytes: Uint8Array, fallbackName = 'Arquivo MIDI'): ParsedMidiSong {
  const midi = new Midi(rawBytes);

  const firstTempo = midi.header.tempos[0]?.bpm;
  const baseBpm = firstTempo && Number.isFinite(firstTempo) ? Math.round(firstTempo) : 120;
  const sig = midi.header.timeSignatures[0]?.timeSignature;
  const timeSignature: [number, number] =
    sig && sig.length >= 2 ? [sig[0], sig[1]] : [4, 4];

  const tracks: MidiTrackData[] = [];
  let totalNotes = 0;
  let maxEndTime = midi.duration || 0;

  midi.tracks.forEach((track, trackIdx) => {
    if (!track.notes || track.notes.length === 0) return;

    const channel = typeof track.channel === 'number' ? track.channel : 0;
    const isPercussion = channel === 9 || Boolean(track.instrument?.percussion);
    const programNumber =
      typeof track.instrument?.number === 'number' ? track.instrument.number : 0;

    const instrumentName = getGmInstrumentName(programNumber, isPercussion);
    const family = getInstrumentFamily(programNumber, isPercussion);
    const rawCustomName = (track.name || '').trim();
    const customName =
      rawCustomName && rawCustomName.toLowerCase() !== instrumentName.toLowerCase()
        ? rawCustomName
        : '';

    const sortedNotes: ParsedMidiNote[] = track.notes
      .map((note, noteIdx) => {
        const endTime = note.time + note.duration;
        if (endTime > maxEndTime) maxEndTime = endTime;
        return {
          id: `t${trackIdx}-n${noteIdx}`,
          midi: note.midi,
          name: midiToNoteName(note.midi),
          time: note.time,
          duration: Math.max(0.03, note.duration),
          velocity: Math.max(0.1, Math.min(1, note.velocity ?? 0.8)),
        };
      })
      .sort((a, b) => a.time - b.time || a.midi - b.midi);

    totalNotes += sortedNotes.length;

    const color = getTrackColor(tracks.length);

    tracks.push({
      id: `track-${trackIdx}-ch-${channel}`,
      trackIndex: trackIdx,
      channel,
      programNumber,
      isPercussion,
      originalProgramNumber: programNumber,
      originalIsPercussion: isPercussion,
      instrumentName,
      customName,
      family,
      notes: sortedNotes,
      noteCount: sortedNotes.length,
      color,
    });
  });

  const cleanHeaderName = (midi.header.name || '').trim();
  const displayName =
    fallbackName.replace(/\.(mid|midi)$/i, '').trim() || cleanHeaderName || 'Arranjo MIDI';

  return {
    name: displayName,
    duration: Math.max(0.5, maxEndTime),
    baseBpm,
    timeSignature,
    tracks,
    totalNotes,
    rawBytes,
  };
}

/**
 * Creates default mixer states for a newly loaded song.
 * Enables piano visualization on the first 2 melodic (non-percussion) tracks so the user sees immediate clarity.
 */
export function createInitialMixerState(tracks: MidiTrackData[]): Record<string, TrackMixerState> {
  const result: Record<string, TrackMixerState> = {};
  let melodicVisibleCount = 0;

  for (const track of tracks) {
    const shouldShowOnPiano = !track.isPercussion && melodicVisibleCount < 2;
    if (shouldShowOnPiano) melodicVisibleCount++;

    result[track.id] = {
      muted: false,
      solo: false,
      visibleOnPiano: shouldShowOnPiano,
      volume: 0.82,
    };
  }

  return result;
}

/**
 * Returns a new track list with a specific track's General MIDI instrument updated.
 */
export function updateTrackInstrument(
  tracks: MidiTrackData[],
  trackId: string,
  programNumber: number,
  isPercussion: boolean
): MidiTrackData[] {
  const clampedProgram = Math.max(0, Math.min(127, Math.floor(programNumber)));
  return tracks.map((track) => {
    if (track.id !== trackId) return track;
    return {
      ...track,
      programNumber: clampedProgram,
      isPercussion,
      instrumentName: getGmInstrumentName(clampedProgram, isPercussion),
      family: getInstrumentFamily(clampedProgram, isPercussion),
    };
  });
}

/**
 * Base64 helpers for binary MIDI persistence.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Computer keyboard to MIDI note mapping (centered around C4 = MIDI 60, plus lower octave on Z-M).
 */
export const COMPUTER_KEY_TO_MIDI: Record<string, number> = {
  // Lower octave (C3 = 48 .. B3 = 59)
  z: 48,
  s: 49,
  x: 50,
  d: 51,
  c: 52,
  v: 53,
  g: 54,
  b: 55,
  h: 56,
  n: 57,
  j: 58,
  m: 59,
  // Upper octave (C4 = 60 .. E5 = 76)
  q: 60,
  '2': 61,
  w: 62,
  '3': 63,
  e: 64,
  r: 65,
  '5': 66,
  t: 67,
  '6': 68,
  y: 69,
  '7': 70,
  u: 71,
  i: 72,
  '9': 73,
  o: 74,
  '0': 75,
  p: 76,
};
