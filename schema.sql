CREATE DATABASE IF NOT EXISTS gdg_booking
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE gdg_booking;

CREATE TABLE IF NOT EXISTS bookings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  event_id VARCHAR(64) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  status ENUM('CONFIRMED', 'CANCELLED') NOT NULL DEFAULT 'CONFIRMED',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bookings_idempotency (idempotency_key),
  KEY idx_bookings_user (user_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS booking_seats (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  booking_id BIGINT UNSIGNED NOT NULL,
  event_id VARCHAR(64) NOT NULL,
  seat_id VARCHAR(64) NOT NULL,
  CONSTRAINT fk_booking_seats_booking FOREIGN KEY (booking_id)
    REFERENCES bookings (id) ON DELETE CASCADE,
  UNIQUE KEY uq_booking_seat (event_id, seat_id),
  KEY idx_booking_seats_booking (booking_id)
) ENGINE=InnoDB;
