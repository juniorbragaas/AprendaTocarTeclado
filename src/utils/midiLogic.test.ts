import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PIANO_KEY_COUNT,
  PIANO_MAX_MIDI,
  PIANO_MIN_MIDI,
  PIANO_WHITE_KEY_COUNT,
  base64ToUint8Array,
  buildFiveOctaveKeyboard,
  clampSpeed,
  clampTranspose,
  computeActiveNotesAtTime,
  computeEffectiveBpm,
  createInitialMixerState,
  formatTime,
  formatToneShift,
  formatTransposeLabel,
  isTrackAudible,
  midiToNoteName,
  parseMidiBytes,
  transposeMidiNote,
  uint8ArrayToBase64,
  updateTrackInstrument,
} from './midiLogic';
import { GM_INSTRUMENT_GROUPS, getGmInstrumentName, getInstrumentFamily } from './generalMidi';
import { generateDemoMidiBytes } from './demoMidi';

test('General MIDI lookup resolves standard instruments and percussion channel', () => {
  assert.equal(getGmInstrumentName(0, false), 'Acoustic Grand Piano');
  assert.equal(getGmInstrumentName(33, false), 'Electric Bass (finger)');
  assert.equal(getGmInstrumentName(48, false), 'String Ensemble 1');
  assert.equal(getGmInstrumentName(0, true), 'Standard Drum Kit (Percussão)');
  assert.equal(getInstrumentFamily(33, false), 'bass');
  assert.equal(getInstrumentFamily(48, false), 'ensemble');
  assert.equal(getInstrumentFamily(0, true), 'percussion');
});

test('5-octave keyboard has exact 61 keys from C2 (36) to C7 (96) with 36 white and 25 black keys', () => {
  const keys = buildFiveOctaveKeyboard();
  assert.equal(keys.length, PIANO_KEY_COUNT);
  assert.equal(keys[0].midi, PIANO_MIN_MIDI);
  assert.equal(keys[0].noteName, 'C2');
  assert.equal(keys[keys.length - 1].midi, PIANO_MAX_MIDI);
  assert.equal(keys[keys.length - 1].noteName, 'C7');

  const whiteKeys = keys.filter((k) => !k.isBlack);
  const blackKeys = keys.filter((k) => k.isBlack);
  assert.equal(whiteKeys.length, PIANO_WHITE_KEY_COUNT);
  assert.equal(blackKeys.length, 25);

  // Verify last white key ends at ~100% width
  const lastWhite = whiteKeys[whiteKeys.length - 1];
  assert.ok(Math.abs(lastWhite.leftPercent + lastWhite.widthPercent - 100) < 0.001);
});

test('midiToNoteName formats standard sharps and octaves accurately', () => {
  assert.equal(midiToNoteName(36), 'C2');
  assert.equal(midiToNoteName(60), 'C4');
  assert.equal(midiToNoteName(66), 'F#4');
  assert.equal(midiToNoteName(96), 'C7');
});

test('Speed, BPM, Transpose, half-tone display, and Time formatting helpers clamp and compute accurately', () => {
  assert.equal(clampSpeed(0.1), 0.25);
  assert.equal(clampSpeed(3.0), 2.0);
  assert.equal(clampSpeed(1.25), 1.25);

  assert.equal(computeEffectiveBpm(120, 0.5), 60);
  assert.equal(computeEffectiveBpm(112, 1.5), 168);

  assert.equal(clampTranspose(-20), -12);
  assert.equal(clampTranspose(20), 12);
  assert.equal(formatTransposeLabel(0), '0 st');
  assert.equal(formatTransposeLabel(5), '+5 st');
  assert.equal(formatTransposeLabel(-3), '-3 st');

  assert.equal(formatToneShift(0), 'Original');
  assert.equal(formatToneShift(1), '+½ tom');
  assert.equal(formatToneShift(-1), '-½ tom');
  assert.equal(formatToneShift(2), '+1 tom');
  assert.equal(formatToneShift(3), '+1½ tom');
  assert.equal(formatToneShift(-4), '-2 tons');
  assert.equal(formatToneShift(12), '+6 tons');

  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(75.9), '01:15');
});

