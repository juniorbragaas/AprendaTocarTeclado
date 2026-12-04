import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderHeart,
  Home,
  Layers,
  LayoutGrid,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  Waypoints,
  X,
} from 'lucide-react';
import type { VisualizerMode } from '../utils/highwayProjection';
import {
  PRIMARY_MODEL_ITEMS,
  VISUAL_EFFECT_ITEMS,
  isPrimaryModelMode,
  isVisualEffectMode,
  type AppView,
  type NavigationAction,
} from '../utils/navigationLogic';
import { InstrumentModelIcon } from './InstrumentModelIcon';

interface NavigationDrawerProps {
  open: boolean;
  activeView: AppView;
  visualizerMode: VisualizerMode;
  savedCount: number;
  onClose: () => void;
  onNavigate: (action: NavigationAction) => void;
}

function ModelIcon({ mode }: { mode: VisualizerMode }) {
  switch (mode) {
    case 'piano':
    case 'voice':
    case 'drums':
    case 'guitar':
    case 'bass':
      return <InstrumentModelIcon model={mode} className="w-4 h-4 shrink-0" />;
    case 'band':
      return <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'highway':
      return <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'path':
      return <Waypoints className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
}

export function NavigationDrawer({
  open,
  activeView,
  visualizerMode,
  savedCount,
  onClose,
  onNavigate,
}: NavigationDrawerProps) {
  const [modelsExpanded, setModelsExpanded] = useState(true);
  const [effectsExpanded, setEffectsExpanded] = useState(true);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const handleSelect = (action: NavigationAction) => {
    onNavigate(action);
    onClose();
  };

  const isPrimaryModelActive = activeView === 'model' && isPrimaryModelMode(visualizerMode);
  const isBandActive = activeView === 'model' && visualizerMode === 'band';
  const isVisualEffectActive = activeView === 'model' && isVisualEffectMode(visualizerMode);

  return (
    <div
      aria-hidden={!open}
      className={`fixed inset-0 z-50 transition-opacity duration-200 ${
        open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      {/* Backdrop scrim */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-[#05070B]/72 backdrop-blur-[2px]"
      />

      {/* Left Slide-Over Navigation Panel */}
      <aside
        id="main-navigation-drawer"
        aria-label="Menu de navegação"
        data-testid="navigation-drawer"
        className={`relative h-full w-[276px] max-w-[85vw] bg-[#11141A] border-r border-[#242934] flex flex-col transition-transform duration-200 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Drawer Header */}
        <div className="h-14 shrink-0 px-4 border-b border-[#242934] flex items-center justify-between gap-2">
          <span className="text-base font-bold tracking-tight text-[#F3F5F8] whitespace-nowrap">
            MIDI Studio
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar menu"
            tabIndex={open ? 0 : -1}
            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9AA4B8] hover:text-[#F3F5F8] hover:bg-[#1B202C] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Organized Navigation Tree */}
        <nav aria-label="Menu principal" className="flex-1 overflow-y-auto studio-scroll p-3 space-y-1">
          {/* 1. Início */}
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            aria-current={activeView === 'home' ? 'page' : undefined}
            onClick={() => handleSelect({ type: 'home' })}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              activeView === 'home'
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-[#D5DBE6] hover:bg-[#191E28] hover:text-[#F3F5F8]'
            }`}
          >
            <Home
              className={`w-4 h-4 shrink-0 ${
                activeView === 'home' ? 'text-amber-400' : 'text-[#8E98AB]'
              }`}
              aria-hidden="true"
            />
            <span>Início</span>
          </button>

          {/* 2. Minha Coleção */}
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            aria-current={activeView === 'collection' ? 'page' : undefined}
            onClick={() => handleSelect({ type: 'collection' })}
            className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              activeView === 'collection'
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-[#D5DBE6] hover:bg-[#191E28] hover:text-[#F3F5F8]'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <FolderHeart
                className={`w-4 h-4 shrink-0 ${
                  activeView === 'collection' ? 'text-amber-400' : 'text-[#8E98AB]'
                }`}
                aria-hidden="true"
              />
              <span>Minha Coleção</span>
            </span>
            {savedCount > 0 && (
              <span className="font-mono text-xs tabular-nums text-[#8E98AB]">
                {savedCount}
              </span>
            )}
          </button>

          {/* 3. Modelos [Piano, Voz, Bateria, Guitarra, Baixo] */}
          <div className="pt-0.5">
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              aria-expanded={modelsExpanded}
              onClick={() => setModelsExpanded((prev) => !prev)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                isPrimaryModelActive
                  ? 'text-[#F3F5F8] bg-[#171C25]'
                  : 'text-[#D5DBE6] hover:bg-[#191E28] hover:text-[#F3F5F8]'
              }`}
            >
              <span className="flex items-center gap-3">
                <Layers
                  className={`w-4 h-4 shrink-0 ${
                    isPrimaryModelActive ? 'text-amber-400' : 'text-[#8E98AB]'
                  }`}
                  aria-hidden="true"
                />
                <span>Modelos</span>
              </span>
              {modelsExpanded ? (
                <ChevronDown className="w-4 h-4 text-[#8E98AB] shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRight className="w-4 h-4 text-[#8E98AB] shrink-0" aria-hidden="true" />
              )}
            </button>

            {modelsExpanded && (
              <div
                role="group"
                aria-label="Lista de modelos de instrumentos"
                className="mt-1 ml-3 pl-3 border-l border-[#222836] space-y-0.5"
              >
                {PRIMARY_MODEL_ITEMS.map((item) => {
                  const isActive = activeView === 'model' && visualizerMode === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      tabIndex={open ? 0 : -1}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => handleSelect({ type: 'model', mode: item.mode })}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        isActive
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'text-[#B4BDCE] hover:bg-[#191E28] hover:text-[#F3F5F8]'
                      }`}
                    >
                      <span className={isActive ? 'text-amber-400' : 'text-[#7C869B]'}>
                        <ModelIcon mode={item.mode} />
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Banda (standalone top-level item) */}
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            aria-current={isBandActive ? 'page' : undefined}
            onClick={() => handleSelect({ type: 'model', mode: 'band' })}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              isBandActive
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-[#D5DBE6] hover:bg-[#191E28] hover:text-[#F3F5F8]'
            }`}
          >
            <LayoutGrid
              className={`w-4 h-4 shrink-0 ${
                isBandActive ? 'text-amber-400' : 'text-[#8E98AB]'
              }`}
              aria-hidden="true"
            />
            <span>Banda</span>
          </button>

          {/* 5. Efeitos Visuais [Pista 3D, Caminho Musical] */}
          <div>
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              aria-expanded={effectsExpanded}
              onClick={() => setEffectsExpanded((prev) => !prev)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                isVisualEffectActive
                  ? 'text-[#F3F5F8] bg-[#171C25]'
                  : 'text-[#D5DBE6] hover:bg-[#191E28] hover:text-[#F3F5F8]'
              }`}
            >
              <span className="flex items-center gap-3">
                <Wand2
                  className={`w-4 h-4 shrink-0 ${
                    isVisualEffectActive ? 'text-amber-400' : 'text-[#8E98AB]'
                  }`}
                  aria-hidden="true"
                />
                <span>Efeitos Visuais</span>
              </span>
              {effectsExpanded ? (
                <ChevronDown className="w-4 h-4 text-[#8E98AB] shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRight className="w-4 h-4 text-[#8E98AB] shrink-0" aria-hidden="true" />
              )}
            </button>

            {effectsExpanded && (
              <div
                role="group"
                aria-label="Lista de efeitos visuais"
                className="mt-1 ml-3 pl-3 border-l border-[#222836] space-y-0.5"
              >
                {VISUAL_EFFECT_ITEMS.map((item) => {
                  const isActive = activeView === 'model' && visualizerMode === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      tabIndex={open ? 0 : -1}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => handleSelect({ type: 'model', mode: item.mode })}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        isActive
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'text-[#B4BDCE] hover:bg-[#191E28] hover:text-[#F3F5F8]'
                      }`}
                    >
                      <span className={isActive ? 'text-amber-400' : 'text-[#7C869B]'}>
                        <ModelIcon mode={item.mode} />
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="my-2 border-t border-[#1E2430]" aria-hidden="true" />

          {/* 6. Estúdio (Teclado + Piano) */}
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            aria-current={activeView === 'studio' ? 'page' : undefined}
            onClick={() => handleSelect({ type: 'studio' })}
            className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              activeView === 'studio'
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-[#D5DBE6] hover:bg-[#191E28] hover:text-[#F3F5F8]'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <SlidersHorizontal
                className={`w-4 h-4 shrink-0 ${
                  activeView === 'studio' ? 'text-amber-400' : 'text-[#8E98AB]'
                }`}
                aria-hidden="true"
              />
              <span>Estúdio</span>
            </span>
            <span className="text-[11px] text-[#7C869B]">Teclado + Piano</span>
          </button>
        </nav>
      </aside>
    </div>
  );
}
