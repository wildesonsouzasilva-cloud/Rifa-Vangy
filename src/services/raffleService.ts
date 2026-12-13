import {
  collection,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AuditEventType,
  DEFAULT_RAFFLE_CONFIG,
  ParticipantDoc,
  PaymentDoc,
  RaffleConfig,
  RaffleNumberDoc,
  VALIDATION_LIMITS,
} from '../types/raffle';
import { formatPublicDisplayName, padNumber } from '../utils/pix';

const CONFIG_PATH = 'config';
const CONFIG_DOC_ID = 'sorteio_atual';
const RESULT_PATH = 'resultados';
const RESULT_DOC_ID = 'oficial';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

export async function ensureDefaultConfigIfAdmin(): Promise<void> {
  const ref = doc(db, CONFIG_PATH, CONFIG_DOC_ID);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...DEFAULT_RAFFLE_CONFIG,
        atualizadoEm: serverTimestamp(),
      });
      return;
    }
    const existing = snap.data() as Partial<RaffleConfig>;
    // Upgrade placeholder Turn 1 seed automatically to Vangy defaults
    if (
      existing.pixChave === 'SUA-CHAVE-PIX-AQUI' &&
      existing.titulo === 'Sorteio Especial'
    ) {
      await setDoc(ref, {
        ...DEFAULT_RAFFLE_CONFIG,
        atualizadoEm: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${CONFIG_PATH}/${CONFIG_DOC_ID}`);
  }
}

export async function saveRaffleConfigAdmin(
  config: RaffleConfig,
  adminUid: string,
  adminName: string
): Promise<void> {
  const ref = doc(db, CONFIG_PATH, CONFIG_DOC_ID);
  const histId = makeId('HIST');
  const histRef = doc(db, 'historico', histId);

  const sanitized: RaffleConfig = {
    titulo: config.titulo.trim().slice(0, VALIDATION_LIMITS.TITULO_MAX),
    descricao: config.descricao.trim().slice(0, VALIDATION_LIMITS.DESCRICAO_MAX),
    statusSistema: config.statusSistema,
    numeroInicial: Math.max(0, Math.min(1000, Math.floor(config.numeroInicial))),
    numeroFinal: Math.max(1, Math.min(1000, Math.floor(config.numeroFinal))),
    valorPorNumero: Number(Math.max(0.01, config.valorPorNumero).toFixed(2)),
    quantidadeMaximaPorParticipante: Math.max(
      1,
      Math.min(200, Math.floor(config.quantidadeMaximaPorParticipante))
    ),
    permiteReserva: Boolean(config.permiteReserva),
    tempoExpiracaoReservaMinutos: Math.max(
      1,
      Math.min(10080, Math.floor(config.tempoExpiracaoReservaMinutos))
    ),
    podeSortearApenasNumerosPagos: Boolean(config.podeSortearApenasNumerosPagos),
    pixAtivo: Boolean(config.pixAtivo),
    pixTipoChave: config.pixTipoChave,
    pixChave: config.pixChave.trim().slice(0, VALIDATION_LIMITS.PIX_CHAVE_MAX),
    pixBanco: (config.pixBanco || 'Nubank').trim().slice(0, VALIDATION_LIMITS.PIX_BANCO_MAX),
    pixNomeRecebedor: config.pixNomeRecebedor.trim().slice(0, VALIDATION_LIMITS.RECEBEDOR_MAX),
    pixCidadeRecebedor: config.pixCidadeRecebedor.trim().slice(0, VALIDATION_LIMITS.CIDADE_MAX),
    pixInstrucaoPagamento: config.pixInstrucaoPagamento
      .trim()
      .slice(0, VALIDATION_LIMITS.INSTRUCAO_MAX),
    pixCodigoCopiaEColaManual: config.pixCodigoCopiaEColaManual
      .trim()
      .slice(0, VALIDATION_LIMITS.COPIA_COLA_MAX),
    whatsappContato: config.whatsappContato.trim().slice(0, VALIDATION_LIMITS.WHATSAPP_MAX),
    sorteioStatus: config.sorteioStatus,
  };

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      ...sanitized,
      atualizadoEm: serverTimestamp(),
    });
    batch.set(histRef, {
      tipo: 'config_atualizada' satisfies AuditEventType,
      descricao: `Configuração da rifa "${sanitized.titulo}" atualizada.`,
      atorId: adminUid,
      atorNome: adminName.slice(0, VALIDATION_LIMITS.NOME_MAX),
      criadoEm: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${CONFIG_PATH}/${CONFIG_DOC_ID}`);
  }
}

