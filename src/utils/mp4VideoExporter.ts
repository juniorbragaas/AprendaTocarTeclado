import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { renderMidiSegmentOffline } from '../audio/offlineMidiRenderer';
import type { ParsedMidiSong, TrackMixerState } from '../types/midi';
import { BAND_INSTRUMENT_META, type BandInstrumentId } from './bandLayoutLogic';
import type { VisualizerMode } from './highwayProjection';
import {
  VIDEO_EXPORT_AUDIO_SAMPLE_RATE,
  VIDEO_EXPORT_DEFAULT_FPS,
  VIDEO_EXPORT_DEFAULT_HEIGHT,
  VIDEO_EXPORT_DEFAULT_WIDTH,
  buildMp4Filename,
  computeExportFramePlan,
  getSongTimeForExportFrame,
  selectSupportedAudioCodec,
  selectSupportedVideoCodec,
} from './videoExportLogic';

export type VideoExportPhase = 'audio' | 'video' | 'muxing' | 'done';

export interface VideoExportProgress {
  phase: VideoExportPhase;
  percent: number;
  currentFrame: number;
  totalFrames: number;
  statusText: string;
}

export interface VideoExportResult {
  blob: Blob;
  filename: string;
  sizeBytes: number;
  durationSec: number;
  videoCodec: string;
  audioCodec: string | null;
}

export interface RunMp4ExportParams {
  song: ParsedMidiSong;
  mixerMap: Record<string, TrackMixerState>;
  model: VisualizerMode;
  startSec: number;
  endSec: number;
  speed: number;
  transpose: number;
  stageElement: HTMLElement;
  setStageSongTime: (songTimeSec: number) => void;
  onProgress: (progress: VideoExportProgress) => void;
  signal: AbortSignal;
  width?: number;
  height?: number;
  fps?: number;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('Exportação cancelada pelo usuário.', 'AbortError');
  }
}

function waitNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = window.setTimeout(done, 45);
    requestAnimationFrame(() => {
      window.clearTimeout(timer);
      done();
    });
  });
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Composites the off-screen visualizer stage onto an exact target-size 2D canvas.
 * Supports both single-canvas visualizers and the 3x3 BandStageVisualizer grid.
 */
export function compositeStageToCanvas(
  stageEl: HTMLElement,
  targetCanvas: HTMLCanvasElement,
  isBand: boolean
): void {
  const ctx = targetCanvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  const targetW = targetCanvas.width;
  const targetH = targetCanvas.height;

  ctx.fillStyle = '#06080E';
  ctx.fillRect(0, 0, targetW, targetH);

  if (!isBand) {
    const srcCanvas = stageEl.querySelector('canvas');
    if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) {
      ctx.drawImage(srcCanvas, 0, 0, targetW, targetH);
    }
    return;
  }

  // Band 3x3 composite: faithfully preserves custom tile positions & crisp labels
  const gridEl = stageEl.querySelector('[data-testid="band-grid"]') as HTMLElement | null;
  if (!gridEl) return;

  const gridRect = gridEl.getBoundingClientRect();
  if (gridRect.width <= 0 || gridRect.height <= 0) return;

  const scaleX = targetW / gridRect.width;
  const scaleY = targetH / gridRect.height;

  const cells = gridEl.querySelectorAll('[data-testid^="band-cell-"]');
  cells.forEach((cellNode) => {
    const cellEl = cellNode as HTMLElement;
    const rect = cellEl.getBoundingClientRect();
    const x = Math.round((rect.left - gridRect.left) * scaleX);
    const y = Math.round((rect.top - gridRect.top) * scaleY);
    const w = Math.max(1, Math.round(rect.width * scaleX));
    const h = Math.max(1, Math.round(rect.height * scaleY));

    const inst = cellEl.getAttribute('data-instrument') as BandInstrumentId | 'empty' | null;

    if (!inst || inst === 'empty') {
      ctx.fillStyle = '#080B12';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#1C2333';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      return;
    }

    // Tile frame
    ctx.fillStyle = '#090B11';
    ctx.fillRect(x, y, w, h);

    // Compact dark tile header
    const headerH = Math.max(22, Math.round(24 * scaleY));
    ctx.fillStyle = '#0D1018';
    ctx.fillRect(x, y, w, headerH);

    const meta = BAND_INSTRUMENT_META[inst];
    if (meta) {
      ctx.fillStyle = meta.accentColor;
      ctx.fillRect(x + 10, y + Math.round((headerH - 8) / 2), 8, 8);
      ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = '#EEF1F6';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.label, x + 24, y + headerH / 2);
    }

    // Embedded instrument canvas
    const tileCanvas = cellEl.querySelector('canvas');
    if (tileCanvas && tileCanvas.width > 0 && tileCanvas.height > 0) {
      ctx.drawImage(tileCanvas, x, y + headerH, w, Math.max(1, h - headerH));
    }

    ctx.strokeStyle = '#202736';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  });
}

