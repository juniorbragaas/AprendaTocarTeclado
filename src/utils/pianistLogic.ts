import type { MidiTrackData } from '../types/midi';
import {
  resolveSelectedTracks,
  type TrackSelection,
} from './channelSelectionLogic';
import { HIGHWAY_NOTE_LANES, getLaneIndexForMidi } from './highwayProjection';
import {
  PIANO_MAX_MIDI,
  PIANO_MIN_MIDI,
  midiToNoteName,
  transposeMidiNote,
} from './midiLogic';

export const PIANO_ALL_TRACKS_VALUE = '__all_melodic__';

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
const PIANIST_GLYPHS: readonly ('♪' | '♫' | '♩' | '𝄞')[] = ['♪', '♫', '♩', '♫', '♪', '𝄞'];

export interface PianistNoteEvent {
  uid: string;
  midi: number;
  noteName: string;
  time: number;
  endTime: number;
  duration: number;
  velocity: number;
  color: string;
  /** 0.0 (C2 left edge) .. 1.0 (C7 right edge) along the stage keyboard */
  keyPos: number;
  isBlack: boolean;
  hand: 'left' | 'right';
  glyph: '♪' | '♫' | '♩' | '𝄞';
}

export interface ActivePianistKey {
  midi: number;
  keyPos: number;
  isBlack: boolean;
  color: string;
  velocity: number;
  noteName: string;
}

export interface PianistSnapshot {
  activeNotes: PianistNoteEvent[];
  activeKeys: ActivePianistKey[];
  /** Target normalized keyboard X position (0..1) for left hand (lower register) */
  targetLeftHandPos: number;
  /** Target normalized keyboard X position (0..1) for right hand (higher register) */
  targetRightHandPos: number;
  /** 0..1 crisp vertical press impulse for left hand */
  leftPressImpulse: number;
  /** 0..1 crisp vertical press impulse for right hand */
  rightPressImpulse: number;
  /** 0..1 overall playing energy for stage lighting & sway */
  energy: number;
  primaryColor: string;
}

/**
 * Selects the best default piano/keyboard track for the Pianist visualizer.
 * Prefers piano -> organ -> synth -> first non-percussion track -> first track.
 */
export function getDefaultPianoTrackId(tracks: MidiTrackData[]): string | null {
  if (tracks.length === 0) return null;

  const pianoTrack = tracks.find(
    (t) => !t.isPercussion && (t.family === 'piano' || (t.programNumber >= 0 && t.programNumber <= 7))
  );
  if (pianoTrack) return pianoTrack.id;

  const organTrack = tracks.find((t) => !t.isPercussion && t.family === 'organ');
  if (organTrack) return organTrack.id;

  const synthTrack = tracks.find(
    (t) => !t.isPercussion && (t.family === 'synth-lead' || t.family === 'synth-pad')
  );
  if (synthTrack) return synthTrack.id;

  const melodic = tracks.find((t) => !t.isPercussion);
  if (melodic) return melodic.id;

  return tracks[0].id;
}

/**
 * Maps a MIDI pitch cleanly onto normalized keyboard position [0, 1] across 5 octaves (C2..C7).
 */
export function midiToKeyboardPos(midi: number): number {
  const clamped = Math.max(PIANO_MIN_MIDI, Math.min(PIANO_MAX_MIDI, midi));
  return (clamped - PIANO_MIN_MIDI) / (PIANO_MAX_MIDI - PIANO_MIN_MIDI);
}

/**
 * Builds chronological Pianist note events from one or more selected channels (or all melodic tracks).
 */
export function buildPianistNoteEvents(
  tracks: MidiTrackData[],
  selectedTrackIds: TrackSelection,
  transpose: number
): PianistNoteEvent[] {
  if (!selectedTrackIds) return [];

  const isAllMelodic = selectedTrackIds === PIANO_ALL_TRACKS_VALUE;
  const targetTracks = isAllMelodic
    ? tracks.filter((t) => !t.isPercussion)
    : resolveSelectedTracks(tracks, selectedTrackIds);

  if (targetTracks.length === 0) return [];

  const useTrackColors = isAllMelodic || targetTracks.length > 1;
  const events: PianistNoteEvent[] = [];
  let seq = 0;

  for (const track of targetTracks) {
    for (const n of track.notes) {
      const midi = transposeMidiNote(n.midi, transpose, track.isPercussion);
      const laneIdx = getLaneIndexForMidi(midi) % HIGHWAY_NOTE_LANES.length;
      const color = useTrackColors
        ? track.color
        : HIGHWAY_NOTE_LANES[laneIdx]?.color ?? track.color;
      const duration = Math.max(0.08, n.duration);

      events.push({
        uid: `${track.id}:${n.id}`,
        midi,
        noteName: midiToNoteName(midi),
        time: n.time,
        endTime: n.time + duration,
        duration,
        velocity: Math.max(0.25, Math.min(1, n.velocity)),
        color,
        keyPos: midiToKeyboardPos(midi),
        isBlack: BLACK_PITCH_CLASSES.has(((midi % 12) + 12) % 12),
        hand: midi < 60 ? 'left' : 'right',
        glyph: PIANIST_GLYPHS[seq % PIANIST_GLYPHS.length],
      });
      seq += 1;
    }
  }

  events.sort((a, b) => a.time - b.time || a.midi - b.midi);
  return events;
}

