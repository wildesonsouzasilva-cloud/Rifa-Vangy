import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import confetti from 'canvas-confetti';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Lock,
  LogIn,
  MessageCircle,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Trophy,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  AuditHistoryDoc,
  DEFAULT_RAFFLE_CONFIG,
  DrawResultDoc,
  ParticipantDoc,
  PaymentDoc,
  PixKeyType,
  RaffleConfig,
  RaffleNumberDoc,
  RaffleSystemStatus,
  VALIDATION_LIMITS,
} from '../types/raffle';
import {
  buildWhatsAppTarget,
  formatBRL,
  generatePixPayload,
  padNumber,
} from '../utils/pix';
import {
  cancelReservationAdmin,
  confirmPaymentAdmin,
  executeDrawAdmin,
  releaseExpiredNumbersAdmin,
  resetRaffleAdmin,
  saveRaffleConfigAdmin,
} from '../services/raffleService';

interface AdminDashboardProps {
  user: User | null;
  isAdmin: boolean;
  authError?: { code: string; message: string } | null;
  config: RaffleConfig;
  drawResult: DrawResultDoc | null;
  numbersMap: Map<number, RaffleNumberDoc>;
  payments: PaymentDoc[];
  participants: ParticipantDoc[];
  history: AuditHistoryDoc[];
  onSignIn: () => void;
}

