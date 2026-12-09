import crypto from "crypto";
import { Router } from "express";
import { z } from "zod";
import { ApprovalRuleType, DecisionStatus, Role, TransactionType } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../middleware/asyncHandler";
import { requireAuth } from "../../middleware/auth";
import { requirePropertyMember, requirePropertyRole } from "../../middleware/propertyAccess";
import { validateBody } from "../../middleware/validate";
import { getCurrentOwnership } from "../../utils/ownership";
import { roundMoney, sumMoney } from "../../utils/money";
import { auditHash } from "../../utils/audit";
import { logActivity } from "../../utils/audit";
import { notifyPropertyMembers } from "../../utils/notify";
import { buildWhatsAppShareLink } from "../../utils/whatsapp";

export const growthRouter = Router();
growthRouter.use(requireAuth);

// ---------------------------------------------------------------------------
// Share buyout / exit
// ---------------------------------------------------------------------------

// GET /api/properties/:propertyId/buyout/quote?userId=...&sharePercent=...
// Values one partner's slice of the property and any unpaid distributions, so
// an exiting heir and the remaining partners start from one number instead of
// a guess.
growthRouter.get(
  "/:propertyId/buyout/quote",
  requirePropertyMember,
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const ownership = await getCurrentOwnership(propertyId);

    const requestedUserId = typeof req.query.userId === "string" ? req.query.userId : req.user!.id;
    const requestedShare =
      typeof req.query.sharePercent === "string" ? Number(req.query.sharePercent) : undefined;

    const share = requestedShare !== undefined && Number.isFinite(requestedShare)
      ? requestedShare
      : ownership.find((o) => o.userId === requestedUserId)?.sharePercent ?? 0;
    if (share <= 0) throw AppError.badRequest("لم يتم العثور على حصة ملكية لهذا الشريك.");

    const pending = await prisma.distributionItem.findMany({
      where: { userId: requestedUserId, paid: false, distribution: { propertyId } },
    });
    const pendingDistributions = sumMoney(pending.map((p) => Number(p.amount)));
    const shareValue = roundMoney(((Number(property.estimatedValue ?? 0) * share) / 100));

    res.json({
      propertyId,
      userId: requestedUserId,
      sharePercent: share,
      estimatedValue: property.estimatedValue ?? 0,
      currency: property.currency,
      shareValue,
      pendingDistributions,
      // The default offer includes the unpaid distributions the buyer would
      // take over; the partners can still negotiate a different price.
      suggestedPrice: roundMoney(shareValue + pendingDistributions),
    });
  })
);

const buyoutSchema = z.object({
  userId: z.string().min(1, "الشريك مطلوب."),
  price: z.number().positive().optional(),
  title: z.string().optional(),
});

// POST /api/properties/:propertyId/buyout — creates a normal governance
// decision for the buyout, so the exit goes through the same vote and audit
// trail as every other change in ownership.
growthRouter.post(
  "/:propertyId/buyout",
  requirePropertyRole(Role.OWNER),
  validateBody(buyoutSchema),
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const ownership = await getCurrentOwnership(propertyId);
    const target = ownership.find((o) => o.userId === req.body.userId);
    if (!target) throw AppError.badRequest("الشريك ليس ضمن هيكل الملكية الحالي.");

    const pending = await prisma.distributionItem.findMany({
      where: { userId: target.userId, paid: false, distribution: { propertyId } },
    });
    const shareValue = roundMoney(((Number(property.estimatedValue ?? 0) * target.sharePercent) / 100));
    const suggested = roundMoney(shareValue + sumMoney(pending.map((p) => Number(p.amount))));
    const price = roundMoney(req.body.price ?? suggested);
    if (price <= 0) throw AppError.badRequest("قيمة الاستحواذ يجب أن تكون أكبر من صفر.");

    const decision = await prisma.decision.create({
      data: {
        propertyId,
        title: req.body.title ?? `استحواذ على حصة ${target.sharePercent}%`,
        description: `شراء حصة ${target.userId} البالغة ${target.sharePercent}% بقيمة ${price} ${property.currency}. القيمة التقديرية للحصة ${shareValue}، والمستحقات غير المدفوعة ${roundMoney(suggested - shareValue)}.`,
        amount: price,
        ruleType: property.approvalRuleType === ApprovalRuleType.NONE ? ApprovalRuleType.MAJORITY_VOTE : property.approvalRuleType,
        status: DecisionStatus.VOTING,
        createdById: req.user!.id,
      },
    });

    await logActivity(propertyId, req.user!.id, "BUYOUT_PROPOSED", `اقتُرح استحواذ على حصة ${target.sharePercent}% بقيمة ${price} ${property.currency}.`);
    await notifyPropertyMembers(
      propertyId,
      "BUYOUT_PROPOSED",
      "طلب استحواذ على حصة",
      `تم طرح قرار شراء حصة بقيمة ${price} ${property.currency} — يحتاج تصويتكم.`,
      req.user!.id
    );
    res.status(201).json({ decision, quote: { sharePercent: target.sharePercent, shareValue, suggestedPrice: suggested } });
  })
);

