import { Timestamp } from 'firebase/firestore';

export type RaffleSystemStatus = 'aberto' | 'pausado' | 'encerrado';
export type NumberStatus = 'disponivel' | 'reservado' | 'pago' | 'cancelado' | 'sorteado';
export type ParticipantStatus = 'aguardando_pagamento' | 'confirmado';
export type PaymentStatus = 'aguardando_confirmacao' | 'confirmado' | 'cancelado';
export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'telefone' | 'aleatoria';
export type DrawStatus = 'nao_realizado' | 'realizado';
export type AuditEventType =
  | 'reserva_criada'
  | 'pagamento_confirmado'
  | 'reserva_cancelada'
  | 'config_atualizada'
  | 'sorteio_realizado';

export const BOOTSTRAP_ADMIN_EMAILS = [
  'wildesonsouzasilva@gmail.com',
  'vangi.amiche@gmail.com',
];

// Synchronized verbatim with firebase-blueprint.json
export const VALIDATION_LIMITS = {
  TITULO_MIN: 3,
  TITULO_MAX: 120,
  DESCRICAO_MIN: 1,
  DESCRICAO_MAX: 1200,
  PIX_CHAVE_MIN: 3,
  PIX_CHAVE_MAX: 140,
  PIX_BANCO_MAX: 60,
  RECEBEDOR_MIN: 2,
  RECEBEDOR_MAX: 100,
  CIDADE_MIN: 2,
  CIDADE_MAX: 60,
  INSTRUCAO_MAX: 500,
  COPIA_COLA_MAX: 500,
  WHATSAPP_MAX: 25,
  WHATSAPP_PATTERN: /^[0-9+()\-\s]*$/,
  NOME_MIN: 2,
  NOME_MAX: 100,
  TELEFONE_MIN: 8,
  TELEFONE_MAX: 25,
  TELEFONE_PATTERN: /^[0-9+()\-\s]+$/,
  EMAIL_MAX: 120,
  COMPROVANTE_MAX: 300,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
} as const;

export interface RaffleConfig {
  titulo: string;
  descricao: string;
  statusSistema: RaffleSystemStatus;
  numeroInicial: number;
  numeroFinal: number;
  valorPorNumero: number;
  quantidadeMaximaPorParticipante: number;
  permiteReserva: boolean;
  tempoExpiracaoReservaMinutos: number;
  podeSortearApenasNumerosPagos: boolean;
  pixAtivo: boolean;
  pixTipoChave: PixKeyType;
  pixChave: string;
  pixBanco: string;
  pixNomeRecebedor: string;
  pixCidadeRecebedor: string;
  pixInstrucaoPagamento: string;
  pixCodigoCopiaEColaManual: string;
  whatsappContato: string;
  sorteioStatus: DrawStatus;
  sorteioRealizadoEm?: Timestamp | null;
  sorteioNumeroSorteado?: number | null;
  sorteioParticipanteVencedorId?: string | null;
  sorteioNomeVencedor?: string | null;
  sorteioProtocolo?: string | null;
  atualizadoEm?: Timestamp | null;
}

export interface DrawResultDoc {
  sorteioStatus: DrawStatus;
  sorteioRealizadoEm?: Timestamp | null;
  sorteioNumeroSorteado?: number | null;
  sorteioParticipanteVencedorId?: string | null;
  sorteioNomeVencedor?: string | null;
  sorteioTelefoneVencedor?: string | null;
  sorteioProtocolo?: string | null;
  atualizadoEm?: Timestamp | null;
}

export interface RaffleNumberDoc {
  numero: number;
  status: NumberStatus;
  participanteId?: string | null;
  participanteNomeExibicao?: string | null;
  reservaExpiraEm?: Timestamp | null;
  pagamentoId?: string | null;
  atualizadoEm?: Timestamp | null;
}

export interface ParticipantDoc {
  id: string;
  nome: string;
  telefone: string;
  email: string;
  numerosEscolhidos: number[];
  status: ParticipantStatus;
  dataCadastro?: Timestamp | null;
  atualizadoEm?: Timestamp | null;
}

export interface PaymentDoc {
  id: string;
  participanteId: string;
  participanteNome: string;
  participanteTelefone?: string;
  numeros: number[];
  valor: number;
  metodo: 'pix';
  status: PaymentStatus;
  comprovanteTexto: string;
  comprovanteEnviadoWhatsapp: boolean;
  criadoEm?: Timestamp | null;
  atualizadoEm?: Timestamp | null;
  confirmadoEm?: Timestamp | null;
  confirmadoPor?: string | null;
}

export interface AuditHistoryDoc {
  id?: string;
  tipo: AuditEventType;
  descricao: string;
  atorId: string;
  atorNome: string;
  criadoEm?: Timestamp | null;
}

export const DEFAULT_RAFFLE_CONFIG: RaffleConfig = {
  titulo: 'Rifa Especial - Vangy',
  descricao:
    'Esta rifa tem como objetivo arrecadar recursos para custear a transferência e a regularização da documentação acadêmica da minha faculdade, realizada no exterior, para o Brasil.\n\nSua participação é muito importante para me ajudar a dar mais um passo nessa conquista profissional e tornar possível a continuidade da minha trajetória acadêmica.\n\nAgradeço de coração a todos que puderem colaborar!',
  statusSistema: 'aberto',
  numeroInicial: 1,
  numeroFinal: 200,
  valorPorNumero: 25.0,
  quantidadeMaximaPorParticipante: 10,
  permiteReserva: true,
  tempoExpiracaoReservaMinutos: 30,
  podeSortearApenasNumerosPagos: true,
  pixAtivo: true,
  pixTipoChave: 'email',
  pixChave: 'vangi.amiche@gmail.com',
  pixBanco: 'Nubank',
  pixNomeRecebedor: 'Evangicleia Sousa da Silva Amiche',
  pixCidadeRecebedor: 'GOIANIA',
  pixInstrucaoPagamento:
    'Realize o pagamento via Pix (Banco Nubank) para Evangicleia Sousa da Silva Amiche e envie o comprovante pelo WhatsApp (62) 98190-1522 para confirmação.',
  pixCodigoCopiaEColaManual: '',
  whatsappContato: '5562981901522',
  sorteioStatus: 'nao_realizado',
  sorteioRealizadoEm: null,
  sorteioNumeroSorteado: null,
  sorteioParticipanteVencedorId: null,
  sorteioNomeVencedor: null,
  sorteioProtocolo: null,
};
