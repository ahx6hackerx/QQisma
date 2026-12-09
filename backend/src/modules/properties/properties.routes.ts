import { Router } from "express";
import { z } from "zod";
import { ApprovalRuleType, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../lib/errors";
import { asyncHandler } from "../../middleware/asyncHandler";
import { requireAuth } from "../../middleware/auth";
import { requirePropertyMember, requirePropertyRole } from "../../middleware/propertyAccess";
import { validateBody } from "../../middleware/validate";
import { getCurrentOwnership } from "../../utils/ownership";
import { logActivity } from "../../utils/audit";
import { notifyPropertyMembers } from "../../utils/notify";
import { whatsappShareLinkForUser } from "../../utils/notify";

export const propertiesRouter = Router();
propertiesRouter.use(requireAuth);

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

// GET /api/properties — every property the caller is a partner/manager on
propertiesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const memberships = await prisma.propertyMember.findMany({
      where: { userId: req.user!.id, property: { deletedAt: null } },
      include: {
        property: {
          include: {
            _count: { select: { members: true, disputes: { where: { status: { not: "RESOLVED" } } } } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({
      properties: memberships.map((m) => ({
        id: m.property.id,
        name: m.property.name,
        address: m.property.address,
        estimatedValue: m.property.estimatedValue,
        currency: m.property.currency,
        myRole: m.role,
        partnersCount: m.property._count.members,
        openDisputes: m.property._count.disputes,
      })),
    });
  })
);

// ---------------------------------------------------------------------------
// Delete / restore (soft delete)
// ---------------------------------------------------------------------------

export const RESTORE_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// GET /api/properties/deleted — properties the caller owns that were deleted
// recently enough to still be restorable. Must be registered before
// "/:propertyId" so "deleted" isn't read as an id.
propertiesRouter.get(
  "/deleted",
  asyncHandler(async (req, res) => {
    const since = new Date(Date.now() - RESTORE_WINDOW_DAYS * DAY_MS);
    const memberships = await prisma.propertyMember.findMany({
      where: { userId: req.user!.id, role: Role.OWNER, property: { deletedAt: { gte: since } } },
      include: { property: true },
    });
    const deleterIds = Array.from(new Set(memberships.map((m) => m.property.deletedById).filter(Boolean))) as string[];
    const deleters = await prisma.user.findMany({ where: { id: { in: deleterIds } }, select: { id: true, fullName: true } });
    const nameById = new Map(deleters.map((u) => [u.id, u.fullName]));

    res.json({
      properties: memberships
        .map((m) => {
          const deletedAt = m.property.deletedAt as Date;
          const daysLeft = Math.max(0, Math.ceil((deletedAt.getTime() + RESTORE_WINDOW_DAYS * DAY_MS - Date.now()) / DAY_MS));
          return {
            id: m.property.id,
            name: m.property.name,
            deletedAt,
            deletedByName: m.property.deletedById ? nameById.get(m.property.deletedById) ?? null : null,
            reason: m.property.deleteReason,
            daysLeft,
          };
        })
        .sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime()),
    });
  })
);

const createPropertySchema = z.object({
  organizationId: z.string().min(1, "المجموعة مطلوبة."),
  name: z.string().min(2, "اسم العقار مطلوب."),
  address: z.string().optional(),
  estimatedValue: z.number().positive().optional(),
  currency: z.string().trim().min(3).max(3).optional(),
  ownershipShares: z
    .array(
      z.object({
        email: z.string().email("بريد إلكتروني غير صحيح."),
        fullName: z.string().optional(),
        sharePercent: z.number().positive().max(100),
      })
    )
    .min(1, "أضف نسب الملكية للشركاء."),
});

// POST /api/properties — create a property + initial ownership structure.
// Partners are identified by email: an existing account is reused, or a
// placeholder account is created for them to claim later (same pattern as
// inviting a partner onto an existing property).
propertiesRouter.post(
  "/",
  validateBody(createPropertySchema),
  asyncHandler(async (req, res) => {
    const { organizationId, name, address, estimatedValue, currency, ownershipShares } = req.body;

    const orgMembership = await prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId: req.user!.id } },
    });
    if (!orgMembership) throw AppError.forbidden("لست عضوًا في هذه المجموعة.");

    const totalShare = Math.round(ownershipShares.reduce((s: number, o: { sharePercent: number }) => s + o.sharePercent, 0) * 100) / 100;
    if (totalShare !== 100) {
      throw AppError.badRequest(`مجموع نسب الملكية يجب أن يساوي 100%. المجموع الحالي: ${totalShare}%`);
    }

    // Resolve each partner's email to a user account, creating a
    // placeholder one (claimable later via "forgot password") if needed.
    const resolvedShares: { userId: string; sharePercent: number }[] = [];
    for (const share of ownershipShares as { email: string; fullName?: string; sharePercent: number }[]) {
      let partner = await prisma.user.findUnique({ where: { email: share.email } });
      if (!partner) {
        if (share.email === req.user!.email) {
          partner = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
        } else {
          partner = await prisma.user.create({
            data: { email: share.email, fullName: share.fullName ?? share.email.split("@")[0], passwordHash: "" },
          });
        }
      }
      resolvedShares.push({ userId: partner.id, sharePercent: share.sharePercent });
    }

    const property = await prisma.property.create({
      data: {
        organizationId,
        name,
        address,
        estimatedValue,
        currency: currency ? String(currency).toUpperCase() : undefined,
        members: {
          create: resolvedShares.map((o) => ({ userId: o.userId, role: Role.OWNER })),
        },
        ownershipRecords: {
          create: resolvedShares.map((o) => ({ userId: o.userId, sharePercent: o.sharePercent })),
        },
      },
      include: { members: true, ownershipRecords: true },
    });

    await logActivity(property.id, req.user!.id, "PROPERTY_CREATED", `تم إنشاء العقار "${name}"`);
    res.status(201).json({ property });
  })
);

