import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Upload, X } from 'lucide-react';
import { MidiAudioEngine } from './audio/MidiAudioEngine';
import { CollectionPanel } from './components/CollectionPanel';
import { PianoKeyboard } from './components/PianoKeyboard';
import { TopBar, type StudioTab } from './components/TopBar';
import { TrackMixer } from './components/TrackMixer';
import { TransportBar } from './components/TransportBar';
import {
  deleteSongRecord,
  listSavedSongs,
  renameSongRecord,
  saveSongRecord,
} from './services/collectionStorage';
import type {
  ActiveNoteSignal,
  ParsedMidiSong,
  SavedSongRecord,
  TrackMixerState,
} from './types/midi';
import { generateDemoMidiBytes } from './utils/demoMidi';
import {
  COMPUTER_KEY_TO_MIDI,
  base64ToUint8Array,
  clampSpeed,
  clampTranspose,
  computeActiveNotesAtTime,
  createInitialMixerState,
  midiToNoteName,
  parseMidiBytes,
  uint8ArrayToBase64,
  updateTrackInstrument,
} from './utils/midiLogic';

const MANUAL_KEY_COLOR = '#F59E0B';

export default function App() {
  const engineRef = useRef<MidiAudioEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const dragDepthRef = useRef(0);
  const pressedComputerKeysRef = useRef<Set<string>>(new Set());

  const [activeTab, setActiveTab] = useState<StudioTab>('studio');
  const [song, setSong] = useState<ParsedMidiSong | null>(null);
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null);
  const [mixerMap, setMixerMap] = useState<Record<string, TrackMixerState>>({});

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(1.0);
  const [transpose, setTranspose] = useState(0);

  const [manualActiveMidis, setManualActiveMidis] = useState<Set<number>>(() => new Set());
  const [pcKeyboardEnabled, setPcKeyboardEnabled] = useState(true);

  const [savedSongs, setSavedSongs] = useState<SavedSongRecord[]>([]);
  const [justSaved, setJustSaved] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Initialize Audio Engine once
  useEffect(() => {
    const engine = new MidiAudioEngine();
    engine.setOnEnded(() => {
      setIsPlaying(false);
      setCurrentTime(0);
    });
    engineRef.current = engine;

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Load saved collection from IndexedDB on mount
  useEffect(() => {
    let mounted = true;
    listSavedSongs()
      .then((records) => {
        if (mounted) setSavedSongs(records);
      })
      .catch(() => {
        // Keep empty list gracefully
      });
    return () => {
      mounted = false;
    };
  }, []);

  // 60fps playhead loop while playing
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = () => {
      const engine = engineRef.current;
      if (engine && engine.getIsPlaying()) {
        setCurrentTime(engine.getSongTime());
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying]);

  // Helper to load parsed song into studio + audio engine
  const applyLoadedSong = useCallback(
    (
      parsed: ParsedMidiSong,
      options?: {
        savedId?: string | null;
        mixerOverride?: Record<string, TrackMixerState>;
        speedOverride?: number;
        transposeOverride?: number;
      }
    ) => {
      const nextMixer = options?.mixerOverride ?? createInitialMixerState(parsed.tracks);
      const nextSpeed = clampSpeed(options?.speedOverride ?? 1.0);
      const nextTranspose = clampTranspose(options?.transposeOverride ?? 0);

      setSong(parsed);
      setActiveSavedId(options?.savedId ?? null);
      setMixerMap(nextMixer);
      setSpeed(nextSpeed);
      setTranspose(nextTranspose);
      setIsPlaying(false);
      setCurrentTime(0);
      setErrorMessage(null);
      setJustSaved(false);
      setActiveTab('studio');

      const engine = engineRef.current;
      if (engine) {
        engine.loadSong(parsed, nextMixer);
        engine.setSpeed(nextSpeed);
        engine.setTranspose(nextTranspose);
      }
    },
    []
  );

  const handleLoadFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.mid') && !lower.endsWith('.midi')) {
        setErrorMessage('Formato inválido. Selecione um arquivo com extensão .mid ou .midi.');
        return;
      }

      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const parsed = parseMidiBytes(bytes, file.name);
        if (parsed.tracks.length === 0) {
          setErrorMessage('O arquivo MIDI não contém notas reproduzíveis.');
          return;
        }
        applyLoadedSong(parsed);
      } catch {
        setErrorMessage('Não foi possível ler o arquivo MIDI. Verifique se o arquivo não está corrompido.');
      }
    },
    [applyLoadedSong]
  );

  const handleLoadExample = useCallback(() => {
    try {
      const demoBytes = generateDemoMidiBytes();
      const parsed = parseMidiBytes(demoBytes, 'Noturno Urbano em Lá Menor');
      applyLoadedSong(parsed);
    } catch {
      setErrorMessage('Erro ao gerar a música de exemplo.');
    }
  }, [applyLoadedSong]);

  const handleImportClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        void handleLoadFile(file);
      }
      e.target.value = '';
    },
    [handleLoadFile]
  );

  // Playback Controls
  const handlePlayPause = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || !song) return;

    if (isPlaying) {
      engine.pause();
      setIsPlaying(false);
      setCurrentTime(engine.getSongTime());
    } else {
      await engine.play();
      setIsPlaying(true);
    }
  }, [isPlaying, song]);

  const handleStop = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.stop();
    setIsPlaying(false);
    setCurrentTime(0);
  }, []);

  const handleSeek = useCallback((timeSec: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.seek(timeSec);
    setCurrentTime(timeSec);
  }, []);

  const handleSpeedChange = useCallback((nextSpeed: number) => {
    const clamped = clampSpeed(nextSpeed);
    setSpeed(clamped);
    engineRef.current?.setSpeed(clamped);
  }, []);

  const handleTransposeChange = useCallback((semitones: number) => {
    const clamped = clampTranspose(semitones);
    setTranspose(clamped);
    engineRef.current?.setTranspose(clamped);
  }, []);

  // Mixer Controls
  const updateMixerState = useCallback(
    (updater: (prev: Record<string, TrackMixerState>) => Record<string, TrackMixerState>) => {
      setMixerMap((prev) => {
        const next = updater(prev);
        engineRef.current?.updateMixer(next);
        return next;
      });
    },
    []
  );

  const handleToggleMute = useCallback(
    (trackId: string) => {
      updateMixerState((prev) => {
        const current = prev[trackId];
        if (!current) return prev;
        return {
          ...prev,
          [trackId]: { ...current, muted: !current.muted },
        };
      });
    },
    [updateMixerState]
  );

  const handleToggleSolo = useCallback(
    (trackId: string) => {
      updateMixerState((prev) => {
        const current = prev[trackId];
        if (!current) return prev;
        return {
          ...prev,
          [trackId]: { ...current, solo: !current.solo },
        };
      });
    },
    [updateMixerState]
  );

  const handleTogglePianoVisible = useCallback(
    (trackId: string) => {
      updateMixerState((prev) => {
        const current = prev[trackId];
        if (!current) return prev;
        return {
          ...prev,
          [trackId]: { ...current, visibleOnPiano: !current.visibleOnPiano },
        };
      });
    },
    [updateMixerState]
  );

  const handleVolumeChange = useCallback(
    (trackId: string, volume: number) => {
      updateMixerState((prev) => {
        const current = prev[trackId];
        if (!current) return prev;
        return {
          ...prev,
          [trackId]: { ...current, volume: Math.max(0, Math.min(1, volume)) },
        };
      });
    },
    [updateMixerState]
  );

  const handleSetAllPianoVisible = useCallback(
    (visible: boolean) => {
      updateMixerState((prev) => {
        const next: Record<string, TrackMixerState> = {};
        for (const [id, st] of Object.entries(prev)) {
          next[id] = { ...st, visibleOnPiano: visible };
        }
        return next;
      });
    },
    [updateMixerState]
  );

  const handleTrackInstrumentChange = useCallback(
    (trackId: string, programNumber: number, isPercussion: boolean) => {
      setSong((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tracks: updateTrackInstrument(prev.tracks, trackId, programNumber, isPercussion),
        };
      });
      engineRef.current?.updateTrackInstrument(trackId, programNumber, isPercussion);
      setJustSaved(false);
    },
    []
  );

  // Manual Piano Key Playing (Mouse / Touch / PC Keyboard)
  const handleManualKeyDown = useCallback((midi: number) => {
    setManualActiveMidis((prev) => {
      if (prev.has(midi)) return prev;
      const next = new Set(prev);
      next.add(midi);
      return next;
    });
    void engineRef.current?.triggerManualNoteDown(midi, 0.82);
  }, []);

  const handleManualKeyUp = useCallback((midi: number) => {
    setManualActiveMidis((prev) => {
      if (!prev.has(midi)) return prev;
      const next = new Set(prev);
      next.delete(midi);
      return next;
    });
    engineRef.current?.triggerManualNoteUp(midi);
  }, []);

  // Computer Keyboard Piano + Spacebar Play/Pause
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space' && song) {
        e.preventDefault();
        void handlePlayPause();
        return;
      }

      if (!pcKeyboardEnabled) return;
      const key = e.key.toLowerCase();
      const midi = COMPUTER_KEY_TO_MIDI[key];
      if (midi !== undefined && !pressedComputerKeysRef.current.has(key)) {
        pressedComputerKeysRef.current.add(key);
        handleManualKeyDown(midi);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (pressedComputerKeysRef.current.has(key)) {
        pressedComputerKeysRef.current.delete(key);
        const midi = COMPUTER_KEY_TO_MIDI[key];
        if (midi !== undefined) {
          handleManualKeyUp(midi);
        }
      }
    };

    const handleWindowBlur = () => {
      for (const key of pressedComputerKeysRef.current) {
        const midi = COMPUTER_KEY_TO_MIDI[key];
        if (midi !== undefined) {
          handleManualKeyUp(midi);
        }
      }
      pressedComputerKeysRef.current.clear();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [pcKeyboardEnabled, song, handlePlayPause, handleManualKeyDown, handleManualKeyUp]);

  // Collection Management (Save, Load, Rename, Delete)
  const handleSaveToCollection = useCallback(async () => {
    if (!song) return;

    const visibleTrackIds = song.tracks
      .filter((t) => mixerMap[t.id]?.visibleOnPiano)
      .map((t) => t.id);
    const mutedTrackIds = song.tracks
      .filter((t) => mixerMap[t.id]?.muted)
      .map((t) => t.id);
    const soloTrackIds = song.tracks
      .filter((t) => mixerMap[t.id]?.solo)
      .map((t) => t.id);
    const trackVolumes: Record<string, number> = {};
    const trackInstruments: Record<string, { programNumber: number; isPercussion: boolean }> = {};
    for (const t of song.tracks) {
      trackVolumes[t.id] = mixerMap[t.id]?.volume ?? 0.82;
      trackInstruments[t.id] = {
        programNumber: t.programNumber,
        isPercussion: t.isPercussion,
      };
    }

    const now = Date.now();
    const recordId =
      activeSavedId ??
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `song-${now}`);

    const existing = savedSongs.find((s) => s.id === recordId);

    const record: SavedSongRecord = {
      id: recordId,
      name: existing?.name ?? song.name,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      duration: song.duration,
      baseBpm: song.baseBpm,
      trackCount: song.tracks.length,
      totalNotes: song.totalNotes,
      midiBase64: uint8ArrayToBase64(song.rawBytes),
      settings: {
        transpose,
        speed,
        visibleTrackIds,
        mutedTrackIds,
        soloTrackIds,
        trackVolumes,
        trackInstruments,
      },
    };

    await saveSongRecord(record);
    const updatedList = await listSavedSongs();
    setSavedSongs(updatedList);
    setActiveSavedId(record.id);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 2200);
  }, [song, mixerMap, activeSavedId, savedSongs, transpose, speed]);

  const handleLoadFromCollection = useCallback(
    (record: SavedSongRecord) => {
      try {
        const bytes = base64ToUint8Array(record.midiBase64);
        const parsed = parseMidiBytes(bytes, record.name);

        // Apply any saved per-channel custom instruments
        const savedInstruments = record.settings.trackInstruments;
        let tracksWithInstruments = parsed.tracks;
        if (savedInstruments) {
          for (const [trackId, override] of Object.entries(savedInstruments)) {
            tracksWithInstruments = updateTrackInstrument(
              tracksWithInstruments,
              trackId,
              override.programNumber,
              override.isPercussion
            );
          }
        }
        const restoredSong: ParsedMidiSong = {
          ...parsed,
          tracks: tracksWithInstruments,
        };

        const visibleSet = new Set(record.settings.visibleTrackIds);
        const mutedSet = new Set(record.settings.mutedTrackIds);
        const soloSet = new Set(record.settings.soloTrackIds);

        const restoredMixer: Record<string, TrackMixerState> = {};
        for (const track of restoredSong.tracks) {
          restoredMixer[track.id] = {
            visibleOnPiano: visibleSet.has(track.id),
            muted: mutedSet.has(track.id),
            solo: soloSet.has(track.id),
            volume: record.settings.trackVolumes[track.id] ?? 0.82,
          };
        }

        applyLoadedSong(restoredSong, {
          savedId: record.id,
          mixerOverride: restoredMixer,
          speedOverride: record.settings.speed,
          transposeOverride: record.settings.transpose,
        });
      } catch {
        setErrorMessage('Não foi possível restaurar esta música salva.');
      }
    },
    [applyLoadedSong]
  );

  const handleRenameSavedSong = useCallback(
    async (id: string, newName: string) => {
      const updated = await renameSongRecord(id, newName);
      if (!updated) return;
      const all = await listSavedSongs();
      setSavedSongs(all);
      if (activeSavedId === id) {
        setSong((prev) => (prev ? { ...prev, name: updated.name } : prev));
      }
    },
    [activeSavedId]
  );

  const handleDeleteSavedSong = useCallback(
    async (id: string) => {
      await deleteSongRecord(id);
      const all = await listSavedSongs();
      setSavedSongs(all);
      if (activeSavedId === id) {
        setActiveSavedId(null);
      }
    },
    [activeSavedId]
  );

  // Compute live piano key activity (playback + manual)
  const manualSignals = useMemo<ActiveNoteSignal[]>(() => {
    return Array.from(manualActiveMidis).map((midi) => ({
      midi,
      originalMidi: midi,
      noteName: midiToNoteName(midi),
      trackId: 'manual',
      color: MANUAL_KEY_COLOR,
      velocity: 0.85,
      source: 'manual',
    }));
  }, [manualActiveMidis]);

  const pianoActivity = useMemo(() => {
    if (!song || (!isPlaying && currentTime === 0)) {
      return computeActiveNotesAtTime([], {}, 0, transpose, manualSignals);
    }
    return computeActiveNotesAtTime(song.tracks, mixerMap, currentTime, transpose, manualSignals);
  }, [song, mixerMap, currentTime, transpose, isPlaying, manualSignals]);

  // Track-level activity for mixer meters (includes tracks even if hidden on piano)
  const activeTrackIds = useMemo(() => {
    const ids = new Set<string>();
    if (!song || (!isPlaying && currentTime === 0)) return ids;

    for (const track of song.tracks) {
      const notes = track.notes;
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.time > currentTime) break;
        if (n.time <= currentTime && n.time + Math.max(n.duration, 0.04) >= currentTime) {
          ids.add(track.id);
          break;
        }
      }
    }
    return ids;
  }, [song, currentTime, isPlaying]);

  // Global drag-and-drop handlers
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleLoadFile(file);
    }
  };

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-screen w-screen overflow-hidden flex flex-col bg-[#0D0F13] text-[#EEF1F6]"
    >
      {/* Hidden native file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".mid,.midi,audio/midi,audio/x-midi"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Selecionar arquivo MIDI do computador"
      />

      {/* Full-window drag-and-drop overlay when dragging a MIDI file */}
      {isDragOver && song && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-[#0D0F13]/85 backdrop-blur-xs flex items-center justify-center p-6">
          <div className="rounded-xl border-2 border-dashed border-amber-400 bg-[#151921] px-10 py-8 text-center">
            <Upload className="w-8 h-8 text-amber-400 mx-auto mb-3" aria-hidden="true" />
            <p className="text-base font-semibold text-[#F3F5F8]">
              Solte o arquivo .mid para carregar no estúdio
            </p>
            <p className="text-xs text-[#8E98AB] mt-1">
              Os canais e instrumentos General MIDI serão separados automaticamente
            </p>
          </div>
        </div>
      )}

      {/* Top Navigation Bar */}
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        savedCount={savedSongs.length}
        onImportClick={handleImportClick}
      />

      {/* Error banner if file loading fails */}
      {errorMessage && (
        <div
          role="alert"
          className="shrink-0 px-4 sm:px-6 py-2 bg-rose-500/15 border-b border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Fechar mensagem de erro"
            className="p-1 text-rose-300 hover:text-white rounded"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* DAW Transport, Speed & Transpose Bar */}
      <TransportBar
        song={song}
        isPlaying={isPlaying}
        currentTime={currentTime}
        speed={speed}
        transpose={transpose}
        justSaved={justSaved}
        onPlayPause={() => void handlePlayPause()}
        onStop={handleStop}
        onSeek={handleSeek}
        onSpeedChange={handleSpeedChange}
        onTransposeChange={handleTransposeChange}
        onLoadExample={handleLoadExample}
        onSaveToCollection={() => void handleSaveToCollection()}
      />

      {/* Main Middle Workspace (Mixer OR Saved Collection) */}
      <main className="flex-1 min-h-0 flex flex-col">
        {activeTab === 'studio' ? (
          <TrackMixer
            song={song}
            mixerMap={mixerMap}
            activeTrackIds={activeTrackIds}
            isDragOver={isDragOver}
            onImportClick={handleImportClick}
            onLoadExample={handleLoadExample}
            onToggleMute={handleToggleMute}
            onToggleSolo={handleToggleSolo}
            onTogglePianoVisible={handleTogglePianoVisible}
            onVolumeChange={handleVolumeChange}
            onInstrumentChange={handleTrackInstrumentChange}
            onSetAllPianoVisible={handleSetAllPianoVisible}
          />
        ) : (
          <CollectionPanel
            songs={savedSongs}
            activeSavedId={activeSavedId}
            onLoadSong={handleLoadFromCollection}
            onRenameSong={handleRenameSavedSong}
            onDeleteSong={handleDeleteSavedSong}
            onLoadExample={handleLoadExample}
          />
        )}
      </main>

      {/* Bottom Anchored 5-Octave (61-Key, C2–C7) Piano */}
      <PianoKeyboard
        activity={pianoActivity}
        pcKeyboardEnabled={pcKeyboardEnabled}
        onTogglePcKeyboard={() => setPcKeyboardEnabled((prev) => !prev)}
        onKeyDown={handleManualKeyDown}
        onKeyUp={handleManualKeyUp}
      />
    </div>
  );
}
