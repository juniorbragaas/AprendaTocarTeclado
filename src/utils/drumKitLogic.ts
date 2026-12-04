import type { MidiTrackData } from '../types/midi';
import {
  resolveSelectedTracks,
  type TrackSelection,
} from './channelSelectionLogic';
import { midiToNoteName, transposeMidiNote } from './midiLogic';

export type DrumPieceId =
  | 'kick'
  | 'floorTom'
  | 'snare'
  | 'midTom'
  | 'highTom'
  | 'ride'
  | 'crash'
  | 'hihat';

export type DrumLimb = 'left' | 'right' | 'foot-right' | 'foot-left';

export interface DrumPieceSpec {
  id: DrumPieceId;
  name: string;
  shortLabel: string;
  /** Kind determines top-down visual rendering (barrel kick, drum pad, metallic cymbal) */
  kind: 'kick' | 'drum' | 'cymbal';
  /** Relative acoustic size rank (larger = deeper/lower bass notes) */
  sizeRank: number;
  /** Normalized overhead stage X coordinate (0..1) matching the top-down kit reference */
  x: number;
  /** Normalized overhead stage Y coordinate (0..1) */
  y: number;
  /** Visual radius relative to stage scale */
  radius: number;
  /** Vibrant neon outline & hit illumination color */
  color: string;
  /** Default hand/foot used to strike this piece */
  defaultLimb: DrumLimb;
}

/**
 * 8-piece top-down drum kit ordered strictly from LARGEST (deepest bass notes)
 * to SMALLEST (highest treble notes), matching the overhead reference layout.
 */
export const DRUM_KIT_PIECES: readonly DrumPieceSpec[] = [
  {
    id: 'kick',
    name: 'Bumbo',
    shortLabel: 'BUMBO',
    kind: 'kick',
    sizeRank: 8,
    x: 0.525,
    y: 0.375,
    radius: 0.118,
    color: '#EC4899', // Vibrant Magenta (largest, deepest bass)
    defaultLimb: 'foot-right',
  },
  {
    id: 'floorTom',
    name: 'Surdo',
    shortLabel: 'SURDO',
    kind: 'drum',
    sizeRank: 7,
    x: 0.655,
    y: 0.575,
    radius: 0.088,
    color: '#84CC16', // Neon Lime Green (large floor tom, bottom-right)
    defaultLimb: 'right',
  },
  {
    id: 'snare',
    name: 'Caixa',
    shortLabel: 'CAIXA',
    kind: 'drum',
    sizeRank: 6,
    x: 0.405,
    y: 0.555,
    radius: 0.082,
    color: '#F43F5E', // Neon Coral/Pink (snare, bottom-left)
    defaultLimb: 'left',
  },
  {
    id: 'midTom',
    name: 'Tom 2',
    shortLabel: 'TOM 2',
    kind: 'drum',
    sizeRank: 5,
    x: 0.648,
    y: 0.315,
    radius: 0.072,
    color: '#38BDF8', // Electric Sky Blue (upper-right tom)
    defaultLimb: 'right',
  },
  {
    id: 'highTom',
    name: 'Tom 1',
    shortLabel: 'TOM 1',
    kind: 'drum',
    sizeRank: 4,
    x: 0.468,
    y: 0.285,
    radius: 0.064,
    color: '#A855F7', // Neon Violet (upper-center-left tom)
    defaultLimb: 'left',
  },
  {
    id: 'ride',
    name: 'Ride',
    shortLabel: 'RIDE',
    kind: 'cymbal',
    sizeRank: 3,
    x: 0.775,
    y: 0.295,
    radius: 0.104,
    color: '#F59E0B', // Neon Amber/Gold (upper-right ride cymbal)
    defaultLimb: 'right',
  },
  {
    id: 'crash',
    name: 'Crash',
    shortLabel: 'CRASH',
    kind: 'cymbal',
    sizeRank: 2,
    x: 0.295,
    y: 0.215,
    radius: 0.084,
    color: '#22D3EE', // Electric Cyan (upper-left crash cymbal)
    defaultLimb: 'left',
  },
  {
    id: 'hihat',
    name: 'Chimbal',
    shortLabel: 'CHIMBAL',
    kind: 'cymbal',
    sizeRank: 1,
    x: 0.255,
    y: 0.505,
    radius: 0.076,
    color: '#2DD4BF', // Electric Turquoise (mid-left hi-hat + pedal)
    defaultLimb: 'left',
  },
];

