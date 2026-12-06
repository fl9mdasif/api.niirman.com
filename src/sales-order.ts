import { Prisma } from "@prisma/client";
import type { OrderFields } from "./sales-input";

/** A design/construction order is stored as one "service" line worth the agreed budget. */
export function lineData(fields: OrderFields) {
  if (fields.category !== "material") {
    return [{
      description: fields.serviceTitle!.trim(),
      productId: null,
      quantity: new Prisma.Decimal(1),
      unit: "service",
      unitPrice: new Prisma.Decimal(fields.budget!),
      sortOrder: 0,
    }];
  }
  return fields.items.map((item, sortOrder) => ({
    description: item.description,
    productId: item.productId || null,
    quantity: new Prisma.Decimal(item.quantity),
    unit: item.unit,
    unitPrice: new Prisma.Decimal(item.unitPrice),
    sortOrder,
  }));
}

export function totalOf(items: ReturnType<typeof lineData>) {
  return items.reduce((sum, item) => sum.plus(item.quantity.mul(item.unitPrice)), new Prisma.Decimal(0))
    .toDecimalPlaces(2);
}

type PaymentLike = { amount: Prisma.Decimal; voidedAt: Date | null };

/** Only payments that were not voided count as received. */
export function paidOf(payments: PaymentLike[]) {
  return payments.reduce((sum, payment) => (payment.voidedAt ? sum : sum.plus(payment.amount)), new Prisma.Decimal(0));
}

/** Money still owed across orders that are still alive. Never negative per order. */
export function outstandingOf(orders: { status: string; total: Prisma.Decimal; payments: PaymentLike[] }[]) {
  return orders.reduce((sum, order) => {
    if (order.status === "cancelled") return sum;
    const due = order.total.minus(paidOf(order.payments));
    return due.gt(0) ? sum.plus(due) : sum;
  }, new Prisma.Decimal(0));
}