test('DAW solo/mute logic enforces solo precedence and mute override', () => {
  const base = {
    t1: { muted: false, solo: false, visibleOnPiano: true, volume: 0.8 },
    t2: { muted: false, solo: false, visibleOnPiano: true, volume: 0.8 },
    t3: { muted: true, solo: false, visibleOnPiano: false, volume: 0.8 },
  };
  assert.equal(isTrackAudible('t1', base), true);
  assert.equal(isTrackAudible('t2', base), true);
  assert.equal(isTrackAudible('t3', base), false);

  const soloed = {
    t1: { muted: false, solo: true, visibleOnPiano: true, volume: 0.8 },
    t2: { muted: false, solo: false, visibleOnPiano: true, volume: 0.8 },
    t3: { muted: true, solo: true, visibleOnPiano: false, volume: 0.8 },
  };
  assert.equal(isTrackAudible('t1', soloed), true);
  assert.equal(isTrackAudible('t2', soloed), false);
  assert.equal(isTrackAudible('t3', soloed), false); // muted overrides solo
});

test('Transposition preserves percussion pitch and classifies out-of-range piano notes', () => {
  assert.equal(transposeMidiNote(60, 5, false), 65);
  assert.equal(transposeMidiNote(36, 5, true), 36); // percussion untouched

  const bytes = generateDemoMidiBytes();
  const parsed = parseMidiBytes(bytes, 'Demo.mid');
  assert.ok(parsed.tracks.length >= 4);
  assert.ok(parsed.duration > 20);
  assert.equal(parsed.baseBpm, 112);

  // Enable all tracks on piano to test bass (< C2) and high notes
  const mixer = createInitialMixerState(parsed.tracks);
  for (const track of parsed.tracks) {
    mixer[track.id].visibleOnPiano = true;
  }

  // At t = 0.05s, bass plays A1 (MIDI 33 < C2 = 36), piano plays E5/A3 (in range)
  const activity = computeActiveNotesAtTime(parsed.tracks, mixer, 0.05, 0);
  assert.ok(activity.inRange.size > 0, 'Expected in-range notes at t=0.05s');
  assert.ok(activity.belowRange.some((n) => n.midi === 33), 'Expected A1 below C2');

  // With transpose +12, notes shift up an octave; verify high synth/strings reach > C7 (96)
  const highActivity = computeActiveNotesAtTime(parsed.tracks, mixer, 29.0, 12);
  assert.ok(highActivity.aboveRange.length > 0, 'Expected notes above C7 when transposed +12');
});

test('Base64 round-trip preserves exact MIDI binary bytes', () => {
  const bytes = generateDemoMidiBytes();
  const encoded = uint8ArrayToBase64(bytes);
  const decoded = base64ToUint8Array(encoded);
  assert.equal(decoded.length, bytes.length);
  for (let i = 0; i < 32; i++) {
    assert.equal(decoded[i], bytes[i]);
  }
});

test('GM_INSTRUMENT_GROUPS covers all 128 General MIDI programs without gaps', () => {
  const allPrograms = GM_INSTRUMENT_GROUPS.flatMap((g) => g.items.map((item) => item.program));
  assert.equal(allPrograms.length, 128);
  assert.equal(allPrograms[0], 0);
  assert.equal(allPrograms[127], 127);
  assert.equal(new Set(allPrograms).size, 128);
});

test('updateTrackInstrument switches instrument name and family while preserving original values', () => {
  const parsed = parseMidiBytes(generateDemoMidiBytes(), 'Demo.mid');
  const firstTrack = parsed.tracks[0];
  assert.equal(firstTrack.programNumber, 0);
  assert.equal(firstTrack.originalProgramNumber, 0);

  const updated = updateTrackInstrument(parsed.tracks, firstTrack.id, 16, false);
  assert.equal(updated[0].programNumber, 16);
  assert.equal(updated[0].instrumentName, 'Drawbar Organ');
  assert.equal(updated[0].family, 'organ');
  assert.equal(updated[0].originalProgramNumber, 0);
  // Original track object remains immutable
  assert.equal(parsed.tracks[0].programNumber, 0);

  // Switching to percussion kit updates percussion flag and family
  const percUpdated = updateTrackInstrument(updated, firstTrack.id, 0, true);
  assert.equal(percUpdated[0].isPercussion, true);
  assert.equal(percUpdated[0].family, 'percussion');
  assert.equal(percUpdated[0].instrumentName, 'Standard Drum Kit (Percussão)');
});
