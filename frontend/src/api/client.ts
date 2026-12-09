/// <reference types="vite/client" />
import axios from "axios";
import type { DeletedProperty } from "../types";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "/api",
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("qisma_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Normalizes backend error shape ({ error: { message, code } }) into an
// ApiError so components can just do `catch (e) { setError(e.message) }`.
// A dropped connection and a 500 used to look identical — keep them apart so
// the person knows whether to retry, wait, or check the server.
// The HTTP status is kept on the error because callers need to tell an expired
// session (401) apart from a temporarily unreachable server (429/5xx/offline).
export class ApiError extends Error {
  status?: number;
  code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (!err?.response) {
      return Promise.reject(
        new ApiError("تعذّر الاتصال بالخادم — تحقّق من الشبكة أو من أن الخادم يعمل.")
      );
    }
    const data = err.response.data?.error;
    const status: number | undefined = err.response.status;
    const fallback =
      status && status >= 500
        ? `حدث خطأ غير متوقع في الخادم (${status}). أعد المحاولة بعد قليل.`
        : `تعذّر إتمام الطلب (${status ?? "?"}).`;
    return Promise.reject(new ApiError(data?.message ?? fallback, status, data?.code));
  }
);

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export const authApi = {
  register: (data: { fullName: string; email: string; password: string; phone?: string; accountType: "OWNER" | "BROKER" }) =>
    api.post("/auth/register", data).then((r) => r.data),
  login: (data: { email: string; password: string }) => api.post("/auth/login", data).then((r) => r.data),
  verifyTwoFactor: (tempToken: string, code: string) =>
    api.post("/auth/2fa/verify", { tempToken, code }).then((r) => r.data),
  twoFactor: {
    status: () => api.get("/auth/2fa/status").then((r) => r.data as { enabled: boolean }),
    setup: () => api.post("/auth/2fa/setup").then((r) => r.data as { secret: string; otpauthUrl: string }),
    enable: (code: string) => api.post("/auth/2fa/enable", { code }).then((r) => r.data as { enabled: boolean }),
    disable: (password: string) => api.post("/auth/2fa/disable", { password }).then((r) => r.data as { enabled: boolean }),
  },
  me: () => api.get("/auth/me").then((r) => r.data),
  deleteMe: (password: string) => api.delete("/auth/me", { data: { password } }).then((r) => r.data),
  forgotPassword: (email: string) => api.post("/auth/forgot-password", { email }).then((r) => r.data),
  resetPassword: (token: string, password: string) => api.post("/auth/reset-password", { token, password }).then((r) => r.data),
  updateMe: (data: { fullName?: string; phone?: string; avatar?: File }) => {
    const form = new FormData();
    if (data.fullName) form.append("fullName", data.fullName);
    if (data.phone !== undefined) form.append("phone", data.phone);
    if (data.avatar) form.append("avatar", data.avatar);
    return api.patch("/auth/me", form, { headers: { "Content-Type": "multipart/form-data" } }).then((r) => r.data.user);
  },
};

// ---------------------------------------------------------------------------
// Organizations
// ---------------------------------------------------------------------------
export const orgApi = {
  list: () => api.get("/organizations").then((r) => r.data.organizations),
  create: (name: string) => api.post("/organizations", { name }).then((r) => r.data.organization),
};

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
export const dashboardApi = {
  get: () => api.get("/dashboard").then((r) => r.data),
};

// ---------------------------------------------------------------------------
// Properties & partners
// ---------------------------------------------------------------------------
export const propertiesApi = {
  list: () => api.get("/properties").then((r) => r.data.properties),
  create: (data: {
    organizationId: string;
    name: string;
    address?: string;
    estimatedValue?: number;
    currency?: string;
    ownershipShares: { email: string; fullName?: string; sharePercent: number }[];
  }) => api.post("/properties", data).then((r) => r.data.property),
  get: (propertyId: string) => api.get(`/properties/${propertyId}`).then((r) => r.data),
  update: (propertyId: string, data: Record<string, unknown>) =>
    api.patch(`/properties/${propertyId}`, data).then((r) => r.data.property),
  // Soft delete (owner only): hidden for everyone, restorable for 30 days.
  remove: (propertyId: string, data: { confirmName: string; reason?: string }) =>
    api.delete(`/properties/${propertyId}`, { data }).then((r) => r.data),
  deleted: (): Promise<DeletedProperty[]> => api.get("/properties/deleted").then((r) => r.data.properties),
  restore: (propertyId: string) => api.post(`/properties/${propertyId}/restore`).then((r) => r.data),
  partners: (propertyId: string) => api.get(`/properties/${propertyId}/partners`).then((r) => r.data.partners),
  invitePartner: (propertyId: string, data: { email: string; fullName?: string; role: string }) =>
    api.post(`/properties/${propertyId}/partners`, data).then((r) => r.data),
  updatePartnerRole: (propertyId: string, userId: string, role: string) =>
    api.patch(`/properties/${propertyId}/partners/${userId}`, { role }).then((r) => r.data.membership),
};

