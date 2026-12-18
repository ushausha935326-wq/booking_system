import crypto from 'node:crypto';
import { config } from '../config';
import { AppError } from '../http';

export interface VerifiedPayment {
  paymentId: string;
  userId: string;
  eventId: string;
  amountCents: number;
}

// The Payment Service signs this token with PAYMENT_SHARED_SECRET.
// A frontend-supplied boolean is never accepted as proof of payment.
export function verifyPayment(
  token: string,
  userId: string,
  eventId: string,
): VerifiedPayment {
  const parts = token.split('.');
  if (parts.length !== 2) throw new AppError(402, 'Payment verification failed');

  const [payloadPart, signaturePart] = parts;
  const expected = crypto
    .createHmac('sha256', config.paymentSharedSecret)
    .update(payloadPart)
    .digest();
  const provided = Buffer.from(signaturePart, 'base64url');
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    throw new AppError(402, 'Payment verification failed');
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    throw new AppError(402, 'Payment verification failed');
  }

  const { paymentId, amountCents, exp } = payload;
  if (
    payload.status !== 'SUCCESS' ||
    typeof paymentId !== 'string' ||
    paymentId.length === 0 ||
    paymentId.length > 128 ||
    payload.userId !== userId ||
    payload.eventId !== eventId ||
    !Number.isInteger(amountCents) ||
    (amountCents as number) <= 0 ||
    typeof exp !== 'number' ||
    exp * 1000 <= Date.now()
  ) {
    throw new AppError(402, 'Payment verification failed');
  }

  return {
    paymentId,
    userId,
    eventId,
    amountCents: amountCents as number,
  };
}
