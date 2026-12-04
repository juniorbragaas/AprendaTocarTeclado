import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyModelTrackListChange,
  applyModelTrackSelection,
  applyTrackInstrumentModelUpdate,
  inferInstrumentModelForTrack,
  inferInstrumentModelFromProgram,
  resolveTrackModel,
  type ModelTrackAssignments,
} from './instrumentModelMapping';
import { PIANO_ALL_TRACKS_VALUE } from './pianistLogic';

test('inferInstrumentModelFromProgram maps all 5 instrument model domains accurately', () => {
  assert.equal(inferInstrumentModelFromProgram(0, false), 'piano'); // Acoustic Grand Piano
  assert.equal(inferInstrumentModelFromProgram(19, false), 'piano'); // Church Organ
  assert.equal(inferInstrumentModelFromProgram(29, false), 'guitar'); // Overdriven Guitar
  assert.equal(inferInstrumentModelFromProgram(24, false), 'guitar'); // Acoustic Guitar (nylon)
  assert.equal(inferInstrumentModelFromProgram(33, false), 'bass'); // Electric Bass (finger)
  assert.equal(inferInstrumentModelFromProgram(38, false), 'bass'); // Synth Bass 1
  assert.equal(inferInstrumentModelFromProgram(65, false), 'voice'); // Alto Sax (reed)
  assert.equal(inferInstrumentModelFromProgram(73, false), 'voice'); // Flute (pipe)
  assert.equal(inferInstrumentModelFromProgram(56, false), 'voice'); // Trumpet (brass)
  assert.equal(inferInstrumentModelFromProgram(52, false), 'voice'); // Choir Aahs
  assert.equal(inferInstrumentModelFromProgram(0, true), 'drums'); // Standard Drum Kit
  assert.equal(inferInstrumentModelFromProgram(116, false), 'drums'); // Taiko Drum
});

test('resolveTrackModel uses explicit overrides first, then model assignments, then GM inference', () => {
  const trackPiano = { id: 't-piano', programNumber: 4, isPercussion: false };
  const trackGuitar = { id: 't-guitar', programNumber: 29, isPercussion: false };
  const trackBass = { id: 't-bass', programNumber: 33, isPercussion: false };
  const trackSax = { id: 't-sax', programNumber: 65, isPercussion: false };
  const trackDrums = { id: 't-drums', programNumber: 0, isPercussion: true };

  const assignments: ModelTrackAssignments = {
    piano: ['t-piano'],
    voice: ['t-sax'],
    drums: ['t-drums'],
    guitar: ['t-guitar'],
    bass: ['t-bass'],
  };

  assert.equal(resolveTrackModel(trackPiano, assignments, {}), 'piano');
  assert.equal(resolveTrackModel(trackGuitar, assignments, {}), 'guitar');
  assert.equal(resolveTrackModel(trackBass, assignments, {}), 'bass');
  assert.equal(resolveTrackModel(trackSax, assignments, {}), 'voice');
  assert.equal(resolveTrackModel(trackDrums, assignments, {}), 'drums');

  // Explicit override supersedes default assignment & GM instrument
  assert.equal(
    resolveTrackModel(trackPiano, assignments, { 't-piano': 'guitar' }),
    'guitar'
  );

  // Sentinel PIANO_ALL_TRACKS_VALUE never overrides individual tracks
  assert.equal(
    resolveTrackModel(
      trackSax,
      { ...assignments, piano: PIANO_ALL_TRACKS_VALUE },
      {}
    ),
    'voice'
  );
});

test('applyModelTrackSelection and applyModelTrackListChange keep multi-channel mixer icons in sync', () => {
  // Single replacement
  const afterFirst = applyModelTrackSelection('guitar', 'ch-2', 'ch-7', {});
  assert.deepEqual(afterFirst, { 'ch-2': 'guitar' });

  // Multi-channel add: add ch-5 alongside ch-2 -> both show guitar
  const afterMultiAdd = applyModelTrackListChange('guitar', ['ch-2', 'ch-5'], ['ch-2'], afterFirst);
  assert.deepEqual(afterMultiAdd, { 'ch-2': 'guitar', 'ch-5': 'guitar' });

  // Multi-channel remove: remove ch-2 -> ch-2 cleanly reverts, ch-5 remains guitar
  const afterMultiRemove = applyModelTrackListChange('guitar', ['ch-5'], ['ch-2', 'ch-5'], afterMultiAdd);
  assert.deepEqual(afterMultiRemove, { 'ch-5': 'guitar' });

  // Selecting "__all_melodic__" in Piano clears previous piano override without assigning sentinel
  const withPianoOverride = applyModelTrackSelection('piano', 'ch-6', 'ch-1', {});
  assert.deepEqual(withPianoOverride, { 'ch-6': 'piano' });
  const afterAllMelodic = applyModelTrackSelection(
    'piano',
    PIANO_ALL_TRACKS_VALUE,
    'ch-6',
    withPianoOverride
  );
  assert.deepEqual(afterAllMelodic, {});
});

test('applyTrackInstrumentModelUpdate updates channel model icon when GM instrument changes in mixer', () => {
  const initial = { 'ch-2': 'voice' as const };
  const updatedToDrums = applyTrackInstrumentModelUpdate('ch-2', 0, true, initial);
  assert.equal(updatedToDrums['ch-2'], 'drums');

  const updatedToBass = applyTrackInstrumentModelUpdate('ch-2', 33, false, updatedToDrums);
  assert.equal(updatedToBass['ch-2'], 'bass');

  assert.equal(
    inferInstrumentModelForTrack({ programNumber: 33, isPercussion: false }),
    'bass'
  );
});
