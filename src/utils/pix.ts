export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

export function padNumber(num: number, maxNum: number): string {
  const digits = Math.max(2, String(maxNum).length);
  return String(num).padStart(digits, '0');
}

export function formatPublicDisplayName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'Participante';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 24);
  const first = parts[0];
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() ?? '';
  return `${first} ${lastInitial}.`.slice(0, 40);
}

export function sanitizeDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function formatPhoneMask(value: string): string {
  const digits = sanitizeDigits(value).slice(0, 13);
  if (digits.length === 0) return '';
  if (digits.startsWith('55') && digits.length > 11) {
    const ddd = digits.slice(2, 4);
    const rest = digits.slice(4);
    if (rest.length <= 4) return `+55 (${ddd}) ${rest}`;
    if (rest.length <= 8) return `+55 (${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
    return `+55 (${ddd}) ${rest.slice(0, 5)}-${rest.slice(5, 9)}`;
  }
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

function normalizeAscii(input: string, maxLen: number): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s.\-]/g, '')
    .trim()
    .slice(0, maxLen);
}

function tlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

function crc16CCITT(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface PixPayloadParams {
  chave: string;
  nomeRecebedor: string;
  cidadeRecebedor: string;
  valor?: number;
  txid?: string;
  manualOverride?: string;
}

/**
 * Generates an authentic Brazilian EMVCo Pix BR Code (Copia e Cola).
 */
export function generatePixPayload({
  chave,
  nomeRecebedor,
  cidadeRecebedor,
  valor,
  txid = 'RIFAVANGY',
  manualOverride,
}: PixPayloadParams): string {
  if (manualOverride && manualOverride.trim().length > 20) {
    return manualOverride.trim();
  }

  const cleanKey = chave.trim();
  if (!cleanKey || cleanKey === 'SUA-CHAVE-PIX-AQUI') {
    return '';
  }

  const merchantName = normalizeAscii(nomeRecebedor || 'RECEBEDOR', 25) || 'RECEBEDOR';
  const merchantCity = normalizeAscii(cidadeRecebedor || 'GOIANIA', 15).toUpperCase() || 'GOIANIA';
  const cleanTxid = normalizeAscii(txid, 25).replace(/\s+/g, '') || 'RIFAVANGY';

  const merchantAccountInfo = tlv('00', 'br.gov.bcb.pix') + tlv('01', cleanKey);
  const additionalData = tlv('05', cleanTxid);

  let payload = '';
  payload += tlv('00', '01'); // Payload Format Indicator
  payload += tlv('26', merchantAccountInfo); // Merchant Account Info
  payload += tlv('52', '0000'); // Merchant Category Code
  payload += tlv('53', '986'); // Currency BRL (986)
  if (typeof valor === 'number' && valor > 0) {
    payload += tlv('54', valor.toFixed(2));
  }
  payload += tlv('58', 'BR');
  payload += tlv('59', merchantName);
  payload += tlv('60', merchantCity);
  payload += tlv('62', additionalData);
  payload += '6304';

  const crc = crc16CCITT(payload);
  return payload + crc;
}

export function buildWhatsAppTarget(phone: string): string {
  const digits = sanitizeDigits(phone);
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

export function buildWhatsAppReceiptUrl(params: {
  adminPhone: string;
  raffleTitle: string;
  paymentId: string;
  participantName: string;
  numbers: number[];
  maxNumber: number;
  totalValue: number;
  receiptNote?: string;
}): string {
  const target = buildWhatsAppTarget(params.adminPhone);
  const formattedNumbers = params.numbers
    .slice()
    .sort((a, b) => a - b)
    .map((n) => padNumber(n, params.maxNumber))
    .join(', ');

  const lines = [
    `Olá! Realizei a reserva na *${params.raffleTitle}* e estou enviando o comprovante do Pix.`,
    ``,
    `*Participante:* ${params.participantName}`,
    `*Código da Reserva:* ${params.paymentId}`,
    `*Números escolhidos:* ${formattedNumbers}`,
    `*Valor Total:* ${formatBRL(params.totalValue)}`,
  ];

  if (params.receiptNote?.trim()) {
    lines.push(`*ID / Observação:* ${params.receiptNote.trim()}`);
  }

  const text = encodeURIComponent(lines.join('\n'));
  return target ? `https://wa.me/${target}?text=${text}` : `https://wa.me/?text=${text}`;
}

export function buildWhatsAppShareUrl(params: {
  raffleTitle: string;
  pricePerNumber: number;
  totalNumbers?: number;
  url: string;
}): string {
  const totalCount = params.totalNumbers ?? 200;
  const message = [
    `*${params.raffleTitle}*`,
    `Prêmio: 1 Perfume Importado à escolha do(a) ganhador(a) — Masculino ou Feminino!`,
    ``,
    `Esta rifa tem como objetivo arrecadar recursos para custear a transferência e a regularização da documentação acadêmica da minha faculdade, realizada no exterior, para o Brasil.`,
    ``,
    `Cada número custa ${formatBRL(params.pricePerNumber)} (${totalCount} números no total) com pagamento fácil via Pix.`,
    `Sua participação e ajuda na divulgação fazem toda a diferença para tornar possível a continuidade dessa trajetória acadêmica!`,
    ``,
    `Escolha seu número e participe agora:`,
    params.url,
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
