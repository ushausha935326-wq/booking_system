import { randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import { pool, redis, releaseSeatLock, seatLockKey } from '../clients';
import { config } from '../config';
import { AppError } from '../http';
import { verifyPayment } from './payment.service';

interface BookingRow {
  id: number;
  user_id: string;
  event_id: string;
  amount: string;
  status: string;
  created_at: Date;
}

export interface BookingView {
  id: number;
  eventId: string;
  seats: string[];
  amount: number;
  status: string;
  bookingDate: Date;
}

function lockValue(userId: string, attemptToken: string): string {
  return `${userId}:${attemptToken}`;
}

function isDuplicate(error: unknown): boolean {
  return (error as { code?: string })?.code === 'ER_DUP_ENTRY';
}

export async function lockSeats(
  userId: string,
  eventId: string,
  seatIds: string[],
): Promise<{ attemptToken: string; expiresAt: string }> {
  const placeholders = seatIds.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT seat_id FROM booking_seats WHERE event_id = ? AND seat_id IN (${placeholders})`,
    [eventId, ...seatIds],
  );
  if ((rows as { seat_id: string }[]).length > 0) {
    throw new AppError(409, 'One or more seats are already booked');
  }

  const attemptToken = randomUUID();
  const value = lockValue(userId, attemptToken);
  const created: string[] = [];

  try {
    for (const seatId of seatIds) {
      const result = await redis.set(
        seatLockKey(eventId, seatId),
        value,
        'EX',
        config.lockTtlSeconds,
        'NX',
      );
      if (result !== 'OK') {
        throw new AppError(409, 'One or more seats are locked by another user');
      }
      created.push(seatId);
    }
  } catch (err) {
    // Roll back only locks written by this attempt, and never touch another owner's lock.
    await Promise.allSettled(created.map((seatId) => releaseSeatLock(eventId, seatId, value)));
    throw err;
  }

  return {
    attemptToken,
    expiresAt: new Date(Date.now() + config.lockTtlSeconds * 1000).toISOString(),
  };
}

async function findBookingByPaymentId(paymentId: string): Promise<BookingRow | null> {
  const [rows] = await pool.execute('SELECT * FROM bookings WHERE idempotency_key = ?', [
    paymentId,
  ]);
  return (rows as BookingRow[])[0] ?? null;
}

async function loadBooking(id: number): Promise<BookingView> {
  const [rows] = await pool.execute('SELECT * FROM bookings WHERE id = ?', [id]);
  const booking = (rows as BookingRow[])[0];
  const [seatRows] = await pool.execute(
    'SELECT seat_id FROM booking_seats WHERE booking_id = ? ORDER BY id',
    [id],
  );
  return {
    id: booking.id,
    eventId: booking.event_id,
    seats: (seatRows as { seat_id: string }[]).map((row) => row.seat_id),
    amount: Number(booking.amount),
    status: booking.status,
    bookingDate: booking.created_at,
  };
}

export async function confirmBooking(
  userId: string,
  eventId: string,
  seatIds: string[],
  attemptToken: string,
  paymentToken: string,
): Promise<{ booking: BookingView; idempotent: boolean }> {
  const payment = verifyPayment(paymentToken, userId, eventId);

  // Repeated confirmation with the same verified payment returns the original booking.
  const existing = await findBookingByPaymentId(payment.paymentId);
  if (existing) {
    if (existing.user_id !== userId) {
      throw new AppError(403, 'This booking belongs to another user');
    }
    return { booking: await loadBooking(existing.id), idempotent: true };
  }

  const value = lockValue(userId, attemptToken);
  for (const seatId of seatIds) {
    const current = await redis.get(seatLockKey(eventId, seatId));
    if (!current) {
      throw new AppError(409, 'Seat locks expired. Please lock the seats again.');
    }
    if (current.slice(0, current.indexOf(':')) !== userId) {
      throw new AppError(403, 'Seat locks belong to another user');
    }
    if (current !== value) {
      throw new AppError(409, 'Invalid booking attempt token');
    }
  }

  const connection = await pool.getConnection();
  let bookingId = 0;
  let committed = false;
  try {
    await connection.beginTransaction();
    const amount = payment.amountCents / 100;
    const [insert] = await connection.execute(
      'INSERT INTO bookings (user_id, event_id, idempotency_key, amount, status) VALUES (?, ?, ?, ?, ?)',
      [userId, eventId, payment.paymentId, amount, 'CONFIRMED'],
    );
    bookingId = (insert as ResultSetHeader).insertId;

    const placeholders = seatIds.map(() => '(?, ?, ?)').join(', ');
    const seatParams = seatIds.flatMap((seatId) => [bookingId, eventId, seatId]);
    await connection.execute(
      `INSERT INTO booking_seats (booking_id, event_id, seat_id) VALUES ${placeholders}`,
      seatParams,
    );
    await connection.commit();
    committed = true;
  } catch (err) {
    if (!committed) {
      try {
        await connection.rollback();
      } catch {
        // The original error is the useful one for the caller.
      }
    }
    if (isDuplicate(err)) {
      const raced = await findBookingByPaymentId(payment.paymentId);
      if (raced) {
        if (raced.user_id !== userId) {
          throw new AppError(403, 'This booking belongs to another user');
        }
        return { booking: await loadBooking(raced.id), idempotent: true };
      }
      throw new AppError(409, 'One or more seats are already booked');
    }
    throw err;
  } finally {
    connection.release();
  }

  // Only now, after the database commit, are the locks safe to release.
  await Promise.allSettled(seatIds.map((seatId) => releaseSeatLock(eventId, seatId, value)));
  return { booking: await loadBooking(bookingId), idempotent: false };
}

export async function cancelBooking(
  userId: string,
  eventId: string,
  seatIds: string[],
  attemptToken: string,
): Promise<{ released: number }> {
  const value = lockValue(userId, attemptToken);
  let released = 0;

  for (const seatId of seatIds) {
    const current = await redis.get(seatLockKey(eventId, seatId));
    if (!current) continue;
    if (current.slice(0, current.indexOf(':')) !== userId) {
      throw new AppError(403, 'Cannot cancel another user\'s booking');
    }
    if (current === value) {
      released += await releaseSeatLock(eventId, seatId, value);
    }
  }

  if (released === 0) {
    throw new AppError(404, 'No matching pending booking attempt found');
  }
  return { released };
}

export async function getHistory(
  userId: string,
  limit: number,
  offset: number,
): Promise<BookingView[]> {
  const [rows] = await pool.execute(
    `SELECT id, user_id, event_id, amount, status, created_at
       FROM bookings WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [userId, limit, offset],
  );
  const bookings = rows as BookingRow[];
  if (bookings.length === 0) return [];

  const ids = bookings.map((booking) => booking.id);
  const placeholders = ids.map(() => '?').join(', ');
  const [seatRows] = await pool.execute(
    `SELECT booking_id, seat_id FROM booking_seats WHERE booking_id IN (${placeholders}) ORDER BY id`,
    ids,
  );

  const seatsByBooking = new Map<number, string[]>();
  for (const row of seatRows as { booking_id: number; seat_id: string }[]) {
    const seats = seatsByBooking.get(row.booking_id) ?? [];
    seats.push(row.seat_id);
    seatsByBooking.set(row.booking_id, seats);
  }

  return bookings.map((booking) => ({
    id: booking.id,
    eventId: booking.event_id,
    seats: seatsByBooking.get(booking.id) ?? [],
    amount: Number(booking.amount),
    status: booking.status,
    bookingDate: booking.created_at,
  }));
}
