import test from 'node:test';
import assert from 'node:assert/strict';
import type { MidiTrackData } from '../types/midi';
import {
  BASS_SPEC,
  GUITAR_SPEC,
  buildStringNoteEvents,
  evaluateStringInstrumentAtTime,
  fretToNeckPosition,
  getDefaultStringTrackId,
  mapMidiToStringAndFret,
  solveTwoBoneIK,
} from './stringInstrumentLogic';

function makeTrack(overrides: Partial<MidiTrackData>): MidiTrackData {
  return {
    id: 'track-0',
    trackIndex: 0,
    channel: 0,
    programNumber: 0,
    originalProgramNumber: 0,
    instrumentName: 'Acoustic Grand Piano',
    customName: '',
    family: 'piano',
    isPercussion: false,
    originalIsPercussion: false,
    color: '#F59E0B',
    noteCount: 1,
    notes: [{ id: 'n1', midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }],
    ...overrides,
  };
}

test('Guitar has strictly 6 strings and Bass has strictly 4 strings', () => {
  assert.equal(GUITAR_SPEC.stringCount, 6);
  assert.equal(GUITAR_SPEC.openStringMidis.length, 6);
  assert.equal(BASS_SPEC.stringCount, 4);
  assert.equal(BASS_SPEC.openStringMidis.length, 4);
});

test('getDefaultStringTrackId prefers guitar for Guitarra and bass for Baixo', () => {
  const tracks: MidiTrackData[] = [
    makeTrack({ id: 't-piano', family: 'piano', programNumber: 0 }),
    makeTrack({ id: 't-bass', family: 'bass', programNumber: 33, instrumentName: 'Electric Bass (finger)' }),
    makeTrack({ id: 't-guitar', family: 'guitar', programNumber: 29, instrumentName: 'Overdriven Guitar' }),
    makeTrack({ id: 't-drums', family: 'percussion', isPercussion: true }),
  ];

  assert.equal(getDefaultStringTrackId(tracks, 'guitar'), 't-guitar');
  assert.equal(getDefaultStringTrackId(tracks, 'bass'), 't-bass');
});

test('Ergonomic fret mapping places higher notes closer to the instrument body (higher neckPos) for Guitar and Bass', () => {
  // Guitar: low E2 (40) near headstock, mid D4 (62) mid-neck, high G5 (79) close to guitar body!
  const gLow = mapMidiToStringAndFret(40, 'guitar');
  const gMid = mapMidiToStringAndFret(62, 'guitar');
  const gHigh = mapMidiToStringAndFret(79, 'guitar');

  assert.equal(gLow.stringIndex, 0);
  assert.equal(gLow.fret, 0);
  assert.ok(gLow.neckPos < gMid.neckPos, `expected low guitar neckPos ${gLow.neckPos} < mid ${gMid.neckPos}`);
  assert.ok(gMid.neckPos < gHigh.neckPos, `expected mid guitar neckPos ${gMid.neckPos} < high ${gHigh.neckPos}`);
  assert.ok(gHigh.neckPos > 0.72, `expected high guitar note G5 close to body (>0.72), got ${gHigh.neckPos}`);

  // Bass: low E1 (28) near headstock, mid A2 (45) mid-neck, high D4 (62) close to bass body!
  const bLow = mapMidiToStringAndFret(28, 'bass');
  const bMid = mapMidiToStringAndFret(45, 'bass');
  const bHigh = mapMidiToStringAndFret(62, 'bass');

  assert.equal(bLow.stringIndex, 0);
  assert.equal(bLow.fret, 0);
  assert.ok(bLow.neckPos < bMid.neckPos, `expected low bass neckPos ${bLow.neckPos} < mid ${bMid.neckPos}`);
  assert.ok(bMid.neckPos < bHigh.neckPos, `expected mid bass neckPos ${bMid.neckPos} < high ${bHigh.neckPos}`);
  assert.ok(bHigh.neckPos > 0.78, `expected high bass note D4 close to body (>0.78), got ${bHigh.neckPos}`);

  // Logarithmic fret progression is strictly monotonic
  assert.ok(fretToNeckPosition(1) < fretToNeckPosition(7));
  assert.ok(fretToNeckPosition(7) < fretToNeckPosition(15));
  assert.ok(fretToNeckPosition(15) < fretToNeckPosition(22));
});

