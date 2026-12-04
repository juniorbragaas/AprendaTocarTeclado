import type { MidiTrackData } from '../types/midi';
import {
  resolveSelectedTracks,
  type TrackSelection,
} from './channelSelectionLogic';
import { midiToNoteName, transposeMidiNote } from './midiLogic';

export type VisualizerMode =
  | 'piano'
  | 'highway'
  | 'path'
  | 'drums'
  | 'voice'
  | 'guitar'
  | 'bass'
  | 'band';

export interface HighwayLaneSpec {
  id: string;
  label: string;
  sublabel: string;
  color: string;
  glowColor: string;
}

/**
 * 7 vibrant diatonic pitch lanes (C, D, E, F, G, A, B) for the automatic 3D highway.
 */
export const HIGHWAY_NOTE_LANES: readonly HighwayLaneSpec[] = [
  { id: 'lane-c', label: 'C', sublabel: 'Dó', color: '#10B981', glowColor: 'rgba(16, 185, 129, 0.85)' },
  { id: 'lane-d', label: 'D', sublabel: 'Ré', color: '#F59E0B', glowColor: 'rgba(245, 158, 11, 0.85)' },
  { id: 'lane-e', label: 'E', sublabel: 'Mi', color: '#38BDF8', glowColor: 'rgba(56, 189, 248, 0.85)' },
  { id: 'lane-f', label: 'F', sublabel: 'Fá', color: '#FB7185', glowColor: 'rgba(251, 113, 133, 0.85)' },
  { id: 'lane-g', label: 'G', sublabel: 'Sol', color: '#A78BFA', glowColor: 'rgba(167, 139, 250, 0.85)' },
  { id: 'lane-a', label: 'A', sublabel: 'Lá', color: '#FB923C', glowColor: 'rgba(251, 146, 60, 0.85)' },
  { id: 'lane-b', label: 'B', sublabel: 'Si', color: '#2DD4BF', glowColor: 'rgba(45, 212, 191, 0.85)' },
];

// Maps chromatic pitch class (0..11) -> diatonic lane index (0..6)
const PITCH_CLASS_TO_LANE: readonly number[] = [
  0, // C
  0, // C#
  1, // D
  1, // D#
  2, // E
  3, // F
  3, // F#
  4, // G
  4, // G#
  5, // A
  5, // A#
  6, // B
];

const SHARP_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export function getLaneIndexForMidi(midi: number): number {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return PITCH_CLASS_TO_LANE[pc];
}

export function isSharpMidi(midi: number): boolean {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return SHARP_PITCH_CLASSES.has(pc);
}

/**
 * Picks the default single channel for the 3D highway (prefers the first melodic non-percussion track).
 */
export function getDefaultHighwayTrackId(tracks: MidiTrackData[]): string | null {
  if (tracks.length === 0) return null;
  const firstMelodic = tracks.find((t) => !t.isPercussion);
  return (firstMelodic ?? tracks[0]).id;
}

/**
 * Computes how many seconds of upcoming notes are visible on the highway at 1.0x speed.
 * Anchored to 5 beats at the song's base BPM so scroll speed follows the original MIDI tempo naturally.
 */
export function computeLookaheadSeconds(baseBpm: number): number {
  const safeBpm = Number.isFinite(baseBpm) && baseBpm > 0 ? baseBpm : 120;
  const fiveBeats = (60 / safeBpm) * 5;
  return Math.max(1.8, Math.min(3.8, Math.round(fiveBeats * 1000) / 1000));
}

export interface HighwayGeometry {
  horizonY: number;
  hitLineY: number;
  topWidth: number;
  bottomWidth: number;
  centerX: number;
}

export function computeHighwayGeometry(width: number, height: number): HighwayGeometry {
  const centerX = width * 0.5;
  const horizonY = height * 0.1;
  const hitLineY = height * 0.84;
  const bottomWidth = Math.min(width * 0.84, Math.max(520, height * 1.44));
  const topWidth = bottomWidth * 0.25;
  return { horizonY, hitLineY, topWidth, bottomWidth, centerX };
}

