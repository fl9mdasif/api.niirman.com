import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { milestoneUpdateSchema, orderCreateSchema, orderFieldsSchema } from "./sales-input";
import { lineData, outstandingOf, paidOf, totalOf } from "./sales-order";
import { buildIncomeReport, summarizeIncome } from "./sales-report";

const base = {
  customerName: "Rahim Uddin",
  phone: "01700000000",
  orderedAt: "2026-05-10T10:00:00+06:00",
};
const dec = (value: string) => new Prisma.Decimal(value);

describe("order input", () => {
  it("requires items for a material order", () => {
    const result = orderFieldsSchema.safeParse({ ...base, category: "material" });
    assert.equal(result.success, false);
  });

  it("needs no items for a service order, only a title and a budget", () => {
    const ok = orderFieldsSchema.safeParse({ ...base, category: "design", serviceTitle: "Villa floor plan", budget: "150000" });
    assert.equal(ok.success, true);
    assert.equal(orderFieldsSchema.safeParse({ ...base, category: "construction", budget: "150000" }).success, false);
    assert.equal(orderFieldsSchema.safeParse({ ...base, category: "construction", serviceTitle: "Build", budget: "0" }).success, false);
  });

  it("accepts an advance on create", () => {
    const result = orderCreateSchema.safeParse({
      ...base, category: "design", serviceTitle: "Plan", budget: "100000",
      requestId: "7d0f1d5e-8c9b-4c1a-9f3e-1b2c3d4e5f60",
      advance: { amount: "30000", receivedAt: "2026-05-10T11:00:00+06:00", method: "bank", reference: "TRX-1" },
    });
    assert.equal(result.success, true);
  });
});

describe("milestone edit", () => {
  it("accepts a rename, and clearing the due date and note", () => {
    const ok = milestoneUpdateSchema.safeParse({ title: "Foundation poured", dueAt: null, note: null });
    assert.equal(ok.success, true);
    assert.equal(milestoneUpdateSchema.safeParse({ dueAt: "2026-06-01T00:00:00+06:00" }).success, true);
  });

  it("still rejects an empty title", () => {
    assert.equal(milestoneUpdateSchema.safeParse({ title: "   " }).success, false);
  });
});

describe("order math", () => {
  it("prices a service order as one line worth the budget", () => {
    const parsed = orderFieldsSchema.parse({ ...base, category: "design", serviceTitle: " Plan ", budget: "120000.50" });
    const lines = lineData(parsed);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.description, "Plan");
    assert.equal(totalOf(lines).toFixed(2), "120000.50");
  });

  it("totals material items without floating point drift", () => {
    const parsed = orderFieldsSchema.parse({
      ...base, category: "material",
      items: [
        { description: "Cement", quantity: "10.5", unit: "bag", unitPrice: "0.1" },
        { description: "Sand", quantity: "3", unit: "ton", unitPrice: "0.2" },
      ],
    });
    assert.equal(totalOf(lineData(parsed)).toFixed(2), "1.65");
  });

  it("ignores voided payments", () => {
    const paid = paidOf([
      { amount: dec("1000"), voidedAt: null },
      { amount: dec("500"), voidedAt: new Date() },
    ]);
    assert.equal(paid.toFixed(2), "1000.00");
  });

  it("sums outstanding due across live orders only", () => {
    const due = outstandingOf([
      { status: "confirmed", total: dec("1000"), payments: [{ amount: dec("400"), voidedAt: null }] },
      { status: "draft", total: dec("500"), payments: [] },
      { status: "cancelled", total: dec("9000"), payments: [] },
      { status: "completed", total: dec("200"), payments: [{ amount: dec("200"), voidedAt: null }] },
    ]);
    assert.equal(due.toFixed(2), "1100.00");
  });
});

describe("income reports", () => {
  const now = new Date("2026-05-15T06:00:00Z");

  it("summarises today, week, month, last month and year in Dhaka time", () => {
    const summary = summarizeIncome([
      { amount: dec("100"), receivedAt: new Date("2026-05-15T05:00:00Z") },
      { amount: dec("200"), receivedAt: new Date("2026-05-12T05:00:00Z") },
      { amount: dec("400"), receivedAt: new Date("2026-04-20T05:00:00Z") },
      { amount: dec("800"), receivedAt: new Date("2026-01-02T05:00:00Z") },
    ], now);
    assert.equal(summary.today, "100.00");
    assert.equal(summary.week, "300.00");
    assert.equal(summary.month, "300.00");
    assert.equal(summary.lastMonth, "400.00");
    assert.equal(summary.year, "1500.00");
    assert.equal(summary.monthChangePercent, -25);
  });

  it("has no percentage change when last month earned nothing", () => {
    assert.equal(summarizeIncome([{ amount: dec("50"), receivedAt: new Date("2026-05-14T05:00:00Z") }], now).monthChangePercent, null);
  });

  it("counts a late-evening UTC payment on the next Dhaka day", () => {
    const report = buildIncomeReport([
      { amount: dec("75"), receivedAt: new Date("2026-05-14T19:00:00Z"), category: "design" },
    ], "daily", now);
    assert.equal(report.buckets.find((bucket) => bucket.key === "2026-05-15")?.amount, "75.00");
    assert.equal(report.categories.design, "75.00");
  });
});
