import type { MidiTrackData } from '../types/midi';
import {
  resolveSelectedTracks,
  type TrackSelection,
} from './channelSelectionLogic';
import { HIGHWAY_NOTE_LANES, getLaneIndexForMidi } from './highwayProjection';
import { midiToNoteName, transposeMidiNote } from './midiLogic';

export type StringInstrumentVariant = 'guitar' | 'bass';

export interface StringInstrumentSpec {
  variant: StringInstrumentVariant;
  label: string;
  stringCount: number;
  /** Open string MIDI pitches ordered from thickest/lowest string (index 0, top of neck) to thinnest/highest */
  openStringMidis: readonly number[];
  stringLabels: readonly string[];
  fretCount: number;
}

export const GUITAR_SPEC: StringInstrumentSpec = {
  variant: 'guitar',
  label: 'Guitarra',
  stringCount: 6,
  // Standard tuning: E2, A2, D3, G3, B3, E4 (index 0 = low E top edge, index 5 = high E bottom edge)
  openStringMidis: [40, 45, 50, 55, 59, 64],
  stringLabels: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
  fretCount: 22,
};

export const BASS_SPEC: StringInstrumentSpec = {
  variant: 'bass',
  label: 'Baixo',
  stringCount: 4,
  // Standard 4-string bass tuning: E1, A1, D2, G2 (index 0 = low E top edge, index 3 = high G bottom edge)
  openStringMidis: [28, 33, 38, 43],
  stringLabels: ['E1', 'A1', 'D2', 'G2'],
  fretCount: 22,
};

export function getStringInstrumentSpec(variant: StringInstrumentVariant): StringInstrumentSpec {
  return variant === 'bass' ? BASS_SPEC : GUITAR_SPEC;
}

/**
 * Selects the best default single channel for Guitarra or Baixo:
 * - Guitarra prefers 'guitar' family -> 'synth-lead' -> 'piano' -> first melodic track
 * - Baixo prefers 'bass' family -> 'guitar' -> first melodic track
 */
export function getDefaultStringTrackId(
  tracks: MidiTrackData[],
  variant: StringInstrumentVariant
): string | null {
  if (tracks.length === 0) return null;

  if (variant === 'guitar') {
    const guitar = tracks.find((t) => !t.isPercussion && t.family === 'guitar');
    if (guitar) return guitar.id;
    const lead = tracks.find((t) => !t.isPercussion && t.family === 'synth-lead');
    if (lead) return lead.id;
    const piano = tracks.find((t) => !t.isPercussion && t.family === 'piano');
    if (piano) return piano.id;
  } else {
    const bass = tracks.find((t) => !t.isPercussion && t.family === 'bass');
    if (bass) return bass.id;
    const guitar = tracks.find((t) => !t.isPercussion && t.family === 'guitar');
    if (guitar) return guitar.id;
  }

  const melodic = tracks.find((t) => !t.isPercussion);
  if (melodic) return melodic.id;
  return tracks[0].id;
}

export interface FretPlacement {
  /** 0 = thickest/lowest string (top of fretboard), stringCount - 1 = thinnest/highest string */
  stringIndex: number;
  /** Physical fret number (0 = open string near nut/headstock, 22 = highest fret closest to body) */
  fret: number;
  /**
   * Normalized position along the playable fretboard:
   * 0.0 = nut / headstock (lowest notes, far right on angled neck)
   * 1.0 = highest fret closest to the guitar/bass body (highest notes, near body joint)
   */
  neckPos: number;
}

/**
 * Converts a fret number (0..fretCount) into a realistic logarithmic neck position [0..1]
 * where 0 = headstock nut and 1 = closest to the instrument body.
 */
export function fretToNeckPosition(fret: number, fretCount = 22): number {
  const clamped = Math.max(0, Math.min(fretCount, fret));
  if (clamped === 0) return 0.04; // Left hand rests naturally right near the 1st fret/nut on open notes
  // Authentic 12-TET logarithmic fret spacing normalized across the playable neck
  const raw = 1 - Math.pow(2, -clamped / 12);
  const maxRaw = 1 - Math.pow(2, -fretCount / 12);
  return Number(Math.max(0.04, Math.min(1, raw / maxRaw)).toFixed(4));
}

/**
 * Ergonomically maps any MIDI note onto a realistic (stringIndex, fret, neckPos) for a
 * 6-string guitar or 4-string bass, strictly honoring guitar/bass ergonomics:
 * - Higher pitches map to higher frets & thinner strings closer to the instrument body (higher neckPos)
 * - Lower pitches map to lower frets & thicker strings closer to the headstock (lower neckPos)
 * - Notes outside the instrument's physical register are octave-wrapped into its playable span.
 */
