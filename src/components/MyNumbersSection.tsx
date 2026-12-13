import React from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, Clock, LogIn, Ticket, XCircle } from 'lucide-react';
import { PaymentDoc, RaffleConfig } from '../types/raffle';
import { formatBRL, padNumber } from '../utils/pix';
import { PixCheckoutCard } from './PixCheckoutCard';

interface MyNumbersSectionProps {
  user: User | null;
  config: RaffleConfig;
  myPayments: PaymentDoc[];
  onSignIn: () => void;
  onGoToGrid: () => void;
}

export const MyNumbersSection: React.FC<MyNumbersSectionProps> = ({
  user,
  config,
  myPayments,
  onSignIn,
  onGoToGrid,
}) => {
  if (!user) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-4">
          <Ticket className="w-6 h-6 text-slate-700" />
        </div>
        <h3 className="text-xl font-semibold text-slate-900">Meus Números e Pagamentos</h3>
        <p className="text-sm text-slate-600 mt-2 mb-6">
          Entre com sua conta Google para consultar seus números reservados, acompanhar a
          confirmação do Pix e enviar comprovantes.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
        >
          <LogIn className="w-4 h-4" />
          Entrar com Google
        </button>
      </div>
    );
  }

  if (myPayments.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-4">
          <Ticket className="w-6 h-6 text-slate-700" />
        </div>
        <h3 className="text-xl font-semibold text-slate-900">
          Você ainda não reservou números
        </h3>
        <p className="text-sm text-slate-600 mt-2 mb-6">
          Escolha um ou mais números disponíveis na cartela para gerar seu Pix de pagamento.
        </p>
        <button
          type="button"
          onClick={onGoToGrid}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
        >
          Escolher Números
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">Meus Números</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Participante: {user.displayName || user.email} · {myPayments.length} reserva(s)
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToGrid}
          className="px-4 py-2 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Escolher mais números
        </button>
      </div>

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
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
