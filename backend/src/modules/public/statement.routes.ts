import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../middleware/asyncHandler";

export const statementRouter = Router();

// GET /api/public/statement/:token — the read-only statement behind the link
// shared with a bank, a court or a prospective buyer. No login and no account
// needed; the unguessable token is the credential, and the response contains
// nothing that is not already part of a formal statement.
statementRouter.get(
  "/statement/:token",
  asyncHandler(async (req, res) => {
    const property = await prisma.property.findFirst({
      where: { publicStatementToken: req.params.token, deletedAt: null },
      include: {
        organization: true,
        ownershipRecords: {
          where: { effectiveTo: null },
          include: { user: { select: { fullName: true } } },
          orderBy: { sharePercent: "desc" },
        },
      },
    });
    if (!property) throw AppError.notFound("رابط الكشف غير صالح أو تم إلغاؤه.");

    const [latestClosing, closings, distributions] = await Promise.all([
      prisma.monthlyClosing.findFirst({
        where: { propertyId: property.id, status: "CLOSED" },
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
      }),
      prisma.monthlyClosing.findMany({
        where: { propertyId: property.id, status: "CLOSED" },
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
        take: 12,
      }),
      prisma.distribution.findMany({
        where: { propertyId: property.id },
        orderBy: { createdAt: "desc" },
        take: 12,
        include: { items: true },
      }),
    ]);

    res.json({
      property: {
        name: property.name,
        address: property.address,
        estimatedValue: property.estimatedValue,
        currency: property.currency,
        createdAt: property.createdAt,
      },
      ownership: property.ownershipRecords.map((o) => ({ name: o.user.fullName, sharePercent: o.sharePercent })),
      latestClosing,
      closings,
      distributions: distributions.map((d) => ({
        month: d.monthlyClosingId,
        netIncome: d.netIncome,
        status: d.status,
        itemsCount: d.items.length,
        paidItems: d.items.filter((i) => i.paid).length,
      })),
      generatedAt: new Date().toISOString(),
    });
  })
);
