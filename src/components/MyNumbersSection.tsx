import React, { useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, Search, Ticket, XCircle } from 'lucide-react';
import { PaymentDoc, RaffleConfig } from '../types/raffle';
import { formatBRL, padNumber } from '../utils/pix';
import { fetchPaymentById, saveLocalPaymentId } from '../services/raffleService';
import { PixCheckoutCard } from './PixCheckoutCard';

interface MyNumbersSectionProps {
  config: RaffleConfig;
  myPayments: PaymentDoc[];
  onRefreshPayments: (addedId?: string) => Promise<void>;
  onGoToGrid: () => void;
}

export const MyNumbersSection: React.FC<MyNumbersSectionProps> = ({
  config,
  myPayments,
  onRefreshPayments,
  onGoToGrid,
}) => {
  const [lookupCode, setLookupCode] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [searching, setSearching] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    const code = lookupCode.trim();
    if (!code) {
      setLookupError('Informe o código da sua reserva (ex.: PAG-...).');
      return;
    }
    setSearching(true);
    try {
      const docFound = await fetchPaymentById(code);
      if (!docFound) {
        setLookupError('Reserva não encontrada. Verifique o código informado.');
      } else {
        saveLocalPaymentId(docFound.id);
        await onRefreshPayments(docFound.id);
        setLookupCode('');
      }
    } catch {
      setLookupError('Código inválido ou não encontrado.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">Meus Números</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Consulte suas reservas feitas neste aparelho ou busque pelo código da reserva (sem
            precisar de login).
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onRefreshPayments()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar status
          </button>
          <button
            type="button"
            onClick={onGoToGrid}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Escolher mais números
          </button>
        </div>
      </div>

      {/* Lookup by Reservation Code */}
      <form
        onSubmit={handleLookup}
        className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-end gap-3"
      >
        <div className="flex-1">
          <label
            htmlFor="lookup-reservation-code"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Consultar reserva por código (opcional)
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="lookup-reservation-code"
              type="text"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="Cole aqui seu código PAG-..."
              className="w-full pl-9 pr-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          {lookupError && <p className="text-xs text-red-700 mt-1.5">{lookupError}</p>}
        </div>
        <button
          type="submit"
          disabled={searching}
          className="px-4 py-2.5 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {searching ? 'Buscando...' : 'Buscar reserva'}
        </button>
      </form>

      {myPayments.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-4">
            <Ticket className="w-6 h-6 text-slate-700" />
          </div>
          <h3 className="text-xl font-semibold text-slate-900">
            Nenhuma reserva salva neste aparelho
          </h3>
          <p className="text-sm text-slate-600 mt-2 mb-6">
            Escolha seus números disponíveis na cartela ou cole o código da sua reserva acima para
            visualizar o Pix e enviar o comprovante.
          </p>
          <button
            type="button"
            onClick={onGoToGrid}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
          >
            Escolher Números
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {myPayments.map((payment) => {
            const createdMs = payment.criadoEm ? payment.criadoEm.toMillis() : null;
            const expiresAtMs = createdMs
              ? createdMs + config.tempoExpiracaoReservaMinutos * 60 * 1000
              : null;

            return (
              <div key={payment.id} className="space-y-3">
                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                      <span>{payment.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {payment.criadoEm
                          ? payment.criadoEm.toDate().toLocaleString('pt-BR')
                          : 'Agora'}
                      </span>
                    </div>
                    <p className="text-base font-semibold text-slate-900 font-mono tabular-nums">
                      Números:{' '}
                      {payment.numeros
                        .slice()
                        .sort((a, b) => a - b)
                        .map((n) => padNumber(n, config.numeroFinal))
                        .join(', ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-5">
                    <div className="text-right">
                      <p className="text-xs text-slate-500">Valor</p>
                      <p className="text-base font-bold font-mono text-slate-900 tabular-nums">
                        {formatBRL(payment.valor)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      {payment.status === 'confirmado' ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" />
                          Pago e confirmado
                        </span>
                      ) : payment.status === 'cancelado' ? (
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <XCircle className="w-4 h-4" />
                          Cancelado
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-700">
                          <Clock className="w-4 h-4" />
                          Aguardando confirmação
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {payment.status === 'aguardando_confirmacao' && (
                  <PixCheckoutCard
                    config={config}
                    payment={payment}
                    expiresAtMs={expiresAtMs}
                    onReceiptUpdated={() => void onRefreshPayments()}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
