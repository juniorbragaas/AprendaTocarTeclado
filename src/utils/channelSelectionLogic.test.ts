import test from 'node:test';
import assert from 'node:assert/strict';
import type { MidiTrackData } from '../types/midi';
import {
  formatSelectedTracksSummary,
  normalizeTrackSelection,
  resolveSelectedTracks,
  toggleTrackInSelection,
} from './channelSelectionLogic';
import { buildDrumHitEvents } from './drumKitLogic';
import { collectSingleChannelHighwayNotes } from './highwayProjection';
import { buildMusicalPathSteps } from './musicalPathLogic';
import { buildPianistNoteEvents } from './pianistLogic';
import { buildStringNoteEvents } from './stringInstrumentLogic';
import { buildVoiceNoteEvents } from './voiceVisualizerLogic';

function makeTrack(
  id: string,
  channel: number,
  instrumentName: string,
  isPercussion: boolean,
  color: string,
  notes: Array<{ id: string; midi: number; time: number; duration?: number }>
): MidiTrackData {
  return {
    id,
    trackIndex: channel,
    channel,
    programNumber: isPercussion ? 0 : 0,
    isPercussion,
    originalProgramNumber: 0,
    originalIsPercussion: isPercussion,
    instrumentName,
    customName: '',
    family: isPercussion ? 'percussion' : 'piano',
    notes: notes.map((n) => ({
      id: n.id,
      midi: n.midi,
      name: 'C4',
      time: n.time,
      duration: n.duration ?? 0.4,
      velocity: 0.8,
    })),
    noteCount: notes.length,
    color,
  };
}

test('normalizeTrackSelection and toggleTrackInSelection support multi-channel editing cleanly', () => {
  assert.deepEqual(normalizeTrackSelection(null), []);
  assert.deepEqual(normalizeTrackSelection('t1'), ['t1']);
  assert.deepEqual(normalizeTrackSelection(['t1', 't2', 't1']), ['t1', 't2']);

  const added = toggleTrackInSelection(['t1'], 't2');
  assert.deepEqual(added, ['t1', 't2']);
  const addedThird = toggleTrackInSelection(added, 't3');
  assert.deepEqual(addedThird, ['t1', 't2', 't3']);
  const removed = toggleTrackInSelection(addedThird, 't2');
  assert.deepEqual(removed, ['t1', 't3']);
});

test('formatSelectedTracksSummary formats 0, 1, multiple, and all channels clearly', () => {
  const tracks = [
    makeTrack('t1', 0, 'Acoustic Grand Piano', false, '#F59E0B', []),
    makeTrack('t2', 1, 'Electric Piano 1', false, '#38BDF8', []),
    makeTrack('t3', 6, 'Overdriven Guitar', false, '#10B981', []),
  ];

  assert.equal(formatSelectedTracksSummary(tracks, []), 'Nenhum canal selecionado');
  assert.equal(formatSelectedTracksSummary(tracks, ['t1']), 'CH01 · Acoustic Grand Piano');
  assert.equal(formatSelectedTracksSummary(tracks, ['t1', 't3']), '2 canais · CH01, CH07');
  assert.equal(formatSelectedTracksSummary(tracks, ['t1', 't2', 't3']), 'Todos os canais (3)');
  assert.equal(resolveSelectedTracks(tracks, ['t3', 't1']).map((t) => t.id).join(','), 't1,t3');
});

test('all 6 visualizers merge and sort notes chronologically when multiple channels are selected', () => {
  const trackA = makeTrack('t-a', 0, 'Piano', false, '#F59E0B', [
    { id: 'n1', midi: 60, time: 0.0 },
    { id: 'n2', midi: 67, time: 1.0 },
  ]);
  const trackB = makeTrack('t-b', 6, 'Guitar', false, '#38BDF8', [
    { id: 'n1', midi: 52, time: 0.5 },
    { id: 'n2', midi: 76, time: 1.5 },
  ]);
  const trackDrums = makeTrack('t-d', 9, 'Drums', true, '#FB923C', [
    { id: 'd1', midi: 36, time: 0.25 },
  ]);
  const tracks = [trackA, trackB, trackDrums];

  // 1. Piano model
  const pianoEvents = buildPianistNoteEvents(tracks, ['t-a', 't-b'], 0);
  assert.equal(pianoEvents.length, 4);
  assert.deepEqual(pianoEvents.map((e) => e.time), [0.0, 0.5, 1.0, 1.5]);

  // 2. Voice model
  const voiceData = buildVoiceNoteEvents(tracks, ['t-a', 't-b'], 0);
  assert.equal(voiceData.events.length, 4);
  assert.deepEqual(voiceData.events.map((e) => e.time), [0.0, 0.5, 1.0, 1.5]);
  assert.equal(voiceData.minMidi, 52);
  assert.equal(voiceData.maxMidi, 76);

  // 3. Drum Kit model (combines percussion + melodic channel)
  const drumEvents = buildDrumHitEvents(tracks, ['t-d', 't-a'], 0);
  assert.equal(drumEvents.length, 3);
  assert.deepEqual(drumEvents.map((e) => e.time), [0.0, 0.25, 1.0]);
  assert.equal(drumEvents[1].pieceId, 'kick');

  // 4. Guitar & Bass string models
  const guitarEvents = buildStringNoteEvents(tracks, ['t-a', 't-b'], 0, 'guitar');
  assert.equal(guitarEvents.length, 4);
  assert.deepEqual(guitarEvents.map((e) => e.time), [0.0, 0.5, 1.0, 1.5]);
  const bassEvents = buildStringNoteEvents(tracks, ['t-a', 't-b'], 0, 'bass');
  assert.equal(bassEvents.length, 4);

  // 5. Pista 3D highway
  const highwayNotes = collectSingleChannelHighwayNotes(tracks, ['t-a', 't-b'], 0, 0, 2.5);
  assert.equal(highwayNotes.length, 4);
  assert.ok(highwayNotes.some((n) => n.trackId === 't-a'));
  assert.ok(highwayNotes.some((n) => n.trackId === 't-b'));

  // 6. Caminho Musical 3D
  const pathSteps = buildMusicalPathSteps(tracks, ['t-a', 't-b'], 0);
  assert.equal(pathSteps.length, 4);
  assert.deepEqual(pathSteps.map((s) => s.time), [0.0, 0.5, 1.0, 1.5]);
});