// ---------------------------------------------------------------------------
// Ownership
// ---------------------------------------------------------------------------
export const ownershipApi = {
  current: (propertyId: string) => api.get(`/properties/${propertyId}/ownership`).then((r) => r.data),
  history: (propertyId: string) => api.get(`/properties/${propertyId}/ownership/history`).then((r) => r.data.history),
  transfer: (propertyId: string, data: { shares: { userId: string; sharePercent: number }[]; note?: string }) =>
    api.post(`/properties/${propertyId}/ownership/transfer`, data).then((r) => r.data),
};

// ---------------------------------------------------------------------------
// Finance / ledger
// ---------------------------------------------------------------------------
export const financeApi = {
  list: (propertyId: string, params?: Record<string, string | number | undefined>) =>
    api.get(`/properties/${propertyId}/transactions`, { params }).then((r) => r.data),
  create: (
    propertyId: string,
    data: { type: string; category: string; amount: number; description?: string; date: string; tenantId?: string }
  ) => api.post(`/properties/${propertyId}/transactions`, data).then((r) => r.data.transaction),
  update: (propertyId: string, id: string, data: Record<string, unknown>) =>
    api.patch(`/properties/${propertyId}/transactions/${id}`, data).then((r) => r.data.transaction),
  review: (propertyId: string, id: string) =>
    api.post(`/properties/${propertyId}/transactions/${id}/review`).then((r) => r.data.transaction),
  whereDidTheMoneyGo: (propertyId: string, year: number, month: number) =>
    api.get(`/properties/${propertyId}/where-did-the-money-go`, { params: { year, month } }).then((r) => r.data),
  bankImportPreview: (propertyId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post(`/properties/${propertyId}/bank-import/preview`, form, { headers: { "Content-Type": "multipart/form-data" } })
      .then((r) => r.data);
  },
  bankImportConfirm: (propertyId: string, rows: unknown[]) =>
    api.post(`/properties/${propertyId}/bank-import/confirm`, { rows }).then((r) => r.data),
  ocrReceipt: (propertyId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api
      .post(`/properties/${propertyId}/ocr-receipt`, form, { headers: { "Content-Type": "multipart/form-data" } })
      .then((r) => r.data);
  },
  anomalies: (propertyId: string) => api.get(`/properties/${propertyId}/anomalies`).then((r) => r.data.anomalies),
};

// ---------------------------------------------------------------------------
// Evidence, requests & confirmations
// ---------------------------------------------------------------------------
export const evidenceApi = {
  listForTransaction: (propertyId: string, transactionId: string) =>
    api.get(`/properties/${propertyId}/transactions/${transactionId}/evidence`).then((r) => r.data.evidence),
  upload: (propertyId: string, transactionId: string, file: File, note?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (note) form.append("note", note);
    return api
      .post(`/properties/${propertyId}/transactions/${transactionId}/evidence`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      })
      .then((r) => r.data.evidence);
  },
  requests: (propertyId: string, status?: string) =>
    api.get(`/properties/${propertyId}/evidence-requests`, { params: { status } }).then((r) => r.data.requests),
  createRequest: (propertyId: string, data: { transactionId?: string; assignedToId?: string; message: string }) =>
    api.post(`/properties/${propertyId}/evidence-requests`, data).then((r) => r.data.request),
  completeRequest: (propertyId: string, id: string) =>
    api.post(`/properties/${propertyId}/evidence-requests/${id}/complete`).then((r) => r.data.request),
  requestConfirmation: (
    propertyId: string,
    transactionId: string,
    data: { respondentName: string; respondentContact?: string }
  ) => api.post(`/properties/${propertyId}/transactions/${transactionId}/confirmation-request`, data).then((r) => r.data),
  discrepancies: (propertyId: string) =>
    api.get(`/properties/${propertyId}/discrepancies`).then((r) => r.data.discrepancies),
};

