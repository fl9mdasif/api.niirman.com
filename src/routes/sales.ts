import { Router } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import { requireAdminSecret } from "../admin-auth";
import { db } from "../db";
import {
  milestoneCreateSchema, milestoneUpdateSchema, orderCreateSchema, orderFieldsSchema,
  orderStatusSchema, paymentCreateSchema, paymentVoidSchema,
} from "../sales-input";
import { lineData, outstandingOf, paidOf, totalOf } from "../sales-order";
import { buildIncomeReport, summarizeIncome, type IncomePeriod } from "../sales-report";

export const sales = Router();
sales.use("/admin", requireAdminSecret);

const includeOrder = {
  items: { orderBy: { sortOrder: "asc" as const } },
  milestones: { orderBy: { sortOrder: "asc" as const } },
  payments: { orderBy: { receivedAt: "desc" as const } },
};

function requireDb(res: import("express").Response) {
  if (db) return db;
  res.status(503).json({ ok: false, error: "Database is not configured" });
  return null;
}

function issues(res: import("express").Response, error: { issues: unknown[] }) {
  res.status(400).json({ ok: false, issues: error.issues });
}

function isMissing(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

function isConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code);
}

async function findOrder(database: PrismaClient, id: string) {
  return database.order.findUnique({ where: { id }, include: includeOrder });
}

function presentOrder(order: NonNullable<Awaited<ReturnType<typeof findOrder>>>) {
  const paid = paidOf(order.payments);
  return {
    ...order,
    number: `NIR-${String(order.serial).padStart(6, "0")}`,
    paid: paid.toFixed(2),
    due: order.total.minus(paid).toFixed(2),
  };
}

sales.get("/admin/form-leads", async (_req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const [orders, inquiries] = await Promise.all([
      database.orderLead.findMany({ orderBy: { createdAt: "desc" }, include: { orders: { select: { id: true, serial: true, status: true } } } }),
      database.inquiryLead.findMany({ orderBy: { createdAt: "desc" }, include: { orders: { select: { id: true, serial: true, status: true } } } }),
    ]);
    const rows = [
      ...orders.map((lead) => ({ ...lead, kind: "orderLead" as const })),
      ...inquiries.map((lead) => ({ ...lead, kind: "inquiryLead" as const })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    res.json(rows);
  } catch (error) { next(error); }
});

sales.get("/admin/sales/cal-links", async (req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const uids = String(req.query.uids ?? "").split(",").filter(Boolean).slice(0, 25);
    const rows = await database.order.findMany({
      where: { sourceCalUid: { in: uids } },
      select: { id: true, serial: true, status: true, sourceCalUid: true },
    });
    res.json(rows.map((row) => ({ ...row, number: `NIR-${String(row.serial).padStart(6, "0")}` })));
  } catch (error) { next(error); }
});

sales.get("/admin/sales/orders", async (req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const page = Math.max(1, Math.min(100000, Number.parseInt(String(req.query.page ?? "1"), 10) || 1));
    const take = 25;
    const status = ["draft", "confirmed", "completed", "cancelled"].find((value) => value === req.query.status);
    const category = ["material", "design", "construction"].find((value) => value === req.query.category);
    const search = String(req.query.q ?? "").trim().slice(0, 100);
    const serial = Number(search.replace(/\D/g, ""));
    const where: Prisma.OrderWhereInput = {
      ...(status ? { status: status as Prisma.EnumSalesStatusFilter["equals"] } : {}),
      ...(category ? { category: category as Prisma.EnumSalesCategoryFilter["equals"] } : {}),
      ...(search ? { OR: [
        { customerName: { contains: search, mode: "insensitive" } },
        { phone: { contains: search } },
        ...(Number.isInteger(serial) && serial > 0 && serial < 2_000_000_000 ? [{ serial }] : []),
      ] } : {}),
    };
    const [rows, total] = await Promise.all([
      database.order.findMany({ where, orderBy: [{ orderedAt: "desc" }, { id: "desc" }], skip: (page - 1) * take, take, include: includeOrder }),
      database.order.count({ where }),
    ]);
    res.json({ items: rows.map(presentOrder), total, page, pageSize: take });
  } catch (error) { next(error); }
});

