import rateLimit from "express-rate-limit";

export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
});

// Brute-force protection. Relaxed outside production so signing in and out of
// the demo accounts while developing doesn't lock the tester out.
const AUTH_LIMIT = process.env.NODE_ENV === "production" ? 20 : 200;

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: AUTH_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: "محاولات كثيرة جدًا. الرجاء الانتظار قليلاً قبل إعادة المحاولة.", code: "RATE_LIMITED" } },
});

// Stricter limiter for the admin API.
export const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: true,
  legacyHeaders: false,
});
