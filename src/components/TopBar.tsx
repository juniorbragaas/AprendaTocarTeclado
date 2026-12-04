import { Menu, Upload } from 'lucide-react';

interface TopBarProps {
  menuOpen: boolean;
  breadcrumb: string;
  onToggleMenu: () => void;
  onBrandClick: () => void;
  onImportClick: () => void;
}

export function TopBar({
  menuOpen,
  breadcrumb,
  onToggleMenu,
  onBrandClick,
  onImportClick,
}: TopBarProps) {
  return (
    <header className="h-14 shrink-0 border-b border-[#242934] bg-[#11141A] px-3 sm:px-5 flex items-center justify-between gap-4">
      {/* Zone 1: Left Hamburger Menu Trigger + Single-line Brand & Current Section Context */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleMenu}
          aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
          aria-expanded={menuOpen}
          aria-controls="main-navigation-drawer"
          className="w-9 h-9 inline-flex items-center justify-center rounded-md text-[#D5DBE6] hover:text-[#F3F5F8] hover:bg-[#1B202C] border border-[#242934] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <Menu className="w-4.5 h-4.5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBrandClick}
            className="text-sm sm:text-base font-bold tracking-tight text-[#F3F5F8] hover:text-amber-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
          >
            MIDI Studio
          </button>

          <span className="text-[#323A4A] select-none" aria-hidden="true">
            /
          </span>

          <span
            data-testid="header-breadcrumb"
            className="text-xs sm:text-sm font-medium text-[#9AA4B8] truncate"
          >
            {breadcrumb}
          </span>
        </div>
      </div>

      {/* Zone 2: Single Primary Action */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onImportClick}
          aria-label="Importar MIDI"
          className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 active:scale-[0.98] rounded-md transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Importar MIDI</span>
          <span className="sm:hidden">Importar</span>
        </button>
      </div>
    </header>
  );
}
