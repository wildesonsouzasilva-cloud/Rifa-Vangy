import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  Copy,
  Gift,
  LogOut,
  MessageCircle,
  Share2,
  Ticket,
  Trash2,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  AuditHistoryDoc,
  BOOTSTRAP_ADMIN_EMAILS,
  DEFAULT_RAFFLE_CONFIG,
  DrawResultDoc,
  ParticipantDoc,
  PaymentDoc,
  RaffleConfig,
  RaffleNumberDoc,
  VALIDATION_LIMITS,
} from './types/raffle';
import {
  buildWhatsAppShareUrl,
  formatBRL,
  formatPhoneMask,
  padNumber,
} from './utils/pix';
import {
  ensureDefaultConfigIfAdmin,
  fetchPaymentsByIds,
  getLocalPaymentIds,
  reserveNumbersTransaction,
  ReserveNumbersResult,
} from './services/raffleService';
import { NumberGridBoard } from './components/NumberGridBoard';
import { PixCheckoutCard } from './components/PixCheckoutCard';
import { MyNumbersSection } from './components/MyNumbersSection';
import { AdminDashboard } from './components/AdminDashboard';

type AppView = 'rifa' | 'meus-numeros' | 'admin';

const PERFUME_FEM_IMG = '/assets/aistudio/WhatsApp_Image_2026-12-12_at_19.08.37_a6769d8c.jpeg';
const PERFUME_MASC_IMG = '/assets/aistudio/WhatsApp_Image_2026-12-12_at_19.09.40_ad90b30c.jpeg';
const BRAND_LOGO_IMG = '/favicon.jpg';

