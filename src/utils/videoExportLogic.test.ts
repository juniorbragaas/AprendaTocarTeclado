import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VIDEO_EXPORT_MODELS,
  buildMp4Filename,
  computeExportFramePlan,
  formatByteSize,
  getSongTimeForExportFrame,
  normalizeExportTimeRange,
  parseTimeInputToSeconds,
  selectSupportedAudioCodec,
  selectSupportedVideoCodec,
} from './videoExportLogic';

test('VIDEO_EXPORT_MODELS covers all 8 visual models and effects', () => {
  const ids = VIDEO_EXPORT_MODELS.map((m) => m.id);
  assert.deepEqual(ids, [
    'piano',
    'voice',
    'drums',
    'guitar',
    'bass',
    'band',
    'highway',
    'path',
  ]);
});

test('normalizeExportTimeRange enforces valid bounds and minimum clip length', () => {
  assert.deepEqual(normalizeExportTimeRange(-5, 999, 36), { startSec: 0, endSec: 36 });
  assert.deepEqual(normalizeExportTimeRange(10, 10, 36), { startSec: 10, endSec: 10.5 });
  assert.deepEqual(normalizeExportTimeRange(35.8, 36, 36), { startSec: 35.5, endSec: 36 });
  assert.deepEqual(normalizeExportTimeRange(0, 0, 0), { startSec: 0, endSec: 0 });
});

test('parseTimeInputToSeconds handles MM:SS, decimal seconds, and rejects malformed text', () => {
  assert.equal(parseTimeInputToSeconds('01:15', 120), 75);
  assert.equal(parseTimeInputToSeconds('0:08.5', 60), 8.5);
  assert.equal(parseTimeInputToSeconds('25', 60), 25);
  assert.equal(parseTimeInputToSeconds('02:30', 60), 60);
  assert.equal(parseTimeInputToSeconds('01:75', 120), null);
  assert.equal(parseTimeInputToSeconds('abc', 120), null);
});

test('computeExportFramePlan and getSongTimeForExportFrame scale cleanly with playback speed', () => {
  const plan1x = computeExportFramePlan(5, 15, 40, 1.0, 30);
  assert.equal(plan1x.songSpanSec, 10);
  assert.equal(plan1x.clipDurationSec, 10);
  assert.equal(plan1x.totalFrames, 300);
  assert.equal(getSongTimeForExportFrame(plan1x, 0, 1.0), 5);
  assert.equal(getSongTimeForExportFrame(plan1x, 150, 1.0), 10);

  const plan2x = computeExportFramePlan(5, 15, 40, 2.0, 30);
  assert.equal(plan2x.clipDurationSec, 5);
  assert.equal(plan2x.totalFrames, 150);
  assert.equal(getSongTimeForExportFrame(plan2x, 75, 2.0), 10);
});

test('buildMp4Filename produces clean ASCII .mp4 slugs and formatByteSize formats bytes cleanly', () => {
  assert.equal(
    buildMp4Filename('Noturno Urbano em Lá Menor', 'guitar'),
    'noturno-urbano-em-la-menor-guitarra.mp4'
  );
  assert.equal(buildMp4Filename('   ', 'path'), 'musica-midi-caminho-musical.mp4');
  assert.equal(formatByteSize(512 * 1024), '512 KB');
  assert.equal(formatByteSize(2.5 * 1024 * 1024), '2,50 MB');
});

test('selectSupportedVideoCodec and selectSupportedAudioCodec fall back cleanly across MP4-compatible codecs', async () => {
  const videoRes = await selectSupportedVideoCodec(1280, 720, 30, async (cfg) => ({
    supported: cfg.codec.startsWith('vp09'),
  }));
  assert.ok(videoRes);
  assert.equal(videoRes.candidate.muxerCodec, 'vp9');

  const audioRes = await selectSupportedAudioCodec(48000, 2, async (cfg) => ({
    supported: cfg.codec === 'opus',
  }));
  assert.ok(audioRes);
  assert.equal(audioRes.candidate.muxerCodec, 'opus');
});