export const DRUM_PIECE_MAP: Record<DrumPieceId, DrumPieceSpec> = DRUM_KIT_PIECES.reduce(
  (acc, piece) => {
    acc[piece.id] = piece;
    return acc;
  },
  {} as Record<DrumPieceId, DrumPieceSpec>
);

// Ordered from largest/deepest (index 0) to smallest/highest (index 7)
const PITCH_ORDERED_PIECE_IDS: readonly DrumPieceId[] = [
  'kick',
  'floorTom',
  'snare',
  'midTom',
  'highTom',
  'ride',
  'crash',
  'hihat',
];

/**
 * Chooses the ideal default single channel for Toque de Bateria:
 * 1. Percussion / Drum channel (preferred)
 * 2. Bass instrument channel (second preference)
 * 3. First available channel
 */
export function getDefaultDrumKitTrackId(tracks: MidiTrackData[]): string | null {
  if (tracks.length === 0) return null;
  const drumTrack = tracks.find((t) => t.isPercussion || t.channel === 9);
  if (drumTrack) return drumTrack.id;
  const bassTrack = tracks.find((t) => t.family === 'bass');
  if (bassTrack) return bassTrack.id;
  return tracks[0].id;
}

/**
 * Maps a MIDI note number to one of the 8 drum kit pieces.
 * - For GM percussion tracks: maps canonical GM drum numbers accurately to each piece.
 * - For bass / melodic tracks: maps strictly by pitch so deeper/lower notes hit larger
 *   drums (Bumbo, Surdo, Caixa) and higher notes hit smaller drums/cymbals (Tom 1, Crash, Chimbal).
 */
export function mapNoteToDrumPieceId(
  midi: number,
  isPercussion: boolean,
  minMidi: number,
  maxMidi: number
): DrumPieceId {
  const note = Math.round(midi);

  if (isPercussion) {
    // Standard General MIDI Drum Map (Channel 10)
    if (note === 35 || note === 36) return 'kick';
    if (note === 37 || note === 38 || note === 39 || note === 40) return 'snare';
    if (note === 41 || note === 43 || note === 45) return 'floorTom';
    if (note === 47 || note === 48) return 'midTom';
    if (note === 50 || note === 54 || note === 56 || note === 60 || note === 62) return 'highTom';
    if (note === 42 || note === 44 || note === 46) return 'hihat';
    if (note === 49 || note === 52 || note === 55 || note === 57) return 'crash';
    if (note === 51 || note === 53 || note === 59) return 'ride';
  }

  // Size-proportional pitch mapping: lowest pitch -> index 0 (largest: Bumbo), highest -> index 7 (smallest: Chimbal)
  const span = Math.max(1, maxMidi - minMidi);
  const norm = Math.max(0, Math.min(1, (note - minMidi) / span));
  const idx = Math.min(
    PITCH_ORDERED_PIECE_IDS.length - 1,
    Math.floor(norm * PITCH_ORDERED_PIECE_IDS.length)
  );
  return PITCH_ORDERED_PIECE_IDS[idx];
}

export interface DrumHitEvent {
  uid: string;
  pieceId: DrumPieceId;
  time: number;
  velocity: number;
  midi: number;
  noteName: string;
  color: string;
  limb: DrumLimb;
}

/**
 * Builds chronological drum hit events across one or more selected channels, assigning natural
 * left/right drumstick alternation on rapid consecutive rolls while keeping kick/hi-hat
 * pedals active.
 */
