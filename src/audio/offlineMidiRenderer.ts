import type { InstrumentFamily, ParsedMidiSong, TrackMixerState } from '../types/midi';
import { isTrackAudible, transposeMidiNote } from '../utils/midiLogic';
import { VIDEO_EXPORT_AUDIO_SAMPLE_RATE } from '../utils/videoExportLogic';

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface VoicePreset {
  type: OscillatorType;
  secondHarmonicGain: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  gainScale: number;
  filterHz: number;
}

function getVoicePreset(programNumber: number, family: InstrumentFamily): VoicePreset {
  if (programNumber === 4 || programNumber === 5) {
    return {
      type: 'sine',
      secondHarmonicGain: 0.25,
      attack: 0.005,
      decay: 0.55,
      sustain: 0.28,
      release: 0.32,
      gainScale: 0.24,
      filterHz: 3200,
    };
  }
  if (programNumber === 6 || programNumber === 7) {
    return {
      type: 'sawtooth',
      secondHarmonicGain: 0.15,
      attack: 0.002,
      decay: 0.26,
      sustain: 0.1,
      release: 0.12,
      gainScale: 0.15,
      filterHz: 4200,
    };
  }

  switch (family) {
    case 'bass':
      return {
        type: 'triangle',
        secondHarmonicGain: 0.22,
        attack: 0.008,
        decay: 0.22,
        sustain: 0.58,
        release: 0.16,
        gainScale: 0.28,
        filterHz: 1100,
      };
    case 'strings':
    case 'ensemble':
    case 'synth-pad':
      return {
        type: 'sawtooth',
        secondHarmonicGain: 0.18,
        attack: 0.12,
        decay: 0.25,
        sustain: 0.68,
        release: 0.35,
        gainScale: 0.13,
        filterHz: 2200,
      };
    case 'organ':
      return {
        type: 'sine',
        secondHarmonicGain: 0.35,
        attack: 0.012,
        decay: 0.08,
        sustain: 0.82,
        release: 0.12,
        gainScale: 0.19,
        filterHz: 3000,
      };
    case 'brass':
    case 'synth-lead':
    case 'reed':
      return {
        type: 'sawtooth',
        secondHarmonicGain: 0.15,
        attack: 0.018,
        decay: 0.16,
        sustain: 0.58,
        release: 0.18,
        gainScale: 0.15,
        filterHz: 2800,
      };
    case 'guitar':
    case 'chromatic':
      return {
        type: 'triangle',
        secondHarmonicGain: 0.28,
        attack: 0.004,
        decay: 0.36,
        sustain: 0.18,
        release: 0.24,
        gainScale: 0.2,
        filterHz: 3400,
      };
    case 'pipe':
      return {
        type: 'sine',
        secondHarmonicGain: 0.12,
        attack: 0.045,
        decay: 0.14,
        sustain: 0.72,
        release: 0.2,
        gainScale: 0.2,
        filterHz: 2600,
      };
    case 'piano':
    default:
      return {
        type: 'triangle',
        secondHarmonicGain: 0.26,
        attack: 0.005,
        decay: 0.55,
        sustain: 0.22,
        release: 0.32,
        gainScale: 0.22,
        filterHz: 3600,
      };
  }
}

function createNoiseBuffer(ctx: OfflineAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.35);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic PRNG noise so offline rendering is consistent
  let seed = 0x12345678;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  return buffer;
}

function schedulePercussionNote(
  ctx: OfflineAudioContext,
  noiseBuffer: AudioBuffer,
  destination: AudioNode,
  midiNote: number,
  startTime: number,
  velocity: number
): void {
  const v = Math.max(0.05, Math.min(1, velocity));

  if (midiNote === 35 || midiNote === 36) {
    // Punchy Kick Drum
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.09);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.62 * v, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);

    osc.connect(gain);
    gain.connect(destination);
    osc.start(startTime);
    osc.stop(startTime + 0.25);
    return;
  }

  if (midiNote === 38 || midiNote === 40 || midiNote === 39) {
    // Crisp Snare / Clap (noise + body tone)
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    filter.Q.value = 0.8;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, startTime);
    nGain.gain.linearRampToValueAtTime(0.32 * v, startTime + 0.003);
    nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.15);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(destination);
    noise.start(startTime);
    noise.stop(startTime + 0.16);

    const tone = ctx.createOscillator();
    const tGain = ctx.createGain();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(195, startTime);
    tone.frequency.exponentialRampToValueAtTime(110, startTime + 0.08);
    tGain.gain.setValueAtTime(0.22 * v, startTime);
    tGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.11);
    tone.connect(tGain);
    tGain.connect(destination);
    tone.start(startTime);
    tone.stop(startTime + 0.12);
    return;
  }

  // Toms
  if (midiNote >= 41 && midiNote <= 50 && midiNote !== 42 && midiNote !== 44 && midiNote !== 46 && midiNote !== 49) {
    const tomFreq = 85 + (midiNote - 41) * 14;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(tomFreq * 1.45, startTime);
    osc.frequency.exponentialRampToValueAtTime(tomFreq, startTime + 0.12);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.38 * v, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.22);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(startTime);
    osc.stop(startTime + 0.23);
    return;
  }

  // Hi-hat / Crash / Ride metallic filtered noise
  const isCrashOrOpen = midiNote === 46 || midiNote === 49 || midiNote === 51 || midiNote === 57;
  const decaySec = isCrashOrOpen ? 0.26 : 0.065;
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = isCrashOrOpen ? 5200 : 7400;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(0.18 * v, startTime + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);

  noise.connect(hp);
  hp.connect(gain);
  gain.connect(destination);
  noise.start(startTime);
  noise.stop(startTime + decaySec + 0.01);
}