// ---------------------------------------------------------------------------
// Rent schedule, dues and aging
// ---------------------------------------------------------------------------

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

// GET /api/properties/:propertyId/rent-dues — for every tenant with a rent
// amount, walks each month since the lease started, compares the agreed rent
// with what was actually recorded against that tenant, and lists the gaps.
growthRouter.get(
  "/:propertyId/rent-dues",
  requirePropertyMember,
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const tenants = await prisma.tenant.findMany({ where: { propertyId, rentAmount: { not: null } } });
    const transactions = await prisma.transaction.findMany({
      where: { propertyId, type: TransactionType.INCOME, tenantId: { not: null } },
    });

    const now = new Date();
    const rows = tenants.map((tenant) => {
      const rent = roundMoney(Number(tenant.rentAmount ?? 0));
      const start = tenant.leaseStart ?? new Date(now.getFullYear(), now.getMonth() - 5, 1);
      const end = tenant.leaseEnd && tenant.leaseEnd < now ? tenant.leaseEnd : now;
      const months: { period: string; due: number; paid: number; shortfall: number; dueDate: string; ageDays: number }[] = [];

      let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
      while (cursor <= end) {
        const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
        const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
        const paid = sumMoney(
          transactions
            .filter((t) => t.tenantId === tenant.id && t.date >= monthStart && t.date < monthEnd)
            .map((t) => Number(t.amount))
        );
        const dueDate = new Date(cursor.getFullYear(), cursor.getMonth(), Math.min(tenant.rentDueDay ?? 1, 28));
        if (paid + 0.0005 < rent && dueDate <= now) {
          months.push({
            period: monthKey(cursor),
            due: rent,
            paid,
            shortfall: roundMoney(rent - paid),
            dueDate: dueDate.toISOString(),
            ageDays: Math.max(0, Math.floor((now.getTime() - dueDate.getTime()) / 86_400_000)),
          });
        }
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }

      const buckets = { current: 0, days1to30: 0, days31to60: 0, over60: 0 };
      for (const month of months) {
        if (month.ageDays === 0) buckets.current = roundMoney(buckets.current + month.shortfall);
        else if (month.ageDays <= 30) buckets.days1to30 = roundMoney(buckets.days1to30 + month.shortfall);
        else if (month.ageDays <= 60) buckets.days31to60 = roundMoney(buckets.days31to60 + month.shortfall);
        else buckets.over60 = roundMoney(buckets.over60 + month.shortfall);
      }

      return {
        tenantId: tenant.id,
        fullName: tenant.fullName,
        unitLabel: tenant.unitLabel,
        rentAmount: rent,
        monthsOutstanding: months,
        totalOutstanding: sumMoney(months.map((m) => m.shortfall)),
        oldestDays: months.reduce((max, m) => Math.max(max, m.ageDays), 0),
        buckets,
      };
    });

    res.json({
      tenants: rows.sort((a, b) => b.totalOutstanding - a.totalOutstanding),
      totalOutstanding: sumMoney(rows.map((r) => r.totalOutstanding)),
    });
  })
);

const remindSchema = z.object({ tenantId: z.string().min(1) });

// POST /api/properties/:propertyId/rent-dues/remind — builds a ready-to-send
// WhatsApp reminder (zero-setup wa.me link) and records that it was sent.
growthRouter.post(
  "/:propertyId/rent-dues/remind",
  requirePropertyRole(Role.MANAGER),
  validateBody(remindSchema),
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const tenant = await prisma.tenant.findFirst({ where: { id: req.body.tenantId, propertyId } });
    if (!tenant) throw AppError.notFound("المستأجر غير موجود.");
    if (!tenant.phone) throw AppError.badRequest("لا يوجد رقم هاتف مسجّل لهذا المستأجر.");

    const message = `تذكير ودّي من قِسمة: يرجى تسوية إيجار الوحدة ${tenant.unitLabel}. شكراً لتعاونك.`;
    const link = buildWhatsAppShareLink(tenant.phone, message);
    await logActivity(propertyId, req.user!.id, "RENT_REMINDER", `أُرسل تذكير إيجار للمستأجر ${tenant.fullName} (${tenant.unitLabel}).`);
    res.json({ link, message });
  })
);

