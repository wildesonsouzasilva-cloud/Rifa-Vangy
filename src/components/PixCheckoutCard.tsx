import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  MessageCircle,
  QrCode,
  Send,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { PaymentDoc, RaffleConfig, VALIDATION_LIMITS } from '../types/raffle';
import {
  buildWhatsAppReceiptUrl,
  buildWhatsAppShareUrl,
  formatBRL,
  generatePixPayload,
  padNumber,
} from '../utils/pix';
import { updatePaymentReceiptInfo } from '../services/raffleService';

interface PixCheckoutCardProps {
  config: RaffleConfig;
  payment: PaymentDoc;
  expiresAtMs?: number | null;
  onReceiptUpdated?: () => void;
}

export const PixCheckoutCard: React.FC<PixCheckoutCardProps> = ({
  config,
  payment,
  expiresAtMs,
  onReceiptUpdated,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [receiptNote, setReceiptNote] = useState(payment.comprovanteTexto || '');
  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  useEffect(() => {
    setReceiptNote(payment.comprovanteTexto || '');
  }, [payment.comprovanteTexto, payment.id]);

  useEffect(() => {
    if (!expiresAtMs || payment.status !== 'aguardando_confirmacao') {
      setRemainingSeconds(null);
      return;
    }
    const updateTimer = () => {
      const diff = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
      setRemainingSeconds(diff);
    };
    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAtMs, payment.status]);

  const pixPayload = generatePixPayload({
    chave: config.pixChave,
    nomeRecebedor: config.pixNomeRecebedor,
    cidadeRecebedor: config.pixCidadeRecebedor,
    valor: payment.valor,
    txid: payment.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 25),
    manualOverride: config.pixCodigoCopiaEColaManual,
  });

  const hasValidKey =
    config.pixChave.trim().length >= 3 &&
    config.pixChave.trim() !== 'SUA-CHAVE-PIX-AQUI';

  const whatsappUrl = buildWhatsAppReceiptUrl({
    adminPhone: config.whatsappContato,
    raffleTitle: config.titulo,
    paymentId: payment.id,
    participantName: payment.participanteNome,
    numbers: payment.numeros,
    maxNumber: config.numeroFinal,
    totalValue: payment.valor,
    receiptNote,
  });

  const shareUrl = buildWhatsAppShareUrl({
    raffleTitle: config.titulo,
    pricePerNumber: config.valorPorNumero,
    totalNumbers: config.numeroFinal - config.numeroInicial + 1,
    url: typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '',
  });

  const handleCopy = async (text: string, type: 'code' | 'key') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2500);
      } else {
        setCopiedKey(true);
        window.setTimeout(() => setCopiedKey(false), 2500);
      }
    } catch {
      setErrorMsg('Não foi possível copiar automaticamente. Selecione e copie o texto.');
    }
  };

  const handleSaveReceipt = async (sentWhatsapp: boolean) => {
    setErrorMsg('');
    setSavingNote(true);
    try {
      await updatePaymentReceiptInfo(
        payment.id,
        receiptNote,
        sentWhatsapp || payment.comprovanteEnviadoWhatsapp
      );
      setNoteSaved(true);
      window.setTimeout(() => setNoteSaved(false), 2500);
      onReceiptUpdated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar comprovante.');
    } finally {
      setSavingNote(false);
    }
  };

  const formatCountdown = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const secs = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100">
        <div>
          <p className="text-xs font-medium text-slate-500 font-mono">
            Reserva {payment.id}
          </p>
          <h3 className="text-xl font-semibold text-slate-900 mt-1">
            Pagamento via Pix
          </h3>
          <p className="text-sm text-slate-600 mt-1">
            Números:{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              {payment.numeros
                .slice()
                .sort((a, b) => a - b)
                .map((n) => padNumber(n, config.numeroFinal))
                .join(', ')}
            </span>
          </p>
        </div>

        <div className="text-right">
          <p className="text-xs text-slate-500">Valor Total</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 tabular-nums">
            {formatBRL(payment.valor)}
          </p>
          {remainingSeconds !== null && payment.status === 'aguardando_confirmacao' && (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 mt-1 font-mono tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              {remainingSeconds > 0
                ? `Expira em ${formatCountdown(remainingSeconds)}`
                : 'Reserva expirada'}
            </p>
          )}
        </div>
      </div>

      {payment.status === 'confirmado' ? (
        <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-3">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-900">
                Pagamento confirmado! Obrigada por colaborar.
              </p>
              <p className="text-sm text-emerald-800 mt-0.5">
                Seus números estão garantidos e bloqueados para você. Você também pode ajudar
                divulgando a rifa para amigos e familiares!
              </p>
            </div>
          </div>
          <a
            href={shareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-emerald-900 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors"
          >
            <Share2 className="w-3.5 h-3.5" />
            Ajudar a divulgar no WhatsApp
          </a>
        </div>
      ) : payment.status === 'cancelado' ? (
        <div className="p-5 bg-slate-50 border border-slate-200 rounded-lg">
          <p className="text-sm font-semibold text-slate-900">Reserva cancelada</p>
          <p className="text-sm text-slate-600 mt-0.5">
            Esta reserva foi cancelada ou expirou e os números voltaram a ficar disponíveis.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            <div className="md:col-span-5 flex flex-col items-center justify-center p-5 bg-slate-50 border border-slate-200 rounded-lg">
              {pixPayload ? (
                <>
                  <div className="bg-white p-3 rounded-lg border border-slate-200">
                    <QRCodeSVG value={pixPayload} size={172} level="M" />
                  </div>
                  <p className="text-xs text-slate-500 mt-3 text-center">
                    Escaneie com o aplicativo do seu banco
                  </p>
                </>
              ) : (
                <div className="py-10 px-4 text-center">
                  <QrCode className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-700">
                    Chave Pix ainda não configurada
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {hasValidKey
                      ? 'Use a chave Pix ao lado para transferir.'
                      : 'O administrador precisa cadastrar a chave Pix no painel administrativo.'}
                  </p>
                </div>
              )}
            </div>

            <div className="md:col-span-7 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>Banco</span>
                  <span className="font-semibold text-slate-900">
                    {config.pixBanco || 'Nubank'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>Recebedor</span>
                  <span className="font-medium text-slate-900 text-right">
                    {config.pixNomeRecebedor}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>Tipo de Chave</span>
                  <span className="font-medium text-slate-900 capitalize">
                    {config.pixTipoChave}
                  </span>
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600">Chave Pix</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(config.pixChave, 'key')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
                  >
                    {copiedKey ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Chave copiada
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar chave
                      </>
                    )}
                  </button>
                </div>
                <p className="text-sm font-mono text-slate-900 break-all select-all">
                  {config.pixChave}
                </p>
              </div>

              {pixPayload && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600">
                      Pix Copia e Cola
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(pixPayload, 'code')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Código copiado
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copiar código Pix
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-xs font-mono text-slate-600 break-all line-clamp-2 select-all">
                    {pixPayload}
                  </p>
                </div>
              )}

              {config.pixInstrucaoPagamento && (
                <p className="text-xs text-slate-600 leading-relaxed">
                  {config.pixInstrucaoPagamento}
                </p>
              )}
            </div>
          </div>

          <div className="pt-5 border-t border-slate-100 space-y-4">
            <div>
              <label
                htmlFor={`comprovante-${payment.id}`}
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Código da transação (E2E) ou observação do comprovante (opcional)
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id={`comprovante-${payment.id}`}
                  type="text"
                  maxLength={VALIDATION_LIMITS.COMPROVANTE_MAX}
                  value={receiptNote}
                  onChange={(e) => setReceiptNote(e.target.value)}
                  placeholder="Ex.: E123456782026... ou Pix enviado por Maria"
                  className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
                <button
                  type="button"
                  disabled={savingNote}
                  onClick={() => handleSaveReceipt(false)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {savingNote ? 'Salvando...' : noteSaved ? 'Registrado!' : 'Registrar código'}
                </button>
              </div>
            </div>

            {errorMsg && <p className="text-xs text-red-700">{errorMsg}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-500">
                {payment.comprovanteEnviadoWhatsapp
                  ? 'Envio via WhatsApp sinalizado. Aguardando confirmação do administrador.'
                  : 'Após pagar, envie o comprovante para confirmar seus números.'}
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5 text-emerald-700" />
                  Ajudar a divulgar
                </a>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    void handleSaveReceipt(true);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-4 h-4" />
                  Enviar comprovante no WhatsApp
                  <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                </a>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
