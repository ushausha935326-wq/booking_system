import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function int(name: string, fallback: number, allowZero = false): number {
  const value = process.env[name];
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || (!allowZero && parsed === 0)) {
    throw new Error(`Invalid integer for ${name}: ${value}`);
  }
  return parsed;
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const gatewaySecret = required('GATEWAY_SHARED_SECRET');
const paymentSharedSecret = required('PAYMENT_SHARED_SECRET');

if (nodeEnv === 'production') {
  for (const [name, value] of [
    ['GATEWAY_SHARED_SECRET', gatewaySecret],
    ['PAYMENT_SHARED_SECRET', paymentSharedSecret],
  ]) {
    if (value.length < 32 || value.includes('change_me')) {
      throw new Error(`${name} must be a strong production secret`);
    }
  }
}

export const config = {
  nodeEnv,
  port: int('PORT', 3001),
  mysql: {
    host: required('MYSQL_HOST'),
    port: int('MYSQL_PORT', 3306),
    user: required('MYSQL_USER'),
    password: process.env.MYSQL_PASSWORD ?? '',
    database: required('MYSQL_DATABASE'),
  },
  redis: {
    host: required('REDIS_HOST'),
    port: int('REDIS_PORT', 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    db: int('REDIS_DB', 0, true),
  },
  gatewaySecret,
  paymentSharedSecret,
  lockTtlSeconds: int('SEAT_LOCK_TTL_SECONDS', 300),
};
