import type { MidiTrackData } from '../types/midi';
import {
  resolveSelectedTracks,
  type TrackSelection,
} from './channelSelectionLogic';
import { HIGHWAY_NOTE_LANES, getLaneIndexForMidi } from './highwayProjection';
import { midiToNoteName, transposeMidiNote } from './midiLogic';

export interface PathPlatform {
  uid: string;
  midi: number;
  noteName: string;
  color: string;
  velocity: number;
  startTime: number;
  duration: number;
  /** World X increases horizontally as song progresses */
  worldX: number;
  /** World Y combines pitch elevation + descending flow */
  worldY: number;
  /** World Z separates parallel simultaneous platforms in 3D depth */
  worldZ: number;
  /** Visual platform width along travel axis (scaled by note duration) */
  width: number;
  /** Visual platform depth along transverse axis */
  depth: number;
  /** Index inside its simultaneous chord group (0..parallelCount-1) */
  parallelIndex: number;
  parallelCount: number;
}

export interface MusicalPathStep {
  stepIndex: number;
  time: number;
  /** Primary anchor position the bouncing orb lands on */
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  color: string;
  noteLabel: string;
  velocity: number;
  platforms: PathPlatform[];
}

export interface BallTrajectoryState {
  worldX: number;
  worldY: number;
  worldZ: number;
  /** 0 at exact platform bounce, 0.5 at apex, 1 arriving at next platform */
  bouncePhase: number;
  /** Vertical squash-and-stretch factor (<1 squashed on impact, >1 stretched mid-air) */
  stretchY: number;
  /** Horizontal squash-and-stretch factor */
  stretchX: number;
  /** Current or most recently struck step index (-1 before first note) */
  activeStepIndex: number;
  /** True when orb is inside a narrow impact window right on a platform */
  isImpacting: boolean;
  color: string;
  noteLabel: string;
  /** Secondary parallel orb positions for simultaneous chord hits */
  parallelTargets: Array<{
    worldX: number;
    worldY: number;
    worldZ: number;
    color: string;
    uid: string;
    noteName: string;
  }>;
}

export interface Projected3DPoint {
  x: number;
  y: number;
  scale: number;
  depth: number;
}

const CHORD_WINDOW_SECONDS = 0.032;
/** World units per second along the forward musical flow */
export const PATH_TIME_SPEED = 4.2;
/** Vertical descent per second so platforms naturally flow top-to-bottom AND horizontally */
export const PATH_DESCENT_SLOPE = 1.05;
/** Pitch elevation scale (world units per semitone relative to track median) */
export const PATH_PITCH_ELEVATION = 0.22;
/** Transverse spacing between parallel simultaneous platforms */
export const PARALLEL_PLATFORM_SPACING = 2.15;

/**
 * Builds chronological 3D platform steps across one or more selected MIDI channels.
 * - Position, height, and inter-platform distance are directly calculated from MIDI timing and pitch.
 * - Platforms naturally cascade top-to-bottom and horizontally across the 3D scene.
 * - Simultaneous notes (within 32ms) generate cleanly spaced parallel platforms.
 */