sales.get("/admin/sales/orders/:id", async (req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const order = await findOrder(database, String(req.params.id));
    if (!order) { res.status(404).json({ ok: false, error: "Order not found" }); return; }
    res.json(presentOrder(order));
  } catch (error) { next(error); }
});

sales.post("/admin/sales/orders", async (req, res, next) => {
  const parsed = orderCreateSchema.safeParse(req.body);
  if (!parsed.success) return issues(res, parsed.error);
  try {
    const database = requireDb(res);
    if (!database) return;
    const input = parsed.data;
    const existing = await database.order.findUnique({ where: { requestId: input.requestId }, include: includeOrder });
    if (existing) { res.json(presentOrder(existing)); return; }
    const items = lineData(input);
    const source = input.source;
    const sourceData: {
      sourceOrderLeadId?: string;
      sourceInquiryLeadId?: string;
      sourceCalUid?: string;
      sourceOccurredAt?: Date;
      sourceSnapshot?: Prisma.InputJsonValue;
    } = {};
    if (source?.kind === "orderLead") {
      const lead = await database.orderLead.findUnique({ where: { id: source.id } });
      if (!lead) { res.status(404).json({ ok: false, error: "Lead not found" }); return; }
      sourceData.sourceOrderLeadId = lead.id;
      sourceData.sourceOccurredAt = lead.createdAt;
      sourceData.sourceSnapshot = { name: lead.fullName, phone: lead.phone, product: lead.productName, createdAt: lead.createdAt.toISOString() };
    } else if (source?.kind === "inquiryLead") {
      const lead = await database.inquiryLead.findUnique({ where: { id: source.id } });
      if (!lead) { res.status(404).json({ ok: false, error: "Lead not found" }); return; }
      sourceData.sourceInquiryLeadId = lead.id;
      sourceData.sourceOccurredAt = lead.createdAt;
      sourceData.sourceSnapshot = { name: lead.fullName, phone: lead.phone, email: lead.email, subject: lead.subject, createdAt: lead.createdAt.toISOString() };
    } else if (source?.kind === "calBooking") {
      sourceData.sourceCalUid = source.uid;
      sourceData.sourceOccurredAt = new Date(source.occurredAt);
      sourceData.sourceSnapshot = source.snapshot as Prisma.InputJsonValue;
    }
    const total = totalOf(items);
    const advance = input.advance;
    if (advance && new Prisma.Decimal(advance.amount).gt(total)) {
      res.status(400).json({ ok: false, error: "Advance cannot be more than the order total" }); return;
    }
    // An order that already took money is a real, running order, so it starts out confirmed.
    const created = await database.order.create({
      data: {
        requestId: input.requestId,
        category: input.category,
        status: advance ? "confirmed" : "draft",
        customerName: input.customerName,
        phone: input.phone || null,
        email: input.email || null,
        address: input.address || null,
        notes: input.notes || null,
        orderedAt: new Date(input.orderedAt),
        total,
        ...sourceData,
        items: { create: items },
        ...(advance ? { payments: { create: {
          requestId: `advance-${input.requestId}`,
          amount: new Prisma.Decimal(advance.amount),
          receivedAt: new Date(advance.receivedAt),
          method: advance.method,
          reference: advance.reference,
          note: advance.note || "Advance",
        } } } : {}),
      },
      include: includeOrder,
    });
    res.status(201).json(presentOrder(created));
  } catch (error) {
    if (isConflict(error)) { res.status(409).json({ ok: false, error: "Duplicate or concurrent order request" }); return; }
    next(error);
  }
});

