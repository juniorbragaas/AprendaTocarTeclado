import type { VisualizerMode } from './highwayProjection';

export interface VideoExportModelOption {
  id: VisualizerMode;
  label: string;
  subtitle: string;
  category: 'model' | 'band' | 'effect';
}

export const VIDEO_EXPORT_MODELS: readonly VideoExportModelOption[] = [
  { id: 'piano', label: 'Piano', subtitle: 'Tecladista neon', category: 'model' },
  { id: 'voice', label: 'Voz', subtitle: 'Cantor e microfone', category: 'model' },
  { id: 'drums', label: 'Bateria', subtitle: 'Kit vista superior', category: 'model' },
  { id: 'guitar', label: 'Guitarra', subtitle: 'Guitarrista 6 cordas', category: 'model' },
  { id: 'bass', label: 'Baixo', subtitle: 'Baixista 4 cordas', category: 'model' },
  { id: 'band', label: 'Banda', subtitle: 'Grade 3×3 completa', category: 'band' },
  { id: 'highway', label: 'Pista 3D', subtitle: 'Trilhas em perspectiva', category: 'effect' },
  { id: 'path', label: 'Caminho Musical', subtitle: 'Plataformas 3D', category: 'effect' },
];

export const VIDEO_EXPORT_MIN_CLIP_SEC = 0.5;
export const VIDEO_EXPORT_DEFAULT_WIDTH = 1280;
export const VIDEO_EXPORT_DEFAULT_HEIGHT = 720;
export const VIDEO_EXPORT_DEFAULT_FPS = 30;
export const VIDEO_EXPORT_AUDIO_SAMPLE_RATE = 48000;

export interface ExportTimeRange {
  startSec: number;
  endSec: number;
}

export interface ExportFramePlan {
  startSec: number;
  endSec: number;
  songSpanSec: number;
  clipDurationSec: number;
  fps: number;
  totalFrames: number;
  frameDurationUs: number;
}

export interface VideoCodecCandidate {
  muxerCodec: 'avc' | 'vp9' | 'av1';
  webCodec: string;
  bitrate: number;
  hardwareAcceleration?: 'prefer-hardware' | 'prefer-software' | 'no-preference';
}

export interface AudioCodecCandidate {
  muxerCodec: 'aac' | 'opus';
  webCodec: string;
  bitrate: number;
}

export const VIDEO_CODEC_CANDIDATES: readonly VideoCodecCandidate[] = [
  { muxerCodec: 'avc', webCodec: 'avc1.4d002a', bitrate: 4_500_000 },
  { muxerCodec: 'avc', webCodec: 'avc1.42001f', bitrate: 4_000_000 },
  { muxerCodec: 'avc', webCodec: 'avc1.640028', bitrate: 4_500_000 },
  { muxerCodec: 'vp9', webCodec: 'vp09.00.10.08', bitrate: 4_000_000 },
  { muxerCodec: 'av1', webCodec: 'av01.0.04M.08', bitrate: 3_500_000 },
];

export const AUDIO_CODEC_CANDIDATES: readonly AudioCodecCandidate[] = [
  { muxerCodec: 'aac', webCodec: 'mp4a.40.2', bitrate: 128_000 },
  { muxerCodec: 'opus', webCodec: 'opus', bitrate: 128_000 },
];

/**
 * Clamps and validates a start/end song time range so that
 * 0 <= startSec < endSec <= songDuration and (endSec - startSec) >= minSpan.
 */
export function normalizeExportTimeRange(
  rawStartSec: number,
  rawEndSec: number,
  songDurationSec: number
): ExportTimeRange {
  const safeDuration = Math.max(0, Number.isFinite(songDurationSec) ? songDurationSec : 0);
  if (safeDuration <= 0) {
    return { startSec: 0, endSec: 0 };
  }

  const minSpan = Math.min(VIDEO_EXPORT_MIN_CLIP_SEC, safeDuration);
  const clampedStart = Math.max(
    0,
    Math.min(safeDuration - minSpan, Number.isFinite(rawStartSec) ? rawStartSec : 0)
  );
  const clampedEnd = Math.max(
    clampedStart + minSpan,
    Math.min(safeDuration, Number.isFinite(rawEndSec) ? rawEndSec : safeDuration)
  );

  return {
    startSec: Number(clampedStart.toFixed(2)),
    endSec: Number(clampedEnd.toFixed(2)),
  };
}

/**
 * Parses a user-typed time string ("MM:SS", "M:SS.s", or raw seconds like "42")
 * into seconds clamped within [0, maxSec]. Returns null if invalid.
 */