export function buildMusicalPathSteps(
  tracks: MidiTrackData[],
  selectedTrackIds: TrackSelection,
  transpose: number
): MusicalPathStep[] {
  const targetTracks = resolveSelectedTracks(tracks, selectedTrackIds);
  if (targetTracks.length === 0) return [];

  interface RawNoteEntry {
    uid: string;
    midi: number;
    time: number;
    duration: number;
    velocity: number;
    trackColor: string;
  }

  const allEntries: RawNoteEntry[] = [];
  for (const track of targetTracks) {
    for (const n of track.notes) {
      allEntries.push({
        uid: `${track.id}:${n.id}`,
        midi: transposeMidiNote(n.midi, transpose, track.isPercussion),
        time: n.time,
        duration: Math.max(0.08, n.duration),
        velocity: n.velocity,
        trackColor: track.color,
      });
    }
  }

  if (allEntries.length === 0) return [];

  allEntries.sort((a, b) => a.time - b.time || a.midi - b.midi);

  // Compute median transposed pitch so the path stays centered vertically in the viewport
  const sortedMidis = allEntries.map((e) => e.midi).sort((a, b) => a - b);
  const medianMidi = sortedMidis[Math.floor(sortedMidis.length / 2)] ?? 60;
  const useTrackColors = targetTracks.length > 1;

  // Group simultaneous notes into chord steps
  const groups: RawNoteEntry[][] = [];
  for (let i = 0; i < allEntries.length; i++) {
    const entry = allEntries[i];
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && Math.abs(entry.time - lastGroup[0].time) <= CHORD_WINDOW_SECONDS) {
      // Deduplicate identical simultaneous pitch in the same group
      if (!lastGroup.some((item) => item.midi === entry.midi)) {
        lastGroup.push(entry);
      }
    } else {
      groups.push([entry]);
    }
  }

  const steps: MusicalPathStep[] = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx];
    // Sort simultaneous notes low-to-high so parallel platforms fan cleanly from back to front
    group.sort((a, b) => a.midi - b.midi);

    const stepTime = group[0].time;
    const parallelCount = group.length;
    const baseWorldX = stepTime * PATH_TIME_SPEED;
    // Descending staircase baseline: earlier notes start higher, later notes flow gently downward
    const descentBaseY = -stepTime * PATH_DESCENT_SLOPE;

    const platforms: PathPlatform[] = group.map((entry, pIdx) => {
      const laneIdx = getLaneIndexForMidi(entry.midi) % HIGHWAY_NOTE_LANES.length;
      const color = useTrackColors
        ? entry.trackColor
        : HIGHWAY_NOTE_LANES[laneIdx]?.color ?? entry.trackColor;
      const pitchOffsetY = Math.max(
        -3.6,
        Math.min(3.6, (entry.midi - medianMidi) * PATH_PITCH_ELEVATION)
      );
      // Center parallel platforms symmetrically around Z = 0
      const centeredSlot = pIdx - (parallelCount - 1) / 2;
      const worldZ = centeredSlot * PARALLEL_PLATFORM_SPACING;
      const width = Math.max(1.25, Math.min(3.1, 1.05 + entry.duration * 1.15));

      return {
        uid: entry.uid,
        midi: entry.midi,
        noteName: midiToNoteName(entry.midi),
        color,
        velocity: entry.velocity,
        startTime: entry.time,
        duration: entry.duration,
        worldX: baseWorldX,
        worldY: descentBaseY + pitchOffsetY,
        worldZ,
        width,
        depth: parallelCount > 1 ? 1.48 : 1.72,
        parallelIndex: pIdx,
        parallelCount,
      };
    });

    // Anchor the primary bouncing ball on the highest (melody) note of a chord
    const primary = platforms[platforms.length - 1];
    const maxVelocity = platforms.reduce((acc, p) => Math.max(acc, p.velocity), 0.5);

    steps.push({
      stepIndex: gIdx,
      time: stepTime,
      anchorX: primary.worldX,
      anchorY: primary.worldY,
      anchorZ: primary.worldZ,
      color: primary.color,
      noteLabel:
        platforms.length > 1
          ? `${primary.noteName} +${platforms.length - 1}`
          : primary.noteName,
      velocity: maxVelocity,
      platforms,
    });
  }

  return steps;
}

/**
 * Evaluates the automatic bouncing orb's smooth 3D parabolic trajectory at `songTimeSeconds`.
 */
