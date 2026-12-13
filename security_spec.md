# Security Specification — Sistema de Sorteio com Pix

## 1. Data Invariants
1. **Uniqueness & Non-Duplication**: A number with `status == 'pago'` or `status == 'sorteado'` can never be reserved or overwritten by a participant.
2. **Atomic Payment Link**: A participant cannot transition a `/numeros/{num}` document to `status == 'reservado'` unless a corresponding `/pagamentos/{pagamentoId}` document exists atomically in the same transaction/batch (`existsAfter`).
3. **Privilege Separation (Pix Confirmation & Draw)**: Only an authenticated, email-verified admin (`isAdmin()`) can set a payment's `status` to `'confirmado'`, mark a number as `'pago'` or `'sorteado'`, update `/config/sorteio_atual`, or trigger the draw.
4. **PII Isolation**: `/participantes/{uid}` and `/pagamentos/{id}` (which contain `telefone` and `email`) are strictly restricted to `isOwner` (`request.auth.uid`) or `isAdmin()`. `/numeros/{num}` never stores phone numbers or emails.
5. **Immutable Audit Trail**: `/historico/{id}` entries cannot be updated or deleted by any user.
6. **Temporal Integrity**: All `criadoEm`, `atualizadoEm`, `confirmadoEm`, and `dataCadastro` fields are validated against `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (Must All Return `PERMISSION_DENIED`)
1. **Self-Confirmed Payment**: Participant creates `/pagamentos/PAG-1` with `status: "confirmado"` -> Rejected (`incoming().status == 'aguardando_confirmacao'` required for non-admin).
2. **Paid Number Hijack**: Participant attempts to update `/numeros/3` where `existing().status == 'pago'` -> Rejected (`existing().status != 'pago' && existing().status != 'sorteado'`).
3. **Orphaned Number Reservation**: Participant writes `/numeros/5` with `pagamentoId: "FAKE"` without creating `/pagamentos/FAKE` -> Rejected (`existsAfter` check fails).
4. **Identity Spoofing on Payment**: User A creates `/pagamentos/PAG-2` with `participanteId: "USER_B"` -> Rejected (`incoming().participanteId == request.auth.uid`).
5. **Unverified Admin Email Spoof**: User signs in with `email: "wildesonsouzasilva@gmail.com"` and `email_verified: false` -> Rejected (`request.auth.token.email_verified == true` gate).
6. **PII Scraping (`participantes` list)**: Non-admin queries `/participantes` without `where('id', '==', uid)` -> Rejected (`allow list: if isAdmin() || resource.data.id == request.auth.uid`).
7. **PII Cross-Read (`pagamentos` get)**: User A attempts `getDoc('/pagamentos/PAG_OF_USER_B')` -> Rejected (`resource.data.participanteId == request.auth.uid || isAdmin()`).
8. **Shadow Field Injection**: Participant adds `isAdmin: true` or `bonus: 999` on `/participantes/{uid}` -> Rejected (`data.keys().hasOnly(...)`).
9. **Path Variable Poisoning**: Attacker writes `/numeros/` with a 500-char ID -> Rejected (`isValidId` and numeric ID check).
10. **Config / Pix Key Tampering**: Non-admin updates `/config/sorteio_atual` to replace `pixChave` -> Rejected (`allow write: if isAdmin()`).
11. **Terminal State Bypass on Payment**: Participant updates `/pagamentos/PAG-1` after admin already confirmed it (`status == 'confirmado'`) -> Rejected (`existing().status == 'aguardando_confirmacao'`).
12. **Audit Log Tampering**: User or attacker tries to delete or modify `/historico/HIST-1` -> Rejected (`allow update, delete: if false`).