// GET /api/properties/:propertyId — overview (ownership + quick stats)
propertiesRouter.get(
  "/:propertyId",
  requirePropertyMember,
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const ownership = await getCurrentOwnership(propertyId);

    const [openDisputes, pendingDecisions, latestClosing, unverifiedCount] = await Promise.all([
      prisma.dispute.count({ where: { propertyId, status: { not: "RESOLVED" } } }),
      prisma.decision.count({ where: { propertyId, status: "VOTING" } }),
      prisma.monthlyClosing.findFirst({ where: { propertyId }, orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }] }),
      prisma.transaction.count({ where: { propertyId, status: { in: ["REPORTED", "EVIDENCE_SUBMITTED", "UNDER_REVIEW"] } } }),
    ]);

    res.json({
      property,
      myRole: req.propertyRole,
      ownership,
      stats: { openDisputes, pendingDecisions, unverifiedCount, latestClosing },
    });
  })
);

const deletePropertySchema = z.object({
  confirmName: z.string().min(1, "اكتب اسم العقار للتأكيد."),
  reason: z.string().trim().max(300).optional(),
});

// DELETE /api/properties/:propertyId — soft delete (OWNER only).
// The property disappears for every partner, but all records (ledger,
// evidence, decisions, ownership history) are kept so any owner can restore
// it within RESTORE_WINDOW_DAYS, and nobody can quietly erase shared history.
propertiesRouter.delete(
  "/:propertyId",
  requirePropertyRole(Role.OWNER),
  validateBody(deletePropertySchema),
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    if (req.body.confirmName.trim() !== property.name.trim()) {
      throw AppError.badRequest("اسم العقار المكتوب لا يطابق اسم العقار.");
    }

    await prisma.property.update({
      where: { id: propertyId },
      data: { deletedAt: new Date(), deletedById: req.user!.id, deleteReason: req.body.reason || null },
    });

    await logActivity(
      propertyId,
      req.user!.id,
      "PROPERTY_DELETED",
      `تم حذف العقار "${property.name}"${req.body.reason ? ` — السبب: ${req.body.reason}` : ""}`
    );
    await notifyPropertyMembers(
      propertyId,
      "PROPERTY_DELETED",
      "تم حذف عقار",
      `حذف ${req.user!.fullName} العقار «${property.name}».${req.body.reason ? ` السبب: ${req.body.reason}.` : ""} يمكن لأي مالك استرجاعه خلال ${RESTORE_WINDOW_DAYS} يوماً من صفحة العقارات.`,
      req.user!.id
    );
    res.json({ ok: true });
  })
);

// POST /api/properties/:propertyId/restore — undo a delete (OWNER only,
// within RESTORE_WINDOW_DAYS).
propertiesRouter.post(
  "/:propertyId/restore",
  requirePropertyRole(Role.OWNER, { allowDeleted: true }),
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    if (!property.deletedAt) throw AppError.badRequest("هذا العقار غير محذوف.");
    if (Date.now() - property.deletedAt.getTime() > RESTORE_WINDOW_DAYS * DAY_MS) {
      throw new AppError(410, "انتهت مهلة الاسترجاع. تواصل مع إدارة المنصة.", "RESTORE_EXPIRED");
    }
    await prisma.property.update({
      where: { id: propertyId },
      data: { deletedAt: null, deletedById: null, deleteReason: null },
    });
    await logActivity(propertyId, req.user!.id, "PROPERTY_RESTORED", `تم استرجاع العقار "${property.name}"`);
    await notifyPropertyMembers(
      propertyId,
      "PROPERTY_RESTORED",
      "تم استرجاع عقار",
      `استرجع ${req.user!.fullName} العقار «${property.name}».`,
      req.user!.id
    );
    res.json({ ok: true });
  })
);