sales.put("/admin/sales/orders/:id", async (req, res, next) => {
  const parsed = orderFieldsSchema.safeParse(req.body);
  if (!parsed.success) return issues(res, parsed.error);
  try {
    const database = requireDb(res);
    if (!database) return;
    const id = String(req.params.id);
    const input = parsed.data;
    const items = lineData(input);
    const order = await database.$transaction(async (tx) => {
      const current = await tx.order.findUnique({ where: { id }, include: { payments: true } });
      if (!current) return null;
      // A finished order keeps its money history. Contact details and notes can still be corrected.
      if (["completed", "cancelled"].includes(current.status)) {
        return tx.order.update({ where: { id }, data: {
          customerName: input.customerName, phone: input.phone || null, email: input.email || null,
          address: input.address || null, notes: input.notes || null, orderedAt: new Date(input.orderedAt),
        }, include: includeOrder });
      }
      const total = totalOf(items);
      // Money already received stays valid, so the order may be edited but never priced below it.
      if (total.lt(paidOf(current.payments))) return "belowPaid" as const;
      await tx.orderItem.deleteMany({ where: { orderId: id } });
      return tx.order.update({ where: { id }, data: {
        category: input.category, customerName: input.customerName, phone: input.phone || null,
        email: input.email || null, address: input.address || null, notes: input.notes || null,
        orderedAt: new Date(input.orderedAt), total, items: { create: items },
      }, include: includeOrder });
    });
    if (!order) { res.status(404).json({ ok: false, error: "Order not found" }); return; }
    if (order === "belowPaid") { res.status(409).json({ ok: false, error: "The budget cannot be lower than the amount already received" }); return; }
    res.json(presentOrder(order));
  } catch (error) { next(error); }
});

sales.patch("/admin/sales/orders/:id/status", async (req, res, next) => {
  const parsed = orderStatusSchema.safeParse(req.body);
  if (!parsed.success) return issues(res, parsed.error);
  try {
    const database = requireDb(res);
    if (!database) return;
    const id = String(req.params.id);
    const current = await findOrder(database, id);
    if (!current) { res.status(404).json({ ok: false, error: "Order not found" }); return; }
    const target = parsed.data.status;
    const valid = (current.status === "draft" && ["confirmed", "cancelled"].includes(target)) ||
      (current.status === "confirmed" && ["completed", "cancelled"].includes(target));
    if (!valid) { res.status(409).json({ ok: false, error: "Invalid status change" }); return; }
    const presented = presentOrder(current);
    if (target === "cancelled" && presented.paid !== "0.00") {
      res.status(409).json({ ok: false, error: "Void recorded payments before cancelling this order" }); return;
    }
    if (target === "completed") {
      const warnings = [
        ...(presented.due !== "0.00" ? ["Payment is still due"] : []),
        ...(current.milestones.some((item) => item.status !== "done") ? ["Some milestones are unfinished"] : []),
      ];
      if (warnings.length && !parsed.data.acknowledgeWarnings) {
        res.status(409).json({ ok: false, error: "Review completion warnings", warnings }); return;
      }
    }
    const updated = await database.order.update({ where: { id }, data: { status: target }, include: includeOrder });
    res.json(presentOrder(updated));
  } catch (error) { next(error); }
});

sales.post("/admin/sales/orders/:id/milestones", async (req, res, next) => {
  const parsed = milestoneCreateSchema.safeParse(req.body);
  if (!parsed.success) return issues(res, parsed.error);
  try {
    const database = requireDb(res);
    if (!database) return;
    const id = String(req.params.id);
    const order = await database.order.findUnique({ where: { id } });
    if (!order) { res.status(404).json({ ok: false, error: "Order not found" }); return; }
    if (order.status === "cancelled") { res.status(409).json({ ok: false, error: "Cancelled order" }); return; }
    const count = await database.milestone.count({ where: { orderId: id } });
    const milestone = await database.milestone.create({ data: {
      orderId: id, title: parsed.data.title, dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
      note: parsed.data.note || null, sortOrder: count,
    } });
    res.status(201).json(milestone);
  } catch (error) { next(error); }
});

