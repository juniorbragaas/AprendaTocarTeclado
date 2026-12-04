import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIGHWAY_NOTE_LANES,
  collectSingleChannelHighwayNotes,
  computeLookaheadSeconds,
  getDefaultHighwayTrackId,
  getLaneIndexForMidi,
  projectHighwayPoint,
} from './highwayProjection';
import { generateDemoMidiBytes } from './demoMidi';
import { parseMidiBytes } from './midiLogic';

test('Highway note lanes have 7 distinct colored pitch lanes and map chromatic notes accurately', () => {
  assert.equal(HIGHWAY_NOTE_LANES.length, 7);
  assert.equal(getLaneIndexForMidi(60), 0); // C4 -> C
  assert.equal(getLaneIndexForMidi(61), 0); // C#4 -> C lane
  assert.equal(getLaneIndexForMidi(62), 1); // D4 -> D
  assert.equal(getLaneIndexForMidi(64), 2); // E4 -> E
  assert.equal(getLaneIndexForMidi(65), 3); // F4 -> F
  assert.equal(getLaneIndexForMidi(67), 4); // G4 -> G
  assert.equal(getLaneIndexForMidi(69), 5); // A4 -> A
  assert.equal(getLaneIndexForMidi(71), 6); // B4 -> B
});

test('Perspective projection maps horizon above hit line and widens rowWidth as notes approach bottom', () => {
  const far = projectHighwayPoint(3.5, 7, 1.0, 1280, 600);
  const mid = projectHighwayPoint(3.5, 7, 0.5, 1280, 600);
  const hit = projectHighwayPoint(3.5, 7, 0.0, 1280, 600);

  assert.ok(far.y < mid.y && mid.y < hit.y, 'Notes must descend monotonically toward bottom');
  assert.ok(far.rowWidth < mid.rowWidth && mid.rowWidth < hit.rowWidth, 'Perspective widens toward viewer');
  assert.ok(Math.abs(hit.scale - 1.0) < 0.001, 'Scale at hit line must be 1.0');
  assert.ok(far.scale < 0.4, 'Scale at horizon must shrink in perspective');

  const firstHalfDist = mid.y - far.y;
  const secondHalfDist = hit.y - mid.y;
  assert.ok(secondHalfDist > firstHalfDist, 'Perspective foreshortening accelerates near hit line');
});

test('BPM-synced lookahead adapts cleanly to tempo', () => {
  const slow = computeLookaheadSeconds(70);
  const medium = computeLookaheadSeconds(120);
  const fast = computeLookaheadSeconds(180);

  assert.ok(slow > medium && medium > fast);
  assert.ok(fast >= 1.8 && slow <= 3.8);
});

test('collectSingleChannelHighwayNotes strictly renders notes from only one selected channel and reflects transposition', () => {
  const parsed = parseMidiBytes(generateDemoMidiBytes(), 'Demo.mid');
  const defaultId = getDefaultHighwayTrackId(parsed.tracks);
  assert.equal(defaultId, parsed.tracks[0].id);

  const lookahead = computeLookaheadSeconds(parsed.baseBpm);
  const ch1Notes = collectSingleChannelHighwayNotes(
    parsed.tracks,
    parsed.tracks[0].id,
    0.02,
    0,
    lookahead
  );

  assert.ok(ch1Notes.length > 0, 'Expected notes from Channel 1');
  assert.ok(
    ch1Notes.every((n) => n.trackId === parsed.tracks[0].id),
    'All collected highway notes must strictly belong to the single selected channel'
  );
  assert.ok(ch1Notes.some((n) => n.isActiveNow), 'Should flag notes crossing hit line as active');

  // Switch exclusively to Channel 3 (Bass)
  const ch3Notes = collectSingleChannelHighwayNotes(
    parsed.tracks,
    parsed.tracks[2].id,
    0.02,
    0,
    lookahead
  );
  assert.ok(ch3Notes.length > 0);
  assert.ok(
    ch3Notes.every((n) => n.trackId === parsed.tracks[2].id),
    'Switching channel must strictly emit only Channel 3 notes'
  );

  // Transposing by +2 semitones shifts note pitches cleanly
  const transposed = collectSingleChannelHighwayNotes(
    parsed.tracks,
    parsed.tracks[0].id,
    0.02,
    2,
    lookahead
  );
  assert.equal(transposed.length, ch1Notes.length);
  const matchedOrig = ch1Notes.find((n) => n.uid === transposed[0].uid);
  assert.ok(matchedOrig);
  assert.equal(transposed[0].midi, matchedOrig.midi + 2);
});
