import { Upload } from 'lucide-react';

export type StudioTab = 'studio' | 'collection';

interface TopBarProps {
  activeTab: StudioTab;
  onTabChange: (tab: StudioTab) => void;
  savedCount: number;
  onImportClick: () => void;
}

export function TopBar({ activeTab, onTabChange, savedCount, onImportClick }: TopBarProps) {
  return (
    <header className="h-14 shrink-0 border-b border-[#242934] bg-[#11141A] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-8">
      {/* Zone 1: Single-element brand wordmark */}
      <button
        type="button"
        onClick={() => onTabChange('studio')}
        className="text-sm sm:text-lg font-bold tracking-tight text-[#F3F5F8] hover:text-amber-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
      >
        MIDI Studio
      </button>

      {/* Zone 2: Concise navigation tabs */}
      <nav aria-label="Navegação principal" className="flex items-center gap-3.5 sm:gap-6">
        <button
          type="button"
          onClick={() => onTabChange('studio')}
          aria-current={activeTab === 'studio' ? 'page' : undefined}
          className={`relative py-4 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded ${
            activeTab === 'studio'
              ? 'text-[#F3F5F8]'
              : 'text-[#8E98AB] hover:text-[#D5DBE6]'
          }`}
        >
          Estúdio
          {activeTab === 'studio' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-500" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onTabChange('collection')}
          aria-current={activeTab === 'collection' ? 'page' : undefined}
          className={`relative py-4 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded ${
            activeTab === 'collection'
              ? 'text-[#F3F5F8]'
              : 'text-[#8E98AB] hover:text-[#D5DBE6]'
          }`}
        >
          <span className="hidden sm:inline">Minha Coleção</span>
          <span className="sm:hidden">Coleção</span>
          {savedCount > 0 && (
            <span className="ml-1 font-mono text-[11px] sm:text-xs tabular-nums text-[#8E98AB]">
              ({savedCount})
            </span>
          )}
          {activeTab === 'collection' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-500" aria-hidden="true" />
          )}
        </button>
      </nav>

      {/* Zone 3: Single primary CTA */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onImportClick}
          aria-label="Importar MIDI"
          className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 active:scale-[0.98] rounded-md transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Importar MIDI</span>
          <span className="sm:hidden">Importar</span>
        </button>
      </div>
    </header>
  );
}