/**
 * Evaluates live keyboard illumination and ergonomic left/right hand targets at songTime.
 */
export function evaluatePianistAtTime(
  events: PianistNoteEvent[],
  songTime: number,
  manualMidis: readonly number[] = []
): PianistSnapshot {
  const activeNotes: PianistNoteEvent[] = [];
  const activeKeyMap = new Map<number, ActivePianistKey>();

  let lastLeftEvent: PianistNoteEvent | null = null;
  let lastRightEvent: PianistNoteEvent | null = null;
  let leftActiveSum = 0;
  let leftActiveCount = 0;
  let rightActiveSum = 0;
  let rightActiveCount = 0;
  let leftPressImpulse = 0;
  let rightPressImpulse = 0;
  let maxEnergy = 0;
  let primaryColor = '#F59E0B';

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.time > songTime + 0.04) break;

    if (ev.time <= songTime) {
      if (ev.hand === 'left') lastLeftEvent = ev;
      else lastRightEvent = ev;
    }

    const elapsed = songTime - ev.time;
    const isSounding = songTime >= ev.time && songTime <= ev.endTime;

    if (isSounding) {
      activeNotes.push(ev);
      activeKeyMap.set(ev.midi, {
        midi: ev.midi,
        keyPos: ev.keyPos,
        isBlack: ev.isBlack,
        color: ev.color,
        velocity: ev.velocity,
        noteName: ev.noteName,
      });

      const impulse = elapsed >= 0 && elapsed < 0.2 ? Math.exp(-elapsed * 14) : 0;
      if (ev.hand === 'left') {
        leftActiveSum += ev.keyPos;
        leftActiveCount += 1;
        if (impulse > leftPressImpulse) leftPressImpulse = impulse;
      } else {
        rightActiveSum += ev.keyPos;
        rightActiveCount += 1;
        if (impulse > rightPressImpulse) rightPressImpulse = impulse;
      }

      if (ev.velocity >= maxEnergy) {
        maxEnergy = ev.velocity;
        primaryColor = ev.color;
      }
    }
  }

  // Merge any manual live clicks / PC keyboard notes so Pianist reacts live to manual play too!
  for (const midi of manualMidis) {
    const keyPos = midiToKeyboardPos(midi);
    const isBlack = BLACK_PITCH_CLASSES.has(((midi % 12) + 12) % 12);
    activeKeyMap.set(midi, {
      midi,
      keyPos,
      isBlack,
      color: '#F59E0B',
      velocity: 0.9,
      noteName: midiToNoteName(midi),
    });
    if (midi < 60) {
      leftActiveSum += keyPos;
      leftActiveCount += 1;
      leftPressImpulse = Math.max(leftPressImpulse, 0.85);
    } else {
      rightActiveSum += keyPos;
      rightActiveCount += 1;
      rightPressImpulse = Math.max(rightPressImpulse, 0.85);
    }
    maxEnergy = Math.max(maxEnergy, 0.9);
  }

  let targetLeftHandPos =
    leftActiveCount > 0
      ? leftActiveSum / leftActiveCount
      : lastLeftEvent
        ? lastLeftEvent.keyPos
        : 0.3;

  let targetRightHandPos =
    rightActiveCount > 0
      ? rightActiveSum / rightActiveCount
      : lastRightEvent
        ? lastRightEvent.keyPos
        : 0.68;

  // Keep ergonomic minimum separation so hands never visually cross awkwardly on close voicings
  if (targetRightHandPos - targetLeftHandPos < 0.14) {
    const mid = (targetLeftHandPos + targetRightHandPos) * 0.5;
    targetLeftHandPos = Math.max(0.05, mid - 0.07);
    targetRightHandPos = Math.min(0.95, mid + 0.07);
  }

  return {
    activeNotes,
    activeKeys: Array.from(activeKeyMap.values()),
    targetLeftHandPos,
    targetRightHandPos,
    leftPressImpulse,
    rightPressImpulse,
    energy: Math.min(1, maxEnergy),
    primaryColor,
  };
}