export function parseTimeInputToSeconds(raw: string, maxSec: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let seconds: number;
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':');
    if (parts.length !== 2) return null;
    const mins = Number(parts[0]);
    const secs = Number(parts[1].replace(',', '.'));
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || mins < 0 || secs < 0 || secs >= 60) {
      return null;
    }
    seconds = mins * 60 + secs;
  } else {
    const val = Number(trimmed.replace(',', '.'));
    if (!Number.isFinite(val) || val < 0) return null;
    seconds = val;
  }

  const safeMax = Math.max(0, Number.isFinite(maxSec) ? maxSec : 0);
  return Number(Math.max(0, Math.min(safeMax, seconds)).toFixed(2));
}

/**
 * Computes the deterministic frame schedule for offline MP4 video rendering.
 */
export function computeExportFramePlan(
  startSec: number,
  endSec: number,
  songDurationSec: number,
  speed: number,
  fps = VIDEO_EXPORT_DEFAULT_FPS
): ExportFramePlan {
  const safeSpeed = Math.max(0.25, Math.min(2.0, Number.isFinite(speed) ? speed : 1));
  const safeFps = Math.max(12, Math.min(60, Math.round(fps)));
  const range = normalizeExportTimeRange(startSec, endSec, songDurationSec);
  const songSpanSec = Math.max(0, range.endSec - range.startSec);
  const clipDurationSec = songSpanSec > 0 ? songSpanSec / safeSpeed : 0;
  const totalFrames = clipDurationSec > 0 ? Math.max(1, Math.ceil(clipDurationSec * safeFps)) : 0;
  const frameDurationUs = Math.round(1_000_000 / safeFps);

  return {
    startSec: range.startSec,
    endSec: range.endSec,
    songSpanSec,
    clipDurationSec,
    fps: safeFps,
    totalFrames,
    frameDurationUs,
  };
}

/**
 * Computes the exact MIDI song timestamp for a given exported video frame index.
 */
export function getSongTimeForExportFrame(
  plan: ExportFramePlan,
  frameIndex: number,
  speed: number
): number {
  const safeSpeed = Math.max(0.25, Math.min(2.0, Number.isFinite(speed) ? speed : 1));
  const clampedIdx = Math.max(0, Math.min(Math.max(0, plan.totalFrames - 1), frameIndex));
  const realOffsetSec = clampedIdx / plan.fps;
  return Math.min(plan.endSec, plan.startSec + realOffsetSec * safeSpeed);
}

/**
 * Generates a clean, filesystem-safe .mp4 download filename from song title and selected model.
 */
export function buildMp4Filename(songName: string, modelId: VisualizerMode): string {
  const modelMeta = VIDEO_EXPORT_MODELS.find((m) => m.id === modelId);
  const slugify = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  const songSlug = slugify(songName) || 'musica-midi';
  const modelSlug = slugify(modelMeta?.label ?? modelId) || modelId;
  return `${songSlug}-${modelSlug}.mp4`;
}

/**
 * Formats byte size into human-readable MB/KB label (pt-BR style).
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

/**
 * Negotiates the first supported WebCodecs video codec compatible with MP4 muxing.
 */
export async function selectSupportedVideoCodec(
  width: number,
  height: number,
  fps: number,
  checkSupport: (config: VideoEncoderConfig) => Promise<{ supported?: boolean }>
): Promise<{ candidate: VideoCodecCandidate; config: VideoEncoderConfig } | null> {
  for (const candidate of VIDEO_CODEC_CANDIDATES) {
    const config: VideoEncoderConfig = {
      codec: candidate.webCodec,
      width,
      height,
      bitrate: candidate.bitrate,
      framerate: fps,
      ...(candidate.muxerCodec === 'avc' ? { avc: { format: 'avc' as const } } : {}),
    };
    try {
      const result = await checkSupport(config);
      if (result.supported) {
        return { candidate, config };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Negotiates the first supported WebCodecs audio codec compatible with MP4 muxing.
 */
export async function selectSupportedAudioCodec(
  sampleRate: number,
  numberOfChannels: number,
  checkSupport: (config: AudioEncoderConfig) => Promise<{ supported?: boolean }>
): Promise<{ candidate: AudioCodecCandidate; config: AudioEncoderConfig } | null> {
  for (const candidate of AUDIO_CODEC_CANDIDATES) {
    const config: AudioEncoderConfig = {
      codec: candidate.webCodec,
      sampleRate,
      numberOfChannels,
      bitrate: candidate.bitrate,
    };
    try {
      const result = await checkSupport(config);
      if (result.supported) {
        return { candidate, config };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}