type AdminTab = 'pagamentos' | 'participantes' | 'configuracoes' | 'sorteio' | 'historico';
type PaymentFilter = 'todos' | 'aguardando_confirmacao' | 'confirmado' | 'cancelado';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  isAdmin,
  authError,
  config,
  drawResult,
  numbersMap,
  payments,
  participants,
  history,
  onSignIn,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('pagamentos');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [draftConfig, setDraftConfig] = useState<RaffleConfig>(config);
  const [savingConfig, setSavingConfig] = useState(false);

  const [drawing, setDrawing] = useState(false);
  const [rollingNumber, setRollingNumber] = useState<number | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  React.useEffect(() => {
    setDraftConfig(config);
  }, [config]);

  const nowMs = Date.now();

  const stats = useMemo(() => {
    const paidPayments = payments.filter((p) => p.status === 'confirmado');
    const pendingPayments = payments.filter((p) => p.status === 'aguardando_confirmacao');

    let paidCount = 0;
    let reservedCount = 0;
    let availableCount = 0;
    const expiredDocs: RaffleNumberDoc[] = [];

    for (let n = config.numeroInicial; n <= config.numeroFinal; n++) {
      const d = numbersMap.get(n);
      if (!d || d.status === 'disponivel' || d.status === 'cancelado') {
        availableCount++;
      } else if (d.status === 'pago' || d.status === 'sorteado') {
        paidCount++;
      } else if (d.status === 'reservado') {
        const expMs = d.reservaExpiraEm ? d.reservaExpiraEm.toMillis() : null;
        if (expMs !== null && expMs <= nowMs) {
          availableCount++;
          expiredDocs.push(d);
        } else {
          reservedCount++;
        }
      }
    }

    const totalRevenue = paidPayments.reduce((sum, p) => sum + p.valor, 0);
    const pendingRevenue = pendingPayments.reduce((sum, p) => sum + p.valor, 0);

    return {
      totalRevenue,
      pendingRevenue,
      pendingCount: pendingPayments.length,
      paidCount,
      reservedCount,
      availableCount,
      expiredDocs,
      totalNumbers: config.numeroFinal - config.numeroInicial + 1,
    };
  }, [payments, numbersMap, config.numeroInicial, config.numeroFinal, nowMs]);

  const participantsMap = useMemo(() => {
    const map = new Map<string, ParticipantDoc>();
    for (const p of participants) {
      map.set(p.id, p);
    }
    return map;
  }, [participants]);

  const eligibleDrawNumbers = useMemo(() => {
    const list: RaffleNumberDoc[] = [];
    numbersMap.forEach((doc) => {
      if (config.podeSortearApenasNumerosPagos) {
        if (doc.status === 'pago' || doc.status === 'sorteado') list.push(doc);
      } else if (doc.status === 'pago' || doc.status === 'reservado' || doc.status === 'sorteado') {
        list.push(doc);
      }
    });
    return list.sort((a, b) => a.numero - b.numero);
  }, [numbersMap, config.podeSortearApenasNumerosPagos]);

  const filteredPayments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return payments.filter((p) => {
      if (paymentFilter !== 'todos' && p.status !== paymentFilter) return false;
      if (!q) return true;
      const part = participantsMap.get(p.participanteId);
      const fullName = (part?.nome || p.participanteNome).toLowerCase();
      const phone = (part?.telefone || p.participanteTelefone || '').toLowerCase();
      return (
        fullName.includes(q) ||
        phone.includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.numeros.some((n) => padNumber(n, config.numeroFinal).includes(q))
      );
    });
  }, [payments, paymentFilter, searchTerm, config.numeroFinal, participantsMap]);

  const previewPixPayload = useMemo(
    () =>
      generatePixPayload({
        chave: draftConfig.pixChave,
        nomeRecebedor: draftConfig.pixNomeRecebedor,
        cidadeRecebedor: draftConfig.pixCidadeRecebedor,
        valor: draftConfig.valorPorNumero,
        txid: 'PREVIEW',
        manualOverride: draftConfig.pixCodigoCopiaEColaManual,
      }),
    [draftConfig]
  );

  if (!user || !isAdmin) {
    const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
    const standaloneAdminUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}?admin=1`
        : '?admin=1';

    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center max-w-lg mx-auto space-y-5">
        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6 text-slate-800" />
        </div>
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Área Restrita: Administração e Resultados
          </h2>
          <p className="text-sm text-slate-600 mt-2">
            {user
              ? `A conta conectada (${user.email}) não possui permissão de administrador. O link público de divulgação exibe apenas os números, pagamento Pix e envio de comprovante.`
              : 'Esta área é restrita à organização da rifa para confirmar pagamentos Pix, gerenciar participantes e consultar ou realizar o sorteio.'}
          </p>
        </div>

        {authError && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-left text-xs text-red-900 space-y-2">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              Não foi possível concluir o login ({authError.code || 'erro'})
            </p>
            <p className="text-red-800">{authError.message}</p>
            {authError.code === 'auth/unauthorized-domain' && currentHost && (
              <p className="text-red-800 pt-1">
                Domínio atual: <span className="font-mono font-semibold">{currentHost}</span>.
                Adicione este domínio em Firebase Console → Authentication → Settings → Domínios
                autorizados.
              </p>
            )}
          </div>
        )}

        {!user && (
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={onSignIn}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              Entrar como Administrador (Google)
            </button>

            <a
              href={standaloneAdminUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
            >
              Abrir área administrativa em nova aba
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <p className="text-[11px] text-slate-500">
              Dica: se o navegador bloquear o pop-up do Google dentro desta janela, use o botão
              &ldquo;Abrir área administrativa em nova aba&rdquo;.
            </p>
          </div>
        )}
      </div>
    );
  }

  const adminName = user.displayName || user.email || 'Administrador';

  const handleConfirmPayment = async (payment: PaymentDoc) => {
    setBusyId(payment.id);
    setFeedback(null);
    try {
      await confirmPaymentAdmin(
        payment,
        participantsMap.get(payment.participanteId),
        user.uid,
        adminName,
        config.numeroFinal
      );
      setFeedback({
        type: 'ok',
        text: `Pagamento ${payment.id} confirmado! Números marcados como pagos.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao confirmar pagamento.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelReservation = async (payment: PaymentDoc) => {
    setBusyId(payment.id);
    setFeedback(null);
    try {
      await cancelReservationAdmin(
        payment,
        numbersMap,
        participantsMap.get(payment.participanteId),
        user.uid,
        adminName,
        config.numeroFinal
      );
      setFeedback({
        type: 'ok',
        text: `Reserva ${payment.id} cancelada e números liberados.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao cancelar reserva.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReleaseExpired = async () => {
    setBusyId('release-expired');
    setFeedback(null);
    try {
      const count = await releaseExpiredNumbersAdmin(
        stats.expiredDocs,
        payments,
        user.uid,
        adminName
      );
      setFeedback({
        type: 'ok',
        text:
          count > 0
            ? `${count} número(s) com reserva expirada foram liberados.`
            : 'Nenhuma reserva expirada para liberar.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao liberar reservas.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (draftConfig.titulo.trim().length < VALIDATION_LIMITS.TITULO_MIN) {
      setFeedback({ type: 'err', text: 'O título deve ter pelo menos 3 caracteres.' });
      return;
    }
    if (draftConfig.numeroFinal < draftConfig.numeroInicial) {
      setFeedback({
        type: 'err',
        text: 'O número final deve ser maior ou igual ao inicial.',
      });
      return;
    }
    if (draftConfig.numeroFinal - draftConfig.numeroInicial > 500) {
      setFeedback({
        type: 'err',
        text: 'A cartela suporta no máximo 500 números por edição.',
      });
      return;
    }
    if (draftConfig.pixChave.trim().length < VALIDATION_LIMITS.PIX_CHAVE_MIN) {
      setFeedback({ type: 'err', text: 'Informe uma chave Pix válida.' });
      return;
    }

    setSavingConfig(true);
    try {
      await saveRaffleConfigAdmin(draftConfig, user.uid, adminName);
      setFeedback({
        type: 'ok',
        text: 'Configurações da rifa e dados Pix salvos com sucesso.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar configurações.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApplyVangyPreset = async () => {
    setDraftConfig(DEFAULT_RAFFLE_CONFIG);
    setSavingConfig(true);
    setFeedback(null);
    try {
      await saveRaffleConfigAdmin(DEFAULT_RAFFLE_CONFIG, user.uid, adminName);
      setFeedback({
        type: 'ok',
        text: 'Configuração padrão Rifa Especial - Vangy (200 números · R$ 25,00 · Nubank) aplicada!',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao aplicar padrão.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunDraw = async () => {
    if (eligibleDrawNumbers.length === 0) {
      setFeedback({
        type: 'err',
        text: 'Confirme ao menos um pagamento Pix antes de realizar o sorteio.',
      });
      return;
    }

    setDrawing(true);
    setFeedback(null);

    const interval = window.setInterval(() => {
      const randIdx = Math.floor(Math.random() * eligibleDrawNumbers.length);
      setRollingNumber(eligibleDrawNumbers[randIdx].numero);
    }, 85);

    window.setTimeout(async () => {
      window.clearInterval(interval);
      try {
        const res = await executeDrawAdmin(
          config,
          eligibleDrawNumbers,
          participantsMap,
          user.uid,
          adminName
        );
        setRollingNumber(res.winnerNumber);
        confetti({
          particleCount: 110,
          spread: 75,
          origin: { y: 0.6 },
        });
        setFeedback({
          type: 'ok',
          text: `Sorteio concluído! Número vencedor: ${padNumber(
            res.winnerNumber,
            config.numeroFinal
          )} (${res.winnerName}) · Protocolo ${res.protocolo}`,
        });
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Erro ao executar sorteio.',
        });
      } finally {
        setDrawing(false);
      }
    }, 2200);
  };

  const handleResetRaffle = async () => {
    setBusyId('reset');
    setFeedback(null);
    try {
      const allNums = Array.from(numbersMap.values());
      await resetRaffleAdmin(config, allNums, payments, participants, user.uid, adminName);
      setConfirmingReset(false);
      setRollingNumber(null);
      setFeedback({
        type: 'ok',
        text: 'Rifa reiniciada com sucesso. Todos os números estão disponíveis novamente.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao reiniciar rifa.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleExportJson = () => {
    const allNumbersJson = [];
    for (let n = config.numeroInicial; n <= config.numeroFinal; n++) {
      const d = numbersMap.get(n);
      allNumbersJson.push({
        numero: n,
        status: d?.status ?? 'disponivel',
        participante_id: d?.participanteId ?? null,
        reserva_expira_em: d?.reservaExpiraEm ? d.reservaExpiraEm.toDate().toISOString() : null,
        pagamento_id: d?.pagamentoId ?? null,
      });
    }

    const payload = {
      sistema: {
        nome: config.titulo,
        versao: '1.0.0',
        moeda: 'BRL',
        idioma: 'pt-BR',
        status: config.statusSistema,
      },
      configuracao_sorteio: {
        titulo: config.titulo,
        descricao: config.descricao,
        numero_inicial: config.numeroInicial,
        numero_final: config.numeroFinal,
        valor_por_numero: config.valorPorNumero,
        quantidade_maxima_por_participante: config.quantidadeMaximaPorParticipante,
        permite_reserva: config.permiteReserva,
        tempo_expiracao_reserva_minutos: config.tempoExpiracaoReservaMinutos,
        pode_sortear_apenas_numeros_pagos: config.podeSortearApenasNumerosPagos,
      },
      pix: {
        ativo: config.pixAtivo,
        tipo_chave: config.pixTipoChave,
        chave: config.pixChave,
        banco: config.pixBanco,
        nome_recebedor: config.pixNomeRecebedor,
        cidade_recebedor: config.pixCidadeRecebedor,
        instrucao_pagamento: config.pixInstrucaoPagamento,
        codigo_copia_e_cola: generatePixPayload({
          chave: config.pixChave,
          nomeRecebedor: config.pixNomeRecebedor,
          cidadeRecebedor: config.pixCidadeRecebedor,
          valor: config.valorPorNumero,
          manualOverride: config.pixCodigoCopiaEColaManual,
        }),
        confirmacao_automatica: false,
        confirmacao_manual: true,
      },
      numeros: allNumbersJson,
      participantes: participants.map((p) => ({
        id: p.id,
        nome: p.nome,
        telefone: p.telefone,
        email: p.email,
        numeros_escolhidos: p.numerosEscolhidos,
        data_cadastro: p.dataCadastro ? p.dataCadastro.toDate().toISOString() : null,
        status: p.status,
      })),
      pagamentos: payments.map((p) => ({
        id: p.id,
        participante_id: p.participanteId,
        numeros: p.numeros,
        valor: p.valor,
        metodo: p.metodo,
        status: p.status,
        comprovante_texto: p.comprovanteTexto,
        criado_em: p.criadoEm ? p.criadoEm.toDate().toISOString() : null,
        confirmado_em: p.confirmadoEm ? p.confirmadoEm.toDate().toISOString() : null,
        confirmado_por: p.confirmadoPor ?? null,
      })),
      sorteio_restrito: {
        status: drawResult?.sorteioStatus ?? config.sorteioStatus,
        realizado_em: drawResult?.sorteioRealizadoEm
          ? drawResult.sorteioRealizadoEm.toDate().toISOString()
          : null,
        numeros_elegiveis: eligibleDrawNumbers.map((n) => n.numero),
        numero_sorteado: drawResult?.sorteioNumeroSorteado ?? null,
        participante_vencedor_id: drawResult?.sorteioParticipanteVencedorId ?? null,
        nome_vencedor: drawResult?.sorteioNomeVencedor ?? null,
        telefone_vencedor: drawResult?.sorteioTelefoneVencedor ?? null,
        protocolo: drawResult?.sorteioProtocolo ?? null,
      },
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rifa-vangy-export-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const effectiveDrawStatus = drawResult?.sorteioStatus ?? config.sorteioStatus;
  const effectiveWinnerNumber =
    drawResult?.sorteioNumeroSorteado ?? config.sorteioNumeroSorteado ?? null;
  const effectiveWinnerName =
    drawResult?.sorteioNomeVencedor ?? config.sorteioNomeVencedor ?? null;
  const effectiveWinnerPhone = drawResult?.sorteioTelefoneVencedor ?? null;
  const effectiveProtocol = drawResult?.sorteioProtocolo ?? config.sorteioProtocolo ?? null;

  return (
    <div className="space-y-8">
      {/* Header & KPI Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900">
            Área Restrita — Administração e Resultados
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Administrador: {adminName} · Dados visíveis apenas para organizadores autorizados
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {stats.expiredDocs.length > 0 && (
            <button
              type="button"
              disabled={busyId === 'release-expired'}
              onClick={handleReleaseExpired}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Liberar {stats.expiredDocs.length} expirada(s)
            </button>
          )}
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar JSON
          </button>
        </div>
      </div>

      {/* 4-Column KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Arrecadação Confirmada</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 tabular-nums mt-1.5">
            {formatBRL(stats.totalRevenue)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {stats.paidCount} de {stats.totalNumbers} números pagos
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Aguardando Confirmação</p>
          <p className="text-2xl font-bold font-mono text-amber-700 tabular-nums mt-1.5">
            {formatBRL(stats.pendingRevenue)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {stats.pendingCount} pedido(s) · {stats.reservedCount} números reservados
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Disponibilidade da Cartela</p>
          <p className="text-2xl font-bold font-mono text-slate-900 tabular-nums mt-1.5">
            {stats.availableCount} livre(s)
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {Math.round(((stats.totalNumbers - stats.availableCount) / stats.totalNumbers) * 100)}%
            preenchida
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Participantes Cadastrados</p>
          <p className="text-2xl font-bold font-mono text-slate-900 tabular-nums mt-1.5">
            {participants.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Sorteio: {effectiveDrawStatus === 'realizado' ? 'Realizado' : 'Em andamento'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-lg border text-sm flex items-center gap-2.5 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Admin Segmented Sub-navigation */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg overflow-x-auto">
        {(
          [
            { id: 'pagamentos', label: 'Pagamentos Pix', icon: Wallet },
            { id: 'participantes', label: 'Participantes', icon: Users },
            { id: 'sorteio', label: 'Resultados e Sorteio', icon: Trophy },
            { id: 'configuracoes', label: 'Configurações e Pix', icon: Settings },
            { id: 'historico', label: 'Histórico', icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
              {tab.id === 'pagamentos' && stats.pendingCount > 0 && (
                <span className="font-mono text-[11px] font-semibold text-amber-700">
                  ({stats.pendingCount})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PAGAMENTOS */}
      {activeTab === 'pagamentos' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'aguardando_confirmacao', label: 'Pendentes' },
                  { id: 'confirmado', label: 'Confirmados' },
                  { id: 'cancelado', label: 'Cancelados' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setPaymentFilter(f.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    paymentFilter === f.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar nome, telefone ou número"
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {filteredPayments.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Nenhum pagamento registrado neste filtro.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Participante</th>
                    <th className="py-3 px-4">Números</th>
                    <th className="py-3 px-4 text-right">Valor</th>
                    <th className="py-3 px-4">Comprovante / Pix</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredPayments.map((payment) => {
                    const part = participantsMap.get(payment.participanteId);
                    const fullName = part?.nome || payment.participanteNome;
                    const phone = part?.telefone || payment.participanteTelefone || '';
                    const waTarget = buildWhatsAppTarget(phone);
                    const isPending = payment.status === 'aguardando_confirmacao';
                    const isBusy = busyId === payment.id;

                    return (
                      <tr key={payment.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-slate-900">{fullName}</p>
                          <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                            <span className="font-mono tabular-nums">
                              {phone || '—'}
                            </span>
                            {waTarget && (
                              <a
                                href={`https://wa.me/${waTarget}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                              >
                                <MessageCircle className="w-3 h-3" />
                                WhatsApp
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs font-medium text-slate-900 tabular-nums">
                          {payment.numeros
                            .slice()
                            .sort((a, b) => a - b)
                            .map((n) => padNumber(n, config.numeroFinal))
                            .join(', ')}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatBRL(payment.valor)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 max-w-[220px]">
                          {payment.comprovanteTexto ? (
                            <p
                              className="font-mono text-slate-800 truncate"
                              title={payment.comprovanteTexto}
                            >
                              {payment.comprovanteTexto}
                            </p>
                          ) : (
                            <span className="text-slate-400">Sem código informado</span>
                          )}
                          {payment.comprovanteEnviadoWhatsapp && (
                            <p className="text-emerald-700 font-medium mt-0.5">
                              Enviado via WhatsApp
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-medium whitespace-nowrap">
                          {payment.status === 'confirmado' ? (
                            <span className="text-emerald-700">Confirmado</span>
                          ) : payment.status === 'cancelado' ? (
                            <span className="text-slate-400">Cancelado</span>
                          ) : (
                            <span className="text-amber-700">Aguardando Pix</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {isPending ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleConfirmPayment(payment)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Confirmar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleCancelReservation(payment)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md transition-colors disabled:opacity-50"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 font-mono">
                              {payment.id.slice(0, 12)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PARTICIPANTES */}
      {activeTab === 'participantes' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {participants.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Nenhum participante registrado até o momento.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Nome</th>
                    <th className="py-3 px-4">Telefone / WhatsApp</th>
                    <th className="py-3 px-4">E-mail</th>
                    <th className="py-3 px-4">Números</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {participants.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-medium text-slate-900">{p.nome}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {p.telefone}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{p.email || '—'}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-900 tabular-nums">
                        {p.numerosEscolhidos.length > 0
                          ? p.numerosEscolhidos
                              .slice()
                              .sort((a, b) => a - b)
                              .map((n) => padNumber(n, config.numeroFinal))
                              .join(', ')
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        {p.status === 'confirmado' ? (
                          <span className="text-emerald-700">Confirmado</span>
                        ) : (
                          <span className="text-amber-700">Aguardando pagamento</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: RESULTADOS E SORTEIO (RESTRITO) */}
      {activeTab === 'sorteio' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-8 text-center space-y-6">
            <div className="w-14 h-14 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
              <Trophy className="w-7 h-7 text-amber-600" />
            </div>

            <div>
              <h3 className="text-2xl font-semibold text-slate-900">
                Apuração Restrita e Resultados
              </h3>
              <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto">
                Os resultados são privados e acessíveis somente nesta área administrativa. O
                sorteio utiliza seleção aleatória criptográfica entre os{' '}
                <span className="font-semibold text-slate-900 tabular-nums">
                  {eligibleDrawNumbers.length}
                </span>{' '}
                {config.podeSortearApenasNumerosPagos
                  ? 'números com pagamento confirmado.'
                  : 'números elegíveis.'}
              </p>
            </div>

            <div className="py-6 px-4 bg-slate-900 text-white rounded-xl max-w-sm mx-auto">
              <p className="text-xs text-slate-400">
                {drawing
                  ? 'Sorteando número...'
                  : effectiveDrawStatus === 'realizado'
                  ? 'Número Sorteado'
                  : 'Aguardando Sorteio'}
              </p>
              <p className="text-5xl font-bold font-mono tabular-nums tracking-tight mt-2">
                {rollingNumber !== null
                  ? padNumber(rollingNumber, config.numeroFinal)
                  : effectiveWinnerNumber != null
                  ? padNumber(effectiveWinnerNumber, config.numeroFinal)
                  : '--'}
              </p>
              {effectiveDrawStatus === 'realizado' && !drawing && (
                <div className="mt-4 pt-3 border-t border-slate-800 space-y-1.5">
                  <p className="text-sm font-semibold text-amber-400">
                    Vencedor: {effectiveWinnerName}
                  </p>
                  {effectiveWinnerPhone && (
                    <a
                      href={`https://wa.me/${buildWhatsAppTarget(effectiveWinnerPhone)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:underline font-mono"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {effectiveWinnerPhone}
                    </a>
                  )}
                  <p className="text-xs font-mono text-slate-400">{effectiveProtocol}</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              {effectiveDrawStatus !== 'realizado' ? (
                <button
                  type="button"
                  disabled={drawing || eligibleDrawNumbers.length === 0}
                  onClick={handleRunDraw}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  <Sparkles className="w-4 h-4" />
                  {drawing ? 'Realizando sorteio...' : 'Sortear Número Agora'}
                </button>
              ) : !confirmingReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmingReset(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-4 h-4" />
                  Iniciar Nova Edição da Rifa
                </button>
              ) : (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-3 max-w-md mx-auto">
                  <p className="text-xs font-medium text-amber-900 flex items-center justify-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    Isso limpará os números, reservas e pagamentos atuais para começar uma nova
                    edição. Confirmar?
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === 'reset'}
                      onClick={handleResetRaffle}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                    >
                      {busyId === 'reset' ? 'Reiniciando...' : 'Sim, reiniciar rifa'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingReset(false)}
                      className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Números Elegíveis para Sorteio ({eligibleDrawNumbers.length})
            </h4>
            {eligibleDrawNumbers.length === 0 ? (
              <p className="text-xs text-slate-500">
                Nenhum número pago confirmado ainda. Confirme os pagamentos Pix na aba Pagamentos
                Pix.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-72 overflow-y-auto">
                {eligibleDrawNumbers.map((doc) => (
                  <span
                    key={doc.numero}
                    title={doc.participanteNomeExibicao || ''}
                    className="px-2.5 py-1 text-xs font-mono font-medium bg-slate-100 text-slate-900 border border-slate-200 rounded-md tabular-nums"
                  >
                    {padNumber(doc.numero, config.numeroFinal)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CONFIGURAÇÕES E PIX */}
      {activeTab === 'configuracoes' && (
        <form onSubmit={handleSaveConfig} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Dados da Rifa</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure título, objetivo, faixa de 200 números e valor por cota.
                </p>
              </div>
              <button
                type="button"
                disabled={savingConfig}
                onClick={handleApplyVangyPreset}
                className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
              >
                Restaurar Padrão Vangy (200 nº · R$ 25)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Título da Rifa
                </label>
                <input
                  type="text"
                  required
                  minLength={VALIDATION_LIMITS.TITULO_MIN}
                  maxLength={VALIDATION_LIMITS.TITULO_MAX}
                  value={draftConfig.titulo}
                  onChange={(e) => setDraftConfig({ ...draftConfig, titulo: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Objetivo da Rifa / Descrição
                </label>
                <textarea
                  rows={5}
                  required
                  maxLength={VALIDATION_LIMITS.DESCRICAO_MAX}
                  value={draftConfig.descricao}
                  onChange={(e) => setDraftConfig({ ...draftConfig, descricao: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status do Sistema
                </label>
                <select
                  value={draftConfig.statusSistema}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      statusSistema: e.target.value as RaffleSystemStatus,
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="aberto">Aberto para reservas</option>
                  <option value="pausado">Pausado</option>
                  <option value="encerrado">Encerrado</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Valor por Número (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={draftConfig.valorPorNumero}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      valorPorNumero: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Número Inicial
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  required
                  value={draftConfig.numeroInicial}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      numeroInicial: Number(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Número Final (máx. 500 cotas)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  required
                  value={draftConfig.numeroFinal}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      numeroFinal: Number(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Máximo por Participante
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  required
                  value={draftConfig.quantidadeMaximaPorParticipante}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      quantidadeMaximaPorParticipante: Number(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Expiração da Reserva (minutos)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10080}
                  required
                  value={draftConfig.tempoExpiracaoReservaMinutos}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      tempoExpiracaoReservaMinutos: Number(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="pt-5 border-t border-slate-100 space-y-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  Configuração do Pix e WhatsApp
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  O QR Code e o código Pix Copia e Cola são gerados automaticamente a partir destes
                  dados.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tipo de Chave Pix
                  </label>
                  <select
                    value={draftConfig.pixTipoChave}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        pixTipoChave: e.target.value as PixKeyType,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="email">E-mail</option>
                    <option value="cpf">CPF</option>
                    <option value="cnpj">CNPJ</option>
                    <option value="telefone">Telefone</option>
                    <option value="aleatoria">Chave Aleatória</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Chave Pix
                  </label>
                  <input
                    type="text"
                    required
                    minLength={VALIDATION_LIMITS.PIX_CHAVE_MIN}
                    maxLength={VALIDATION_LIMITS.PIX_CHAVE_MAX}
                    value={draftConfig.pixChave}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, pixChave: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Banco
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.PIX_BANCO_MAX}
                    value={draftConfig.pixBanco}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, pixBanco: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome do Recebedor
                  </label>
                  <input
                    type="text"
                    required
                    minLength={VALIDATION_LIMITS.RECEBEDOR_MIN}
                    maxLength={VALIDATION_LIMITS.RECEBEDOR_MAX}
                    value={draftConfig.pixNomeRecebedor}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, pixNomeRecebedor: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cidade do Recebedor
                  </label>
                  <input
                    type="text"
                    required
                    minLength={VALIDATION_LIMITS.CIDADE_MIN}
                    maxLength={VALIDATION_LIMITS.CIDADE_MAX}
                    value={draftConfig.pixCidadeRecebedor}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, pixCidadeRecebedor: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    WhatsApp para Comprovantes
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.WHATSAPP_MAX}
                    value={draftConfig.whatsappContato}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, whatsappContato: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Instruções de Pagamento
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.INSTRUCAO_MAX}
                    value={draftConfig.pixInstrucaoPagamento}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        pixInstrucaoPagamento: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código Pix Copia e Cola Manual (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.COPIA_COLA_MAX}
                    value={draftConfig.pixCodigoCopiaEColaManual}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        pixCodigoCopiaEColaManual: e.target.value,
                      })
                    }
                    placeholder="Opcional: 00020126..."
                    className="w-full px-3.5 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftConfig.podeSortearApenasNumerosPagos}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        podeSortearApenasNumerosPagos: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  Sortear apenas entre números pagos
                </label>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                disabled={savingConfig}
                className="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {savingConfig ? 'Salvando...' : 'Salvar Configurações'}
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Pré-visualização do QR Code Pix
            </h4>
            <p className="text-xs text-slate-500">
              Exemplo gerado para 1 cota ({formatBRL(draftConfig.valorPorNumero)}).
            </p>

            <div className="p-5 bg-slate-50 border border-slate-200 rounded-lg flex flex-col items-center">
              {previewPixPayload ? (
                <div className="bg-white p-3 rounded-lg border border-slate-200">
                  <QRCodeSVG value={previewPixPayload} size={156} level="M" />
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-8 text-center">
                  Preencha uma chave Pix válida para visualizar o QR Code.
                </p>
              )}
            </div>

            {previewPixPayload && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-600">Payload EMV gerado</p>
                <p className="text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-2.5 break-all">
                  {previewPixPayload}
                </p>
              </div>
            )}
          </div>
        </form>
      )}

      {/* TAB 5: HISTÓRICO */}
      {activeTab === 'historico' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {history.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Nenhum registro no histórico ainda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {history.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="py-3.5 px-5 flex flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <p className="text-slate-900">{item.descricao}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Por {item.atorNome} · {item.tipo.replace('_', ' ')}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {item.criadoEm ? item.criadoEm.toDate().toLocaleString('pt-BR') : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
