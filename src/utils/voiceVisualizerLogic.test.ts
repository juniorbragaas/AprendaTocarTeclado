import assert from 'node:assert/strict';
import test from 'node:test';
import type { MidiTrackData } from '../types/midi';
import {
  buildVoiceNoteEvents,
  computeMouthOpenness,
  evaluateVoiceAtTime,
  getDefaultVoiceTrackId,
} from './voiceVisualizerLogic';

function makeTrack(
  id: string,
  channel: number,
  programNumber: number,
  family: MidiTrackData['family'],
  isPercussion: boolean,
  notes: Array<{ id: string; midi: number; time: number; duration: number }>
): MidiTrackData {
  return {
    id,
    trackIndex: channel,
    channel,
    instrumentName: id,
    customName: id,
    programNumber,
    originalProgramNumber: programNumber,
    family,
    isPercussion,
    originalIsPercussion: isPercussion,
    color: '#38BDF8',
    noteCount: notes.length,
    notes: notes.map((n) => ({
      ...n,
      velocity: 0.85,
      name: 'C4',
    })),
  };
}

test('getDefaultVoiceTrackId prefers wind instruments (pipe, reed, brass) over piano, bass, and drums', () => {
  const piano = makeTrack('piano', 0, 0, 'piano', false, [{ id: '1', midi: 60, time: 0, duration: 0.5 }]);
  const bass = makeTrack('bass', 2, 33, 'bass', false, [{ id: '2', midi: 40, time: 0, duration: 0.5 }]);
  const drums = makeTrack('drums', 9, 0, 'percussion', true, [{ id: '3', midi: 36, time: 0, duration: 0.3 }]);
  const sax = makeTrack('sax', 5, 65, 'reed', false, [{ id: '4', midi: 64, time: 0, duration: 0.5 }]);
  const trumpet = makeTrack('trumpet', 6, 56, 'brass', false, [{ id: '5', midi: 67, time: 0, duration: 0.5 }]);
  const choir = makeTrack('choir', 7, 52, 'ensemble', false, [{ id: '6', midi: 62, time: 0, duration: 0.5 }]);

  assert.equal(getDefaultVoiceTrackId([piano, bass, drums, sax]), 'sax', 'Should prefer reed wind instrument');
  assert.equal(getDefaultVoiceTrackId([piano, bass, trumpet]), 'trumpet', 'Should prefer brass wind instrument');
  assert.equal(getDefaultVoiceTrackId([piano, bass, choir]), 'choir', 'Should fall back to choir/voice when no wind exists');
  assert.equal(getDefaultVoiceTrackId([drums, piano]), 'piano', 'Should fall back to melodic track over percussion');
  assert.equal(getDefaultVoiceTrackId([]), null);
});

test('computeMouthOpenness closes mouth on silence and keeps mouth progressively more closed for deeper/lower notes', () => {
  assert.equal(computeMouthOpenness([], 45, 76), 0, 'Silence must close the mouth completely');

  const veryLow = computeMouthOpenness([45], 45, 76); // A2 (deepest)
  const mid = computeMouthOpenness([60], 45, 76); // C4 (mid)
  const veryHigh = computeMouthOpenness([76], 45, 76); // E5 (highest)

  assert.ok(veryLow > 0.08 && veryLow < 0.22, 'Deepest note should have a tight, nearly closed mouth');
  assert.ok(veryLow < mid && mid < veryHigh, 'Higher notes must open the mouth wider than deeper notes');
  assert.ok(veryHigh > 0.92, 'Highest note should open the mouth wide');
});

test('evaluateVoiceAtTime isolates one selected channel and adapts mouth openness to live notes & transposition', () => {
  const sax = makeTrack('sax', 5, 65, 'reed', false, [
    { id: 'n1', midi: 48, time: 0.5, duration: 0.6 }, // deep note
    { id: 'n2', midi: 74, time: 2.0, duration: 0.6 }, // high note
  ]);

  const { events, minMidi, maxMidi } = buildVoiceNoteEvents([sax], 'sax', 0);

  const silent = evaluateVoiceAtTime(events, minMidi, maxMidi, 0.1);
  assert.equal(silent.targetMouthOpen, 0);
  assert.equal(silent.activeNotes.length, 0);

  const lowSnap = evaluateVoiceAtTime(events, minMidi, maxMidi, 0.7);
  assert.equal(lowSnap.activeNotes.length, 1);
  assert.equal(lowSnap.activeLabel, 'C3');

  const highSnap = evaluateVoiceAtTime(events, minMidi, maxMidi, 2.2);
  assert.equal(highSnap.activeNotes.length, 1);
  assert.equal(highSnap.activeLabel, 'D5');
  assert.ok(
    highSnap.targetMouthOpen > lowSnap.targetMouthOpen + 0.6,
    'High note at t=2.2s must open mouth much wider than low note at t=0.7s'
  );
});
