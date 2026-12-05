import { NextFunction, Request, Response } from "express";
import { AnyZodObject, ZodError } from "zod";
import { AppError } from "../lib/errors";

// Zod speaks English and its messages carry no field name, so a request with
// three empty fields used to answer with "Required — Required — Required".
// Turn each issue into "<field>: <reason>" and translate the common reasons.
const REASON_AR: [RegExp, string][] = [
  [/^Required$/i, "مطلوب"],
  [/^Invalid email$/i, "بريد إلكتروني غير صحيح"],
  [/at least (\d+) character/i, "يجب ألا يقل عن $1 أحرف"],
  [/at most (\d+) character/i, "يجب ألا يزيد عن $1 حرفًا"],
  [/^Expected number/i, "يجب أن يكون رقمًا"],
  [/^Expected string/i, "يجب أن يكون نصًا"],
  [/^Invalid/i, "قيمة غير صحيحة"],
];

function reason(message: string): string {
  for (const [pattern, arabic] of REASON_AR) {
    const match = message.match(pattern);
    if (match) return arabic.replace("$1", match[1] ?? "");
  }
  return message;
}

export function validateBody(schema: AnyZodObject) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const parts = err.errors.slice(0, 4).map((issue) => {
          const field = issue.path.join(".");
          return field ? `${field}: ${reason(issue.message)}` : reason(issue.message);
        });
        next(AppError.badRequest([...new Set(parts)].join(" — "), "VALIDATION_ERROR"));
      } else {
        next(err);
      }
    }
  };
}
