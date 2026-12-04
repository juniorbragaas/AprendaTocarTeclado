import type { MidiTrackData } from '../types/midi';
import {
  resolveSelectedTracks,
  type TrackSelection,
} from './channelSelectionLogic';
import { HIGHWAY_NOTE_LANES, getLaneIndexForMidi } from './highwayProjection';
import { midiToNoteName, transposeMidiNote } from './midiLogic';

export interface VoiceNoteEvent {
  uid: string;
  midi: number;
  noteName: string;
  time: number;
  endTime: number;
  duration: number;
  velocity: number;
  color: string;
  /** 0 = lowest pitch in track (mouth mostly closed), 1 = highest pitch (mouth wide open) */
  pitchNorm: number;
  glyph: '♪' | '♫' | '♩' | '𝄞';
}

export interface VoiceActiveSnapshot {
  activeNotes: VoiceNoteEvent[];
  /** 0 when silent, ~0.14 on deepest/lowest notes, up to 1.0 on highest notes */
  targetMouthOpen: number;
  /** Average normalized pitch of sounding notes (0..1) */
  pitchNorm: number;
  /** Vocal energy (0..1) based on active velocity */
  energy: number;
  /** Dominant vibrant color of currently sung note(s) */
  primaryColor: string;
  /** Pitch label of highest active note (e.g., "A4") */
  activeLabel: string;
}

const WIND_FAMILIES = new Set(['pipe', 'reed', 'brass']);
const VOCAL_GM_PROGRAMS = new Set([52, 53, 54]); // Choir Aahs, Voice Oohs, Synth Voice

export function isWindInstrumentTrack(track: MidiTrackData): boolean {
  return !track.isPercussion && WIND_FAMILIES.has(track.family);
}

/**
 * Selects the default single channel for the Voz model, giving strict priority to:
 * 1. Wind instruments (instrumentos de sopro: pipe, reed, brass)
 * 2. Vocal / choir General MIDI programs (52..54)
 * 3. Expressive synth-lead tracks
 * 4. First melodic non-percussion track
 * 5. First track fallback
 */
export function getDefaultVoiceTrackId(tracks: MidiTrackData[]): string | null {
  if (tracks.length === 0) return null;

  const wind = tracks.find((t) => isWindInstrumentTrack(t));
  if (wind) return wind.id;

  const vocal = tracks.find((t) => !t.isPercussion && VOCAL_GM_PROGRAMS.has(t.programNumber));
  if (vocal) return vocal.id;

  const lead = tracks.find((t) => !t.isPercussion && t.family === 'synth-lead');
  if (lead) return lead.id;

  const melodic = tracks.find((t) => !t.isPercussion);
  if (melodic) return melodic.id;

  return tracks[0].id;
}

/**
 * Computes mouth aperture (0..1) from active MIDI pitches.
 * Strictly honors "quanto mais grave mais fechada a boca":
 * - Silence: 0 (closed)
 * - Deepest notes (low MIDI): ~0.14 (nearly closed, focused low vocal aperture)
 * - Highest notes (high MIDI): 1.0 (wide open soaring singing aperture)
 */
export function computeMouthOpenness(
  activeMidis: number[],
  minMidi: number,
  maxMidi: number
): number {
  if (activeMidis.length === 0) return 0;

  // Use average pitch weighted slightly toward the highest sounding pitch for natural vocal phrasing
  const avgMidi = activeMidis.reduce((sum, m) => sum + m, 0) / activeMidis.length;
  const effectiveSpan = Math.max(12, maxMidi - minMidi);
  const norm = Math.max(0, Math.min(1, (avgMidi - minMidi) / effectiveSpan));

  // Monotonic curve: 0.14 (deep bass note -> nearly closed) -> 1.0 (high note -> wide open)
  return Number((0.14 + Math.pow(norm, 0.92) * 0.86).toFixed(4));
}

const VOICE_GLYPHS: readonly ('♪' | '♫' | '♩' | '𝄞')[] = ['♪', '♫', '♩', '♫', '♪', '𝄞'];

/**
 * Precomputes all chronological voice note events across one or more selected channels.
 */
export function buildVoiceNoteEvents(
  tracks: MidiTrackData[],
  selectedTrackIds: TrackSelection,
  transpose: number
): { events: VoiceNoteEvent[]; minMidi: number; maxMidi: number } {
  const targetTracks = resolveSelectedTracks(tracks, selectedTrackIds);
  if (targetTracks.length === 0) {
    return { events: [], minMidi: 48, maxMidi: 72 };
  }

  const rawEntries: Array<{
    uid: string;
    midi: number;
    time: number;
    duration: number;
    velocity: number;
    trackColor: string;
  }> = [];

  let minMidi = 127;
  let maxMidi = 0;

  for (const track of targetTracks) {
    for (const n of track.notes) {
      const midi = transposeMidiNote(n.midi, transpose, track.isPercussion);
      if (midi < minMidi) minMidi = midi;
      if (midi > maxMidi) maxMidi = midi;
      rawEntries.push({
        uid: `${track.id}:${n.id}`,
        midi,
        time: n.time,
        duration: Math.max(0.08, n.duration),
        velocity: n.velocity,
        trackColor: track.color,
      });
    }
  }

  if (rawEntries.length === 0) {
    return { events: [], minMidi: 48, maxMidi: 72 };
  }

  rawEntries.sort((a, b) => a.time - b.time || a.midi - b.midi);
  const effectiveSpan = Math.max(12, maxMidi - minMidi);
  const useTrackColors = targetTracks.length > 1;

  const events: VoiceNoteEvent[] = rawEntries.map((entry, idx) => {
    const pitchNorm = Math.max(0, Math.min(1, (entry.midi - minMidi) / effectiveSpan));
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
      pitchNorm,
      glyph: VOICE_GLYPHS[idx % VOICE_GLYPHS.length],
    };
  });

  return { events, minMidi, maxMidi };
}

/**
 * Evaluates currently sounding notes & mouth openness at `songTimeSeconds`.
 */
export function evaluateVoiceAtTime(
  events: VoiceNoteEvent[],
  minMidi: number,
  maxMidi: number,
  songTimeSeconds: number
): VoiceActiveSnapshot {
  const activeNotes: VoiceNoteEvent[] = [];

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.time > songTimeSeconds) break;
    if (ev.endTime >= songTimeSeconds) {
      activeNotes.push(ev);
    }
  }

  if (activeNotes.length === 0) {
    return {
      activeNotes: [],
      targetMouthOpen: 0,
      pitchNorm: 0,
      energy: 0,
      primaryColor: '#EC4899',
      activeLabel: '',
    };
  }

  const midis = activeNotes.map((n) => n.midi);
  const targetMouthOpen = computeMouthOpenness(midis, minMidi, maxMidi);
  const pitchNorm =
    activeNotes.reduce((sum, n) => sum + n.pitchNorm, 0) / activeNotes.length;
  const energy = Math.min(
    1,
    activeNotes.reduce((max, n) => Math.max(max, n.velocity), 0.45)
  );
  // Highlight highest sounding note's color & label
  const topNote = activeNotes.reduce(
    (best, n) => (n.midi >= best.midi ? n : best),
    activeNotes[0]
  );

  return {
    activeNotes,
    targetMouthOpen,
    pitchNorm,
    energy,
    primaryColor: topNote.color,
    activeLabel: topNote.noteName,
  };
}
