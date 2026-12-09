import { Router } from "express";
import { z } from "zod";
import { MaintenanceStatus, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../middleware/asyncHandler";
import { requireAuth } from "../../middleware/auth";
import { requirePropertyMember, requirePropertyRole } from "../../middleware/propertyAccess";
import { validateBody } from "../../middleware/validate";
import { roundMoney } from "../../utils/money";
import { logActivity } from "../../utils/audit";

export const quotesRouter = Router();
quotesRouter.use(requireAuth);

async function findRequest(propertyId: string, requestId: string) {
  const request = await prisma.maintenanceRequest.findFirst({ where: { id: requestId, propertyId } });
  if (!request) throw AppError.notFound("طلب الصيانة غير موجود.");
  return request;
}

// GET /api/properties/:propertyId/maintenance/:requestId/quotes
quotesRouter.get(
  "/:propertyId/maintenance/:requestId/quotes",
  requirePropertyMember,
  asyncHandler(async (req, res) => {
    await findRequest(req.params.propertyId, req.params.requestId);
    const quotes = await prisma.vendorQuote.findMany({
      where: { requestId: req.params.requestId },
      include: { vendor: true },
      orderBy: { amount: "asc" },
    });
    res.json({ quotes });
  })
);

const createQuoteSchema = z.object({
  vendorId: z.string().optional(),
  vendorName: z.string().min(1, "اسم المزوّد مطلوب."),
  amount: z.number().positive("المبلغ يجب أن يكون أكبر من صفر."),
  note: z.string().optional(),
});

// POST /api/properties/:propertyId/maintenance/:requestId/quotes
quotesRouter.post(
  "/:propertyId/maintenance/:requestId/quotes",
  requirePropertyRole(Role.MANAGER),
  validateBody(createQuoteSchema),
  asyncHandler(async (req, res) => {
    await findRequest(req.params.propertyId, req.params.requestId);
    const quote = await prisma.vendorQuote.create({
      data: {
        requestId: req.params.requestId,
        vendorId: req.body.vendorId,
        vendorName: req.body.vendorName,
        amount: roundMoney(req.body.amount),
        note: req.body.note,
      },
    });
    res.status(201).json({ quote });
  })
);

// POST /api/properties/:propertyId/maintenance/:requestId/quotes/:quoteId/accept
// Accepting one quote copies its amount and vendor onto the request and marks
// every competing quote rejected. All three writes happen together.
quotesRouter.post(
  "/:propertyId/maintenance/:requestId/quotes/:quoteId/accept",
  requirePropertyRole(Role.MANAGER),
  asyncHandler(async (req, res) => {
    const { propertyId, requestId, quoteId } = req.params;
    const request = await findRequest(propertyId, requestId);
    const quote = await prisma.vendorQuote.findFirst({ where: { id: quoteId, requestId } });
    if (!quote) throw AppError.notFound("عرض السعر غير موجود.");
    if (quote.status === "ACCEPTED") throw AppError.badRequest("هذا العرض مقبول مسبقًا.");

    const [updatedQuote] = await prisma.$transaction([
      prisma.vendorQuote.update({ where: { id: quote.id }, data: { status: "ACCEPTED" } }),
      prisma.vendorQuote.updateMany({
        where: { requestId, id: { not: quote.id }, status: "PENDING" },
        data: { status: "REJECTED" },
      }),
      prisma.maintenanceRequest.update({
        where: { id: requestId },
        data: {
          quoteAmount: quote.amount,
          vendorId: quote.vendorId ?? undefined,
          status: request.status === MaintenanceStatus.OPEN ? MaintenanceStatus.QUOTED : request.status,
        },
      }),
    ]);

    await logActivity(propertyId, req.user!.id, "QUOTE_ACCEPTED", `تم اعتماد عرض سعر ${quote.amount} من ${quote.vendorName} لطلب: ${request.title}.`);
    res.json({ quote: updatedQuote });
  })
);

// DELETE /api/properties/:propertyId/maintenance/:requestId/quotes/:quoteId
quotesRouter.delete(
  "/:propertyId/maintenance/:requestId/quotes/:quoteId",
  requirePropertyRole(Role.MANAGER),
  asyncHandler(async (req, res) => {
    const quote = await prisma.vendorQuote.findFirst({
      where: { id: req.params.quoteId, requestId: req.params.requestId },
    });
    if (!quote) throw AppError.notFound("عرض السعر غير موجود.");
    if (quote.status === "ACCEPTED") throw AppError.badRequest("لا يمكن حذف عرض سعر معتمد.");
    await prisma.vendorQuote.delete({ where: { id: quote.id } });
    res.status(204).send();
  })
);
