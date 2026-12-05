import { NextFunction, Request, Response } from "express";
import multer from "multer";
import { AppError } from "../lib/errors";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { message: err.message, code: err.code } });
  }
  if (err instanceof multer.MulterError) {
    const message = err.code === "LIMIT_FILE_SIZE"
      ? "حجم الملف أكبر من الحد المسموح (15 ميجابايت)."
      : err.message;
    return res.status(400).json({ error: { message, code: `UPLOAD_${err.code}` } });
  }
  if (err instanceof Error && /نوع الملف غير مدعوم/.test(err.message)) {
    return res.status(400).json({ error: { message: err.message, code: "UNSUPPORTED_FILE_TYPE" } });
  }
  // body-parser rejects malformed JSON with a SyntaxError carrying `body`.
  // That is a client mistake, not a server fault: it used to answer 500 and
  // log a stack trace.
  if (err instanceof SyntaxError && "body" in err) {
    return res.status(400).json({
      error: { message: "صيغة الطلب غير صحيحة (JSON غير صالح).", code: "INVALID_JSON" },
    });
  }
  // A refused CORS origin is a deliberate refusal, not a crash.
  if (err instanceof Error && err.message === "Not allowed by CORS") {
    return res.status(403).json({
      error: { message: "طلب من مصدر غير مسموح به.", code: "CORS_REJECTED" },
    });
  }
  console.error("[unhandled]", err);
  return res.status(500).json({
    error: { message: "حدث خطأ غير متوقع في الخادم.", code: "INTERNAL_ERROR" },
  });
}
