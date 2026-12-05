import rateLimit from "express-rate-limit";

// API-wide backstop. This is a flood guard, not a throttle: a real person
// browsing the app issues ~6 requests per page plus a notification poll every
// 30s, and everyone behind one office/NAT address shares a bucket.
// It also skips /health — monitors and load balancers probe it constantly, and
// a 429 there reads as "service down" and pulls the deployment out of rotation.
const GENERAL_LIMIT = process.env.NODE_ENV === "production" ? 1000 : 5000;

export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: GENERAL_LIMIT,
  skip: (req) => req.path === "/health",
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