export const publicApi = {
  getConfirmation: (id: string) => api.get(`/public/confirmations/${id}`).then((r) => r.data),
  respondConfirmation: (id: string, data: { confirmed: boolean; actualAmount?: number }) =>
    api.post(`/public/confirmations/${id}/respond`, data).then((r) => r.data),
};

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------
export const disputesApi = {
  list: (propertyId: string, status?: string) =>
    api.get(`/properties/${propertyId}/disputes`, { params: { status } }).then((r) => r.data.disputes),
  create: (propertyId: string, data: { transactionId: string; reason: string }) =>
    api.post(`/properties/${propertyId}/disputes`, data).then((r) => r.data.dispute),
  comment: (propertyId: string, id: string, message: string) =>
    api.post(`/properties/${propertyId}/disputes/${id}/comments`, { message }).then((r) => r.data.comment),
  resolve: (propertyId: string, id: string, data: { resolutionNote: string; correctedAmount?: number }) =>
    api.post(`/properties/${propertyId}/disputes/${id}/resolve`, data).then((r) => r.data.dispute),
};

// ---------------------------------------------------------------------------
// Monthly closing & distributions
// ---------------------------------------------------------------------------
export const closingApi = {
  list: (propertyId: string) => api.get(`/properties/${propertyId}/closings`).then((r) => r.data.closings),
  preview: (propertyId: string, year: number, month: number) =>
    api.get(`/properties/${propertyId}/closings/preview`, { params: { year, month } }).then((r) => r.data),
  close: (propertyId: string, data: { year: number; month: number; force?: boolean }) =>
    api.post(`/properties/${propertyId}/closings`, data).then((r) => r.data.closing),
};

export const distributionsApi = {
  list: (propertyId: string) => api.get(`/properties/${propertyId}/distributions`).then((r) => r.data.distributions),
  create: (propertyId: string, monthlyClosingId: string) =>
    api.post(`/properties/${propertyId}/distributions`, { monthlyClosingId }).then((r) => r.data.distribution),
  approve: (propertyId: string, id: string) =>
    api.post(`/properties/${propertyId}/distributions/${id}/approve`).then((r) => r.data.distribution),
  payItem: (propertyId: string, id: string, itemId: string) =>
    api.post(`/properties/${propertyId}/distributions/${id}/items/${itemId}/pay`).then((r) => r.data.item),
  myShare: (propertyId: string) => api.get(`/properties/${propertyId}/my-share`).then((r) => r.data),
};

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------
export const decisionsApi = {
  list: (propertyId: string, status?: string) =>
    api.get(`/properties/${propertyId}/decisions`, { params: { status } }).then((r) => r.data.decisions),
  create: (propertyId: string, data: { title: string; description?: string; amount?: number }) =>
    api.post(`/properties/${propertyId}/decisions`, data).then((r) => r.data.decision),
  vote: (propertyId: string, id: string, choice: "APPROVE" | "REJECT") =>
    api.post(`/properties/${propertyId}/decisions/${id}/vote`, { choice }).then((r) => r.data),
  approve: (propertyId: string, id: string) =>
    api.post(`/properties/${propertyId}/decisions/${id}/approve`).then((r) => r.data.decision),
  reject: (propertyId: string, id: string) =>
    api.post(`/properties/${propertyId}/decisions/${id}/reject`).then((r) => r.data.decision),
  execute: (propertyId: string, id: string, signedByName: string, signatureDataUrl: string) =>
    api.post(`/properties/${propertyId}/decisions/${id}/execute`, { signedByName, signatureDataUrl }).then((r) => r.data.decision),
};

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------
export const documentsApi = {
  list: (propertyId: string, category?: string) =>
    api.get(`/properties/${propertyId}/documents`, { params: { category } }).then((r) => r.data.documents),
  upload: (propertyId: string, file: File, category: string) => {
    const form = new FormData();
    form.append("file", file);
    form.append("category", category);
    return api
      .post(`/properties/${propertyId}/documents`, form, { headers: { "Content-Type": "multipart/form-data" } })
      .then((r) => r.data.document);
  },
  remove: (propertyId: string, id: string) => api.delete(`/properties/${propertyId}/documents/${id}`),
};