export interface ProjectedHighwayPoint {
  x: number;
  y: number;
  scale: number; // 1.0 at hit line, ~0.25 at horizon
  rowWidth: number;
  laneWidth: number;
}

/**
 * Projects a normalized highway coordinate into 2D screen space with genuine 1/z perspective foreshortening.
 * - depthT = 0 -> bottom execution reference line
 * - depthT = 1 -> top horizon where notes spawn
 * - laneNorm = 0..laneCount (e.g. 0.5 is center of lane 0)
 */
export function projectHighwayPoint(
  laneNorm: number,
  laneCount: number,
  depthT: number,
  width: number,
  height: number
): ProjectedHighwayPoint {
  const geom = computeHighwayGeometry(width, height);
  const k = 2.6;
  const clampedT = Math.max(-0.18, Math.min(1.08, depthT));
  const zFactor = 1 / (1 + clampedT * k);
  const minZFactor = 1 / (1 + k);
  const screenProgress = (zFactor - minZFactor) / (1 - minZFactor);

  const y = geom.horizonY + screenProgress * (geom.hitLineY - geom.horizonY);
  const rowWidth = geom.topWidth + screenProgress * (geom.bottomWidth - geom.topWidth);
  const laneWidth = rowWidth / Math.max(1, laneCount);
  const leftEdge = geom.centerX - rowWidth * 0.5;
  const x = leftEdge + (laneNorm / Math.max(1, laneCount)) * rowWidth;
  const scale = rowWidth / geom.bottomWidth;

  return { x, y, scale, rowWidth, laneWidth };
}

export interface HighwayVisualNote {
  uid: string;
  trackId: string;
  midi: number;
  noteName: string;
  isSharp: boolean;
  laneIndex: number;
  color: string;
  startTime: number;
  endTime: number;
  velocity: number;
  headT: number; // 0 = hit line, 1 = top horizon
  tailT: number;
  isActiveNow: boolean;
}

/**
 * Collects notes across one or more selected channels for the 3D highway presentation.
 */
export function collectSingleChannelHighwayNotes(
  tracks: MidiTrackData[],
  selectedTrackIds: TrackSelection,
  songTimeSeconds: number,
  transpose: number,
  lookaheadSeconds: number,
  lanes: readonly HighwayLaneSpec[] = HIGHWAY_NOTE_LANES
): HighwayVisualNote[] {
  const targetTracks = resolveSelectedTracks(tracks, selectedTrackIds);
  if (targetTracks.length === 0) return [];

  const result: HighwayVisualNote[] = [];
  const laneCount = Math.max(1, lanes.length);
  const useTrackColors = targetTracks.length > 1;

  for (const track of targetTracks) {
    const notes = track.notes;
    for (let i = 0; i < notes.length; i++) {
      const note = notes[i];
      const startTime = note.time;
      const endTime = note.time + Math.max(note.duration, 0.05);

      if (startTime > songTimeSeconds + lookaheadSeconds) {
        break;
      }
      if (endTime < songTimeSeconds - 0.06) {
        continue;
      }

      const transposed = transposeMidiNote(note.midi, transpose, track.isPercussion);
      const laneIndex = getLaneIndexForMidi(transposed) % laneCount;
      const color = useTrackColors
        ? track.color
        : lanes[laneIndex]?.color ?? track.color;
      const headT = (startTime - songTimeSeconds) / lookaheadSeconds;
      const tailT = (endTime - songTimeSeconds) / lookaheadSeconds;
      const isActiveNow = startTime <= songTimeSeconds && endTime >= songTimeSeconds;

      result.push({
        uid: `${track.id}:${note.id}`,
        trackId: track.id,
        midi: transposed,
        noteName: midiToNoteName(transposed),
        isSharp: isSharpMidi(transposed),
        laneIndex,
        color,
        startTime,
        endTime,
        velocity: note.velocity,
        headT,
        tailT,
        isActiveNow,
      });
    }
  }

  // Sort back-to-front (farthest depthT drawn first so closer notes cleanly overlap distant ones)
  result.sort((a, b) => b.headT - a.headT || a.laneIndex - b.laneIndex);
  return result;
}
