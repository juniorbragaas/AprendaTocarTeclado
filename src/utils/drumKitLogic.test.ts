import assert from 'node:assert/strict';
import test from 'node:test';
import type { MidiTrackData } from '../types/midi';
import {
  DRUM_KIT_PIECES,
  DRUM_PIECE_MAP,
  buildDrumHitEvents,
  evaluateDrummerRig,
  getDefaultDrumKitTrackId,
  mapNoteToDrumPieceId,
  solveTwoBoneIK,
} from './drumKitLogic';

function makeTrack(
  id: string,
  channel: number,
  family: MidiTrackData['family'],
  isPercussion: boolean,
  notes: Array<{ id: string; midi: number; time: number }>
): MidiTrackData {
  return {
    id,
    trackIndex: channel,
    channel,
    instrumentName: isPercussion ? 'Standard Drum Kit' : family === 'bass' ? 'Electric Bass' : 'Piano',
    customName: id,
    programNumber: isPercussion ? 0 : family === 'bass' ? 33 : 0,
    originalProgramNumber: isPercussion ? 0 : family === 'bass' ? 33 : 0,
    family,
    isPercussion,
    originalIsPercussion: isPercussion,
    color: '#F59E0B',
    noteCount: notes.length,
    notes: notes.map((n) => ({
      ...n,
      duration: 0.25,
      velocity: 0.85,
      name: 'C4',
    })),
  };
}

test('getDefaultDrumKitTrackId prefers percussion first, then bass, then fallback track', () => {
  const piano = makeTrack('piano', 0, 'piano', false, [{ id: '1', midi: 60, time: 0 }]);
  const bass = makeTrack('bass', 2, 'bass', false, [{ id: '2', midi: 40, time: 0 }]);
  const drums = makeTrack('drums', 9, 'percussion', true, [{ id: '3', midi: 36, time: 0 }]);

  assert.equal(getDefaultDrumKitTrackId([piano, bass, drums]), 'drums');
  assert.equal(getDefaultDrumKitTrackId([piano, bass]), 'bass');
  assert.equal(getDefaultDrumKitTrackId([piano]), 'piano');
  assert.equal(getDefaultDrumKitTrackId([]), null);
});

test('Melodic pitch mapping assigns deeper/lower notes to larger drums and higher notes to smaller instruments', () => {
  const lowestPiece = DRUM_PIECE_MAP[mapNoteToDrumPieceId(36, false, 36, 84)];
  const lowMidPiece = DRUM_PIECE_MAP[mapNoteToDrumPieceId(45, false, 36, 84)];
  const midPiece = DRUM_PIECE_MAP[mapNoteToDrumPieceId(60, false, 36, 84)];
  const highestPiece = DRUM_PIECE_MAP[mapNoteToDrumPieceId(84, false, 36, 84)];

  assert.equal(lowestPiece.id, 'kick', 'Deepest bass note must map to the largest instrument (Bumbo)');
  assert.equal(highestPiece.id, 'hihat', 'Highest treble note must map to the smallest instrument (Chimbal)');
  assert.ok(
    lowestPiece.sizeRank > lowMidPiece.sizeRank &&
      lowMidPiece.sizeRank > midPiece.sizeRank &&
      midPiece.sizeRank > highestPiece.sizeRank,
    'Larger drum sizeRank must correspond strictly to deeper/lower notes'
  );
  assert.equal(DRUM_KIT_PIECES.length, 8);
});

test('Standard GM percussion notes map accurately to physical drum kit pieces', () => {
  assert.equal(mapNoteToDrumPieceId(36, true, 36, 60), 'kick');
  assert.equal(mapNoteToDrumPieceId(38, true, 36, 60), 'snare');
  assert.equal(mapNoteToDrumPieceId(41, true, 36, 60), 'floorTom');
  assert.equal(mapNoteToDrumPieceId(48, true, 36, 60), 'midTom');
  assert.equal(mapNoteToDrumPieceId(50, true, 36, 60), 'highTom');
  assert.equal(mapNoteToDrumPieceId(42, true, 36, 60), 'hihat');
  assert.equal(mapNoteToDrumPieceId(49, true, 36, 60), 'crash');
  assert.equal(mapNoteToDrumPieceId(51, true, 36, 60), 'ride');
});

test('Drummer IK and stick kinematics move drumstick directly onto struck piece and press kick pedal', () => {
  const drums = makeTrack('drums', 9, 'percussion', true, [
    { id: 'k1', midi: 36, time: 1.0 },
    { id: 's1', midi: 38, time: 1.0 },
    { id: 'r1', midi: 51, time: 1.5 },
  ]);

  const events = buildDrumHitEvents([drums], 'drums', 0);
  const leftEvents = events.filter((e) => e.limb === 'left');
  const rightEvents = events.filter((e) => e.limb === 'right');
  const kickEvents = events.filter((e) => e.pieceId === 'kick');
  const hihatEvents = events.filter((e) => e.pieceId === 'hihat');

  const atHit = evaluateDrummerRig(leftEvents, rightEvents, kickEvents, hihatEvents, 1.0);
  assert.ok(Math.abs(atHit.leftStick.tipX - DRUM_PIECE_MAP.snare.x) < 1e-6);
  assert.ok(Math.abs(atHit.leftStick.tipY - DRUM_PIECE_MAP.snare.y) < 1e-6);
  assert.ok(atHit.leftStick.strikeFlash > 0.9, 'Left stick flashes on snare strike');
  assert.ok(atHit.kickPedalPress > 0.9, 'Kick pedal presses on bass drum hit');

  // Verify 2-bone IK bone lengths
  const ik = solveTwoBoneIK(0.4, 0.78, 0.405, 0.555, 0.16, 0.15, -1);
  const upperDist = Math.hypot(ik.elbow.x - 0.4, ik.elbow.y - 0.78);
  const lowerDist = Math.hypot(ik.hand.x - ik.elbow.x, ik.hand.y - ik.elbow.y);
  assert.ok(Math.abs(upperDist - 0.16) < 1e-4, 'Upper arm preserves exact bone length');
  assert.ok(Math.abs(lowerDist - 0.15) < 1e-4, 'Forearm preserves exact bone length');
});
