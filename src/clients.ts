import Redis from 'ioredis';
import mysql from 'mysql2/promise';
import { config } from './config';

export const pool = mysql.createPool({
  host: config.mysql.host,
  port: config.mysql.port,
  user: config.mysql.user,
  password: config.mysql.password,
  database: config.mysql.database,
  waitForConnections: true,
  connectionLimit: 10,
});

export const redis = new Redis({
  host: config.redis.host,
  port: config.redis.port,
  password: config.redis.password,
  db: config.redis.db,
});

redis.on('error', (err) => console.error('Redis error:', err.message));

export function seatLockKey(eventId: string, seatId: string): string {
  return `seatlock:${eventId}:${seatId}`;
}

// Delete a lock only if it still holds the value this attempt wrote.
const RELEASE_LOCK_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

export async function releaseSeatLock(
  eventId: string,
  seatId: string,
  value: string,
): Promise<number> {
  const result = await redis.eval(RELEASE_LOCK_SCRIPT, 1, seatLockKey(eventId, seatId), value);
  return Number(result);
}