const updatePropertySchema = z.object({
  name: z.string().min(2).optional(),
  address: z.string().optional(),
  estimatedValue: z.number().positive().optional(),
  currency: z.string().trim().min(3).max(3).optional(),
  approvalRuleType: z.nativeEnum(ApprovalRuleType).optional(),
  noApprovalBelowAmount: z.number().nonnegative().optional(),
  managerApprovalBelowAmount: z.number().nonnegative().optional(),
});

// PATCH /api/properties/:propertyId — settings (OWNER only)
propertiesRouter.patch(
  "/:propertyId",
  requirePropertyRole(Role.OWNER),
  validateBody(updatePropertySchema),
  asyncHandler(async (req, res) => {
    const data = { ...req.body };
    if (typeof data.currency === "string") data.currency = data.currency.toUpperCase();
    const property = await prisma.property.update({
      where: { id: req.params.propertyId },
      data,
    });
    res.json({ property });
  })
);

// ---------------------------------------------------------------------------
// Partners (property members)
// ---------------------------------------------------------------------------

// GET /api/properties/:propertyId/partners
propertiesRouter.get(
  "/:propertyId/partners",
  requirePropertyMember,
  asyncHandler(async (req, res) => {
    const members = await prisma.propertyMember.findMany({
      where: { propertyId: req.params.propertyId },
      include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
    });
    res.json({ partners: members });
  })
);

const invitePartnerSchema = z.object({
  email: z.string().email("بريد إلكتروني غير صحيح."),
  fullName: z.string().min(2).optional(),
  role: z.nativeEnum(Role).default(Role.VIEWER),
});

// POST /api/properties/:propertyId/partners — invite/attach a partner.
// If the email doesn't exist yet, creates a placeholder account they can
// claim later (dev-simple stand-in for a real email invite flow).
propertiesRouter.post(
  "/:propertyId/partners",
  requirePropertyRole(Role.OWNER),
  validateBody(invitePartnerSchema),
  asyncHandler(async (req, res) => {
    const { propertyId } = req.params;
    const { email, fullName, role } = req.body;

    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      if (!fullName) throw AppError.badRequest("الاسم الكامل مطلوب لإضافة شريك جديد.");
      user = await prisma.user.create({
        data: { email, fullName, passwordHash: "" }, // claims account via "forgot password" flow
      });
    }

    const membership = await prisma.propertyMember.upsert({
      where: { propertyId_userId: { propertyId, userId: user.id } },
      update: { role },
      create: { propertyId, userId: user.id, role },
    });

    await logActivity(propertyId, req.user!.id, "PARTNER_ADDED", `تمت إضافة ${user.fullName} كشريك (${role})`);
    await notifyPropertyMembers(
      propertyId,
      "PARTNER_ADDED",
      "شريك جديد",
      `تمت إضافة ${user.fullName} إلى العقار.`,
      req.user!.id
    );

    res.status(201).json({ membership, user: { id: user.id, fullName: user.fullName, email: user.email } });
  })
);

const updatePartnerRoleSchema = z.object({ role: z.nativeEnum(Role) });

// PATCH /api/properties/:propertyId/partners/:userId
propertiesRouter.patch(
  "/:propertyId/partners/:userId",
  requirePropertyRole(Role.OWNER),
  validateBody(updatePartnerRoleSchema),
  asyncHandler(async (req, res) => {
    const { propertyId, userId } = req.params;
    const membership = await prisma.propertyMember.update({
      where: { propertyId_userId: { propertyId, userId } },
      data: { role: req.body.role },
    });
    res.json({ membership });
  })
);

// GET /api/properties/:propertyId/partners/:userId/whatsapp-link?message=...
// Zero-setup fallback: builds a wa.me link pre-filled with the given
// message, for a "Send via WhatsApp" button — works today with no Meta
// signup, regardless of whether the Cloud API auto-send is configured.
propertiesRouter.get(
  "/:propertyId/partners/:userId/whatsapp-link",
  requirePropertyMember,
  asyncHandler(async (req, res) => {
    const link = await whatsappShareLinkForUser(req.params.userId, String(req.query.message ?? ""));
    if (!link) throw AppError.badRequest("لا يوجد رقم هاتف مسجّل لهذا الشريك.");
    res.json({ link });
  })
);
