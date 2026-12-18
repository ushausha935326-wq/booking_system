import crypto from 'node:crypto';
import type {
  ErrorRequestHandler,
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from 'express';
import { config } from './config';

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
};

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// The gateway strips client headers and injects both of these itself.
export const authMiddleware: RequestHandler = (req, _res, next) => {
  const secret = req.header('x-gateway-secret');
  if (!secret || !safeEqual(secret, config.gatewaySecret)) {
    next(new AppError(401, 'Unauthorized'));
    return;
  }
  const userId = req.header('x-user-id');
  if (!userId || !/^[A-Za-z0-9_-]{1,64}$/.test(userId)) {
    next(new AppError(401, 'Invalid user identity'));
    return;
  }
  req.userId = userId;
  next();
};

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function idField(value: unknown, name: string): string {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    throw new AppError(400, `Invalid ${name}`);
  }
  return value;
}

export function seatIdField(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) {
    throw new AppError(400, 'seatIds must contain between 1 and 20 seats');
  }
  const seats = value.map((seat) => idField(seat, 'seatId'));
  if (new Set(seats).size !== seats.length) {
    throw new AppError(400, 'seatIds must not contain duplicates');
  }
  return seats;
}

export function attemptTokenField(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN_PATTERN.test(value)) {
    throw new AppError(400, 'Invalid attemptToken');
  }
  return value;
}

export function paymentTokenField(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    throw new AppError(402, 'Invalid payment token');
  }
  return value;
}