export function evaluateBallTrajectory(
  steps: MusicalPathStep[],
  songTimeSeconds: number
): BallTrajectoryState {
  if (steps.length === 0) {
    return {
      worldX: 0,
      worldY: 0,
      worldZ: 0,
      bouncePhase: 0,
      stretchY: 1,
      stretchX: 1,
      activeStepIndex: -1,
      isImpacting: false,
      color: '#F59E0B',
      noteLabel: '',
      parallelTargets: [],
    };
  }

  const first = steps[0];

  // Approach arc before the very first note
  if (songTimeSeconds < first.time) {
    const leadWindow = Math.max(0.45, Math.min(1.4, first.time || 0.7));
    const u = Math.max(0, Math.min(1, 1 - (first.time - songTimeSeconds) / leadWindow));
    const startX = first.anchorX - leadWindow * PATH_TIME_SPEED;
    const startY = first.anchorY + 2.8;
    const arcHeight = 2.0 * Math.sin(Math.PI * u);

    return {
      worldX: startX + (first.anchorX - startX) * u,
      worldY: startY + (first.anchorY - startY) * u + arcHeight,
      worldZ: first.anchorZ * u,
      bouncePhase: u,
      stretchY: 1 + Math.sin(Math.PI * u) * 0.12,
      stretchX: 1 - Math.sin(Math.PI * u) * 0.08,
      activeStepIndex: -1,
      isImpacting: false,
      color: first.color,
      noteLabel: first.noteLabel,
      parallelTargets: [],
    };
  }

  // Binary search for the latest step with step.time <= songTimeSeconds
  let lo = 0;
  let hi = steps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (steps[mid].time <= songTimeSeconds) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const current = steps[lo];
  const next = steps[lo + 1] ?? null;

  // After the final note, perform a gentle decaying settle hop on the final platform
  if (!next) {
    const elapsed = Math.max(0, songTimeSeconds - current.time);
    const settleArc = elapsed < 0.55 ? Math.sin((elapsed / 0.55) * Math.PI) * 1.15 : 0;
    const isImpacting = elapsed < 0.09;
    return {
      worldX: current.anchorX,
      worldY: current.anchorY + settleArc,
      worldZ: current.anchorZ,
      bouncePhase: Math.min(1, elapsed / 0.55),
      stretchY: isImpacting ? 0.78 : 1,
      stretchX: isImpacting ? 1.24 : 1,
      activeStepIndex: current.stepIndex,
      isImpacting,
      color: current.color,
      noteLabel: current.noteLabel,
      parallelTargets: current.platforms.slice(0, -1).map((p) => ({
        worldX: p.worldX,
        worldY: p.worldY + settleArc * 0.85,
        worldZ: p.worldZ,
        color: p.color,
        uid: p.uid,
        noteName: p.noteName,
      })),
    };
  }

  const span = Math.max(0.04, next.time - current.time);
  const phase = Math.max(0, Math.min(1, (songTimeSeconds - current.time) / span));

  // Parabolic arc height scales organically with gap duration & pitch jump
  const pitchJump = Math.abs(next.anchorY - current.anchorY);
  const apexHeight = Math.max(0.85, Math.min(3.5, 0.9 + span * 1.65 + pitchJump * 0.35));
  const arcY = 4 * phase * (1 - phase) * apexHeight;

  const worldX = current.anchorX + (next.anchorX - current.anchorX) * phase;
  const worldY = current.anchorY + (next.anchorY - current.anchorY) * phase + arcY;
  const worldZ = current.anchorZ + (next.anchorZ - current.anchorZ) * phase;

  // Squash right at impact (phase near 0), stretch at launch/descent
  const sinceImpact = songTimeSeconds - current.time;
  const isImpacting = sinceImpact >= 0 && sinceImpact <= 0.085;
  let stretchY = 1;
  let stretchX = 1;
  if (phase < 0.14) {
    const impactFactor = 1 - phase / 0.14;
    stretchY = 1 - impactFactor * 0.28;
    stretchX = 1 + impactFactor * 0.28;
  } else {
    // Peak stretch shortly after liftoff and right before landing
    const airSpeed = Math.abs(1 - 2 * phase);
    stretchY = 1 + airSpeed * 0.18;
    stretchX = 1 - airSpeed * 0.12;
  }

  // Parallel echo orbs fade out gracefully after a simultaneous chord strike
  const parallelTargets =
    current.platforms.length > 1 && phase < 0.72
      ? current.platforms.slice(0, -1).map((p) => ({
          worldX: p.worldX + (next.anchorX - p.worldX) * phase * 0.55,
          worldY: p.worldY + arcY * 0.78,
          worldZ: p.worldZ + (next.anchorZ - p.worldZ) * phase * 0.45,
          color: p.color,
          uid: p.uid,
          noteName: p.noteName,
        }))
      : [];

  return {
    worldX,
    worldY,
    worldZ,
    bouncePhase: phase,
    stretchY,
    stretchX,
    activeStepIndex: current.stepIndex,
    isImpacting,
    color: phase > 0.85 ? next.color : current.color,
    noteLabel: current.noteLabel,
    parallelTargets,
  };
}

/**
 * Projects a 3D world point (wx, wy, wz) into screen space using an angled 3D perspective camera.
 * Camera orientation:
 * - Upcoming notes (+dx) appear higher up AND further right/deeper, cascading top-to-bottom
 *   and horizontally toward the active bouncing orb anchored near the lower-center-left!
 * - Higher MIDI notes (+dy) rise vertically in 3D space.
 * - Parallel chord notes (dz) fan clearly across the 3D transverse plane.
 */
export function projectPathWorldPoint(
  wx: number,
  wy: number,
  wz: number,
  camX: number,
  camY: number,
  camZ: number,
  width: number,
  height: number
): Projected3DPoint {
  const dx = wx - camX;
  const dy = wy - camY;
  const dz = wz - camZ;

  // Isometric-perspective camera rotation: yaw ~32 deg, pitch ~22 deg
  // Future notes (+dx) sit deeper (+camDepth) and higher, then descend top-to-bottom & horizontally!
  const camRight = dx * 0.84 + dz * 0.54;
  const camDepth = 14.5 + dx * 0.52 - dz * 0.82;
  const safeDepth = Math.max(2.2, camDepth);

  // Subtle upward camera tilt so upcoming (+dx) platforms appear elevated and flow top-to-bottom
  const camUp = dy * 0.92 + dx * 0.44 - dz * 0.12;

  const focal = Math.min(width, height) * 1.08;
  const scale = focal / safeDepth;

  // Center active orb smoothly at 36% horizontally and 50% vertically for balanced framing
  const originX = width * 0.36;
  const originY = height * 0.50;

  const x = originX + camRight * scale;
  const y = originY - camUp * scale;

  return { x, y, scale, depth: safeDepth };
}
