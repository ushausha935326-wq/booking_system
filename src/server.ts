import express from 'express';
import { pool } from './clients';
import { config } from './config';
import { errorHandler } from './http';
import bookingRoutes from './routes/booking.routes';

const app = express();
app.use(express.json({ limit: '32kb' }));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/bookings', bookingRoutes);
app.use(errorHandler);

async function start(): Promise<void> {
  try {
    await pool.query('SELECT 1');
    console.log('MySQL connected');
  } catch (err) {
    console.error('MySQL connection failed:', err);
  }
  app.listen(config.port, () => {
    console.log(`Booking service listening on http://localhost:${config.port}`);
  });
}

void start();