export function buildDrumHitEvents(
  tracks: MidiTrackData[],
  selectedTrackIds: TrackSelection,
  transpose: number
): DrumHitEvent[] {
  const targetTracks = resolveSelectedTracks(tracks, selectedTrackIds);
  if (targetTracks.length === 0) return [];

  const mergedNotes: Array<{
    uid: string;
    time: number;
    velocity: number;
    transposedMidi: number;
    isPercussion: boolean;
  }> = [];

  let minMidi = 127;
  let maxMidi = 0;

  for (const track of targetTracks) {
    for (const n of track.notes) {
      const transposedMidi = transposeMidiNote(n.midi, transpose, track.isPercussion);
      if (transposedMidi < minMidi) minMidi = transposedMidi;
      if (transposedMidi > maxMidi) maxMidi = transposedMidi;
      mergedNotes.push({
        uid: `${track.id}:${n.id}`,
        time: n.time,
        velocity: n.velocity,
        transposedMidi,
        isPercussion: track.isPercussion,
      });
    }
  }

  if (mergedNotes.length === 0) return [];

  mergedNotes.sort((a, b) => a.time - b.time || a.transposedMidi - b.transposedMidi);

  let lastStickHand: 'left' | 'right' = 'right';
  let lastStickTime = -10;
  let lastStickPiece: DrumPieceId | null = null;

  const events: DrumHitEvent[] = [];

  for (let i = 0; i < mergedNotes.length; i++) {
    const n = mergedNotes[i];
    const pieceId = mapNoteToDrumPieceId(n.transposedMidi, n.isPercussion, minMidi, maxMidi);
    const piece = DRUM_PIECE_MAP[pieceId];

    let limb: DrumLimb = piece.defaultLimb;
    if (limb === 'left' || limb === 'right') {
      const dt = n.time - lastStickTime;
      // Alternate hands naturally on fast consecutive hits on the same snare/tom
      if (
        dt > 0.02 &&
        dt < 0.24 &&
        pieceId === lastStickPiece &&
        (pieceId === 'snare' || pieceId === 'highTom' || pieceId === 'midTom' || pieceId === 'floorTom')
      ) {
        limb = lastStickHand === 'left' ? 'right' : 'left';
      } else if (dt <= 0.025 && limb === lastStickHand) {
        // Simultaneous two-instrument hit -> assign the free hand
        limb = lastStickHand === 'left' ? 'right' : 'left';
      }
      lastStickHand = limb;
      lastStickTime = n.time;
      lastStickPiece = pieceId;
    }

    events.push({
      uid: n.uid,
      pieceId,
      time: n.time,
      velocity: n.velocity,
      midi: n.transposedMidi,
      noteName: midiToNoteName(n.transposedMidi),
      color: piece.color,
      limb,
    });
  }

  return events;
}

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Analytical 2-bone Inverse Kinematics solver for natural overhead drummer arms
 * (shoulder -> elbow -> wrist).
 */
export function solveTwoBoneIK(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  upperLen: number,
  lowerLen: number,
  bendSign: 1 | -1
): { elbow: Point2D; hand: Point2D } {
  const dx = tx - sx;
  const dy = ty - sy;
  const rawDist = Math.hypot(dx, dy);
  const maxReach = (upperLen + lowerLen) * 0.985;
  const minReach = Math.max(0.001, Math.abs(upperLen - lowerLen) + 0.002);
  const dist = Math.max(minReach, Math.min(maxReach, rawDist || 0.001));

  const dirX = rawDist > 1e-6 ? dx / rawDist : 0;
  const dirY = rawDist > 1e-6 ? dy / rawDist : -1;

  const handX = sx + dirX * dist;
  const handY = sy + dirY * dist;

  const cosAngle =
    (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist);
  const clampedCos = Math.max(-1, Math.min(1, cosAngle));
  const angle = Math.acos(clampedCos);

  const baseAngle = Math.atan2(dirY, dirX);
  const elbowAngle = baseAngle + bendSign * angle;

  return {
    elbow: {
      x: sx + Math.cos(elbowAngle) * upperLen,
      y: sy + Math.sin(elbowAngle) * upperLen,
    },
    hand: { x: handX, y: handY },
  };
}

export interface StickPose {
  /** Normalized strike tip X/Y in stage space */
  tipX: number;
  tipY: number;
  /** Vertical lift (0 = touching drum head, 1 = raised back preparing strike) */
  lift: number;
  /** Impact energy flash (0..1) right at drum contact */
  strikeFlash: number;
  /** Active color glow on stick tip */
  glowColor: string;
}

export interface DrummerRigState {
  leftStick: StickPose;
  rightStick: StickPose;
  /** 0..1 compression of center bass drum kick pedal */
  kickPedalPress: number;
  /** 0..1 compression of left hi-hat pedal */
  hihatPedalPress: number;
  /** Subtle head bob & torso lean driven by musical hits */
  headBob: number;
  torsoTwist: number;
}

const LEFT_REST: Point2D = { x: 0.425, y: 0.56 };
const RIGHT_REST: Point2D = { x: 0.615, y: 0.56 };