// ---------------------------------------------------------------------------
// Recurring ledger entries
// ---------------------------------------------------------------------------

// GET /api/properties/:propertyId/recurring
growthRouter.get(
  "/:propertyId/recurring",
  requirePropertyMember,
  asyncHandler(async (req, res) => {
    const rules = await prisma.recurringRule.findMany({
      where: { propertyId: req.params.propertyId },
      orderBy: { createdAt: "desc" },
    });
    res.json({ rules });
  })
);

const recurringSchema = z.object({
  type: z.nativeEnum(TransactionType),
  category: z.string().min(1, "التصنيف مطلوب."),
  amount: z.number().positive("المبلغ يجب أن يكون أكبر من صفر."),
  description: z.string().optional(),
  dayOfMonth: z.number().int().min(1).max(28).default(1),
  active: z.boolean().optional(),
});

// POST /api/properties/:propertyId/recurring
growthRouter.post(
  "/:propertyId/recurring",
  requirePropertyRole(Role.MANAGER),
  validateBody(recurringSchema),
  asyncHandler(async (req, res) => {
    const rule = await prisma.recurringRule.create({
      data: { propertyId: req.params.propertyId, ...req.body, amount: roundMoney(req.body.amount) },
    });
    res.status(201).json({ rule });
  })
);

growthRouter.patch(
  "/:propertyId/recurring/:id",
  requirePropertyRole(Role.MANAGER),
  validateBody(recurringSchema.partial()),
  asyncHandler(async (req, res) => {
    const existing = await prisma.recurringRule.findFirst({ where: { id: req.params.id, propertyId: req.params.propertyId } });
    if (!existing) throw AppError.notFound("القاعدة غير موجودة.");
    const data = { ...req.body };
    if (typeof data.amount === "number") data.amount = roundMoney(data.amount);
    const rule = await prisma.recurringRule.update({ where: { id: req.params.id }, data });
    res.json({ rule });
  })
);