test('solveTwoBoneIK preserves upper/lower arm bone lengths and reaches target smoothly', () => {
  const shoulder = { x: 100, y: 100 };
  const target = { x: 210, y: 140 };
  const upper = 80;
  const lower = 75;

  const sol = solveTwoBoneIK(shoulder, target, upper, lower, 1);
  const dUpper = Math.hypot(sol.elbow.x - shoulder.x, sol.elbow.y - shoulder.y);
  const dLower = Math.hypot(sol.hand.x - sol.elbow.x, sol.hand.y - sol.elbow.y);

  assert.ok(Math.abs(dUpper - upper) < 0.05, `upper bone length drift: ${dUpper}`);
  assert.ok(Math.abs(dLower - lower) < 0.05, `lower bone length drift: ${dLower}`);
  assert.ok(Math.hypot(sol.hand.x - target.x, sol.hand.y - target.y) < 0.5);

  // Left picking arm (shoulder above-left of guitar pickups): bendSign=+1 bends elbow outward to the left
  const leftShoulder = { x: 200, y: 120 };
  const pickTarget = { x: 225, y: 215 };
  const pickSol = solveTwoBoneIK(leftShoulder, pickTarget, 70, 72, 1);
  assert.ok(
    pickSol.elbow.x < leftShoulder.x,
    `expected left picking elbow (${pickSol.elbow.x}) to bend outward-left of shoulder (${leftShoulder.x})`
  );
  assert.ok(Math.abs(Math.hypot(pickSol.elbow.x - leftShoulder.x, pickSol.elbow.y - leftShoulder.y) - 70) < 0.05);
  assert.ok(Math.abs(Math.hypot(pickSol.hand.x - pickSol.elbow.x, pickSol.hand.y - pickSol.elbow.y) - 72) < 0.05);
});

test('evaluateStringInstrumentAtTime isolates one selected channel and moves fretting hand toward body on high notes', () => {
  const tracks: MidiTrackData[] = [
    makeTrack({
      id: 't-guitar',
      family: 'guitar',
      programNumber: 29,
      notes: [
        { id: 'g1', midi: 40, name: 'E2', time: 0.0, duration: 0.5, velocity: 0.85 }, // E2 (low, near headstock)
        { id: 'g2', midi: 81, name: 'A5', time: 1.0, duration: 0.6, velocity: 0.92 }, // A5 (high, close to body)
      ],
    }),
    makeTrack({
      id: 't-other',
      family: 'piano',
      notes: [{ id: 'p1', midi: 72, name: 'C5', time: 0.0, duration: 1.5, velocity: 0.9 }],
    }),
  ];

  const events = buildStringNoteEvents(tracks, 't-guitar', 0, 'guitar');
  assert.equal(events.length, 2);

  const snapLow = evaluateStringInstrumentAtTime(events, 'guitar', 0.1);
  const snapHigh = evaluateStringInstrumentAtTime(events, 'guitar', 1.1);

  assert.equal(snapLow.activeNotes.length, 1);
  assert.equal(snapLow.activeNotes[0].noteName, 'E2');
  assert.equal(snapHigh.activeNotes.length, 1);
  assert.equal(snapHigh.activeNotes[0].noteName, 'A5');

  // Fretting hand moves significantly closer to the instrument body on A5 than on E2!
  assert.ok(
    snapHigh.targetFretNeckPos > snapLow.targetFretNeckPos + 0.6,
    `expected high neckPos (${snapHigh.targetFretNeckPos}) >> low neckPos (${snapLow.targetFretNeckPos})`
  );
  // Crisp pick impulse right after note attack
  assert.ok(snapHigh.pickImpulse > 0.3);
  assert.equal(snapHigh.strings.length, 6);
});