export interface ReserveNumbersParams {
  uid: string;
  nome: string;
  telefone: string;
  email: string;
  selectedNumbers: number[];
  activeNumbersByUserCount: number;
}

export interface ReserveNumbersResult {
  pagamentoId: string;
  totalValue: number;
  expiresAtMs: number;
  numeros: number[];
}

export async function reserveNumbersTransaction({
  uid,
  nome,
  telefone,
  email,
  selectedNumbers,
  activeNumbersByUserCount,
}: ReserveNumbersParams): Promise<ReserveNumbersResult> {
  const uniqueNumbers = Array.from(new Set(selectedNumbers)).sort((a, b) => a - b);
  if (uniqueNumbers.length === 0) {
    throw new Error('Selecione ao menos um número disponível para continuar.');
  }

  const cleanNome = nome.trim().slice(0, VALIDATION_LIMITS.NOME_MAX);
  const cleanTelefone = telefone.trim().slice(0, VALIDATION_LIMITS.TELEFONE_MAX);
  const cleanEmail = email.trim().slice(0, VALIDATION_LIMITS.EMAIL_MAX);

  if (cleanNome.length < VALIDATION_LIMITS.NOME_MIN) {
    throw new Error('Informe seu nome completo (mínimo de 2 caracteres).');
  }
  if (
    cleanTelefone.length < VALIDATION_LIMITS.TELEFONE_MIN ||
    !VALIDATION_LIMITS.TELEFONE_PATTERN.test(cleanTelefone)
  ) {
    throw new Error('Informe um número de WhatsApp/telefone válido.');
  }

  const pagamentoId = makeId('PAG');
  const histId = makeId('HIST');
  const configRef = doc(db, CONFIG_PATH, CONFIG_DOC_ID);
  const participantRef = doc(db, 'participantes', uid);
  const paymentRef = doc(db, 'pagamentos', pagamentoId);
  const histRef = doc(db, 'historico', histId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const configSnap = await tx.get(configRef);
      if (!configSnap.exists()) {
        throw new Error(
          'A rifa ainda não foi ativada pelo administrador. Peça ao organizador para entrar uma vez na área restrita.'
        );
      }

      const config = configSnap.data() as RaffleConfig;
      if (config.statusSistema !== 'aberto' || config.sorteioStatus === 'realizado') {
        throw new Error('Esta rifa não está aberta para novas reservas no momento.');
      }

      if (
        activeNumbersByUserCount + uniqueNumbers.length >
        config.quantidadeMaximaPorParticipante
      ) {
        throw new Error(
          `Limite máximo de ${config.quantidadeMaximaPorParticipante} números por participante atingido.`
        );
      }

      const participantSnap = await tx.get(participantRef);
      const numberRefs = uniqueNumbers.map((num) => doc(db, 'numeros', String(num)));
      const numberSnaps = await Promise.all(numberRefs.map((r) => tx.get(r)));

      const nowMs = Date.now();
      for (let i = 0; i < uniqueNumbers.length; i++) {
        const num = uniqueNumbers[i];
        if (num < config.numeroInicial || num > config.numeroFinal) {
          throw new Error(`O número ${num} está fora da faixa da rifa.`);
        }
        const snap = numberSnaps[i];
        if (snap.exists()) {
          const data = snap.data() as RaffleNumberDoc;
          if (data.status === 'pago' || data.status === 'sorteado') {
            throw new Error(
              `O número ${padNumber(num, config.numeroFinal)} já foi pago e está bloqueado.`
            );
          }
          if (data.status === 'reservado') {
            const expMs = data.reservaExpiraEm ? data.reservaExpiraEm.toMillis() : 0;
            if (expMs > nowMs) {
              throw new Error(
                `O número ${padNumber(num, config.numeroFinal)} acabou de ser reservado por outro participante.`
              );
            }
          }
        }
      }

      const expiresAtMs = nowMs + config.tempoExpiracaoReservaMinutos * 60 * 1000;
      const expiresAtTs = Timestamp.fromMillis(expiresAtMs);
      const totalValue = Number((uniqueNumbers.length * config.valorPorNumero).toFixed(2));
      const publicName = formatPublicDisplayName(cleanNome);

      const existingNums: number[] = participantSnap.exists()
        ? ((participantSnap.data() as ParticipantDoc).numerosEscolhidos ?? [])
        : [];
      const mergedNums = Array.from(new Set([...existingNums, ...uniqueNumbers])).sort(
        (a, b) => a - b
      );
      const existingStatus = participantSnap.exists()
        ? (participantSnap.data() as ParticipantDoc).status
        : 'aguardando_pagamento';

      tx.set(paymentRef, {
        id: pagamentoId,
        participanteId: uid,
        participanteNome: cleanNome,
        participanteTelefone: cleanTelefone,
        numeros: uniqueNumbers,
        valor: totalValue,
        metodo: 'pix',
        status: 'aguardando_confirmacao',
        comprovanteTexto: '',
        comprovanteEnviadoWhatsapp: false,
        criadoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp(),
        confirmadoEm: null,
        confirmadoPor: null,
      });

      if (participantSnap.exists()) {
        tx.update(participantRef, {
          nome: cleanNome,
          telefone: cleanTelefone,
          email: cleanEmail,
          numerosEscolhidos: mergedNums,
          atualizadoEm: serverTimestamp(),
        });
      } else {
        tx.set(participantRef, {
          id: uid,
          nome: cleanNome,
          telefone: cleanTelefone,
          email: cleanEmail,
          numerosEscolhidos: mergedNums,
          status: existingStatus,
          dataCadastro: serverTimestamp(),
          atualizadoEm: serverTimestamp(),
        });
      }

      for (let i = 0; i < uniqueNumbers.length; i++) {
        tx.set(numberRefs[i], {
          numero: uniqueNumbers[i],
          status: 'reservado',
          participanteId: uid,
          participanteNomeExibicao: publicName,
          reservaExpiraEm: expiresAtTs,
          pagamentoId,
          atualizadoEm: serverTimestamp(),
        });
      }

      const formattedList = uniqueNumbers
        .map((n) => padNumber(n, config.numeroFinal))
        .join(', ');
      tx.set(histRef, {
        tipo: 'reserva_criada' satisfies AuditEventType,
        descricao: `${cleanNome} reservou os números [${formattedList}] (${pagamentoId}).`,
        atorId: uid,
        atorNome: cleanNome,
        criadoEm: serverTimestamp(),
      });

      return {
        pagamentoId,
        totalValue,
        expiresAtMs,
        numeros: uniqueNumbers,
      };
    });

    return result;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, 'pagamentos');
  }
}

