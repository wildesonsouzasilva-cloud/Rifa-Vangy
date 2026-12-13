import React, { useMemo, useState } from 'react';
import { Check, Clock, Lock, Search, Shuffle, Trophy } from 'lucide-react';
import { NumberStatus, RaffleConfig, RaffleNumberDoc } from '../types/raffle';
import { padNumber } from '../utils/pix';

interface NumberGridBoardProps {
  config: RaffleConfig;
  numbersMap: Map<number, RaffleNumberDoc>;
  selectedNumbers: number[];
  onToggleNumber: (num: number) => void;
  onPickRandom: () => void;
  currentUserId?: string;
}

type FilterMode = 'todos' | 'disponivel' | 'reservado' | 'pago';

export const NumberGridBoard: React.FC<NumberGridBoardProps> = ({
  config,
  numbersMap,
  selectedNumbers,
  onToggleNumber,
  onPickRandom,
  currentUserId,
}) => {
  const [filter, setFilter] = useState<FilterMode>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [inspectedNumber, setInspectedNumber] = useState<{
    num: number;
    status: NumberStatus;
    owner?: string | null;
    expiresAtMs?: number | null;
    isMine?: boolean;
  } | null>(null);

  const nowMs = Date.now();

  const resolvedNumbers = useMemo(() => {
    const list: Array<{
      num: number;
      effectiveStatus: NumberStatus;
      owner?: string | null;
      expiresAtMs?: number | null;
      isMine: boolean;
    }> = [];

    for (let n = config.numeroInicial; n <= config.numeroFinal; n++) {
      const doc = numbersMap.get(n);
      let effectiveStatus: NumberStatus = doc?.status ?? 'disponivel';
      const expMs = doc?.reservaExpiraEm ? doc.reservaExpiraEm.toMillis() : null;

      if (effectiveStatus === 'cancelado') {
        effectiveStatus = 'disponivel';
      } else if (effectiveStatus === 'reservado' && expMs !== null && expMs <= nowMs) {
        effectiveStatus = 'disponivel';
      }

      list.push({
        num: n,
        effectiveStatus,
        owner: doc?.participanteNomeExibicao ?? null,
        expiresAtMs: expMs,
        isMine: Boolean(currentUserId && doc?.participanteId === currentUserId),
      });
    }
    return list;
  }, [config.numeroInicial, config.numeroFinal, numbersMap, nowMs, currentUserId]);

  const counts = useMemo(() => {
    let disponivel = 0;
    let reservado = 0;
    let pago = 0;
    for (const item of resolvedNumbers) {
      if (item.effectiveStatus === 'disponivel') disponivel++;
      else if (item.effectiveStatus === 'reservado') reservado++;
      else if (item.effectiveStatus === 'pago' || item.effectiveStatus === 'sorteado') pago++;
    }
    return {
      total: resolvedNumbers.length,
      disponivel,
      reservado,
      pago,
    };
  }, [resolvedNumbers]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim();
    return resolvedNumbers.filter((item) => {
      if (filter === 'disponivel' && item.effectiveStatus !== 'disponivel') return false;
      if (filter === 'reservado' && item.effectiveStatus !== 'reservado') return false;
      if (
        filter === 'pago' &&
        item.effectiveStatus !== 'pago' &&
        item.effectiveStatus !== 'sorteado'
      ) {
        return false;
      }
      if (q) {
        const padded = padNumber(item.num, config.numeroFinal);
        return padded.includes(q) || String(item.num).includes(q);
      }
      return true;
    });
  }, [resolvedNumbers, filter, searchQuery, config.numeroFinal]);

  const handleCellClick = (item: (typeof resolvedNumbers)[number]) => {
    if (item.effectiveStatus === 'disponivel') {
      setInspectedNumber(null);
      onToggleNumber(item.num);
      return;
    }

    setInspectedNumber({
      num: item.num,
      status: item.effectiveStatus,
      owner: item.owner,
      expiresAtMs: item.expiresAtMs,
      isMine: item.isMine,
    });
  };

  return (
    <div className="space-y-5">
      {/* Toolbar: Segmented Filter + Search + Random */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200 overflow-x-auto"
          role="tablist"
          aria-label="Filtrar números"
        >
          {(
            [
              { id: 'todos', label: `Todos (${counts.total})` },
              { id: 'disponivel', label: `Disponíveis (${counts.disponivel})` },
              { id: 'reservado', label: `Reservados (${counts.reservado})` },
              { id: 'pago', label: `Pagos (${counts.pago})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-36">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nº"
              aria-label="Buscar número"
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <button
            type="button"
            disabled={
              counts.disponivel === 0 ||
              config.statusSistema !== 'aberto' ||
              config.sorteioStatus === 'realizado'
            }
            onClick={onPickRandom}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            <Shuffle className="w-3.5 h-3.5" />
            Surpresinha
          </button>
        </div>
      </div>

      {/* Explicit Semantic Legend (Color + Icon + Text) */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded border border-slate-300 bg-white inline-block" />
          Disponível
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-emerald-600 text-white inline-flex items-center justify-center">
            <Check className="w-2.5 h-2.5" />
          </span>
          Selecionado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded border border-amber-300 bg-amber-50 text-amber-800 inline-flex items-center justify-center">
            <Clock className="w-2.5 h-2.5" />
          </span>
          Reservado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-slate-900 text-white inline-flex items-center justify-center">
            <Lock className="w-2.5 h-2.5" />
          </span>
          Pago
        </span>
        {config.sorteioStatus === 'realizado' && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded bg-amber-400 text-slate-950 inline-flex items-center justify-center">
              <Trophy className="w-2.5 h-2.5" />
            </span>
            Sorteado
          </span>
        )}
      </div>

      {/* Inspection Notice when clicking occupied number */}
      {inspectedNumber && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-3 text-xs">
          <div className="text-slate-700">
            <span className="font-mono font-semibold text-slate-900">
              Número {padNumber(inspectedNumber.num, config.numeroFinal)}
            </span>{' '}
            —{' '}
            {inspectedNumber.status === 'sorteado'
              ? `Número vencedor do sorteio (${inspectedNumber.owner || 'Confirmado'})`
              : inspectedNumber.status === 'pago'
              ? `Pago e confirmado${inspectedNumber.owner ? ` por ${inspectedNumber.owner}` : ''}${
                  inspectedNumber.isMine ? ' (seu número)' : ''
                }.`
              : `Reservado${inspectedNumber.owner ? ` por ${inspectedNumber.owner}` : ''}${
                  inspectedNumber.isMine ? ' (sua reserva)' : ''
                }. Aguardando pagamento Pix.`}
          </div>
          <button
            type="button"
            onClick={() => setInspectedNumber(null)}
            className="text-slate-500 hover:text-slate-800 font-medium whitespace-nowrap shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Grid */}
      {filteredList.length === 0 ? (
        <div className="py-12 text-center bg-white border border-slate-200 rounded-xl">
          <p className="text-sm font-medium text-slate-700">
            Nenhum número encontrado para este filtro.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
          {filteredList.map((item) => {
            const isSelected = selectedNumbers.includes(item.num);
            const padded = padNumber(item.num, config.numeroFinal);

            let cellStyle =
              'bg-white text-slate-900 border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 cursor-pointer';
            let statusIcon: React.ReactNode = null;
            let ariaStatus = 'disponível';

            if (item.effectiveStatus === 'sorteado') {
              cellStyle =
                'bg-amber-400 text-slate-950 border-amber-500 ring-2 ring-amber-300 font-bold cursor-pointer';
              statusIcon = <Trophy className="w-3 h-3" />;
              ariaStatus = 'sorteado';
            } else if (item.effectiveStatus === 'pago') {
              cellStyle = 'bg-slate-900 text-white border-slate-900 cursor-pointer';
              statusIcon = <Lock className="w-2.5 h-2.5 opacity-80" />;
              ariaStatus = 'pago';
            } else if (item.effectiveStatus === 'reservado') {
              cellStyle =
                'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100/70 cursor-pointer';
              statusIcon = <Clock className="w-2.5 h-2.5 text-amber-700" />;
              ariaStatus = 'reservado';
            } else if (isSelected) {
              cellStyle =
                'bg-emerald-600 text-white border-emerald-700 shadow-xs cursor-pointer';
              statusIcon = <Check className="w-3 h-3" />;
              ariaStatus = 'selecionado';
            }

            return (
              <button
                key={item.num}
                type="button"
                onClick={() => handleCellClick(item)}
                aria-label={`Número ${padded}, status ${ariaStatus}`}
                aria-pressed={isSelected}
                className={`relative min-h-[44px] flex flex-col items-center justify-center rounded-lg border text-sm font-mono font-medium tabular-nums transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1 ${cellStyle}`}
              >
                <span>{padded}</span>
                {statusIcon && (
                  <span className="absolute top-1 right-1" aria-hidden="true">
                    {statusIcon}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