export function mapMidiToStringAndFret(
  midi: number,
  variant: StringInstrumentVariant,
  preferredFret?: number
): FretPlacement {
  const spec = getStringInstrumentSpec(variant);
  const lowestOpen = spec.openStringMidis[0];
  const highestPlayable = spec.openStringMidis[spec.stringCount - 1] + spec.fretCount;

  // Octave-fold extreme out-of-range MIDI notes cleanly into the instrument's ergonomic range
  let playableMidi = Math.round(midi);
  while (playableMidi < lowestOpen) playableMidi += 12;
  while (playableMidi > highestPlayable) playableMidi -= 12;

  const pitchSpan = Math.max(1, highestPlayable - lowestOpen);
  const pitchNorm = Math.max(0, Math.min(1, (playableMidi - lowestOpen) / pitchSpan));
  // Ideal ergonomic fret rises monotonically with pitch so higher notes move clearly closer to the body!
  const targetFretByPitch = pitchNorm * (spec.fretCount - 2);

  let bestString = 0;
  let bestFret = 0;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let s = 0; s < spec.stringCount; s++) {
    const fret = playableMidi - spec.openStringMidis[s];
    if (fret < 0 || fret > spec.fretCount) continue;

    // Score balances monotonic pitch-to-body ergonomics + comfortable hand continuity
    const ergonomicDist = Math.abs(fret - targetFretByPitch) * 1.15;
    const continuityPenalty =
      preferredFret !== undefined ? Math.abs(fret - preferredFret) * 0.25 : 0;
    // Slight preference against cramped ultra-high frets on the thickest string
    const thickStringHighFretPenalty = s === 0 && fret > 14 ? (fret - 14) * 0.6 : 0;

    const score = ergonomicDist + continuityPenalty + thickStringHighFretPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestString = s;
      bestFret = fret;
    }
  }

  return {
    stringIndex: bestString,
    fret: bestFret,
    neckPos: fretToNeckPosition(bestFret, spec.fretCount),
  };
}

export interface Point2D {
  x: number;
  y: number;
}

export interface ArmIKSolution {
  elbow: Point2D;
  hand: Point2D;
}

/**
 * Analytical 2-bone inverse kinematics in isotropic pixel space so guitarist/bassist arms
 * bend naturally without ever collapsing or stretching unnaturally.
 */