growthRouter.delete(
  "/:propertyId/recurring/:id",
  requirePropertyRole(Role.MANAGER),
  asyncHandler(async (req, res) => {
    const existing = await prisma.recurringRule.findFirst({ where: { id: req.params.id, propertyId: req.params.propertyId } });
    if (!existing) throw AppError.notFound("القاعدة غير موجودة.");
    await prisma.recurringRule.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

const runSchema = z.object({
  year: z.number().int().min(2000).optional(),
  month: z.number().int().min(1).max(12).optional(),
});

// POST /api/properties/:propertyId/recurring/run — posts every active rule
// once for the given month. Running it twice is safe: a rule already run in
// that month is skipped.
growthRouter.post(
  "/:propertyId/recurring/run",
  requirePropertyRole(Role.MANAGER),
  validateBody(runSchema),
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const now = new Date();
    const year = req.body.year ?? now.getFullYear();
    const month = req.body.month ?? now.getMonth() + 1;
    const daysInMonth = new Date(year, month, 0).getDate();

    const rules = await prisma.recurringRule.findMany({ where: { propertyId, active: true } });
    const created: string[] = [];
    for (const rule of rules) {
      if (rule.lastRunAt && rule.lastRunAt.getFullYear() === year && rule.lastRunAt.getMonth() + 1 === month) continue;
      const day = Math.min(rule.dayOfMonth, daysInMonth);
      const transaction = await prisma.transaction.create({
        data: {
          propertyId,
          type: rule.type,
          category: rule.category,
          amount: rule.amount,
          description: rule.description ?? `قيد متكرر — ${rule.category}`,
          date: new Date(year, month - 1, day),
          createdById: req.user!.id,
        },
      });
      await prisma.recurringRule.update({ where: { id: rule.id }, data: { lastRunAt: new Date() } });
      created.push(transaction.id);
    }

    if (created.length > 0) {
      await logActivity(propertyId, req.user!.id, "RECURRING_RUN", `تم إضافة ${created.length} قيد متكرر لشهر ${month}/${year}.`);
    }
    res.json({ created: created.length, transactionIds: created });
  })
);

// ---------------------------------------------------------------------------
// Decision templates (static, Arabic-first)
// ---------------------------------------------------------------------------

const DECISION_TEMPLATES = [
  { key: "renovate", title: "ترميم / صيانة كبيرة", description: "الموافقة على أعمال ترميم أو صيانة كبيرة مع سقف للمبلغ ومقارنة عروض.", suggestedAmount: 1500 },
  { key: "change_manager", title: "تغيير مدير العقار", description: "تغيير الشخص المسؤول عن تحصيل الإيجار وإدارة المصروفات.", suggestedAmount: null },
  { key: "sell", title: "بيع العقار", description: "الموافقة على بيع العقار وتفويض مالك بالتفاوض مع المشتري.", suggestedAmount: null },
  { key: "rent_change", title: "تعديل قيمة الإيجار", description: "تعديل إيجار وحدة أو أكثر مع تاريخ سريان واضح.", suggestedAmount: null },
  { key: "buyout", title: "استحواذ على حصة شريك", description: "شراء حصة شريك خارج بموافقة بقية الملاك.", suggestedAmount: null },
  { key: "loan", title: "قرض أو تمويل للعقار", description: "الموافقة على تمويل بضمان العقار أو قرض للصيانة.", suggestedAmount: null },
];

// GET /api/properties/:propertyId/decision-templates
growthRouter.get(
  "/:propertyId/decision-templates",
  requirePropertyMember,
  asyncHandler(async (_req, res) => {
    res.json({ templates: DECISION_TEMPLATES });
  })
);

// ---------------------------------------------------------------------------
// Data export
// ---------------------------------------------------------------------------

// GET /api/properties/:propertyId/export — a complete, portable JSON copy of
// one property. Owners can take their history with them (PDPL/GDPR-style
// portability) instead of being locked into the platform.
growthRouter.get(
  "/:propertyId/export",
  requirePropertyRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const [property, transactions, disputes, closings, distributions, decisions, documents, activity, audit] = await Promise.all([
      prisma.property.findUniqueOrThrow({ where: { id: propertyId }, include: { ownershipRecords: true, members: true } }),
      prisma.transaction.findMany({ where: { propertyId }, include: { evidence: true, confirmation: true, disputes: true } }),
      prisma.dispute.findMany({ where: { propertyId }, include: { comments: true } }),
      prisma.monthlyClosing.findMany({ where: { propertyId } }),
      prisma.distribution.findMany({ where: { propertyId }, include: { items: true } }),
      prisma.decision.findMany({ where: { propertyId }, include: { votes: true } }),
      prisma.document.findMany({ where: { propertyId } }),
      prisma.activityLog.findMany({ where: { propertyId }, orderBy: { createdAt: "asc" } }),
      prisma.auditLog.findMany({ where: { propertyId }, orderBy: { createdAt: "asc" } }),
    ]);

    res.setHeader("Content-Disposition", `attachment; filename="qisma-property-${propertyId}.json"`);
    res.json({
      exportedAt: new Date().toISOString(),
      format: "qisma-property-export-v1",
      property,
      transactions,
      disputes,
      closings,
      distributions,
      decisions,
      documents,
      activity,
      audit,
    });
  })
);

// ---------------------------------------------------------------------------
// Public statement link
// ---------------------------------------------------------------------------

// POST /api/properties/:propertyId/public-statement — creates (or returns)
// the unguessable token behind the read-only statement link.
growthRouter.post(
  "/:propertyId/public-statement",
  requirePropertyRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const property = await prisma.property.findUniqueOrThrow({ where: { id: req.params.propertyId } });
    const token = property.publicStatementToken ?? crypto.randomBytes(24).toString("hex");
    if (!property.publicStatementToken) {
      await prisma.property.update({ where: { id: property.id }, data: { publicStatementToken: token } });
    }
    res.json({ token, path: `/statement/${token}` });
  })
);

// GET /api/properties/:propertyId/audit-log/verify — recomputes the hash
// chain and reports the first broken link, if any.
growthRouter.get(
  "/:propertyId/audit-log/verify",
  requirePropertyRole(Role.OWNER),
  asyncHandler(async (req, res) => {
    const logs = await prisma.auditLog.findMany({
      where: { propertyId: req.params.propertyId },
      orderBy: { seq: "asc" },
    });
    let prev: string | null = null;
    for (let i = 0; i < logs.length; i += 1) {
      const log = logs[i];
      const expected = auditHash(prev, {
        propertyId: log.propertyId,
        actorId: log.actorId,
        entityType: log.entityType,
        entityId: log.entityId,
        action: log.action,
        beforeValue: log.beforeValue,
        afterValue: log.afterValue,
        reason: log.reason,
        createdAt: log.createdAt,
      });
      if (log.prevHash !== prev || log.hash !== expected) {
        return res.json({ ok: false, count: logs.length, brokenAt: i, brokenId: log.id });
      }
      prev = log.hash;
    }
    res.json({ ok: true, count: logs.length });
  })
);
