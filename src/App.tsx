import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Upload, X } from 'lucide-react';
import { MidiAudioEngine } from './audio/MidiAudioEngine';
import { BandStageVisualizer } from './components/BandStageVisualizer';
import { CollectionPanel } from './components/CollectionPanel';
import { DrumKitVisualizer } from './components/DrumKitVisualizer';
import { HighwayVisualizer } from './components/HighwayVisualizer';
import { MusicalPathVisualizer } from './components/MusicalPathVisualizer';
import { NavigationDrawer } from './components/NavigationDrawer';
import { PianoKeyboard } from './components/PianoKeyboard';
import { PianistVisualizer } from './components/PianistVisualizer';
import { StringInstrumentVisualizer } from './components/StringInstrumentVisualizer';
import { TopBar } from './components/TopBar';
import { TrackMixer } from './components/TrackMixer';
import { TransportBar } from './components/TransportBar';
import { VideoExportModal } from './components/VideoExportModal';
import { VoiceVisualizer } from './components/VoiceVisualizer';
import { toggleTrackInSelection } from './utils/channelSelectionLogic';
import { getDefaultDrumKitTrackId } from './utils/drumKitLogic';
import {
  getDefaultHighwayTrackId,
  type VisualizerMode,
} from './utils/highwayProjection';
import {
  getNavigationBreadcrumb,
  resolveNavigationTarget,
  type AppView,
  type NavigationAction,
} from './utils/navigationLogic';
import {
  applyModelTrackListChange,
  applyTrackInstrumentModelUpdate,
  resolveTrackModel,
  type InstrumentModelId,
} from './utils/instrumentModelMapping';
import { getDefaultPianoTrackId } from './utils/pianistLogic';
import { getDefaultStringTrackId } from './utils/stringInstrumentLogic';
import { getDefaultVoiceTrackId } from './utils/voiceVisualizerLogic';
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

  const [activeView, setActiveView] = useState<AppView>('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [visualizerMode, setVisualizerMode] = useState<VisualizerMode>('piano');
  const [instrumentsHidden, setInstrumentsHidden] = useState(false);
  const [highwayTrackIds, setHighwayTrackIds] = useState<string[]>([]);
  const [pathTrackIds, setPathTrackIds] = useState<string[]>([]);
  const [pianoTrackIds, setPianoTrackIds] = useState<string[]>([]);
  const [drumTrackIds, setDrumTrackIds] = useState<string[]>([]);
  const [voiceTrackIds, setVoiceTrackIds] = useState<string[]>([]);
  const [guitarTrackIds, setGuitarTrackIds] = useState<string[]>([]);
  const [bassTrackIds, setBassTrackIds] = useState<string[]>([]);
  const [trackModelOverrides, setTrackModelOverrides] = useState<Record<string, InstrumentModelId>>({});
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
  const [videoExportOpen, setVideoExportOpen] = useState(false);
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

  // Playhead sync loop: full 60fps in Piano mode, throttled to ~16fps in Pista 3D mode
  // so HighwayVisualizer's independent canvas rAF loop runs at full native refresh rate with zero React jank!
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    let lastUiUpdateMs = 0;

    const tick = (nowMs: number) => {
      const engine = engineRef.current;
      if (engine && engine.getIsPlaying()) {
        const minIntervalMs =
          activeView === 'studio' || activeView === 'home'
            ? 0
            : visualizerMode === 'band'
              ? 33
              : 60;
        if (nowMs - lastUiUpdateMs >= minIntervalMs) {
          lastUiUpdateMs = nowMs;
          setCurrentTime(engine.getSongTime());
        }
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
  }, [isPlaying, activeView, visualizerMode]);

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

      const defaultHighwayId = getDefaultHighwayTrackId(parsed.tracks);
      const defaultPianoId = getDefaultPianoTrackId(parsed.tracks);
      const defaultDrumId = getDefaultDrumKitTrackId(parsed.tracks);
      const defaultVoiceId = getDefaultVoiceTrackId(parsed.tracks);
      const defaultGuitarId = getDefaultStringTrackId(parsed.tracks, 'guitar');
      const defaultBassId = getDefaultStringTrackId(parsed.tracks, 'bass');

      setSong(parsed);
      setActiveSavedId(options?.savedId ?? null);
      setMixerMap(nextMixer);
      setHighwayTrackIds(defaultHighwayId ? [defaultHighwayId] : []);
      setPathTrackIds(defaultHighwayId ? [defaultHighwayId] : []);
      setPianoTrackIds(defaultPianoId ? [defaultPianoId] : []);
      setDrumTrackIds(defaultDrumId ? [defaultDrumId] : []);
      setVoiceTrackIds(defaultVoiceId ? [defaultVoiceId] : []);
      setGuitarTrackIds(defaultGuitarId ? [defaultGuitarId] : []);
      setBassTrackIds(defaultBassId ? [defaultBassId] : []);
      setTrackModelOverrides({});
      setSpeed(nextSpeed);
      setTranspose(nextTranspose);
      setIsPlaying(false);
      setCurrentTime(0);
      setErrorMessage(null);
      setJustSaved(false);
      setActiveView((prev) => (prev === 'collection' ? 'home' : prev));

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

  const handleNavigate = useCallback((action: NavigationAction) => {
    setActiveView((prevView) => {
      const next = resolveNavigationTarget(
        { view: prevView, visualizerMode },
        action
      );
      setVisualizerMode(next.visualizerMode);
      return next.view;
    });
  }, [visualizerMode]);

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
      setTrackModelOverrides((prev) =>
        applyTrackInstrumentModelUpdate(trackId, programNumber, isPercussion, prev)
      );
      engineRef.current?.updateTrackInstrument(trackId, programNumber, isPercussion);
      setJustSaved(false);
    },
    []
  );

  const allTrackIds = useMemo(
    () => (song ? song.tracks.map((track) => track.id) : []),
    [song]
  );

  // Synchronized multi-channel model selection handlers:
  // Adding or removing channels inside any instrument model updates those channels' model icons in the mixer too.
  const applyPianoTrackIds = useCallback(
    (nextIds: string[]) => {
      setPianoTrackIds(nextIds);
      setTrackModelOverrides((prevOverrides) =>
        applyModelTrackListChange('piano', nextIds, pianoTrackIds, prevOverrides)
      );
    },
    [pianoTrackIds]
  );

  const handleTogglePianoTrack = useCallback(
    (trackId: string) => {
      applyPianoTrackIds(toggleTrackInSelection(pianoTrackIds, trackId));
    },
    [pianoTrackIds, applyPianoTrackIds]
  );

  const handleSetAllPianoTracks = useCallback(
    (selectAll: boolean) => {
      applyPianoTrackIds(selectAll ? allTrackIds : []);
    },
    [allTrackIds, applyPianoTrackIds]
  );

  const applyVoiceTrackIds = useCallback(
    (nextIds: string[]) => {
      setVoiceTrackIds(nextIds);
      setTrackModelOverrides((prevOverrides) =>
        applyModelTrackListChange('voice', nextIds, voiceTrackIds, prevOverrides)
      );
    },
    [voiceTrackIds]
  );

  const handleToggleVoiceTrack = useCallback(
    (trackId: string) => {
      applyVoiceTrackIds(toggleTrackInSelection(voiceTrackIds, trackId));
    },
    [voiceTrackIds, applyVoiceTrackIds]
  );

  const handleSetAllVoiceTracks = useCallback(
    (selectAll: boolean) => {
      applyVoiceTrackIds(selectAll ? allTrackIds : []);
    },
    [allTrackIds, applyVoiceTrackIds]
  );

  const applyDrumTrackIds = useCallback(
    (nextIds: string[]) => {
      setDrumTrackIds(nextIds);
      setTrackModelOverrides((prevOverrides) =>
        applyModelTrackListChange('drums', nextIds, drumTrackIds, prevOverrides)
      );
    },
    [drumTrackIds]
  );

  const handleToggleDrumTrack = useCallback(
    (trackId: string) => {
      applyDrumTrackIds(toggleTrackInSelection(drumTrackIds, trackId));
    },
    [drumTrackIds, applyDrumTrackIds]
  );

  const handleSetAllDrumTracks = useCallback(
    (selectAll: boolean) => {
      applyDrumTrackIds(selectAll ? allTrackIds : []);
    },
    [allTrackIds, applyDrumTrackIds]
  );

  const applyGuitarTrackIds = useCallback(
    (nextIds: string[]) => {
      setGuitarTrackIds(nextIds);
      setTrackModelOverrides((prevOverrides) =>
        applyModelTrackListChange('guitar', nextIds, guitarTrackIds, prevOverrides)
      );
    },
    [guitarTrackIds]
  );

  const handleToggleGuitarTrack = useCallback(
    (trackId: string) => {
      applyGuitarTrackIds(toggleTrackInSelection(guitarTrackIds, trackId));
    },
    [guitarTrackIds, applyGuitarTrackIds]
  );

  const handleSetAllGuitarTracks = useCallback(
    (selectAll: boolean) => {
      applyGuitarTrackIds(selectAll ? allTrackIds : []);
    },
    [allTrackIds, applyGuitarTrackIds]
  );

  const applyBassTrackIds = useCallback(
    (nextIds: string[]) => {
      setBassTrackIds(nextIds);
      setTrackModelOverrides((prevOverrides) =>
        applyModelTrackListChange('bass', nextIds, bassTrackIds, prevOverrides)
      );
    },
    [bassTrackIds]
  );

  const handleToggleBassTrack = useCallback(
    (trackId: string) => {
      applyBassTrackIds(toggleTrackInSelection(bassTrackIds, trackId));
    },
    [bassTrackIds, applyBassTrackIds]
  );

  const handleSetAllBassTracks = useCallback(
    (selectAll: boolean) => {
      applyBassTrackIds(selectAll ? allTrackIds : []);
    },
    [allTrackIds, applyBassTrackIds]
  );

  const handleToggleHighwayTrack = useCallback((trackId: string) => {
    setHighwayTrackIds((prev) => toggleTrackInSelection(prev, trackId));
  }, []);

  const handleSetAllHighwayTracks = useCallback(
    (selectAll: boolean) => {
      setHighwayTrackIds(selectAll ? allTrackIds : []);
    },
    [allTrackIds]
  );

  const handleTogglePathTrack = useCallback((trackId: string) => {
    setPathTrackIds((prev) => toggleTrackInSelection(prev, trackId));
  }, []);

  const handleSetAllPathTracks = useCallback(
    (selectAll: boolean) => {
      setPathTrackIds(selectAll ? allTrackIds : []);
    },
    [allTrackIds]
  );

  const handleOpenTrackModel = useCallback(
    (trackId: string, model: InstrumentModelId) => {
      switch (model) {
        case 'piano':
          if (!pianoTrackIds.includes(trackId)) {
            applyPianoTrackIds([...pianoTrackIds, trackId]);
          }
          break;
        case 'voice':
          if (!voiceTrackIds.includes(trackId)) {
            applyVoiceTrackIds([...voiceTrackIds, trackId]);
          }
          break;
        case 'drums':
          if (!drumTrackIds.includes(trackId)) {
            applyDrumTrackIds([...drumTrackIds, trackId]);
          }
          break;
        case 'guitar':
          if (!guitarTrackIds.includes(trackId)) {
            applyGuitarTrackIds([...guitarTrackIds, trackId]);
          }
          break;
        case 'bass':
          if (!bassTrackIds.includes(trackId)) {
            applyBassTrackIds([...bassTrackIds, trackId]);
          }
          break;
      }
      setVisualizerMode(model);
      setActiveView('model');
    },
    [
      pianoTrackIds,
      voiceTrackIds,
      drumTrackIds,
      guitarTrackIds,
      bassTrackIds,
      applyPianoTrackIds,
      applyVoiceTrackIds,
      applyDrumTrackIds,
      applyGuitarTrackIds,
      applyBassTrackIds,
    ]
  );

  // Resolved instrument model per mixer channel row
  const trackModelMap = useMemo<Record<string, InstrumentModelId>>(() => {
    if (!song) return {};
    const assignments = {
      piano: pianoTrackIds,
      voice: voiceTrackIds,
      drums: drumTrackIds,
      guitar: guitarTrackIds,
      bass: bassTrackIds,
    };
    const map: Record<string, InstrumentModelId> = {};
    for (const track of song.tracks) {
      map[track.id] = resolveTrackModel(track, assignments, trackModelOverrides);
    }
    return map;
  }, [
    song,
    pianoTrackIds,
    voiceTrackIds,
    drumTrackIds,
    guitarTrackIds,
    bassTrackIds,
    trackModelOverrides,
  ]);

  const activeModelView: InstrumentModelId | null =
    activeView === 'studio'
      ? 'piano'
      : activeView === 'model' &&
          (visualizerMode === 'piano' ||
            visualizerMode === 'voice' ||
            visualizerMode === 'drums' ||
            visualizerMode === 'guitar' ||
            visualizerMode === 'bass')
        ? visualizerMode
        : null;

  const activeModelTrackIds: readonly string[] =
    activeModelView === 'piano'
      ? pianoTrackIds
      : activeModelView === 'voice'
        ? voiceTrackIds
        : activeModelView === 'drums'
          ? drumTrackIds
          : activeModelView === 'guitar'
            ? guitarTrackIds
            : activeModelView === 'bass'
              ? bassTrackIds
              : [];

  const currentModelTrackIds: readonly string[] =
    visualizerMode === 'piano'
      ? pianoTrackIds
      : visualizerMode === 'guitar'
        ? guitarTrackIds
        : visualizerMode === 'bass'
          ? bassTrackIds
          : visualizerMode === 'voice'
            ? voiceTrackIds
            : visualizerMode === 'drums'
              ? drumTrackIds
              : visualizerMode === 'path'
                ? pathTrackIds
                : highwayTrackIds;

  const currentModelToggleHandler =
    visualizerMode === 'piano'
      ? handleTogglePianoTrack
      : visualizerMode === 'guitar'
        ? handleToggleGuitarTrack
        : visualizerMode === 'bass'
          ? handleToggleBassTrack
          : visualizerMode === 'voice'
            ? handleToggleVoiceTrack
            : visualizerMode === 'drums'
              ? handleToggleDrumTrack
              : visualizerMode === 'path'
                ? handleTogglePathTrack
                : handleToggleHighwayTrack;

  const currentModelSetAllHandler =
    visualizerMode === 'piano'
      ? handleSetAllPianoTracks
      : visualizerMode === 'guitar'
        ? handleSetAllGuitarTracks
        : visualizerMode === 'bass'
          ? handleSetAllBassTracks
          : visualizerMode === 'voice'
            ? handleSetAllVoiceTracks
            : visualizerMode === 'drums'
              ? handleSetAllDrumTracks
              : visualizerMode === 'path'
                ? handleSetAllPathTracks
                : handleSetAllHighwayTracks;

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

  const getLiveSongTime = useCallback(() => {
    const engine = engineRef.current;
    if (engine && engine.getIsPlaying()) {
      return engine.getSongTime();
    }
    return currentTime;
  }, [currentTime]);

  const manualActiveMidiList = useMemo(
    () => Array.from(manualActiveMidis),
    [manualActiveMidis]
  );

  // Global drag-and-drop handlers (only react to OS file drags, never internal Band tile drags!)
  const isExternalFileDrag = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes('Files');

  const handleDragEnter = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) return;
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

      {/* Left Slide-Over Hamburger Navigation Drawer */}
      <NavigationDrawer
        open={menuOpen}
        activeView={activeView}
        visualizerMode={visualizerMode}
        savedCount={savedSongs.length}
        onClose={() => setMenuOpen(false)}
        onNavigate={handleNavigate}
      />

      {/* Top Navigation Bar (Left Hamburger + Brand/Breadcrumb + Single Import CTA) */}
      <TopBar
        menuOpen={menuOpen}
        breadcrumb={getNavigationBreadcrumb(activeView, visualizerMode)}
        onToggleMenu={() => setMenuOpen((prev) => !prev)}
        onBrandClick={() => handleNavigate({ type: 'home' })}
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

      {/* Clean DAW Transport, Speed & Transpose Bar (no model icon strip or duplicate controls) */}
      {activeView !== 'collection' && (
        <TransportBar
          song={song}
          isPlaying={isPlaying}
          currentTime={currentTime}
          speed={speed}
          transpose={transpose}
          justSaved={justSaved}
          instrumentsHidden={instrumentsHidden}
          showMixerToggle={
            activeView === 'studio' ||
            (activeView === 'model' && visualizerMode !== 'band')
          }
          onPlayPause={() => void handlePlayPause()}
          onStop={handleStop}
          onSeek={handleSeek}
          onSpeedChange={handleSpeedChange}
          onTransposeChange={handleTransposeChange}
          onLoadExample={handleLoadExample}
          onSaveToCollection={() => void handleSaveToCollection()}
          onToggleInstrumentsHidden={() => setInstrumentsHidden((prev) => !prev)}
          onOpenVideoExport={() => setVideoExportOpen(true)}
        />
      )}

      {/* Main Workspace routed cleanly by activeView */}
      <main className="flex-1 min-h-0 flex flex-col">
        {activeView === 'collection' ? (
          <CollectionPanel
            songs={savedSongs}
            activeSavedId={activeSavedId}
            onLoadSong={handleLoadFromCollection}
            onRenameSong={handleRenameSavedSong}
            onDeleteSong={handleDeleteSavedSong}
            onLoadExample={handleLoadExample}
          />
        ) : activeView === 'home' ? (
          <TrackMixer
            song={song}
            mixerMap={mixerMap}
            activeTrackIds={activeTrackIds}
            isDragOver={isDragOver}
            visualizerMode="piano"
            useModelTrackSelection={false}
            selectedModelTrackIds={pianoTrackIds}
            trackModelMap={trackModelMap}
            activeModelView={activeModelView}
            activeModelTrackIds={activeModelTrackIds}
            onLoadExample={handleLoadExample}
            onToggleMute={handleToggleMute}
            onToggleSolo={handleToggleSolo}
            onTogglePianoVisible={handleTogglePianoVisible}
            onToggleModelTrack={handleTogglePianoTrack}
            onSetAllModelTracks={handleSetAllPianoTracks}
            onOpenTrackModel={handleOpenTrackModel}
            onVolumeChange={handleVolumeChange}
            onInstrumentChange={handleTrackInstrumentChange}
            onSetAllPianoVisible={handleSetAllPianoVisible}
          />
        ) : activeView === 'studio' ? (
          <>
            {!instrumentsHidden && song && (
              <TrackMixer
                song={song}
                mixerMap={mixerMap}
                activeTrackIds={activeTrackIds}
                isDragOver={isDragOver}
                visualizerMode="piano"
                useModelTrackSelection={false}
                selectedModelTrackIds={pianoTrackIds}
                trackModelMap={trackModelMap}
                activeModelView={activeModelView}
                activeModelTrackIds={activeModelTrackIds}
                compact
                onLoadExample={handleLoadExample}
                onToggleMute={handleToggleMute}
                onToggleSolo={handleToggleSolo}
                onTogglePianoVisible={handleTogglePianoVisible}
                onToggleModelTrack={handleTogglePianoTrack}
                onSetAllModelTracks={handleSetAllPianoTracks}
                onOpenTrackModel={handleOpenTrackModel}
                onVolumeChange={handleVolumeChange}
                onInstrumentChange={handleTrackInstrumentChange}
                onSetAllPianoVisible={handleSetAllPianoVisible}
              />
            )}
            <PianistVisualizer
              song={song}
              selectedTrackIds={pianoTrackIds}
              onToggleTrack={handleTogglePianoTrack}
              onSetAllTracks={handleSetAllPianoTracks}
              currentTime={currentTime}
              isPlaying={isPlaying}
              transpose={transpose}
              getLiveSongTime={getLiveSongTime}
              onLoadExample={handleLoadExample}
              manualActiveMidis={manualActiveMidiList}
              hideEmptyOverlay
            />
          </>
        ) : visualizerMode === 'band' ? (
          <BandStageVisualizer
            song={song}
            pianoTrackIds={pianoTrackIds}
            onTogglePianoTrack={handleTogglePianoTrack}
            onSetAllPianoTracks={handleSetAllPianoTracks}
            manualActiveMidis={manualActiveMidiList}
            drumTrackIds={drumTrackIds}
            onToggleDrumTrack={handleToggleDrumTrack}
            onSetAllDrumTracks={handleSetAllDrumTracks}
            voiceTrackIds={voiceTrackIds}
            onToggleVoiceTrack={handleToggleVoiceTrack}
            onSetAllVoiceTracks={handleSetAllVoiceTracks}
            guitarTrackIds={guitarTrackIds}
            onToggleGuitarTrack={handleToggleGuitarTrack}
            onSetAllGuitarTracks={handleSetAllGuitarTracks}
            bassTrackIds={bassTrackIds}
            onToggleBassTrack={handleToggleBassTrack}
            onSetAllBassTracks={handleSetAllBassTracks}
            currentTime={currentTime}
            isPlaying={isPlaying}
            transpose={transpose}
            getLiveSongTime={getLiveSongTime}
            onLoadExample={handleLoadExample}
          />
        ) : (
          <>
            {!instrumentsHidden && song && (
              <TrackMixer
                song={song}
                mixerMap={mixerMap}
                activeTrackIds={activeTrackIds}
                isDragOver={isDragOver}
                visualizerMode={visualizerMode}
                useModelTrackSelection
                selectedModelTrackIds={currentModelTrackIds}
                trackModelMap={trackModelMap}
                activeModelView={activeModelView}
                activeModelTrackIds={activeModelTrackIds}
                compact
                onLoadExample={handleLoadExample}
                onToggleMute={handleToggleMute}
                onToggleSolo={handleToggleSolo}
                onTogglePianoVisible={handleTogglePianoVisible}
                onToggleModelTrack={currentModelToggleHandler}
                onSetAllModelTracks={currentModelSetAllHandler}
                onOpenTrackModel={handleOpenTrackModel}
                onVolumeChange={handleVolumeChange}
                onInstrumentChange={handleTrackInstrumentChange}
                onSetAllPianoVisible={handleSetAllPianoVisible}
              />
            )}
            {visualizerMode === 'piano' ? (
              <PianistVisualizer
                song={song}
                selectedTrackIds={pianoTrackIds}
                onToggleTrack={handleTogglePianoTrack}
                onSetAllTracks={handleSetAllPianoTracks}
                currentTime={currentTime}
                isPlaying={isPlaying}
                transpose={transpose}
                getLiveSongTime={getLiveSongTime}
                onLoadExample={handleLoadExample}
                manualActiveMidis={manualActiveMidiList}
              />
            ) : visualizerMode === 'highway' ? (
              <HighwayVisualizer
                song={song}
                selectedTrackIds={highwayTrackIds}
                onToggleTrack={handleToggleHighwayTrack}
                onSetAllTracks={handleSetAllHighwayTracks}
                currentTime={currentTime}
                isPlaying={isPlaying}
                transpose={transpose}
                getLiveSongTime={getLiveSongTime}
                onLoadExample={handleLoadExample}
              />
            ) : visualizerMode === 'path' ? (
              <MusicalPathVisualizer
                song={song}
                selectedTrackIds={pathTrackIds}
                onToggleTrack={handleTogglePathTrack}
                onSetAllTracks={handleSetAllPathTracks}
                currentTime={currentTime}
                isPlaying={isPlaying}
                transpose={transpose}
                getLiveSongTime={getLiveSongTime}
                onLoadExample={handleLoadExample}
              />
            ) : visualizerMode === 'drums' ? (
              <DrumKitVisualizer
                song={song}
                selectedTrackIds={drumTrackIds}
                onToggleTrack={handleToggleDrumTrack}
                onSetAllTracks={handleSetAllDrumTracks}
                currentTime={currentTime}
                isPlaying={isPlaying}
                transpose={transpose}
                getLiveSongTime={getLiveSongTime}
                onLoadExample={handleLoadExample}
              />
            ) : visualizerMode === 'voice' ? (
              <VoiceVisualizer
                song={song}
                selectedTrackIds={voiceTrackIds}
                onToggleTrack={handleToggleVoiceTrack}
                onSetAllTracks={handleSetAllVoiceTracks}
                currentTime={currentTime}
                isPlaying={isPlaying}
                transpose={transpose}
                getLiveSongTime={getLiveSongTime}
                onLoadExample={handleLoadExample}
              />
            ) : visualizerMode === 'guitar' ? (
              <StringInstrumentVisualizer
                variant="guitar"
                song={song}
                selectedTrackIds={guitarTrackIds}
                onToggleTrack={handleToggleGuitarTrack}
                onSetAllTracks={handleSetAllGuitarTracks}
                currentTime={currentTime}
                isPlaying={isPlaying}
                transpose={transpose}
                getLiveSongTime={getLiveSongTime}
                onLoadExample={handleLoadExample}
              />
            ) : (
              <StringInstrumentVisualizer
                variant="bass"
                song={song}
                selectedTrackIds={bassTrackIds}
                onToggleTrack={handleToggleBassTrack}
                onSetAllTracks={handleSetAllBassTracks}
                currentTime={currentTime}
                isPlaying={isPlaying}
                transpose={transpose}
                getLiveSongTime={getLiveSongTime}
                onLoadExample={handleLoadExample}
              />
            )}
          </>
        )}
      </main>

      {/* Bottom Anchored 5-Octave Piano (exclusively in Estúdio alongside the Piano model) */}
      {activeView === 'studio' && (
        <PianoKeyboard
          activity={pianoActivity}
          pcKeyboardEnabled={pcKeyboardEnabled}
          onTogglePcKeyboard={() => setPcKeyboardEnabled((prev) => !prev)}
          onKeyDown={handleManualKeyDown}
          onKeyUp={handleManualKeyUp}
        />
      )}

      {/* Offline MP4 Video Export Modal */}
      {song && (
        <VideoExportModal
          open={videoExportOpen}
          song={song}
          mixerMap={mixerMap}
          speed={speed}
          transpose={transpose}
          defaultModel={activeView === 'studio' ? 'piano' : visualizerMode}
          pianoTrackIds={pianoTrackIds}
          drumTrackIds={drumTrackIds}
          voiceTrackIds={voiceTrackIds}
          guitarTrackIds={guitarTrackIds}
          bassTrackIds={bassTrackIds}
          highwayTrackIds={highwayTrackIds}
          pathTrackIds={pathTrackIds}
          onClose={() => setVideoExportOpen(false)}
        />
      )}
    </div>
  );
}
