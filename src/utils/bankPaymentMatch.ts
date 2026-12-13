import { BankPaymentEvent } from '../types/store';

export function extractTransferReferenceClient(text: string): string {
  if (!text) return '';
  const match = text.match(/\b((?:TT|HD)-\d{3,10}|TRA-NO-[A-Z0-9-]+)\b/i);
  return match ? match[1].toUpperCase() : '';
}

export function findMatchingBankPayment(
  events: BankPaymentEvent[],
  target: {
    amount: number;
    reference?: string;
    sinceIso?: string;
    maxAgeMs?: number;
  }
): BankPaymentEvent | null {
  const expectedAmount = Math.round(target.amount);
  if (!Number.isFinite(expectedAmount) || expectedAmount <= 0 || events.length === 0) {
    return null;
  }

  const normalizedRef = (target.reference ?? '').trim().toUpperCase();
  const maxAgeMs = target.maxAgeMs ?? 15 * 60 * 1000;
  const nowMs = Date.now();
  const sinceMs = target.sinceIso ? Date.parse(target.sinceIso) : NaN;

  for (const ev of events) {
    const receivedMs = Date.parse(ev.receivedAt);
    if (Number.isFinite(receivedMs)) {
      if (nowMs - receivedMs > maxAgeMs) continue;
      if (Number.isFinite(sinceMs) && receivedMs < sinceMs - 15000) continue;
    }

    const evAmount = Math.round(ev.amount);
    if (evAmount !== expectedAmount) continue;

    if (normalizedRef) {
      const evRef = (ev.reference || extractTransferReferenceClient(ev.content)).toUpperCase();
      if (evRef === normalizedRef) {
        return ev;
      }
      if (ev.content && ev.content.toUpperCase().includes(normalizedRef)) {
        return ev;
      }
    }
  }

  // Fallback: exact matching amount transferred within recent QR display window
  for (const ev of events) {
    const receivedMs = Date.parse(ev.receivedAt);
    if (Number.isFinite(receivedMs)) {
      if (nowMs - receivedMs > maxAgeMs) continue;
      if (Number.isFinite(sinceMs) && receivedMs < sinceMs - 15000) continue;
    }
    if (Math.round(ev.amount) === expectedAmount) {
      return ev;
    }
  }

  return null;
}
