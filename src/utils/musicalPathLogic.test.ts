import assert from 'node:assert/strict';
import test from 'node:test';
import type { MidiTrackData } from '../types/midi';
import {
  buildMusicalPathSteps,
  evaluateBallTrajectory,
  projectPathWorldPoint,
} from './musicalPathLogic';

function makeTrack(notes: Array<{ id: string; midi: number; time: number; duration: number }>): MidiTrackData {
  return {
    id: 'track-0',
    trackIndex: 0,
    channel: 0,
    instrumentName: 'Acoustic Grand Piano',
    customName: 'Melodia',
    programNumber: 0,
    originalProgramNumber: 0,
    family: 'piano',
    isPercussion: false,
    originalIsPercussion: false,
    color: '#F59E0B',
    noteCount: notes.length,
    notes: notes.map((n) => ({
      ...n,
      velocity: 0.85,
      name: 'C4',
    })),
  };
}

test('Simultaneous MIDI notes generate parallel platforms with distinct 3D Z offsets', () => {
  const track = makeTrack([
    { id: 'n1', midi: 60, time: 0.5, duration: 0.5 },
    { id: 'n2', midi: 64, time: 0.51, duration: 0.5 },
    { id: 'n3', midi: 67, time: 0.5, duration: 0.5 },
    { id: 'n4', midi: 72, time: 1.5, duration: 0.4 },
  ]);

  const steps = buildMusicalPathSteps([track], 'track-0', 0);
  assert.equal(steps.length, 2, '3 simultaneous notes + 1 later note should form 2 chronological steps');

  const chordStep = steps[0];
  assert.equal(chordStep.platforms.length, 3, 'Simultaneous chord must generate 3 parallel platforms');
  assert.ok(
    chordStep.platforms[0].worldZ < chordStep.platforms[1].worldZ &&
      chordStep.platforms[1].worldZ < chordStep.platforms[2].worldZ,
    'Parallel platforms must be spaced distinctly along the 3D Z axis'
  );
  assert.ok(
    chordStep.platforms[2].worldY > chordStep.platforms[0].worldY,
    'Higher simultaneous MIDI pitch must have higher elevation'
  );
});

test('Platform height and inter-platform distance are driven by MIDI pitch and timing', () => {
  const track = makeTrack([
    { id: 'n1', midi: 55, time: 0.0, duration: 0.3 },
    { id: 'n2', midi: 67, time: 0.5, duration: 0.3 }, // short gap, +12 semitones
    { id: 'n3', midi: 67, time: 2.0, duration: 0.8 }, // 3x longer gap, same pitch
  ]);

  const steps = buildMusicalPathSteps([track], 'track-0', 0);
  assert.equal(steps.length, 3);

  const dist12 = steps[1].anchorX - steps[0].anchorX;
  const dist23 = steps[2].anchorX - steps[1].anchorX;
  assert.ok(dist23 > dist12 * 2.5, 'Longer time gap must produce proportionally greater horizontal distance');

  // Higher pitch rises relative to baseline, while equal pitch descends naturally along the path
  assert.ok(steps[1].anchorY > steps[0].anchorY, 'Large upward pitch jump elevates the platform');
  assert.ok(steps[2].anchorY < steps[1].anchorY, 'Same pitch flows gently downward along the musical descent');
  assert.ok(
    steps[2].platforms[0].width > steps[1].platforms[0].width,
    'Longer note duration produces a wider platform'
  );
});

test('Ball trajectory lands on platform at step time and arcs above platforms mid-bounce', () => {
  const track = makeTrack([
    { id: 'n1', midi: 60, time: 1.0, duration: 0.4 },
    { id: 'n2', midi: 64, time: 2.0, duration: 0.4 },
  ]);
  const steps = buildMusicalPathSteps([track], 'track-0', 0);

  const atLanding = evaluateBallTrajectory(steps, 1.0);
  assert.equal(atLanding.activeStepIndex, 0);
  assert.equal(atLanding.isImpacting, true);
  assert.ok(Math.abs(atLanding.worldX - steps[0].anchorX) < 1e-6);
  assert.ok(Math.abs(atLanding.worldY - steps[0].anchorY) < 1e-6);
  assert.ok(atLanding.stretchY < 1, 'Ball squashes vertically on impact');

  const atApex = evaluateBallTrajectory(steps, 1.5);
  const linearMidY = (steps[0].anchorY + steps[1].anchorY) / 2;
  assert.ok(atApex.worldY > linearMidY + 0.8, 'Ball rises in a parabolic arc between platforms');
  assert.equal(atApex.isImpacting, false);
});

test('3D perspective projection cascades upcoming platforms from top-right down and horizontally', () => {
  const currentPt = projectPathWorldPoint(0, 0, 0, 0, 0, 0, 1280, 600);
  const futurePt = projectPathWorldPoint(8, -0.8, 0, 0, 0, 0, 1280, 600);

  assert.ok(futurePt.y < currentPt.y, 'Upcoming platform starts higher on screen (flows top-to-bottom)');
  assert.ok(futurePt.x > currentPt.x, 'Upcoming platform flows horizontally across screen');
  assert.ok(futurePt.scale < currentPt.scale, 'Upcoming platform is smaller in 3D perspective distance');
});