export function solveTwoBoneIK(
  shoulder: Point2D,
  target: Point2D,
  upperLen: number,
  lowerLen: number,
  bendSign: 1 | -1
): ArmIKSolution {
  const dx = target.x - shoulder.x;
  const dy = target.y - shoulder.y;
  const rawDist = Math.hypot(dx, dy);
  const maxReach = (upperLen + lowerLen) * 0.992;
  const minReach = Math.abs(upperLen - lowerLen) + 2;
  const dist = Math.max(minReach, Math.min(maxReach, rawDist || 0.001));

  const dirX = rawDist > 0.0001 ? dx / rawDist : 1;
  const dirY = rawDist > 0.0001 ? dy / rawDist : 0;

  const clampedHand: Point2D = {
    x: shoulder.x + dirX * dist,
    y: shoulder.y + dirY * dist,
  };

  // Law of cosines for elbow position
  const cosAngle = Math.max(
    -1,
    Math.min(1, (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist))
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  const perpX = -dirY * bendSign;
  const perpY = dirX * bendSign;

  const elbow: Point2D = {
    x: shoulder.x + (dirX * cosAngle + perpX * sinAngle) * upperLen,
    y: shoulder.y + (dirY * cosAngle + perpY * sinAngle) * upperLen,
  };

  return { elbow, hand: clampedHand };
}

export interface StringNoteEvent {
  uid: string;
  midi: number;
  noteName: string;
  time: number;
  endTime: number;
  duration: number;
  velocity: number;
  color: string;
  stringIndex: number;
  fret: number;
  neckPos: number;
  glyph: '♪' | '♫' | '♩' | '𝄞';
}

const STRING_GLYPHS: readonly ('♪' | '♫' | '♩' | '𝄞')[] = ['♪', '♫', '♩', '♫', '♪', '𝄞'];

/**
 * Builds chronological string-instrument note events across one or more selected channels.
 */
export function buildStringNoteEvents(
  tracks: MidiTrackData[],
  selectedTrackIds: TrackSelection,
  transpose: number,
  variant: StringInstrumentVariant
): StringNoteEvent[] {
  const targetTracks = resolveSelectedTracks(tracks, selectedTrackIds);
  if (targetTracks.length === 0) return [];

  const mergedNotes: Array<{
    uid: string;
    midi: number;
    time: number;
    duration: number;
    velocity: number;
    trackColor: string;
  }> = [];

  for (const track of targetTracks) {
    for (const n of track.notes) {
      mergedNotes.push({
        uid: `${track.id}:${n.id}`,
        midi: transposeMidiNote(n.midi, transpose, track.isPercussion),
        time: n.time,
        duration: Math.max(0.08, n.duration),
        velocity: Math.max(0.25, Math.min(1, n.velocity)),
        trackColor: track.color,
      });
    }
  }

  if (mergedNotes.length === 0) return [];

  mergedNotes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  const useTrackColors = targetTracks.length > 1;

  let prevFret: number | undefined;
  return mergedNotes.map((entry, idx) => {
    const placement = mapMidiToStringAndFret(entry.midi, variant, prevFret);
    prevFret = placement.fret;

    const laneIdx = getLaneIndexForMidi(entry.midi) % HIGHWAY_NOTE_LANES.length;
    const color = useTrackColors
      ? entry.trackColor
      : HIGHWAY_NOTE_LANES[laneIdx]?.color ?? entry.trackColor;

    return {
      uid: entry.uid,
      midi: entry.midi,
      noteName: midiToNoteName(entry.midi),
      time: entry.time,
      endTime: entry.time + entry.duration,
      duration: entry.duration,
      velocity: entry.velocity,
      color,
      stringIndex: placement.stringIndex,
      fret: placement.fret,
      neckPos: placement.neckPos,
      glyph: STRING_GLYPHS[idx % STRING_GLYPHS.length],
    };
  });
}

export interface ActiveStringLineState {
  stringIndex: number;
  active: boolean;
  /** 0..1 damped vibration intensity for string oscillation & neon glow */
  vibration: number;
  fret: number | null;
  neckPos: number | null;
  color: string;
}

export interface StringInstrumentSnapshot {
  activeNotes: StringNoteEvent[];
  strings: ActiveStringLineState[];
  /** Target normalized position along neck for fretting hand (0 = headstock, 1 = close to body) */
  targetFretNeckPos: number;
  /** Target string index for fretting hand */
  targetFretString: number;
  /** Target string index for picking/plucking hand */
  targetPickString: number;
  /** 0..1 crisp impulse right when a note is plucked/strummed */
  pickImpulse: number;
  /** 0..1 overall playing energy for stage lighting & rock groove sway */
  energy: number;
  primaryColor: string;
}

/**
 * Evaluates live string vibrations, fret finger target, and plucking impulse at songTime.
 */
export function evaluateStringInstrumentAtTime(
  events: StringNoteEvent[],
  variant: StringInstrumentVariant,
  songTime: number
): StringInstrumentSnapshot {
  const spec = getStringInstrumentSpec(variant);
  const strings: ActiveStringLineState[] = Array.from({ length: spec.stringCount }, (_, idx) => ({
    stringIndex: idx,
    active: false,
    vibration: 0,
    fret: null,
    neckPos: null,
    color: '#F59E0B',
  }));

  const activeNotes: StringNoteEvent[] = [];
  let mostRecentEvent: StringNoteEvent | null = null;
  let lastStartedEvent: StringNoteEvent | null = null;
  let pickImpulse = 0;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.time > songTime) break;

    lastStartedEvent = ev;
    const age = songTime - ev.time;

    // Fresh pluck impulse decays crisply over ~190ms
    if (age >= 0 && age < 0.19) {
      const imp = (1 - age / 0.19) * ev.velocity;
      if (imp > pickImpulse) pickImpulse = imp;
    }

    // Active sustain + brief natural string ring tail (0.14s)
    if (ev.endTime + 0.14 >= songTime) {
      const isSustaining = ev.endTime >= songTime;
      const tailFactor = isSustaining ? 1 : Math.max(0, 1 - (songTime - ev.endTime) / 0.14);
      const decay = Math.exp(-age * 2.2) * 0.65 + 0.35;
      const vib = Math.max(0, Math.min(1, ev.velocity * decay * tailFactor));

      if (isSustaining) {
        activeNotes.push(ev);
      }

      const st = strings[ev.stringIndex];
      if (st && vib >= st.vibration) {
        st.active = isSustaining;
        st.vibration = vib;
        st.fret = ev.fret;
        st.neckPos = ev.neckPos;
        st.color = ev.color;
      }

      if (!mostRecentEvent || ev.time >= mostRecentEvent.time) {
        mostRecentEvent = ev;
      }
    }
  }

  // Hand rests near mid-low neck at idle, and holds the most recent note position between phrases
  const focus = mostRecentEvent ?? lastStartedEvent;
  const targetFretNeckPos = focus ? focus.neckPos : 0.28;
  const targetFretString = focus ? focus.stringIndex : Math.floor(spec.stringCount / 2);
  const targetPickString = focus ? focus.stringIndex : Math.floor(spec.stringCount / 2);

  const energy =
    activeNotes.length > 0
      ? Math.min(1, Math.max(...activeNotes.map((n) => n.velocity)) * 0.85 + pickImpulse * 0.25)
      : pickImpulse * 0.5;

  const primaryColor = focus ? focus.color : '#F59E0B';

  return {
    activeNotes,
    strings,
    targetFretNeckPos,
    targetFretString,
    targetPickString,
    pickImpulse,
    energy,
    primaryColor,
  };
}