export async function updatePaymentReceiptInfo(
  pagamentoId: string,
  comprovanteTexto: string,
  comprovanteEnviadoWhatsapp: boolean
): Promise<void> {
  const ref = doc(db, 'pagamentos', pagamentoId);
  try {
    await updateDoc(ref, {
      comprovanteTexto: comprovanteTexto.trim().slice(0, VALIDATION_LIMITS.COMPROVANTE_MAX),
      comprovanteEnviadoWhatsapp,
      atualizadoEm: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pagamentos/${pagamentoId}`);
  }
}

export async function confirmPaymentAdmin(
  payment: PaymentDoc,
  adminUid: string,
  adminName: string,
  maxNumber: number
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const paymentRef = doc(db, 'pagamentos', payment.id);
    batch.update(paymentRef, {
      status: 'confirmado',
      confirmadoEm: serverTimestamp(),
      confirmadoPor: adminUid,
      atualizadoEm: serverTimestamp(),
    });

    for (const num of payment.numeros) {
      const numRef = doc(db, 'numeros', String(num));
      batch.set(numRef, {
        numero: num,
        status: 'pago',
        participanteId: payment.participanteId,
        participanteNomeExibicao: formatPublicDisplayName(payment.participanteNome),
        reservaExpiraEm: null,
        pagamentoId: payment.id,
        atualizadoEm: serverTimestamp(),
      });
    }

    const participantRef = doc(db, 'participantes', payment.participanteId);
    batch.update(participantRef, {
      status: 'confirmado',
      atualizadoEm: serverTimestamp(),
    });

    const histId = makeId('HIST');
    const formattedList = payment.numeros.map((n) => padNumber(n, maxNumber)).join(', ');
    batch.set(doc(db, 'historico', histId), {
      tipo: 'pagamento_confirmado' satisfies AuditEventType,
      descricao: `Pagamento ${payment.id} confirmado (${payment.participanteNome} · números [${formattedList}]).`,
      atorId: adminUid,
      atorNome: adminName.slice(0, VALIDATION_LIMITS.NOME_MAX),
      criadoEm: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pagamentos/${payment.id}`);
  }
}

export async function cancelReservationAdmin(
  payment: PaymentDoc,
  numbersMap: Map<number, RaffleNumberDoc>,
  participant: ParticipantDoc | undefined,
  adminUid: string,
  adminName: string,
  maxNumber: number
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const paymentRef = doc(db, 'pagamentos', payment.id);
    batch.update(paymentRef, {
      status: 'cancelado',
      atualizadoEm: serverTimestamp(),
    });

    for (const num of payment.numeros) {
      const existingNum = numbersMap.get(num);
      if (!existingNum || existingNum.pagamentoId === payment.id) {
        const numRef = doc(db, 'numeros', String(num));
        batch.set(numRef, {
          numero: num,
          status: 'disponivel',
          participanteId: null,
          participanteNomeExibicao: null,
          reservaExpiraEm: null,
          pagamentoId: null,
          atualizadoEm: serverTimestamp(),
        });
      }
    }

    if (participant) {
      const remaining = participant.numerosEscolhidos.filter(
        (n) => !payment.numeros.includes(n)
      );
      batch.update(doc(db, 'participantes', participant.id), {
        numerosEscolhidos: remaining,
        atualizadoEm: serverTimestamp(),
      });
    }

    const histId = makeId('HIST');
    const formattedList = payment.numeros.map((n) => padNumber(n, maxNumber)).join(', ');
    batch.set(doc(db, 'historico', histId), {
      tipo: 'reserva_cancelada' satisfies AuditEventType,
      descricao: `Reserva ${payment.id} cancelada (${payment.participanteNome} · números [${formattedList}] liberados).`,
      atorId: adminUid,
      atorNome: adminName.slice(0, VALIDATION_LIMITS.NOME_MAX),
      criadoEm: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pagamentos/${payment.id}`);
  }
}

export async function releaseExpiredNumbersAdmin(
  expiredNumbers: RaffleNumberDoc[],
  payments: PaymentDoc[],
  adminUid: string,
  adminName: string
): Promise<number> {
  if (expiredNumbers.length === 0) return 0;

  try {
    const batch = writeBatch(db);
    const affectedPaymentIds = new Set<string>();

    for (const numDoc of expiredNumbers) {
      if (numDoc.pagamentoId) {
        affectedPaymentIds.add(numDoc.pagamentoId);
      }
      batch.set(doc(db, 'numeros', String(numDoc.numero)), {
        numero: numDoc.numero,
        status: 'disponivel',
        participanteId: null,
        participanteNomeExibicao: null,
        reservaExpiraEm: null,
        pagamentoId: null,
        atualizadoEm: serverTimestamp(),
      });
    }

    for (const payId of affectedPaymentIds) {
      const payment = payments.find((p) => p.id === payId);
      if (payment && payment.status === 'aguardando_confirmacao') {
        batch.update(doc(db, 'pagamentos', payId), {
          status: 'cancelado',
          atualizadoEm: serverTimestamp(),
        });
      }
    }

    const histId = makeId('HIST');
    batch.set(doc(db, 'historico', histId), {
      tipo: 'reserva_cancelada' satisfies AuditEventType,
      descricao: `Liberação automática de ${expiredNumbers.length} número(s) com reserva expirada.`,
      atorId: adminUid,
      atorNome: adminName.slice(0, VALIDATION_LIMITS.NOME_MAX),
      criadoEm: serverTimestamp(),
    });

    await batch.commit();
    return expiredNumbers.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'numeros');
  }
}

export interface DrawExecutionResult {
  winnerNumber: number;
  winnerName: string;
  winnerPhone: string;
  protocolo: string;
}

export async function executeDrawAdmin(
  config: RaffleConfig,
  eligibleNumbers: RaffleNumberDoc[],
  participantsMap: Map<string, ParticipantDoc>,
  adminUid: string,
  adminName: string
): Promise<DrawExecutionResult> {
  if (eligibleNumbers.length === 0) {
    throw new Error('Não há números pagos elegíveis para realizar o sorteio.');
  }

  const randomArray = new Uint32Array(1);
  crypto.getRandomValues(randomArray);
  const winnerIndex = randomArray[0] % eligibleNumbers.length;
  const winnerDoc = eligibleNumbers[winnerIndex];

  const participant = winnerDoc.participanteId
    ? participantsMap.get(winnerDoc.participanteId)
    : undefined;
  const winnerName =
    participant?.nome || winnerDoc.participanteNomeExibicao || 'Participante Confirmado';
  const winnerPhone = participant?.telefone || '';
  const protocolo = makeId('PROT');

  try {
    const batch = writeBatch(db);
    const configRef = doc(db, CONFIG_PATH, CONFIG_DOC_ID);
    batch.update(configRef, {
      sorteioStatus: 'realizado',
      statusSistema: 'encerrado',
      atualizadoEm: serverTimestamp(),
    });

    // Store official result inside restricted /resultados/oficial (admin-only read)
    const resultRef = doc(db, RESULT_PATH, RESULT_DOC_ID);
    batch.set(resultRef, {
      sorteioStatus: 'realizado',
      sorteioRealizadoEm: serverTimestamp(),
      sorteioNumeroSorteado: winnerDoc.numero,
      sorteioParticipanteVencedorId: winnerDoc.participanteId ?? null,
      sorteioNomeVencedor: winnerName.slice(0, VALIDATION_LIMITS.NOME_MAX),
      sorteioTelefoneVencedor: winnerPhone.slice(0, VALIDATION_LIMITS.TELEFONE_MAX),
      sorteioProtocolo: protocolo,
      atualizadoEm: serverTimestamp(),
    });

    const histId = makeId('HIST');
    batch.set(doc(db, 'historico', histId), {
      tipo: 'sorteio_realizado' satisfies AuditEventType,
      descricao: `Sorteio realizado! Número ${padNumber(winnerDoc.numero, config.numeroFinal)} (${winnerName}) · Protocolo ${protocolo}.`,
      atorId: adminUid,
      atorNome: adminName.slice(0, VALIDATION_LIMITS.NOME_MAX),
      criadoEm: serverTimestamp(),
    });

    await batch.commit();
    return {
      winnerNumber: winnerDoc.numero,
      winnerName,
      winnerPhone,
      protocolo,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${RESULT_PATH}/${RESULT_DOC_ID}`);
  }
}

export async function resetRaffleAdmin(
  config: RaffleConfig,
  allNumberDocs: RaffleNumberDoc[],
  allPayments: PaymentDoc[],
  allParticipants: ParticipantDoc[],
  adminUid: string,
  adminName: string
): Promise<void> {
  try {
    const deleteRefs = [
      ...allNumberDocs.map((n) => doc(db, 'numeros', String(n.numero))),
      ...allPayments.map((p) => doc(db, 'pagamentos', p.id)),
      ...allParticipants.map((pt) => doc(db, 'participantes', pt.id)),
    ];

    for (let i = 0; i < deleteRefs.length; i += 400) {
      const chunk = deleteRefs.slice(i, i + 400);
      const b = writeBatch(db);
      for (const ref of chunk) {
        b.delete(ref);
      }
      await b.commit();
    }

    const batch = writeBatch(db);
    batch.set(doc(db, CONFIG_PATH, CONFIG_DOC_ID), {
      ...config,
      statusSistema: 'aberto',
      sorteioStatus: 'nao_realizado',
      atualizadoEm: serverTimestamp(),
    });

    batch.set(doc(db, RESULT_PATH, RESULT_DOC_ID), {
      sorteioStatus: 'nao_realizado',
      sorteioRealizadoEm: null,
      sorteioNumeroSorteado: null,
      sorteioParticipanteVencedorId: null,
      sorteioNomeVencedor: null,
      sorteioTelefoneVencedor: null,
      sorteioProtocolo: null,
      atualizadoEm: serverTimestamp(),
    });

    batch.set(doc(collection(db, 'historico'), makeId('HIST')), {
      tipo: 'config_atualizada' satisfies AuditEventType,
      descricao: `Rifa reiniciada para nova edição pelo administrador.`,
      atorId: adminUid,
      atorNome: adminName.slice(0, VALIDATION_LIMITS.NOME_MAX),
      criadoEm: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${CONFIG_PATH}/${CONFIG_DOC_ID}`);
  }
}
