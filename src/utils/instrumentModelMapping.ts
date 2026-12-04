import type { InstrumentFamily, MidiTrackData } from '../types/midi';
import {
  normalizeTrackSelection,
  type TrackSelection,
} from './channelSelectionLogic';
import { getInstrumentFamily } from './generalMidi';
import { PIANO_ALL_TRACKS_VALUE } from './pianistLogic';

export type InstrumentModelId = 'piano' | 'voice' | 'drums' | 'guitar' | 'bass';

export interface ModelTrackAssignments {
  piano: TrackSelection;
  voice: TrackSelection;
  drums: TrackSelection;
  guitar: TrackSelection;
  bass: TrackSelection;
}

export interface InstrumentModelMeta {
  id: InstrumentModelId;
  label: string;
  accentColor: string;
}

export const INSTRUMENT_MODEL_META: Record<InstrumentModelId, InstrumentModelMeta> = {
  piano: {
    id: 'piano',
    label: 'Piano',
    accentColor: '#F59E0B',
  },
  voice: {
    id: 'voice',
    label: 'Voz',
    accentColor: '#EC4899',
  },
  drums: {
    id: 'drums',
    label: 'Bateria',
    accentColor: '#FB923C',
  },
  guitar: {
    id: 'guitar',
    label: 'Guitarra',
    accentColor: '#38BDF8',
  },
  bass: {
    id: 'bass',
    label: 'Baixo',
    accentColor: '#A78BFA',
  },
};

const WIND_FAMILIES = new Set<InstrumentFamily>(['pipe', 'reed', 'brass']);
const VOCAL_GM_PROGRAMS = new Set<number>([52, 53, 54]); // Choir Aahs, Voice Oohs, Synth Voice

/**
 * Infers the natural instrument model for any GM program number & percussion flag.
 */
export function inferInstrumentModelFromProgram(
  programNumber: number,
  isPercussion: boolean
): InstrumentModelId {
  if (isPercussion) return 'drums';
  const family = getInstrumentFamily(programNumber, false);
  if (family === 'percussion') return 'drums';
  if (family === 'guitar') return 'guitar';
  if (family === 'bass') return 'bass';
  if (WIND_FAMILIES.has(family) || VOCAL_GM_PROGRAMS.has(programNumber)) {
    return 'voice';
  }
  return 'piano';
}

/**
 * Infers the natural instrument model from a parsed MIDI track.
 */
export function inferInstrumentModelForTrack(
  track: Pick<MidiTrackData, 'programNumber' | 'isPercussion'>
): InstrumentModelId {
  return inferInstrumentModelFromProgram(track.programNumber, track.isPercussion);
}

const ASSIGNMENT_PRIORITY: readonly InstrumentModelId[] = [
  'drums',
  'bass',
  'guitar',
  'voice',
  'piano',
];

/**
 * Resolves the active instrument model icon for a mixer channel row.
 * Priority:
 * 1. Explicit override (e.g., user added/assigned this track inside a model or changed its GM instrument).
 * 2. Active assignment in one of the 5 models (ignoring Piano's "__all_melodic__" sentinel).
 * 3. Natural model inferred from the track's current General MIDI instrument.
 */
export function resolveTrackModel(
  track: Pick<MidiTrackData, 'id' | 'programNumber' | 'isPercussion'>,
  assignments: ModelTrackAssignments,
  overrides: Readonly<Record<string, InstrumentModelId>>
): InstrumentModelId {
  const explicit = overrides[track.id];
  if (explicit) return explicit;

  for (const model of ASSIGNMENT_PRIORITY) {
    const ids = normalizeTrackSelection(assignments[model]);
    if (ids.includes(track.id) && track.id !== PIANO_ALL_TRACKS_VALUE) {
      return model;
    }
  }

  return inferInstrumentModelForTrack(track);
}

/**
 * Updates track-model overrides when a user replaces a model's track selection list
 * (works for single selection, multi-channel toggles, Select All, and Clear).
 * - Any newly added track IDs take on `model` in the mixer.
 * - Any removed track IDs that only held `model` as an override cleanly revert.
 */
export function applyModelTrackListChange(
  model: InstrumentModelId,
  nextTrackIds: readonly string[],
  previousTrackIds: readonly string[],
  overrides: Readonly<Record<string, InstrumentModelId>>
): Record<string, InstrumentModelId> {
  const next: Record<string, InstrumentModelId> = { ...overrides };
  const prevSet = new Set(previousTrackIds);
  const nextSet = new Set(nextTrackIds);

  // Revert tracks removed from this model if their override was this model
  for (const prevId of prevSet) {
    if (!nextSet.has(prevId) && next[prevId] === model) {
      delete next[prevId];
    }
  }

  // Assign newly added tracks to this model
  for (const nextId of nextSet) {
    if (!prevSet.has(nextId) && nextId !== PIANO_ALL_TRACKS_VALUE) {
      next[nextId] = model;
    }
  }

  return next;
}

/**
 * Convenience wrapper for single-track replacement (kept for backward compatibility & tests).
 */
export function applyModelTrackSelection(
  model: InstrumentModelId,
  newTrackId: string | null,
  previousTrackId: string | null,
  overrides: Readonly<Record<string, InstrumentModelId>>
): Record<string, InstrumentModelId> {
  return applyModelTrackListChange(
    model,
    newTrackId && newTrackId !== PIANO_ALL_TRACKS_VALUE ? [newTrackId] : [],
    previousTrackId && previousTrackId !== PIANO_ALL_TRACKS_VALUE ? [previousTrackId] : [],
    overrides
  );
}

/**
 * Updates track-model overrides when a user changes a channel's General MIDI instrument
 * directly in the mixer dropdown, ensuring the channel icon reflects the new instrument.
 */
export function applyTrackInstrumentModelUpdate(
  trackId: string,
  programNumber: number,
  isPercussion: boolean,
  overrides: Readonly<Record<string, InstrumentModelId>>
): Record<string, InstrumentModelId> {
  return {
    ...overrides,
    [trackId]: inferInstrumentModelFromProgram(programNumber, isPercussion),
  };
}
