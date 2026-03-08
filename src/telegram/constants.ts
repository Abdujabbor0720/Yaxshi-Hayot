/**
 * ============================================================================
 * TELEGRAM MODULE — Konstantalar
 * ============================================================================
 */

// ── BullMQ Queue nomlari ────────────────────────────────────────────────────
/** Telegram Bot xabarnomalar navbati (booking confirmed, payment receipt, etc.) */
export const TG_NOTIFICATIONS_QUEUE = 'telegram-notifications';

// ── Deep Link prefikslari ───────────────────────────────────────────────────
/** Stadium ko'rish — start_param=stadium_<uuid> */
export const DL_STADIUM_PREFIX = 'stadium_';
/** Bron qilish — start_param=book_<stadiumId>_<date> */
export const DL_BOOK_PREFIX = 'book_';
/** Promo/Kampaniya — start_param=promo_<code> */
export const DL_PROMO_PREFIX = 'promo_';
/** Referal — start_param=ref_<userId> */
export const DL_REFERRAL_PREFIX = 'ref_';

// ── Webhook ─────────────────────────────────────────────────────────────────
/** Telegram webhook secret header — X-Telegram-Bot-Api-Secret-Token */
export const TG_SECRET_HEADER = 'x-telegram-bot-api-secret-token';

// ── Telegram Bot API ────────────────────────────────────────────────────────
export const TG_API_BASE = 'https://api.telegram.org/bot';

// ── Notification job nomlari ────────────────────────────────────────────────
export const JOB_BOOKING_CONFIRMED = 'booking-confirmed';
export const JOB_BOOKING_REJECTED = 'booking-rejected';
export const JOB_BOOKING_CANCELLED = 'booking-cancelled';
export const JOB_PAYMENT_SUCCESS = 'payment-success';
export const JOB_PAYMENT_REFUND = 'payment-refund';
export const JOB_WELCOME = 'welcome';