function evaluateSingleStick(
  handEvents: DrumHitEvent[],
  songTimeSeconds: number,
  rest: Point2D
): StickPose {
  if (handEvents.length === 0) {
    return {
      tipX: rest.x,
      tipY: rest.y,
      lift: 0.22,
      strikeFlash: 0,
      glowColor: '#38BDF8',
    };
  }

  // Binary search for latest event <= songTimeSeconds
  let lo = 0;
  let hi = handEvents.length - 1;
  let prevIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (handEvents[mid].time <= songTimeSeconds) {
      prevIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const prev = prevIdx >= 0 ? handEvents[prevIdx] : null;
  const next = prevIdx + 1 < handEvents.length ? handEvents[prevIdx + 1] : null;

  const prevSpec = prev ? DRUM_PIECE_MAP[prev.pieceId] : null;
  const nextSpec = next ? DRUM_PIECE_MAP[next.pieceId] : null;

  const sincePrev = prev ? songTimeSeconds - prev.time : 99;
  const untilNext = next ? next.time - songTimeSeconds : 99;

  // Determine target X/Y smoothly interpolating from previous hit toward next hit
  let tipX = rest.x;
  let tipY = rest.y;
  let lift = 0.22;
  let strikeFlash = 0;
  let glowColor = prevSpec?.color ?? nextSpec?.color ?? '#38BDF8';

  const ANTICIPATION_WINDOW = 0.22;
  const RECOIL_WINDOW = 0.2;

  if (prev && prevSpec && sincePrev <= 0.085) {
    // Active impact contact on drum head!
    const p = sincePrev / 0.085;
    tipX = prevSpec.x;
    tipY = prevSpec.y;
    lift = Math.sin(p * Math.PI * 0.5) * 0.25;
    strikeFlash = 1 - p;
    glowColor = prevSpec.color;
  } else if (next && nextSpec && untilNext <= ANTICIPATION_WINDOW) {
    // Sweeping toward upcoming drum with realistic raised-stick anticipation
    const fromX = prevSpec && sincePrev < 1.0 ? prevSpec.x : rest.x;
    const fromY = prevSpec && sincePrev < 1.0 ? prevSpec.y : rest.y;
    const u = 1 - untilNext / ANTICIPATION_WINDOW; // 0 -> 1 as strike approaches
    const smooth = u * u * (3 - 2 * u);
    tipX = fromX + (nextSpec.x - fromX) * smooth;
    tipY = fromY + (nextSpec.y - fromY) * smooth;
    // Raise high around u=0.55 then snap swiftly down to 0 at u=1
    lift = Math.sin(Math.pow(u, 0.72) * Math.PI) * 0.95;
    glowColor = nextSpec.color;
  } else if (prev && prevSpec && sincePrev < 0.75) {
    // Smooth recoil & drift back toward neutral hover
    const u = Math.min(1, (sincePrev - 0.085) / 0.665);
    const ease = 1 - Math.pow(1 - u, 2);
    tipX = prevSpec.x + (rest.x - prevSpec.x) * ease * 0.45;
    tipY = prevSpec.y + (rest.y - prevSpec.y) * ease * 0.45;
    lift =
      sincePrev < RECOIL_WINDOW
        ? 0.25 + ((sincePrev - 0.085) / (RECOIL_WINDOW - 0.085)) * 0.28
        : 0.53 - ease * 0.31;
    glowColor = prevSpec.color;
  }

  return { tipX, tipY, lift, strikeFlash, glowColor };
}

/**
 * Evaluates full overhead drummer kinematics (both drumsticks, kick pedal, hi-hat pedal,
 * and subtle rhythmic torso/head groove) at `songTimeSeconds`.
 */
export function evaluateDrummerRig(
  leftEvents: DrumHitEvent[],
  rightEvents: DrumHitEvent[],
  kickEvents: DrumHitEvent[],
  hihatEvents: DrumHitEvent[],
  songTimeSeconds: number
): DrummerRigState {
  const leftStick = evaluateSingleStick(leftEvents, songTimeSeconds, LEFT_REST);
  const rightStick = evaluateSingleStick(rightEvents, songTimeSeconds, RIGHT_REST);

  const computePedalPulse = (list: DrumHitEvent[]): number => {
    if (list.length === 0) return 0;
    let lo = 0;
    let hi = list.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].time <= songTimeSeconds) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (idx < 0) return 0;
    const dt = songTimeSeconds - list[idx].time;
    if (dt < 0 || dt > 0.16) return 0;
    return Math.pow(1 - dt / 0.16, 1.8);
  };

  const kickPedalPress = computePedalPulse(kickEvents);
  const hihatPedalPress = computePedalPulse(hihatEvents);
  const headBob = Math.min(
    1,
    kickPedalPress * 0.75 + Math.max(leftStick.strikeFlash, rightStick.strikeFlash) * 0.4
  );
  const torsoTwist = (rightStick.tipX - RIGHT_REST.x + (leftStick.tipX - LEFT_REST.x)) * 0.35;

  return {
    leftStick,
    rightStick,
    kickPedalPress,
    hihatPedalPress,
    headBob,
    torsoTwist,
  };
}
