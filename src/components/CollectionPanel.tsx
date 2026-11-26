import { useState } from 'react';
import { Check, FolderOpen, Music2, Pencil, Play, Search, Trash2, X } from 'lucide-react';
import type { SavedSongRecord } from '../types/midi';
import { formatTime, formatToneShift } from '../utils/midiLogic';

interface CollectionPanelProps {
  songs: SavedSongRecord[];
  activeSavedId: string | null;
  onLoadSong: (record: SavedSongRecord) => void;
  onRenameSong: (id: string, newName: string) => Promise<void>;
  onDeleteSong: (id: string) => Promise<void>;
  onLoadExample: () => void;
}

export function CollectionPanel({
  songs,
  activeSavedId,
  onLoadSong,
  onRenameSong,
  onDeleteSong,
  onLoadExample,
}: CollectionPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const filteredSongs = songs.filter((song) =>
    song.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const startEditing = (record: SavedSongRecord) => {
    setEditingId(record.id);
    setDraftName(record.name);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraftName('');
  };

  const commitRename = async (id: string) => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      cancelEditing();
      return;
    }
    await onRenameSong(id, trimmed);
    setEditingId(null);
    setDraftName('');
  };

  const formatDate = (timestamp: number) => {
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(timestamp));
    } catch {
      return '';
    }
  };

  if (songs.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6 overflow-y-auto studio-scroll">
        <div className="w-full max-w-lg rounded-xl border border-[#242934] bg-[#13171F] p-8 text-center">
          <div className="mx-auto w-11 h-11 rounded-lg bg-[#1D222D] border border-[#2B3240] flex items-center justify-center mb-4">
            <FolderOpen className="w-5 h-5 text-amber-400" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-semibold text-[#F3F5F8]">
            Sua coleção local está vazia
          </h2>
          <p className="mt-2 text-sm text-[#9AA4B8] leading-relaxed">
            Carregue um arquivo MIDI ou a música de exemplo no Estúdio, ajuste velocidade, tom e canais visíveis no piano e clique em <strong className="text-[#EEF1F6]">Salvar na Coleção</strong>.
          </p>
          <div className="mt-5">
            <button
              type="button"
              onClick={onLoadExample}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <Music2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Carregar Música Exemplo</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0D0F13]">
      {/* Header + Search */}
      <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-[#1E232D] bg-[#11141A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#EEF1F6]">
            Minha Coleção Local
          </h2>
          <p className="text-xs text-[#8E98AB] font-mono tabular-nums mt-0.5">
            {songs.length} {songs.length === 1 ? 'música salva' : 'músicas salvas'} no navegador (IndexedDB)
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="w-4 h-4 text-[#7C869B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar coleção..."
            aria-label="Filtrar músicas salvas"
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#171B24] border border-[#282F3D] rounded-md text-[#EEF1F6] placeholder:text-[#6E788C] focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
          />
        </div>
      </div>

      {/* Saved Songs List */}
      <div
        data-testid="collection-list"
        className="flex-1 min-h-0 overflow-y-auto studio-scroll divide-y divide-[#1C2029]"
      >
        {filteredSongs.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#8E98AB]">
            Nenhuma música encontrada para "{searchQuery}".
          </div>
        ) : (
          filteredSongs.map((record) => {
            const isEditing = editingId === record.id;
            const isActive = activeSavedId === record.id;
            const pianoTracksCount = record.settings.visibleTrackIds.length;

            return (
              <div
                key={record.id}
                data-testid={`collection-item-${record.id}`}
                className={`px-4 sm:px-6 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors ${
                  isActive ? 'bg-[#171C26]' : 'bg-[#11141A]/50 hover:bg-[#151922]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void commitRename(record.id);
                      }}
                      className="flex items-center gap-2 max-w-md"
                    >
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') cancelEditing();
                        }}
                        aria-label={`Novo nome para ${record.name}`}
                        autoFocus
                        className="flex-1 px-2.5 py-1 text-sm bg-[#0D0F13] border border-amber-500 rounded text-[#F3F5F8] focus:outline-none"
                      />
                      <button
                        type="submit"
                        aria-label="Confirmar novo nome"
                        className="p-1.5 rounded bg-amber-500 text-[#0D0F13] hover:bg-amber-400 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={cancelEditing}
                        aria-label="Cancelar renomeação"
                        className="p-1.5 rounded bg-[#1F2531] text-[#D5DBE6] hover:bg-[#2A3140] transition-colors"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-baseline gap-2.5 min-w-0">
                      <p className="text-sm font-semibold text-[#F3F5F8] truncate">
                        {record.name}
                      </p>
                      {isActive && (
                        <span className="text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
                          Em reprodução
                        </span>
                      )}
                    </div>
                  )}

                  <p className="mt-1 text-xs text-[#8E98AB] font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{record.trackCount} faixas</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTime(record.duration)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Tom: {formatToneShift(record.settings.transpose)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Velocidade {record.settings.speed.toFixed(2)}x</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {pianoTracksCount}{' '}
                      {pianoTracksCount === 1 ? 'faixa no piano' : 'faixas no piano'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Salvo em {formatDate(record.updatedAt)}</span>
                  </p>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLoadSong(record)}
                    aria-label={`Carregar música ${record.name}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                  >
                    <Play className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                    <span>Carregar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => startEditing(record)}
                    aria-label={`Renomear música ${record.name}`}
                    title="Renomear"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#D5DBE6] bg-[#1D222E] hover:bg-[#283040] border border-[#2C3445] rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Renomear</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void onDeleteSong(record.id)}
                    aria-label={`Excluir música ${record.name}`}
                    title="Excluir da coleção"
                    className="inline-flex items-center justify-center p-1.5 text-[#9AA4B8] hover:text-rose-300 bg-[#1D222E] hover:bg-rose-500/15 border border-[#2C3445] hover:border-rose-500/40 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