sales.patch("/admin/sales/orders/:id/milestones/:milestoneId", async (req, res, next) => {
  const parsed = milestoneUpdateSchema.safeParse(req.body);
  if (!parsed.success) return issues(res, parsed.error);
  try {
    const database = requireDb(res);
    if (!database) return;
    const current = await database.milestone.findFirst({ where: { id: String(req.params.milestoneId), orderId: String(req.params.id) } });
    if (!current) { res.status(404).json({ ok: false, error: "Milestone not found" }); return; }
    const status = parsed.data.status ?? current.status;
    const updated = await database.milestone.update({ where: { id: current.id }, data: {
      title: parsed.data.title, dueAt: parsed.data.dueAt === undefined ? undefined : parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
      note: parsed.data.note, sortOrder: parsed.data.sortOrder, status,
      completedAt: status === "done" ? (current.completedAt ?? new Date()) : null,
    } });
    res.json(updated);
  } catch (error) { next(error); }
});

sales.post("/admin/sales/orders/:id/payments", async (req, res, next) => {
  const parsed = paymentCreateSchema.safeParse(req.body);
  if (!parsed.success) return issues(res, parsed.error);
  try {
    const database = requireDb(res);
    if (!database) return;
    const id = String(req.params.id);
    const input = parsed.data;
    const result = await database.$transaction(async (tx) => {
      const prior = await tx.payment.findUnique({ where: { requestId: input.requestId } });
      if (prior) return { kind: "existing" as const, payment: prior };
      const order = await tx.order.findUnique({ where: { id }, include: { payments: true } });
      if (!order) return { kind: "missing" as const };
      if (order.status === "cancelled") return { kind: "status" as const };
      const paid = paidOf(order.payments);
      const amount = new Prisma.Decimal(input.amount);
      if (paid.plus(amount).gt(order.total)) return { kind: "overpaid" as const };
      const payment = await tx.payment.create({ data: {
        orderId: id, requestId: input.requestId, amount, receivedAt: new Date(input.receivedAt),
        method: input.method, reference: input.reference, note: input.note || null,
      } });
      return { kind: "created" as const, payment };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.kind === "missing") { res.status(404).json({ ok: false, error: "Order not found" }); return; }
    if (result.kind === "status") { res.status(409).json({ ok: false, error: "A cancelled order cannot take payments" }); return; }
    if (result.kind === "overpaid") { res.status(409).json({ ok: false, error: "Payment exceeds the order total" }); return; }
    res.status(result.kind === "created" ? 201 : 200).json(result.payment);
  } catch (error) {
    if (isConflict(error)) { res.status(409).json({ ok: false, error: "Duplicate or concurrent payment request" }); return; }
    next(error);
  }
});

sales.post("/admin/sales/orders/:id/payments/:paymentId/void", async (req, res, next) => {
  const parsed = paymentVoidSchema.safeParse(req.body);
  if (!parsed.success) return issues(res, parsed.error);
  try {
    const database = requireDb(res);
    if (!database) return;
    const payment = await database.payment.findFirst({ where: { id: String(req.params.paymentId), orderId: String(req.params.id) } });
    if (!payment) { res.status(404).json({ ok: false, error: "Payment not found" }); return; }
    if (payment.voidedAt) { res.status(409).json({ ok: false, error: "Payment was already voided" }); return; }
    const updated = await database.payment.update({ where: { id: payment.id }, data: { voidedAt: new Date(), voidReason: parsed.data.reason } });
    res.json(updated);
  } catch (error) { next(error); }
});

sales.get("/admin/sales/overview", async (_req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const linkedOrders = { orders: { select: { status: true } } };
    const [payments, liveOrders, latestOrderRows, latestPaymentRows, orderLeads, inquiryLeads, newOrderLeads, newInquiryLeads] = await Promise.all([
      database.payment.findMany({
        where: { voidedAt: null },
        select: { amount: true, receivedAt: true, order: { select: { category: true } } },
      }),
      database.order.findMany({ where: { status: { not: "cancelled" } }, include: { payments: true }, orderBy: { orderedAt: "desc" } }),
      database.order.findMany({ orderBy: [{ orderedAt: "desc" }, { id: "desc" }], take: 5, include: { payments: true } }),
      database.payment.findMany({
        where: { voidedAt: null }, orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take: 5,
        select: { id: true, amount: true, method: true, receivedAt: true, order: { select: { id: true, serial: true, customerName: true } } },
      }),
      database.orderLead.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, fullName: true, productName: true, createdAt: true, ...linkedOrders } }),
      database.inquiryLead.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, fullName: true, subject: true, createdAt: true, ...linkedOrders } }),
      database.orderLead.count({ where: { createdAt: { gte: since } } }),
      database.inquiryLead.count({ where: { createdAt: { gte: since } } }),
    ]);
    const isConverted = (orders: { status: string }[]) => orders.some((order) => order.status === "confirmed" || order.status === "completed");
    const income = payments.map((payment) => ({ amount: payment.amount, receivedAt: payment.receivedAt, category: payment.order.category }));
    const monthly = buildIncomeReport(income, "monthly");
    const number = (serial: number) => `NIR-${String(serial).padStart(6, "0")}`;
    res.json({
      timezone: monthly.timezone,
      income: summarizeIncome(income),
      outstandingDue: outstandingOf(liveOrders).toFixed(2),
      orders: {
        draft: liveOrders.filter((order) => order.status === "draft").length,
        confirmed: liveOrders.filter((order) => order.status === "confirmed").length,
        completed: liveOrders.filter((order) => order.status === "completed").length,
      },
      newLeads30d: newOrderLeads + newInquiryLeads,
      monthly: monthly.buckets,
      categories: monthly.categories,
      attention: {
        dueOrders: liveOrders
          .filter((order) => order.status !== "completed")
          .map((order) => ({ id: order.id, number: number(order.serial), customerName: order.customerName, status: order.status, due: order.total.minus(paidOf(order.payments)) }))
          .filter((order) => order.due.gt(0))
          .slice(0, 5)
          .map((order) => ({ ...order, due: order.due.toFixed(2) })),
      },
      latest: {
        leads: [
          ...orderLeads.map((lead) => ({ kind: "orderLead" as const, id: lead.id, name: lead.fullName, detail: lead.productName, createdAt: lead.createdAt, converted: isConverted(lead.orders) })),
          ...inquiryLeads.map((lead) => ({ kind: "inquiryLead" as const, id: lead.id, name: lead.fullName, detail: lead.subject, createdAt: lead.createdAt, converted: isConverted(lead.orders) })),
        ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 5),
        orders: latestOrderRows.map((order) => ({
          id: order.id, number: number(order.serial), customerName: order.customerName, category: order.category,
          status: order.status, total: order.total.toFixed(2), due: order.total.minus(paidOf(order.payments)).toFixed(2), orderedAt: order.orderedAt,
        })),
        payments: latestPaymentRows.map((payment) => ({
          id: payment.id, amount: payment.amount.toFixed(2), method: payment.method, receivedAt: payment.receivedAt,
          orderId: payment.order.id, orderNumber: number(payment.order.serial), customerName: payment.order.customerName,
        })),
      },
    });
  } catch (error) { next(error); }
});

sales.get("/admin/sales/income", async (req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const period = ["daily", "weekly", "monthly", "yearly"].includes(String(req.query.period))
      ? String(req.query.period) as IncomePeriod : "monthly";
    const payments = await database.payment.findMany({
      where: { voidedAt: null },
      select: { amount: true, receivedAt: true, order: { select: { category: true } } },
    });
    res.json(buildIncomeReport(payments.map((payment) => ({
      amount: payment.amount, receivedAt: payment.receivedAt, category: payment.order.category,
    })), period));
  } catch (error) { next(error); }
});
