import * as Tone from 'tone';
import type {
  InstrumentFamily,
  MidiTrackData,
  ParsedMidiSong,
  TrackMixerState,
} from '../types/midi';
import { getGmInstrumentName, getInstrumentFamily } from '../utils/generalMidi';
import { clampSpeed, clampTranspose, isTrackAudible, transposeMidiNote } from '../utils/midiLogic';

interface TrackAudioChannel {
  track: MidiTrackData;
  gain: Tone.Gain;
  synth: Tone.PolySynth | null;
  kickSynth: Tone.MembraneSynth | null;
  snareSynth: Tone.NoiseSynth | null;
  hatSynth: Tone.MetalSynth | null;
  nextNoteIndex: number;
}

function createSynthForProgram(
  programNumber: number,
  family: InstrumentFamily,
  destination: Tone.Gain
): Tone.PolySynth {
  // Specific iconic GM program voicings
  if (programNumber === 4 || programNumber === 5) {
    // Electric Piano 1 & 2 (Rhodes / DX tine warmth)
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sine2' },
      envelope: { attack: 0.005, decay: 0.9, sustain: 0.28, release: 0.55 },
    });
    synth.maxPolyphony = 20;
    synth.volume.value = -2;
    synth.connect(destination);
    return synth;
  }

  if (programNumber === 6 || programNumber === 7) {
    // Harpsichord / Clavi (bright plucked attack)
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sawtooth6' },
      envelope: { attack: 0.002, decay: 0.32, sustain: 0.08, release: 0.14 },
    });
    synth.maxPolyphony = 16;
    synth.volume.value = -6;
    synth.connect(destination);
    return synth;
  }

  if (programNumber === 38 || programNumber === 39) {
    // Synth Bass 1 & 2
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sawtooth4' },
      envelope: { attack: 0.005, decay: 0.22, sustain: 0.5, release: 0.14 },
    });
    synth.maxPolyphony = 8;
    synth.volume.value = -5;
    synth.connect(destination);
    return synth;
  }

  if (programNumber === 80) {
    // Lead 1 (square)
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'square4' },
      envelope: { attack: 0.01, decay: 0.16, sustain: 0.65, release: 0.18 },
    });
    synth.maxPolyphony = 12;
    synth.volume.value = -7;
    synth.connect(destination);
    return synth;
  }

  switch (family) {
    case 'bass': {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.008, decay: 0.25, sustain: 0.55, release: 0.18 },
      });
      synth.maxPolyphony = 8;
      synth.connect(destination);
      return synth;
    }
    case 'strings':
    case 'ensemble':
    case 'synth-pad': {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'fatsawtooth', count: 2, spread: 18 },
        envelope: { attack: 0.14, decay: 0.3, sustain: 0.72, release: 0.45 },
      });
      synth.maxPolyphony = 16;
      synth.volume.value = -7;
      synth.connect(destination);
      return synth;
    }
    case 'organ': {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine4' },
        envelope: { attack: 0.015, decay: 0.1, sustain: 0.85, release: 0.14 },
      });
      synth.maxPolyphony = 14;
      synth.volume.value = -4;
      synth.connect(destination);
      return synth;
    }
    case 'brass':
    case 'synth-lead':
    case 'reed': {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sawtooth4' },
        envelope: { attack: 0.02, decay: 0.18, sustain: 0.6, release: 0.2 },
      });
      synth.maxPolyphony = 12;
      synth.volume.value = -6;
      synth.connect(destination);
      return synth;
    }
    case 'guitar':
    case 'chromatic': {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle4' },
        envelope: { attack: 0.004, decay: 0.42, sustain: 0.15, release: 0.28 },
      });
      synth.maxPolyphony = 14;
      synth.volume.value = -3;
      synth.connect(destination);
      return synth;
    }
    case 'pipe': {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine' },
        envelope: { attack: 0.05, decay: 0.15, sustain: 0.75, release: 0.22 },
      });
      synth.maxPolyphony = 10;
      synth.volume.value = -4;
      synth.connect(destination);
      return synth;
    }
    case 'piano':
    default: {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.005, decay: 0.65, sustain: 0.22, release: 0.42 },
      });
      synth.maxPolyphony = 24;
      synth.volume.value = -2;
      synth.connect(destination);
      return synth;
    }
  }
}