function mapFirebaseAuthError(error: unknown): { code: string; message: string } {
  const errObj = error as { code?: string; message?: string };
  const code = errObj?.code || '';
  const rawMessage = errObj?.message || String(error);

  if (code === 'auth/popup-blocked') {
    return {
      code,
      message:
        'O navegador bloqueou a janela de login do Google. Clique em "Abrir área administrativa em nova aba" logo abaixo para entrar sem bloqueios.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      message:
        'Este domínio ainda não foi autorizado no Firebase Authentication para login com Google.',
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      message:
        'O provedor de login Google precisa estar ativado no Firebase Console (Authentication → Sign-in method).',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      message: 'Falha de conexão ao autenticar com o Google. Verifique sua internet e tente novamente.',
    };
  }
  if (code === 'auth/cancelled-popup-request') {
    return {
      code,
      message: 'Uma solicitação anterior foi interrompida. Tente clicar novamente ou abra em nova aba.',
    };
  }
  return {
    code: code || 'auth/erro',
    message: rawMessage || 'Não foi possível concluir o login com Google.',
  };
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<{ code: string; message: string } | null>(null);
  const [isAdminDoc, setIsAdminDoc] = useState(false);
  const [activeView, setActiveView] = useState<AppView>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('admin') === '1' || window.location.hash === '#admin') {
        return 'admin';
      }
    }
    return 'rifa';
  });

  const [config, setConfig] = useState<RaffleConfig>(DEFAULT_RAFFLE_CONFIG);
  const [configExistsInDb, setConfigExistsInDb] = useState(false);
  const [numbersMap, setNumbersMap] = useState<Map<number, RaffleNumberDoc>>(new Map());
  const [myPayments, setMyPayments] = useState<PaymentDoc[]>([]);

  // Admin-only datasets (restricted)
  const [drawResult, setDrawResult] = useState<DrawResultDoc | null>(null);
  const [allPayments, setAllPayments] = useState<PaymentDoc[]>([]);
  const [allParticipants, setAllParticipants] = useState<ParticipantDoc[]>([]);
  const [auditHistory, setAuditHistory] = useState<AuditHistoryDoc[]>([]);

  // Participant selection & checkout form (login-free)
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [recentReservation, setRecentReservation] = useState<ReserveNumbersResult | null>(
    null
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedPixPublic, setCopiedPixPublic] = useState(false);
  const [femImgError, setFemImgError] = useState(false);
  const [mascImgError, setMascImgError] = useState(false);

  const adminInitAttemptedRef = useRef(false);

  const isAdmin = useMemo(() => {
    if (!user || !user.emailVerified) return false;
    const emailLower = (user.email || '').toLowerCase();
    return BOOTSTRAP_ADMIN_EMAILS.includes(emailLower) || isAdminDoc;
  }, [user, isAdminDoc]);

  const refreshLocalPayments = useCallback(async (addedId?: string) => {
    const ids = getLocalPaymentIds();
    const listToLoad = addedId ? Array.from(new Set([addedId, ...ids])) : ids;
    const loaded = await fetchPaymentsByIds(listToLoad);
    setMyPayments(loaded);
  }, []);

  // 1. Auth listener (used for Admin access only)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        setAuthError(null);
      }
    });
    return unsub;
  }, []);

  // 2. Load local reservations for "Meus Números" without requiring login
  useEffect(() => {
    void refreshLocalPayments();
  }, [refreshLocalPayments]);

  // 3. Check /admins/{uid} when signed in
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setIsAdminDoc(false);
      return;
    }
    const emailLower = (user.email || '').toLowerCase();
    if (BOOTSTRAP_ADMIN_EMAILS.includes(emailLower)) {
      setIsAdminDoc(true);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'admins', user.uid))
      .then((snap) => {
        if (!cancelled) setIsAdminDoc(snap.exists());
      })
      .catch(() => {
        if (!cancelled) setIsAdminDoc(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // 4. Auto-initialize or upgrade default config once when admin enters
  useEffect(() => {
    if (!authReady || !isAdmin || adminInitAttemptedRef.current) {
      return;
    }
    adminInitAttemptedRef.current = true;
    void ensureDefaultConfigIfAdmin();
  }, [authReady, isAdmin]);

  // 5. Live config subscription
  useEffect(() => {
    const ref = doc(db, 'config', 'sorteio_atual');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as RaffleConfig;
          if (data.pixChave === 'SUA-CHAVE-PIX-AQUI' && data.titulo === 'Sorteio Especial') {
            setConfig(DEFAULT_RAFFLE_CONFIG);
          } else {
            setConfig({
              ...DEFAULT_RAFFLE_CONFIG,
              ...data,
            });
          }
          setConfigExistsInDb(true);
        } else {
          setConfig(DEFAULT_RAFFLE_CONFIG);
          setConfigExistsInDb(false);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'config/sorteio_atual');
      }
    );
    return unsub;
  }, []);

  // 6. Live number grid subscription (public, zero PII, bounded)
  useEffect(() => {
    const q = query(collection(db, 'numeros'), limit(500));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next = new Map<number, RaffleNumberDoc>();
        snap.forEach((d) => {
          const data = d.data() as RaffleNumberDoc;
          next.set(data.numero, data);
        });
        setNumbersMap(next);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'numeros');
      }
    );
    return unsub;
  }, []);

  // 7. Admin-only subscriptions (only mounted when admin is viewing AdminDashboard)
  useEffect(() => {
    if (!authReady || !user || !isAdmin || activeView !== 'admin') {
      return;
    }

    const unsubResult = onSnapshot(
      doc(db, 'resultados', 'oficial'),
      (snap) => {
        setDrawResult(snap.exists() ? (snap.data() as DrawResultDoc) : null);
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'resultados/oficial')
    );

    const unsubPay = onSnapshot(
      query(collection(db, 'pagamentos'), orderBy('criadoEm', 'desc'), limit(200)),
      (snap) => {
        const list: PaymentDoc[] = [];
        snap.forEach((d) => list.push(d.data() as PaymentDoc));
        setAllPayments(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'pagamentos')
    );

    const unsubPart = onSnapshot(
      query(collection(db, 'participantes'), limit(200)),
      (snap) => {
        const list: ParticipantDoc[] = [];
        snap.forEach((d) => list.push(d.data() as ParticipantDoc));
        setAllParticipants(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'participantes')
    );

    const unsubHist = onSnapshot(
      query(collection(db, 'historico'), orderBy('criadoEm', 'desc'), limit(100)),
      (snap) => {
        const list: AuditHistoryDoc[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...(d.data() as AuditHistoryDoc) }));
        setAuditHistory(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'historico')
    );

    return () => {
      unsubResult();
      unsubPay();
      unsubPart();
      unsubHist();
    };
  }, [authReady, user, isAdmin, activeView]);

  const boardStats = useMemo(() => {
    const nowMs = Date.now();
    let available = 0;
    let total = 0;
    for (let n = config.numeroInicial; n <= config.numeroFinal; n++) {
      total++;
      const d = numbersMap.get(n);
      if (!d || d.status === 'disponivel' || d.status === 'cancelado') {
        available++;
      } else if (d.status === 'reservado') {
        const expMs = d.reservaExpiraEm ? d.reservaExpiraEm.toMillis() : 0;
        if (expMs <= nowMs) available++;
      }
    }
    return { available, total };
  }, [config.numeroInicial, config.numeroFinal, numbersMap]);

  const handleGoogleAdminSignIn = async (): Promise<User | null> => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      return cred.user;
    } catch (error) {
      const errObj = error as { code?: string };
      if (errObj?.code === 'auth/popup-closed-by-user') {
        setAuthError({
          code: 'auth/popup-closed-by-user',
          message:
            'A janela de login foi fechada antes da conclusão. Tente novamente ou abra a área administrativa em nova aba.',
        });
      } else {
        setAuthError(mapFirebaseAuthError(error));
      }
      return null;
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    if (activeView === 'admin') {
      setActiveView('rifa');
    }
  };

  const handleToggleNumber = (num: number) => {
    setFormError('');
    setSelectedNumbers((prev) => {
      if (prev.includes(num)) {
        return prev.filter((n) => n !== num);
      }
      if (prev.length >= config.quantidadeMaximaPorParticipante) {
        setFormError(
          `Você pode escolher até ${config.quantidadeMaximaPorParticipante} números por reserva.`
        );
        return prev;
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handlePickRandom = () => {
    setFormError('');
    if (selectedNumbers.length >= config.quantidadeMaximaPorParticipante) {
      setFormError(
        `Limite máximo de ${config.quantidadeMaximaPorParticipante} números por reserva atingido.`
      );
      return;
    }

    const nowMs = Date.now();
    const candidates: number[] = [];
    for (let n = config.numeroInicial; n <= config.numeroFinal; n++) {
      if (selectedNumbers.includes(n)) continue;
      const d = numbersMap.get(n);
      if (!d || d.status === 'disponivel' || d.status === 'cancelado') {
        candidates.push(n);
      } else if (d.status === 'reservado') {
        const expMs = d.reservaExpiraEm ? d.reservaExpiraEm.toMillis() : 0;
        if (expMs <= nowMs) candidates.push(n);
      }
    }

    if (candidates.length === 0) {
      setFormError('Não há mais números disponíveis para seleção aleatória.');
      return;
    }

    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    setSelectedNumbers((prev) => [...prev, picked].sort((a, b) => a - b));
  };

  const handleReserveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (config.statusSistema !== 'aberto' || config.sorteioStatus === 'realizado') {
      setFormError('Esta rifa não está aberta para novas reservas no momento.');
      return;
    }

    if (selectedNumbers.length === 0) {
      setFormError('Escolha ao menos um número disponível na cartela.');
      return;
    }

    const finalNome = nome.trim();
    const finalEmail = email.trim();
    const finalTelefone = telefone.trim();

    if (finalNome.length < VALIDATION_LIMITS.NOME_MIN) {
      setFormError('Informe seu nome completo para registrar os números.');
      return;
    }

    if (
      finalTelefone.length < VALIDATION_LIMITS.TELEFONE_MIN ||
      !VALIDATION_LIMITS.TELEFONE_PATTERN.test(finalTelefone)
    ) {
      setFormError('Informe um telefone/WhatsApp válido para contato e envio do prêmio.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await reserveNumbersTransaction({
        nome: finalNome,
        telefone: finalTelefone,
        email: finalEmail,
        selectedNumbers,
      });
      setRecentReservation(res);
      setSelectedNumbers([]);
      void refreshLocalPayments(res.pagamentoId);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Não foi possível concluir a reserva.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const publicBaseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(publicBaseUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyPublicPix = async () => {
    try {
      await navigator.clipboard.writeText(config.pixChave);
      setCopiedPixPublic(true);
      window.setTimeout(() => setCopiedPixPublic(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const recentPaymentDoc = useMemo(() => {
    if (!recentReservation) return null;
    const live = myPayments.find((p) => p.id === recentReservation.pagamentoId);
    if (live) {
      return {
        ...live,
        participanteNome: recentReservation.participanteNome || live.participanteNome,
      };
    }
    return {
      id: recentReservation.pagamentoId,
      participanteId: recentReservation.participanteId,
      participanteNome: recentReservation.participanteNome,
      numeros: recentReservation.numeros,
      valor: recentReservation.totalValue,
      metodo: 'pix',
      status: 'aguardando_confirmacao',
      comprovanteTexto: '',
      comprovanteEnviadoWhatsapp: false,
    } satisfies PaymentDoc;
  }, [recentReservation, myPayments]);

  const totalSelectedAmount = selectedNumbers.length * config.valorPorNumero;
  const shareUrl = buildWhatsAppShareUrl({
    raffleTitle: config.titulo,
    pricePerNumber: config.valorPorNumero,
    totalNumbers: boardStats.total,
    url: publicBaseUrl,
  });

  const scrollToSection = (sectionId: string) => {
    setActiveView('rifa');
    window.setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-slate-900">
      {/* Top Bar Contract: Exactly 3 zones, single-row, whitespace-nowrap */}
      <header className="sticky top-0 z-30 bg-[#FAF9F6]/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand mark (logo + single-line wordmark) */}
          <button
            type="button"
            onClick={() => setActiveView('rifa')}
            className="inline-flex items-center gap-2.5 text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src={BRAND_LOGO_IMG}
              alt="Logotipo Rifa Especial Vangy"
              className="w-7 h-7 rounded-md object-cover border border-slate-200 shrink-0"
            />
            <span>Rifa Vangy</span>
          </button>

          {/* Zone 2: Clean public navigation links (Admin/Resultados visible ONLY to verified Admin) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => scrollToSection('objetivo')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'rifa' ? 'text-slate-900 underline underline-offset-8' : ''
              }`}
            >
              Prêmio e Objetivo
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('cartela')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Escolher Números
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('como-pagar')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Pagamento Pix
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('meus-numeros');
                void refreshLocalPayments();
              }}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'meus-numeros'
                  ? 'text-slate-900 underline underline-offset-8'
                  : ''
              }`}
            >
              Meus Números
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveView('admin')}
                className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                  activeView === 'admin'
                    ? 'text-emerald-800 underline underline-offset-8'
                    : ''
                }`}
              >
                Admin e Resultados
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary action (No login button on public disclosure link!) */}
          <div className="flex items-center gap-3 shrink-0">
            {isAdmin ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair (Admin)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => scrollToSection('cartela')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Ticket className="w-3.5 h-3.5" />
                Escolher Números
              </button>
            )}
          </div>
        </div>

        {/* Mobile quick nav row (compact, <= 15% sticky height) */}
        <div className="md:hidden border-t border-slate-200/70 px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setActiveView('rifa')}
            className={`whitespace-nowrap shrink-0 ${
              activeView === 'rifa' ? 'text-emerald-700 font-semibold' : ''
            }`}
          >
            Números e Pix
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveView('meus-numeros');
              void refreshLocalPayments();
            }}
            className={`whitespace-nowrap shrink-0 ${
              activeView === 'meus-numeros' ? 'text-emerald-700 font-semibold' : ''
            }`}
          >
            Meus Números
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveView('admin')}
              className={`whitespace-nowrap shrink-0 ${
                activeView === 'admin' ? 'text-emerald-700 font-semibold' : ''
              }`}
            >
              Admin e Resultados
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-12">
        {activeView === 'meus-numeros' && (
          <MyNumbersSection
            config={config}
            myPayments={myPayments}
            onRefreshPayments={refreshLocalPayments}
            onGoToGrid={() => scrollToSection('cartela')}
          />
        )}

        {activeView === 'admin' && (
          <AdminDashboard
            user={user}
            isAdmin={isAdmin}
            authError={authError}
            config={config}
            drawResult={drawResult}
            numbersMap={numbersMap}
            payments={allPayments}
            participants={allParticipants}
            history={auditHistory}
            onSignIn={handleGoogleAdminSignIn}
          />
        )}

        {activeView === 'rifa' && (
          <>
            {/* HERO & OBJECTIVE + PRIZE GALLERY */}
            <section id="objetivo" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                  <span>
                    {config.statusSistema === 'aberto' && config.sorteioStatus !== 'realizado'
                      ? 'Rifa aberta'
                      : 'Rifa encerrada'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {padNumber(config.numeroInicial, config.numeroFinal)} a{' '}
                    {padNumber(config.numeroFinal, config.numeroFinal)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Pix Nubank</span>
                </div>

                <h1 className="text-4xl sm:text-5xl font-display font-bold tracking-tight text-slate-900 text-balance leading-[1.1]">
                  {config.titulo}
                </h1>

                <div className="space-y-3 text-sm sm:text-base text-slate-700 leading-relaxed max-w-xl">
                  <p className="text-xs font-semibold tracking-wide text-emerald-800 uppercase">
                    Objetivo da Rifa
                  </p>
                  {config.descricao.split('\n\n').map((paragraph, i) => (
                    <p key={i}>{paragraph}</p>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => scrollToSection('cartela')}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Ticket className="w-4 h-4" />
                    Escolher Números
                  </button>

                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Share2 className="w-4 h-4 text-emerald-700" />
                    Ajudar a divulgar no WhatsApp
                  </a>

                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-700" />
                        Link copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        Copiar link
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Dual Perfume Prize Showcase (Feminine & Masculine) */}
              <div className="lg:col-span-6 flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      Prêmio à escolha do(a) ganhador(a)
                    </p>
                    <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                      1 Perfume Importado — Feminino ou Masculino
                    </h2>
                  </div>
                  <Gift className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
                  <div className="flex flex-col border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                    <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                      {!femImgError ? (
                        <img
                          src={PERFUME_FEM_IMG}
                          alt="Opções de perfumes importados femininos: Chanel Coco Mademoiselle, YSL Libre, Dior J'Adore"
                          referrerPolicy="no-referrer"
                          onError={() => setFemImgError(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                          <Gift className="w-7 h-7 text-slate-400 mb-1" />
                          <span className="text-xs font-medium text-slate-700">
                            Perfumes Femininos
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="p-3 bg-white border-t border-slate-100">
                      <p className="text-sm font-semibold text-slate-900">Perfumes Femininos</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Chanel, YSL Libre, Dior J&apos;Adore e similares
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                    <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                      {!mascImgError ? (
                        <img
                          src={PERFUME_MASC_IMG}
                          alt="Opções de perfumes importados masculinos: Hugo Boss, 212 VIP Black, CK Be, Black Caviar, 1 Million"
                          referrerPolicy="no-referrer"
                          onError={() => setMascImgError(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                          <Gift className="w-7 h-7 text-slate-400 mb-1" />
                          <span className="text-xs font-medium text-slate-700">
                            Perfumes Masculinos
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="p-3 bg-white border-t border-slate-100">
                      <p className="text-sm font-semibold text-slate-900">Perfumes Masculinos</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Hugo Boss, 212 VIP, CK Be, 1 Million e similares
                      </p>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-600">
                  O(a) ganhador(a) poderá escolher livremente entre as opções femininas ou
                  masculinas disponíveis.
                </p>
              </div>
            </section>

            {/* 4-COLUMN KPI STRIP */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Valor por Número</p>
                <p className="text-2xl font-bold font-mono text-slate-900 tabular-nums mt-1">
                  {formatBRL(config.valorPorNumero)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Números Disponíveis</p>
                <p className="text-2xl font-bold font-mono text-emerald-700 tabular-nums mt-1">
                  {boardStats.available} / {boardStats.total}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Prêmio</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">
                  Perfume Importado
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Masculino ou Feminino</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Validade da Reserva</p>
                <p className="text-2xl font-bold font-mono text-slate-900 tabular-nums mt-1">
                  {config.tempoExpiracaoReservaMinutos} min
                </p>
              </div>
            </section>

            {config.sorteioStatus === 'realizado' && (
              <div className="p-5 bg-slate-900 text-white rounded-xl flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold">Rifa encerrada</p>
                  <p className="text-xs text-slate-300 mt-0.5">
                    As reservas desta edição foram encerradas. O resultado fica disponível na área
                    restrita da organização.
                  </p>
                </div>
              </div>
            )}

            {/* MAIN INTERACTIVE RAFFLE BOARD & REGISTRATION/PIX CHECKOUT (100% LOGIN-FREE) */}
            <section id="cartela" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div>
                  <h2 className="text-2xl font-semibold text-slate-900">
                    Escolha seus números (001 a {padNumber(config.numeroFinal, config.numeroFinal)})
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Selecione um ou mais números disponíveis. Números pagos ficam bloqueados
                    automaticamente para evitar duplicidade. Não precisa fazer login.
                  </p>
                </div>

                <NumberGridBoard
                  config={config}
                  numbersMap={numbersMap}
                  selectedNumbers={selectedNumbers}
                  onToggleNumber={handleToggleNumber}
                  onPickRandom={handlePickRandom}
                />
              </div>

              <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-5">
                {recentPaymentDoc && selectedNumbers.length === 0 ? (
                  <div className="space-y-4">
                    <PixCheckoutCard
                      config={config}
                      payment={recentPaymentDoc}
                      expiresAtMs={recentReservation?.expiresAtMs ?? null}
                      onReceiptUpdated={() => void refreshLocalPayments()}
                    />
                    <button
                      type="button"
                      onClick={() => setRecentReservation(null)}
                      className="w-full py-2.5 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors"
                    >
                      Reservar mais números
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleReserveSubmit}
                    className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
                  >
                    <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
                      <div>
                        <h3 className="text-lg font-semibold text-slate-900">
                          Resumo da Escolha
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Máximo de {config.quantidadeMaximaPorParticipante} números por reserva ·
                          Sem login
                        </p>
                      </div>

                      {selectedNumbers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedNumbers([])}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Limpar
                        </button>
                      )}
                    </div>

                    {selectedNumbers.length === 0 ? (
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-center">
                        <p className="text-sm font-medium text-slate-700">
                          Nenhum número selecionado
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Toque nos números disponíveis da cartela ao lado para começar.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex flex-wrap gap-1.5">
                          {selectedNumbers.map((num) => (
                            <button
                              key={num}
                              type="button"
                              onClick={() => handleToggleNumber(num)}
                              title="Remover número"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md tabular-nums"
                            >
                              {padNumber(num, config.numeroFinal)}
                              <span aria-hidden="true">×</span>
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center justify-between pt-2 text-sm">
                          <span className="text-slate-600 tabular-nums">
                            {selectedNumbers.length} × {formatBRL(config.valorPorNumero)}
                          </span>
                          <span className="text-xl font-bold font-mono text-slate-900 tabular-nums">
                            {formatBRL(totalSelectedAmount)}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="space-y-3.5 pt-2 border-t border-slate-100">
                      <div>
                        <label
                          htmlFor="participant-name"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Nome completo *
                        </label>
                        <input
                          id="participant-name"
                          type="text"
                          required
                          minLength={VALIDATION_LIMITS.NOME_MIN}
                          maxLength={VALIDATION_LIMITS.NOME_MAX}
                          value={nome}
                          onChange={(e) => setNome(e.target.value)}
                          placeholder="Seu nome completo"
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="participant-phone"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          WhatsApp / Telefone *
                        </label>
                        <input
                          id="participant-phone"
                          type="tel"
                          required
                          minLength={VALIDATION_LIMITS.TELEFONE_MIN}
                          maxLength={VALIDATION_LIMITS.TELEFONE_MAX}
                          value={telefone}
                          onChange={(e) => setTelefone(formatPhoneMask(e.target.value))}
                          placeholder="(62) 99999-9999"
                          className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="participant-email"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          E-mail (opcional)
                        </label>
                        <input
                          id="participant-email"
                          type="email"
                          maxLength={VALIDATION_LIMITS.EMAIL_MAX}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="voce@email.com"
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    </div>

                    {formError && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        selectedNumbers.length === 0 ||
                        config.statusSistema !== 'aberto' ||
                        config.sorteioStatus === 'realizado'
                      }
                      className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {submitting
                        ? 'Registrando reserva...'
                        : 'Confirmar Reserva e Gerar Pix'}
                    </button>

                    {!configExistsInDb && (
                      <p className="text-[11px] text-slate-500 text-center">
                        Compra rápida sem necessidade de login. Ao confirmar, você recebe o QR Code
                        Pix e o link para enviar o comprovante.
                      </p>
                    )}
                  </form>
                )}
              </div>
            </section>

            {/* PAYMENT INSTRUCTIONS, PIX NUBANK & SHARE SECTION */}
            <section
              id="como-pagar"
              className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-6 pb-5 border-b border-slate-100">
                <div className="max-w-xl">
                  <h2 className="text-xl font-semibold text-slate-900">
                    Pagamento via Pix e Envio do Comprovante
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">{config.pixInstrucaoPagamento}</p>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5 min-w-[260px]">
                  <p className="text-xs text-slate-500">
                    Banco:{' '}
                    <span className="font-semibold text-slate-900">
                      {config.pixBanco || 'Nubank'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Titular:{' '}
                    <span className="font-semibold text-slate-900">
                      {config.pixNomeRecebedor}
                    </span>
                  </p>
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <p className="text-xs font-mono text-slate-900 break-all">
                      Chave Pix: {config.pixChave}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyPublicPix}
                      className="text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
                    >
                      {copiedPixPublic ? 'Copiada!' : 'Copiar'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 font-mono">
                    WhatsApp: (62) 9 8190-1522
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
                <div>
                  <p className="font-semibold text-slate-900">01. Escolha seus números</p>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    Selecione um ou mais números de 001 a {config.numeroFinal} (
                    {formatBRL(config.valorPorNumero)} cada) e informe seu nome e WhatsApp.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-900">02. Faça o Pix para o Nubank</p>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    Escaneie o QR Code ou copie o código Pix Copia e Cola gerado automaticamente
                    para Evangicleia Sousa da Silva Amiche.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-900">
                    03. Envie o comprovante no WhatsApp
                  </p>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    Envie o comprovante pelo botão do WhatsApp (62 9 8190-1522) para confirmação e
                    bloqueio definitivo do seu número.
                  </p>
                </div>
              </div>

              <div className="pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Quer ajudar ainda mais? Compartilhe esta rifa!
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Envie o link com a mensagem da campanha para amigos, familiares e grupos no
                    WhatsApp.
                  </p>
                </div>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-4 h-4" />
                  Divulgar Rifa no WhatsApp
                </a>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Rifa Especial - Vangy · Pagamento via Pix (Nubank)</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveView('rifa')}
              className="hover:text-slate-900"
            >
              Números e Pix
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('meus-numeros');
                void refreshLocalPayments();
              }}
              className="hover:text-slate-900"
            >
              Meus Números
            </button>
            <button
              type="button"
              onClick={() => setActiveView('admin')}
              className="hover:text-slate-900"
            >
              Área restrita (Admin e Resultados)
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
