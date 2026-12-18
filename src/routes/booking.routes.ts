import { Router } from 'express';
import {
  AppError,
  attemptTokenField,
  asyncHandler,
  authMiddleware,
  idField,
  paymentTokenField,
  seatIdField,
} from '../http';
import * as bookings from '../services/booking.service';

const router = Router();
router.use(authMiddleware);

router.post(
  '/lock-seat',
  asyncHandler(async (req, res) => {
    const eventId = idField(req.body?.eventId, 'eventId');
    const seatIds = seatIdField(req.body?.seatIds);
    const result = await bookings.lockSeats(req.userId!, eventId, seatIds);
    res.status(201).json(result);
  }),
);

router.post(
  '/confirm',
  asyncHandler(async (req, res) => {
    const eventId = idField(req.body?.eventId, 'eventId');
    const seatIds = seatIdField(req.body?.seatIds);
    const attemptToken = attemptTokenField(req.body?.attemptToken);
    const paymentToken = paymentTokenField(req.body?.paymentToken);
    const result = await bookings.confirmBooking(
      req.userId!,
      eventId,
      seatIds,
      attemptToken,
      paymentToken,
    );
    res.status(result.idempotent ? 200 : 201).json(result.booking);
  }),
);

router.post(
  '/cancel',
  asyncHandler(async (req, res) => {
    const eventId = idField(req.body?.eventId, 'eventId');
    const seatIds = seatIdField(req.body?.seatIds);
    const attemptToken = attemptTokenField(req.body?.attemptToken);
    res.json(await bookings.cancelBooking(req.userId!, eventId, seatIds, attemptToken));
  }),
);

router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit ?? 50);
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new AppError(400, 'limit must be an integer between 1 and 100');
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new AppError(400, 'offset must be a non-negative integer');
    }
    res.json({ bookings: await bookings.getHistory(req.userId!, limit, offset) });
  }),
);

export default router;