/**
 * Renders the exact [startSec, endSec] MIDI segment into a stereo AudioBuffer
 * completely offline (silent, faster than real-time) respecting mixer volumes,
 * mute/solo, speed, transposition, and per-channel instruments.
 */
export async function renderMidiSegmentOffline(options: {
  song: ParsedMidiSong;
  mixerMap: Record<string, TrackMixerState>;
  startSec: number;
  endSec: number;
  speed: number;
  transpose: number;
  sampleRate?: number;
}): Promise<AudioBuffer> {
  const {
    song,
    mixerMap,
    startSec,
    endSec,
    speed,
    transpose,
    sampleRate = VIDEO_EXPORT_AUDIO_SAMPLE_RATE,
  } = options;

  const safeSpeed = Math.max(0.25, Math.min(2.0, speed));
  const clipDurationSec = Math.max(0.5, (endSec - startSec) / safeSpeed);
  const frameCount = Math.max(1, Math.ceil(clipDurationSec * sampleRate));

  const ctx = new OfflineAudioContext(2, frameCount, sampleRate);

  // Master compressor + gain to prevent clipping across multi-track chords
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.knee.value = 12;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.14;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.88;
  masterGain.connect(compressor);
  compressor.connect(ctx.destination);

  const noiseBuffer = createNoiseBuffer(ctx);

  for (let trackIndex = 0; trackIndex < song.tracks.length; trackIndex++) {
    const track = song.tracks[trackIndex];
    if (!isTrackAudible(track.id, mixerMap)) continue;

    const mixerState = mixerMap[track.id];
    const volume = mixerState ? Math.max(0, Math.min(1, mixerState.volume)) : 0.82;
    if (volume <= 0.001) continue;

    // Subtle stereo spread across tracks for lush studio separation
    const panner = ctx.createStereoPanner();
    const pan =
      track.isPercussion || track.family === 'bass'
        ? 0
        : ((trackIndex % 5) - 2) * 0.14;
    panner.pan.value = pan;

    const trackGain = ctx.createGain();
    trackGain.gain.value = volume;
    trackGain.connect(panner);
    panner.connect(masterGain);

    if (track.isPercussion) {
      for (const note of track.notes) {
        if (note.time < startSec - 0.01) continue;
        if (note.time >= endSec) break;
        const offsetReal = Math.max(0, (note.time - startSec) / safeSpeed);
        if (offsetReal >= clipDurationSec) continue;
        schedulePercussionNote(ctx, noiseBuffer, trackGain, note.midi, offsetReal, note.velocity);
      }
      continue;
    }

    const preset = getVoicePreset(track.programNumber, track.family);
    const trackFilter = ctx.createBiquadFilter();
    trackFilter.type = 'lowpass';
    trackFilter.frequency.value = preset.filterHz;
    trackFilter.connect(trackGain);

    for (const note of track.notes) {
      const noteEnd = note.time + Math.max(note.duration, 0.04);
      if (noteEnd <= startSec) continue;
      if (note.time >= endSec) break;

      const clippedStartSong = Math.max(note.time, startSec);
      const clippedEndSong = Math.min(noteEnd, endSec);
      const offsetReal = Math.max(0, (clippedStartSong - startSec) / safeSpeed);
      const durationReal = Math.max(0.03, (clippedEndSong - clippedStartSong) / safeSpeed);
      if (offsetReal >= clipDurationSec) continue;

      const transposedMidi = transposeMidiNote(note.midi, transpose, false);
      const freq = midiToFrequency(transposedMidi);
      const peakGain = Math.max(0.01, Math.min(1, note.velocity)) * preset.gainScale;

      const env = ctx.createGain();
      const attackEnd = offsetReal + Math.min(preset.attack, durationReal * 0.45);
      const decayEnd = Math.min(offsetReal + durationReal, attackEnd + preset.decay);
      const sustainLevel = Math.max(0.0005, peakGain * preset.sustain);
      const releaseEnd = Math.min(clipDurationSec, offsetReal + durationReal + preset.release);

      env.gain.setValueAtTime(0.0001, offsetReal);
      env.gain.linearRampToValueAtTime(peakGain, attackEnd);
      if (decayEnd > attackEnd) {
        env.gain.exponentialRampToValueAtTime(sustainLevel, decayEnd);
      }
      env.gain.setValueAtTime(sustainLevel, offsetReal + durationReal);
      env.gain.exponentialRampToValueAtTime(0.0001, Math.max(offsetReal + durationReal + 0.01, releaseEnd));

      const osc = ctx.createOscillator();
      osc.type = preset.type;
      osc.frequency.setValueAtTime(freq, offsetReal);
      osc.connect(env);

      // Warm subtle upper octave harmonic for richer tone
      let harmonicOsc: OscillatorNode | null = null;
      if (preset.secondHarmonicGain > 0 && freq * 2 < sampleRate * 0.42) {
        harmonicOsc = ctx.createOscillator();
        const hGain = ctx.createGain();
        harmonicOsc.type = 'sine';
        harmonicOsc.frequency.setValueAtTime(freq * 2, offsetReal);
        hGain.gain.value = preset.secondHarmonicGain;
        harmonicOsc.connect(hGain);
        hGain.connect(env);
      }

      env.connect(trackFilter);

      const stopAt = Math.min(clipDurationSec + 0.02, releaseEnd + 0.015);
      osc.start(offsetReal);
      osc.stop(stopAt);
      if (harmonicOsc) {
        harmonicOsc.start(offsetReal);
        harmonicOsc.stop(stopAt);
      }
    }
  }

  return ctx.startRendering();
}
