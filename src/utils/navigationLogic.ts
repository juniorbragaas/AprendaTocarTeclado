import type { VisualizerMode } from './highwayProjection';

export type AppView = 'home' | 'collection' | 'model' | 'studio';

export interface ModelMenuItem {
  mode: VisualizerMode;
  label: string;
}

/**
 * Instrument models listed inside "Modelos" in the exact requested order.
 */
export const PRIMARY_MODEL_ITEMS: readonly ModelMenuItem[] = [
  { mode: 'piano', label: 'Piano' },
  { mode: 'voice', label: 'Voz' },
  { mode: 'drums', label: 'Bateria' },
  { mode: 'guitar', label: 'Guitarra' },
  { mode: 'bass', label: 'Baixo' },
];

/**
 * Visual effects listed inside the dedicated "Efeitos Visuais" menu group.
 */
export const VISUAL_EFFECT_ITEMS: readonly ModelMenuItem[] = [
  { mode: 'highway', label: 'Pista 3D' },
  { mode: 'path', label: 'Caminho Musical' },
];

export const ALL_MODEL_LABELS: Record<VisualizerMode, string> = {
  piano: 'Piano',
  voice: 'Voz',
  drums: 'Bateria',
  guitar: 'Guitarra',
  bass: 'Baixo',
  band: 'Banda',
  highway: 'Pista 3D',
  path: 'Caminho Musical',
};

export function isPrimaryModelMode(mode: VisualizerMode): boolean {
  return PRIMARY_MODEL_ITEMS.some((item) => item.mode === mode);
}

export function isVisualEffectMode(mode: VisualizerMode): boolean {
  return VISUAL_EFFECT_ITEMS.some((item) => item.mode === mode);
}

export interface NavigationState {
  view: AppView;
  visualizerMode: VisualizerMode;
}

export type NavigationAction =
  | { type: 'home' }
  | { type: 'collection' }
  | { type: 'studio' }
  | { type: 'model'; mode: VisualizerMode };

/**
 * Pure state transition resolver for the left hamburger menu.
 */
export function resolveNavigationTarget(
  current: NavigationState,
  action: NavigationAction
): NavigationState {
  switch (action.type) {
    case 'home':
      return { view: 'home', visualizerMode: 'piano' };
    case 'collection':
      return { view: 'collection', visualizerMode: current.visualizerMode };
    case 'studio':
      return { view: 'studio', visualizerMode: 'piano' };
    case 'model':
      return { view: 'model', visualizerMode: action.mode };
  }
}

/**
 * Returns a concise contextual section label for the top header.
 */
export function getNavigationBreadcrumb(view: AppView, mode: VisualizerMode): string {
  switch (view) {
    case 'home':
      return 'Início';
    case 'collection':
      return 'Minha Coleção';
    case 'studio':
      return 'Estúdio';
    case 'model':
      if (mode === 'band') return 'Banda';
      if (isVisualEffectMode(mode)) return `Efeitos Visuais · ${ALL_MODEL_LABELS[mode]}`;
      return `Modelos · ${ALL_MODEL_LABELS[mode]}`;
  }
}
