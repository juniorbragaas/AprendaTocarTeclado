import test from 'node:test';
import assert from 'node:assert/strict';
import type { MidiTrackData } from '../types/midi';
import {
  buildPianistNoteEvents,
  evaluatePianistAtTime,
  getDefaultPianoTrackId,
  midiToKeyboardPos,
} from './pianistLogic';

function makeTrack(overrides: Partial<MidiTrackData>): MidiTrackData {
  return {
    id: 't-0',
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

test('getDefaultPianoTrackId prefers piano over bass, guitar, and percussion', () => {
  const tracks: MidiTrackData[] = [
    makeTrack({ id: 't-drums', family: 'percussion', isPercussion: true, programNumber: 0 }),
    makeTrack({ id: 't-bass', family: 'bass', programNumber: 33 }),
    makeTrack({ id: 't-piano', family: 'piano', programNumber: 0 }),
    makeTrack({ id: 't-guitar', family: 'guitar', programNumber: 29 }),
  ];

  assert.equal(getDefaultPianoTrackId(tracks), 't-piano');
});

test('midiToKeyboardPos maps C2 (36) -> 0, Middle C (60) -> 0.4, C7 (96) -> 1 monotonically', () => {
  assert.equal(midiToKeyboardPos(36), 0);
  assert.equal(midiToKeyboardPos(96), 1);
  assert.ok(Math.abs(midiToKeyboardPos(60) - 0.4) < 0.001);
  assert.ok(midiToKeyboardPos(48) < midiToKeyboardPos(60));
  assert.ok(midiToKeyboardPos(60) < midiToKeyboardPos(84));
});

test('evaluatePianistAtTime assigns bass notes to left hand and treble notes to right hand without crossing', () => {
  const tracks: MidiTrackData[] = [
    makeTrack({
      id: 't-piano',
      notes: [
        { id: 'l1', midi: 45, name: 'A2', time: 0.5, duration: 0.8, velocity: 0.85 },
        { id: 'r1', midi: 76, name: 'E5', time: 0.5, duration: 0.8, velocity: 0.9 },
      ],
    }),
  ];

  const events = buildPianistNoteEvents(tracks, 't-piano', 0);
  assert.equal(events.length, 2);

  const snap = evaluatePianistAtTime(events, 0.55);
  assert.equal(snap.activeKeys.length, 2);
  assert.ok(snap.targetLeftHandPos < 0.25, `expected left hand low (<0.25), got ${snap.targetLeftHandPos}`);
  assert.ok(snap.targetRightHandPos > 0.6, `expected right hand high (>0.6), got ${snap.targetRightHandPos}`);
  assert.ok(snap.leftPressImpulse > 0.3);
  assert.ok(snap.rightPressImpulse > 0.3);
});