/**
 * Triggers a clean browser download for the exported MP4 file.
 */
export function triggerMp4Download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Keep object URL alive briefly so Chromium completes download initiation cleanly
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 15_000);
}

/**
 * Runs complete offline MP4 video + MIDI audio export without needing live playback.
 */
export async function exportVisualizerToMp4(
  params: RunMp4ExportParams
): Promise<VideoExportResult> {
  const {
    song,
    mixerMap,
    model,
    startSec,
    endSec,
    speed,
    transpose,
    stageElement,
    setStageSongTime,
    onProgress,
    signal,
    width = VIDEO_EXPORT_DEFAULT_WIDTH,
    height = VIDEO_EXPORT_DEFAULT_HEIGHT,
    fps = VIDEO_EXPORT_DEFAULT_FPS,
  } = params;

  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error(
      'Seu navegador não suporta codificação de vídeo MP4 (WebCodecs). Use Chrome, Edge ou Safari atualizado.'
    );
  }

  const plan = computeExportFramePlan(startSec, endSec, song.duration, speed, fps);
  if (plan.totalFrames <= 0) {
    throw new Error('Escolha um intervalo de tempo válido para gerar o vídeo.');
  }

  throwIfAborted(signal);

  // Negotiate supported MP4 video & audio codecs
  const videoCodecChoice = await selectSupportedVideoCodec(width, height, fps, (cfg) =>
    VideoEncoder.isConfigSupported(cfg)
  );
  if (!videoCodecChoice) {
    throw new Error('Nenhum codec de vídeo MP4 compatível foi encontrado neste navegador.');
  }

  const audioCodecChoice =
    typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined'
      ? await selectSupportedAudioCodec(VIDEO_EXPORT_AUDIO_SAMPLE_RATE, 2, (cfg) =>
          AudioEncoder.isConfigSupported(cfg)
        )
      : null;

  // Phase 1: Render exact MIDI audio slice completely offline (0% -> 14%)
  onProgress({
    phase: 'audio',
    percent: 4,
    currentFrame: 0,
    totalFrames: plan.totalFrames,
    statusText: 'Sintetizando áudio MIDI do trecho selecionado...',
  });

  let renderedAudio: AudioBuffer | null = null;
  if (audioCodecChoice) {
    renderedAudio = await renderMidiSegmentOffline({
      song,
      mixerMap,
      startSec: plan.startSec,
      endSec: plan.endSec,
      speed,
      transpose,
      sampleRate: VIDEO_EXPORT_AUDIO_SAMPLE_RATE,
    });
  }

  throwIfAborted(signal);

  onProgress({
    phase: 'video',
    percent: 14,
    currentFrame: 0,
    totalFrames: plan.totalFrames,
    statusText: 'Preparando codificador MP4...',
  });

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: videoCodecChoice.candidate.muxerCodec,
      width,
      height,
      frameRate: fps,
    },
    ...(audioCodecChoice
      ? {
          audio: {
            codec: audioCodecChoice.candidate.muxerCodec,
            numberOfChannels: 2,
            sampleRate: VIDEO_EXPORT_AUDIO_SAMPLE_RATE,
          },
        }
      : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(videoCodecChoice.config);

  let audioEncoder: AudioEncoder | null = null;
  if (audioCodecChoice && renderedAudio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        muxer.addAudioChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure(audioCodecChoice.config);
  }

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;

  const isBand = model === 'band';

  try {
    // Encode audio chunks cleanly in 4096-sample blocks first (super fast offline)
    if (audioEncoder && renderedAudio) {
      const sampleRate = renderedAudio.sampleRate;
      const totalSamples = renderedAudio.length;
      const leftChannel = renderedAudio.getChannelData(0);
      const rightChannel = renderedAudio.numberOfChannels > 1
        ? renderedAudio.getChannelData(1)
        : leftChannel;
      const chunkFrames = 4096;

      for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
        throwIfAborted(signal);
        if (encoderError) throw encoderError;

        const count = Math.min(chunkFrames, totalSamples - offset);
        // f32-planar layout: [L0..Ln, R0..Rn]
        const planar = new Float32Array(count * 2);
        planar.set(leftChannel.subarray(offset, offset + count), 0);
        planar.set(rightChannel.subarray(offset, offset + count), count);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: planar,
        });

        audioEncoder.encode(audioData);
        audioData.close();

        if (audioEncoder.encodeQueueSize > 16) {
          await delayMs(4);
        }
      }
    }

    // Prime the off-screen visualizer at exact startSec (2 frames so ResizeObserver + camera snap settle)
    setStageSongTime(plan.startSec);
    await waitNextFrame();
    await waitNextFrame();

    // Phase 2: Step frame-by-frame deterministically and encode video frames (14% -> 92%)
    const keyFrameInterval = Math.max(15, fps * 2);

    for (let frameIdx = 0; frameIdx < plan.totalFrames; frameIdx++) {
      throwIfAborted(signal);
      if (encoderError) throw encoderError;

      const songTime = getSongTimeForExportFrame(plan, frameIdx, speed);
      setStageSongTime(songTime);
      await waitNextFrame();

      compositeStageToCanvas(stageElement, compositeCanvas, isBand);

      const timestampUs = frameIdx * plan.frameDurationUs;
      const frame = new VideoFrame(compositeCanvas, {
        timestamp: timestampUs,
        duration: plan.frameDurationUs,
      });

      const isKeyFrame = frameIdx === 0 || frameIdx % keyFrameInterval === 0;
      videoEncoder.encode(frame, { keyFrame: isKeyFrame });
      frame.close();

      while (videoEncoder.encodeQueueSize > 8) {
        throwIfAborted(signal);
        await delayMs(6);
      }

      if (frameIdx === 0 || frameIdx === plan.totalFrames - 1 || frameIdx % 3 === 0) {
        const ratio = (frameIdx + 1) / plan.totalFrames;
        const percent = Math.min(92, Math.round(14 + ratio * 78));
        onProgress({
          phase: 'video',
          percent,
          currentFrame: frameIdx + 1,
          totalFrames: plan.totalFrames,
          statusText: `Renderizando vídeo MP4 (${frameIdx + 1} / ${plan.totalFrames} quadros)...`,
        });
      }
    }

    throwIfAborted(signal);

    // Phase 3: Flush encoders & finalize ISO-BMFF MP4 container (92% -> 100%)
    onProgress({
      phase: 'muxing',
      percent: 95,
      currentFrame: plan.totalFrames,
      totalFrames: plan.totalFrames,
      statusText: 'Finalizando arquivo MP4...',
    });

    await videoEncoder.flush();
    if (audioEncoder) {
      await audioEncoder.flush();
    }
    if (encoderError) throw encoderError;

    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const filename = buildMp4Filename(song.name, model);

    onProgress({
      phase: 'done',
      percent: 100,
      currentFrame: plan.totalFrames,
      totalFrames: plan.totalFrames,
      statusText: 'Vídeo MP4 pronto! Download iniciado.',
    });

    return {
      blob,
      filename,
      sizeBytes: blob.size,
      durationSec: plan.clipDurationSec,
      videoCodec: videoCodecChoice.candidate.muxerCodec,
      audioCodec: audioCodecChoice?.candidate.muxerCodec ?? null,
    };
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Safe cleanup
    }
    try {
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // Safe cleanup
    }
  }
}