// ---------------------------------------------------------------------------
// Reports, activity & audit
// ---------------------------------------------------------------------------
export const reportsApi = {
  monthly: (propertyId: string, year: number, month: number) =>
    api.get(`/properties/${propertyId}/reports/monthly`, { params: { year, month } }).then((r) => r.data),
  partner: (propertyId: string, userId: string) =>
    api.get(`/properties/${propertyId}/reports/partner/${userId}`).then((r) => r.data),
  activity: (propertyId: string) => api.get(`/properties/${propertyId}/activity`).then((r) => r.data.activity),
  auditLog: (propertyId: string) => api.get(`/properties/${propertyId}/audit-log`).then((r) => r.data.logs),
  downloadPdf: (propertyId: string, year: number, month: number) =>
    // Fetched via axios (so the auth header attaches correctly) rather than
    // a plain link, then downloaded client-side as a blob.
    api
      .get(`/properties/${propertyId}/reports/pdf`, { params: { year, month }, responseType: "blob" })
      .then((r) => {
        const url = URL.createObjectURL(new Blob([r.data], { type: "application/pdf" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `qisma-statement-${year}-${month}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }),
};

// ---------------------------------------------------------------------------
// WhatsApp share links (zero-setup fallback)
// ---------------------------------------------------------------------------
export const whatsappApi = {
  linkForPartner: (propertyId: string, userId: string, message: string) =>
    api.get(`/properties/${propertyId}/partners/${userId}/whatsapp-link`, { params: { message } }).then((r) => r.data.link),
};

// ---------------------------------------------------------------------------
// Tenants & maintenance (owner side)
// ---------------------------------------------------------------------------
export const tenantsApi = {
  list: (propertyId: string) => api.get(`/properties/${propertyId}/tenants`).then((r) => r.data.tenants),
  create: (propertyId: string, data: {
    unitLabel: string;
    fullName: string;
    phone?: string;
    rentAmount?: number;
    rentDueDay?: number;
    leaseStart?: string;
    leaseEnd?: string;
  }) => api.post(`/properties/${propertyId}/tenants`, data).then((r) => r.data.tenant),
  update: (propertyId: string, id: string, data: Record<string, unknown>) =>
    api.patch(`/properties/${propertyId}/tenants/${id}`, data).then((r) => r.data.tenant),
  remove: (propertyId: string, id: string) => api.delete(`/properties/${propertyId}/tenants/${id}`),
};

export const vendorsApi = {
  list: (propertyId: string) => api.get(`/properties/${propertyId}/vendors`).then((r) => r.data.vendors),
  create: (propertyId: string, data: { name: string; phone?: string; specialty?: string; notes?: string }) =>
    api.post(`/properties/${propertyId}/vendors`, data).then((r) => r.data.vendor),
  update: (propertyId: string, id: string, data: Record<string, unknown>) =>
    api.patch(`/properties/${propertyId}/vendors/${id}`, data).then((r) => r.data.vendor),
  remove: (propertyId: string, id: string) => api.delete(`/properties/${propertyId}/vendors/${id}`),
};

export const maintenanceApi = {
  list: (propertyId: string, status?: string) =>
    api.get(`/properties/${propertyId}/maintenance`, { params: { status } }).then((r) => r.data.requests),
  create: (propertyId: string, data: { title: string; description?: string; urgency?: string }) =>
    api.post(`/properties/${propertyId}/maintenance`, data).then((r) => r.data.request),
  update: (propertyId: string, id: string, data: Record<string, unknown>) =>
    api.patch(`/properties/${propertyId}/maintenance/${id}`, data).then((r) => r.data.request),
};

// ---------------------------------------------------------------------------
// Public tenant portal (no auth — token in the URL is the credential)
// ---------------------------------------------------------------------------
export const tenantPortalApi = {
  get: (token: string) => api.get(`/public/tenant/${token}`).then((r) => r.data),
  respond: (token: string, transactionId: string, data: { confirmed: boolean; actualAmount?: number }) =>
    api.post(`/public/tenant/${token}/transactions/${transactionId}/respond`, data).then((r) => r.data),
  reportMaintenance: (token: string, data: { title: string; description?: string; urgency?: string }) =>
    api.post(`/public/tenant/${token}/maintenance`, data).then((r) => r.data),
};

// ---------------------------------------------------------------------------
// Growth tools: buyout, rent dues, recurring entries, templates, export,
// public statement link, audit verification.
// ---------------------------------------------------------------------------
export const growthApi = {
  buyoutQuote: (propertyId: string, params?: { userId?: string; sharePercent?: number }) =>
    api.get(`/properties/${propertyId}/buyout/quote`, { params }).then((r) => r.data),
  proposeBuyout: (propertyId: string, data: { userId: string; price?: number; title?: string }) =>
    api.post(`/properties/${propertyId}/buyout`, data).then((r) => r.data),
  rentDues: (propertyId: string) => api.get(`/properties/${propertyId}/rent-dues`).then((r) => r.data),
  remindRent: (propertyId: string, tenantId: string) =>
    api.post(`/properties/${propertyId}/rent-dues/remind`, { tenantId }).then((r) => r.data as { link: string | null; message: string }),
  recurring: {
    list: (propertyId: string) => api.get(`/properties/${propertyId}/recurring`).then((r) => r.data.rules),
    create: (propertyId: string, data: Record<string, unknown>) =>
      api.post(`/properties/${propertyId}/recurring`, data).then((r) => r.data.rule),
    update: (propertyId: string, id: string, data: Record<string, unknown>) =>
      api.patch(`/properties/${propertyId}/recurring/${id}`, data).then((r) => r.data.rule),
    remove: (propertyId: string, id: string) => api.delete(`/properties/${propertyId}/recurring/${id}`),
    run: (propertyId: string, data?: { year?: number; month?: number }) =>
      api.post(`/properties/${propertyId}/recurring/run`, data ?? {}).then((r) => r.data as { created: number }),
  },
  decisionTemplates: (propertyId: string) =>
    api.get(`/properties/${propertyId}/decision-templates`).then((r) => r.data.templates),
  exportProperty: (propertyId: string) => api.get(`/properties/${propertyId}/export`).then((r) => r.data),
  publicStatement: (propertyId: string) =>
    api.post(`/properties/${propertyId}/public-statement`).then((r) => r.data as { token: string; path: string }),
  verifyAudit: (propertyId: string) =>
    api.get(`/properties/${propertyId}/audit-log/verify`).then((r) => r.data as { ok: boolean; count: number; brokenAt?: number }),
};

export const quotesApi = {
  list: (propertyId: string, requestId: string) =>
    api.get(`/properties/${propertyId}/maintenance/${requestId}/quotes`).then((r) => r.data.quotes),
  create: (propertyId: string, requestId: string, data: { vendorId?: string; vendorName: string; amount: number; note?: string }) =>
    api.post(`/properties/${propertyId}/maintenance/${requestId}/quotes`, data).then((r) => r.data.quote),
  accept: (propertyId: string, requestId: string, quoteId: string) =>
    api.post(`/properties/${propertyId}/maintenance/${requestId}/quotes/${quoteId}/accept`).then((r) => r.data.quote),
  remove: (propertyId: string, requestId: string, quoteId: string) =>
    api.delete(`/properties/${propertyId}/maintenance/${requestId}/quotes/${quoteId}`),
};

export const statementApi = {
  get: (token: string) => api.get(`/public/statement/${token}`).then((r) => r.data),
};

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
export const notificationsApi = {
  list: (unreadOnly?: boolean) => api.get("/notifications", { params: { unreadOnly } }).then((r) => r.data),
  markRead: (id: string) => api.post(`/notifications/${id}/read`),
  markAllRead: () => api.post("/notifications/read-all"),
};

// ---------------------------------------------------------------------------
// Broker workspace
// ---------------------------------------------------------------------------
export const brokerApi = {
  dashboard: () => api.get("/broker/dashboard").then((r) => r.data),
  listings: {
    list: (params?: { status?: string; listingType?: string }) =>
      api.get("/broker/listings", { params }).then((r) => r.data.listings),
    get: (id: string) => api.get(`/broker/listings/${id}`).then((r) => r.data.listing),
    create: (data: Record<string, unknown>) => api.post("/broker/listings", data).then((r) => r.data.listing),
    update: (id: string, data: Record<string, unknown>) =>
      api.patch(`/broker/listings/${id}`, data).then((r) => r.data.listing),
    remove: (id: string) => api.delete(`/broker/listings/${id}`),
  },
  leads: {
    list: (params?: { status?: string; listingId?: string; dueOnly?: boolean }) =>
      api.get("/broker/leads", { params }).then((r) => r.data.leads),
    get: (id: string) => api.get(`/broker/leads/${id}`).then((r) => r.data.lead),
    create: (data: Record<string, unknown>) => api.post("/broker/leads", data).then((r) => r.data.lead),
    update: (id: string, data: Record<string, unknown>) => api.patch(`/broker/leads/${id}`, data).then((r) => r.data.lead),
    remove: (id: string) => api.delete(`/broker/leads/${id}`),
    addNote: (id: string, message: string) => api.post(`/broker/leads/${id}/notes`, { message }).then((r) => r.data.note),
  },
};
