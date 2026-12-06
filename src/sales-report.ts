import { Prisma } from "@prisma/client";

export type IncomePeriod = "daily" | "weekly" | "monthly" | "yearly";
export type IncomePayment = {
  amount: Prisma.Decimal;
  receivedAt: Date;
  category: "material" | "design" | "construction";
};

const dayParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric", month: "2-digit", day: "2-digit",
});

function dhakaDay(date: Date) {
  const parts = Object.fromEntries(dayParts.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function monday(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - weekday);
  return date.toISOString().slice(0, 10);
}

function keyOf(date: Date, period: IncomePeriod) {
  const day = dhakaDay(date);
  if (period === "daily") return day;
  if (period === "weekly") return monday(day);
  if (period === "monthly") return day.slice(0, 7);
  return day.slice(0, 4);
}

function keys(period: IncomePeriod, now: Date) {
  const day = dhakaDay(now);
  if (period === "daily" || period === "weekly") {
    const first = period === "weekly" ? monday(day) : day;
    const count = period === "daily" ? 30 : 12;
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(`${first}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() - (count - index - 1) * (period === "weekly" ? 7 : 1));
      return date.toISOString().slice(0, 10);
    });
  }
  const count = period === "monthly" ? 12 : 5;
  return Array.from({ length: count }, (_, index) => {
    const year = Number(day.slice(0, 4));
    const month = Number(day.slice(5, 7));
    const date = new Date(Date.UTC(year, month - 1, 1));
    if (period === "monthly") date.setUTCMonth(date.getUTCMonth() - (count - index - 1));
    else date.setUTCFullYear(date.getUTCFullYear() - (count - index - 1));
    return period === "monthly" ? date.toISOString().slice(0, 7) : date.toISOString().slice(0, 4);
  });
}

/** Headline income numbers for the overview page. Pass only non-void receipts. */
export function summarizeIncome(payments: { amount: Prisma.Decimal; receivedAt: Date }[], now = new Date()) {
  const today = dhakaDay(now);
  const week = monday(today);
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const previousMonth = new Date(Date.UTC(Number(year), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7);
  const sums = {
    today: new Prisma.Decimal(0),
    week: new Prisma.Decimal(0),
    month: new Prisma.Decimal(0),
    lastMonth: new Prisma.Decimal(0),
    year: new Prisma.Decimal(0),
  };
  for (const payment of payments) {
    const day = dhakaDay(payment.receivedAt);
    if (day === today) sums.today = sums.today.plus(payment.amount);
    if (monday(day) === week) sums.week = sums.week.plus(payment.amount);
    if (day.slice(0, 7) === month) sums.month = sums.month.plus(payment.amount);
    if (day.slice(0, 7) === previousMonth) sums.lastMonth = sums.lastMonth.plus(payment.amount);
    if (day.slice(0, 4) === year) sums.year = sums.year.plus(payment.amount);
  }
  return {
    today: sums.today.toFixed(2),
    week: sums.week.toFixed(2),
    month: sums.month.toFixed(2),
    lastMonth: sums.lastMonth.toFixed(2),
    year: sums.year.toFixed(2),
    monthChangePercent: sums.lastMonth.isZero()
      ? null
      : sums.month.minus(sums.lastMonth).div(sums.lastMonth).mul(100).toDecimalPlaces(1).toNumber(),
  };
}

/** Only recorded, non-void receipts should be passed here. Money never uses JS floating point. */
export function buildIncomeReport(payments: IncomePayment[], period: IncomePeriod, now = new Date()) {
  const labels = keys(period, now);
  const byBucket = new Map(labels.map((key) => [key, new Prisma.Decimal(0)]));
  const categories = {
    material: new Prisma.Decimal(0),
    design: new Prisma.Decimal(0),
    construction: new Prisma.Decimal(0),
  };
  for (const payment of payments) {
    const key = keyOf(payment.receivedAt, period);
    const current = byBucket.get(key);
    if (!current) continue;
    byBucket.set(key, current.plus(payment.amount));
    categories[payment.category] = categories[payment.category].plus(payment.amount);
  }
  let cumulative = new Prisma.Decimal(0);
  const buckets = labels.map((key) => {
    const amount = byBucket.get(key)!;
    cumulative = cumulative.plus(amount);
    return { key, amount: amount.toFixed(2), cumulative: cumulative.toFixed(2) };
  });
  return {
    period,
    timezone: "Asia/Dhaka",
    total: cumulative.toFixed(2),
    buckets,
    categories: Object.fromEntries(Object.entries(categories).map(([category, amount]) => [category, amount.toFixed(2)])),
  };
}