export class MidiAudioEngine {
  private masterLimiter: Tone.Limiter | null = null;
  private masterGain: Tone.Gain | null = null;
  private previewSynth: Tone.PolySynth | null = null;
  private channels: Map<string, TrackAudioChannel> = new Map();

  private song: ParsedMidiSong | null = null;
  private mixerMap: Record<string, TrackMixerState> = {};
  private speed = 1.0;
  private transpose = 0;

  private isPlaying = false;
  private songTime = 0; // current position in original MIDI seconds
  private lastTickPerfMs = 0;
  private schedulerTimer: number | null = null;
  private onEndedCallback: (() => void) | null = null;

  private readonly LOOKAHEAD_SECONDS = 0.12;
  private readonly SCHEDULER_INTERVAL_MS = 25;

  private ensureAudioGraph(): void {
    if (this.masterLimiter && this.masterGain && this.previewSynth) return;

    this.masterLimiter = new Tone.Limiter(-1.5).toDestination();
    this.masterGain = new Tone.Gain(0.85).connect(this.masterLimiter);

    this.previewSynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle8' },
      envelope: { attack: 0.004, decay: 0.55, sustain: 0.25, release: 0.4 },
    });
    this.previewSynth.maxPolyphony = 18;
    this.previewSynth.volume.value = -2;
    this.previewSynth.connect(this.masterGain);
  }

  public async ensureStarted(): Promise<void> {
    this.ensureAudioGraph();
    if (Tone.getContext().state !== 'running') {
      await Tone.start();
    }
  }

  public setOnEnded(cb: (() => void) | null): void {
    this.onEndedCallback = cb;
  }

  public loadSong(song: ParsedMidiSong | null, initialMixer: Record<string, TrackMixerState>): void {
    this.stop();
    this.disposeChannels();
    this.song = song;
    this.mixerMap = { ...initialMixer };
    this.songTime = 0;

    if (!song) return;
    this.ensureAudioGraph();
    if (!this.masterGain) return;

    for (const track of song.tracks) {
      const gain = new Tone.Gain(0).connect(this.masterGain);
      const channel: TrackAudioChannel = {
        track,
        gain,
        synth: null,
        kickSynth: null,
        snareSynth: null,
        hatSynth: null,
        nextNoteIndex: 0,
      };

      if (track.isPercussion) {
        this.attachPercussionSynths(channel);
      } else {
        channel.synth = createSynthForProgram(track.programNumber, track.family, gain);
      }

      this.channels.set(track.id, channel);
    }

    this.applyMixerGains(true);
  }

  private attachPercussionSynths(channel: TrackAudioChannel): void {
    channel.kickSynth = new Tone.MembraneSynth({
      pitchDecay: 0.04,
      octaves: 5,
      envelope: { attack: 0.002, decay: 0.22, sustain: 0.01, release: 0.18 },
    }).connect(channel.gain);

    channel.snareSynth = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.002, decay: 0.14, sustain: 0 },
    }).connect(channel.gain);
    channel.snareSynth.volume.value = -8;

    channel.hatSynth = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.06, release: 0.02 },
      harmonicity: 5.1,
      modulationIndex: 28,
      resonance: 3500,
      octaves: 1.4,
    }).connect(channel.gain);
    channel.hatSynth.volume.value = -14;
  }

  /**
   * Hot-swaps a track's instrument synth live (even during playback) without restarting the song.
   */
  public updateTrackInstrument(
    trackId: string,
    programNumber: number,
    isPercussion: boolean
  ): void {
    const channel = this.channels.get(trackId);
    if (!channel) return;

    const clampedProgram = Math.max(0, Math.min(127, Math.floor(programNumber)));
    const nextFamily = getInstrumentFamily(clampedProgram, isPercussion);
    const nextName = getGmInstrumentName(clampedProgram, isPercussion);

    // Dispose previous instrument voices on this channel cleanly
    try {
      channel.synth?.releaseAll(Tone.now());
      channel.synth?.dispose();
      channel.kickSynth?.dispose();
      channel.snareSynth?.dispose();
      channel.hatSynth?.dispose();
    } catch {
      // Safe cleanup
    }

    channel.synth = null;
    channel.kickSynth = null;
    channel.snareSynth = null;
    channel.hatSynth = null;

    channel.track = {
      ...channel.track,
      programNumber: clampedProgram,
      isPercussion,
      instrumentName: nextName,
      family: nextFamily,
    };

    if (isPercussion) {
      this.attachPercussionSynths(channel);
    } else {
      channel.synth = createSynthForProgram(clampedProgram, nextFamily, channel.gain);
    }
  }

  public updateMixer(mixerMap: Record<string, TrackMixerState>): void {
    this.mixerMap = { ...mixerMap };
    this.applyMixerGains(false);
  }

  private applyMixerGains(immediate: boolean): void {
    const now = Tone.now();
    for (const [trackId, channel] of this.channels.entries()) {
      const state = this.mixerMap[trackId];
      const audible = isTrackAudible(trackId, this.mixerMap);
      const targetGain = audible && state ? Math.max(0, Math.min(1, state.volume)) : 0;

      if (immediate) {
        channel.gain.gain.setValueAtTime(targetGain, now);
      } else {
        channel.gain.gain.rampTo(targetGain, 0.025);
      }
    }
  }

  public setSpeed(newSpeed: number): void {
    const clamped = clampSpeed(newSpeed);
    if (this.isPlaying) {
      // Advance songTime cleanly before applying new rate
      this.syncSongTime();
    }
    this.speed = clamped;
  }

  public setTranspose(semitones: number): void {
    const clamped = clampTranspose(semitones);
    if (clamped === this.transpose) return;
    this.transpose = clamped;

    // Release active pitched voices cleanly so transposition feels instantaneous without clashing intervals
    if (this.isPlaying) {
      this.releaseAllPlaybackVoices();
    }
  }

  public async play(): Promise<void> {
    if (!this.song) return;
    await this.ensureStarted();

    if (this.songTime >= this.song.duration - 0.02) {
      this.songTime = 0;
    }

    this.alignTrackCursors(this.songTime);
    this.isPlaying = true;
    this.lastTickPerfMs = performance.now();

    this.scheduleLoop();
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
    }
    this.schedulerTimer = window.setInterval(() => this.scheduleLoop(), this.SCHEDULER_INTERVAL_MS);
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.syncSongTime();
    this.isPlaying = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.releaseAllPlaybackVoices();
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.songTime = 0;
    this.alignTrackCursors(0);
    this.releaseAllPlaybackVoices();
  }

  public seek(targetSeconds: number): void {
    if (!this.song) return;
    const clamped = Math.max(0, Math.min(this.song.duration, targetSeconds));
    this.songTime = clamped;
    this.lastTickPerfMs = performance.now();
    this.releaseAllPlaybackVoices();
    this.alignTrackCursors(clamped);
  }

  public getSongTime(): number {
    if (!this.song) return 0;
    if (!this.isPlaying) return this.songTime;
    const elapsedRealSec = Math.max(0, (performance.now() - this.lastTickPerfMs) / 1000);
    return Math.min(this.song.duration, this.songTime + elapsedRealSec * this.speed);
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  private syncSongTime(): void {
    if (!this.song) return;
    const nowPerf = performance.now();
    const elapsedRealSec = Math.max(0, (nowPerf - this.lastTickPerfMs) / 1000);
    this.songTime = Math.min(this.song.duration, this.songTime + elapsedRealSec * this.speed);
    this.lastTickPerfMs = nowPerf;
  }

  private alignTrackCursors(timeSec: number): void {
    for (const channel of this.channels.values()) {
      const notes = channel.track.notes;
      let idx = 0;
      while (idx < notes.length && notes[idx].time < timeSec - 0.005) {
        idx++;
      }
      channel.nextNoteIndex = idx;
    }
  }

  private scheduleLoop(): void {
    if (!this.isPlaying || !this.song) return;

    this.syncSongTime();
    const currentSongSec = this.songTime;
    const windowEndSongSec = currentSongSec + this.LOOKAHEAD_SECONDS * this.speed;
    const audioNow = Tone.now();

    for (const channel of this.channels.values()) {
      const notes = channel.track.notes;
      const audible = isTrackAudible(channel.track.id, this.mixerMap);

      while (
        channel.nextNoteIndex < notes.length &&
        notes[channel.nextNoteIndex].time <= windowEndSongSec
      ) {
        const note = notes[channel.nextNoteIndex];
        channel.nextNoteIndex++;

        if (!audible) continue;

        const songOffset = Math.max(0, note.time - currentSongSec);
        const realDelay = songOffset / this.speed;
        const scheduleAt = audioNow + realDelay + 0.005;
        const realDuration = Math.max(0.03, note.duration / this.speed);

        if (channel.track.isPercussion) {
          this.triggerPercussion(channel, note.midi, scheduleAt, note.velocity);
        } else if (channel.synth) {
          const transposed = transposeMidiNote(note.midi, this.transpose, false);
          const freq = Tone.Frequency(transposed, 'midi').toFrequency();
          try {
            channel.synth.triggerAttackRelease(freq, realDuration, scheduleAt, note.velocity * 0.85);
          } catch {
            // Protect against browser audio context suspension edge cases
          }
        }
      }
    }

    if (currentSongSec >= this.song.duration) {
      this.stop();
      if (this.onEndedCallback) {
        this.onEndedCallback();
      }
    }
  }

  private triggerPercussion(
    channel: TrackAudioChannel,
    midiNote: number,
    time: number,
    velocity: number
  ): void {
    try {
      // GM Drum Map essentials
      if (midiNote === 35 || midiNote === 36) {
        channel.kickSynth?.triggerAttackRelease('C1', '8n', time, velocity);
      } else if (midiNote === 38 || midiNote === 40 || midiNote === 39) {
        channel.snareSynth?.triggerAttackRelease('16n', time, velocity * 0.8);
      } else {
        channel.hatSynth?.triggerAttackRelease(280, '32n', time, velocity * 0.5);
      }
    } catch {
      // Ignore scheduling collisions on dense drum rolls
    }
  }

  private releaseAllPlaybackVoices(): void {
    const now = Tone.now();
    for (const channel of this.channels.values()) {
      try {
        channel.synth?.releaseAll(now);
      } catch {
        // Ignore if synth was not active
      }
    }
  }

  public async triggerManualNoteDown(midiNote: number, velocity = 0.82): Promise<void> {
    await this.ensureStarted();
    if (!this.previewSynth) return;
    const freq = Tone.Frequency(midiNote, 'midi').toFrequency();
    try {
      this.previewSynth.triggerAttack(freq, Tone.now(), velocity);
    } catch {
      // Ignore duplicate voice errors
    }
  }

  public triggerManualNoteUp(midiNote: number): void {
    if (!this.previewSynth) return;
    const freq = Tone.Frequency(midiNote, 'midi').toFrequency();
    try {
      this.previewSynth.triggerRelease(freq, Tone.now());
    } catch {
      // Ignore if note not active
    }
  }

  private disposeChannels(): void {
    for (const channel of this.channels.values()) {
      try {
        channel.synth?.dispose();
        channel.kickSynth?.dispose();
        channel.snareSynth?.dispose();
        channel.hatSynth?.dispose();
        channel.gain.dispose();
      } catch {
        // Safe cleanup
      }
    }
    this.channels.clear();
  }

  public dispose(): void {
    this.stop();
    this.disposeChannels();
    try {
      this.previewSynth?.dispose();
      this.masterGain?.dispose();
      this.masterLimiter?.dispose();
    } catch {
      // Safe cleanup
    }
    this.previewSynth = null;
    this.masterGain = null;
    this.masterLimiter = null;
  }
}
