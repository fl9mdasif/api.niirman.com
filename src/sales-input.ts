import { z } from "zod";

const money = z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/, "Enter a valid BDT amount");
const quantity = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/, "Enter a valid quantity")
  .refine((value) => Number(value) > 0, "Quantity must be positive");
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const dateTime = z.iso.datetime({ offset: true });

export const paymentCreateSchema = z.object({
  requestId: z.uuid(),
  amount: money.refine((value) => Number(value) > 0, "Amount must be positive"),
  receivedAt: dateTime,
  method: z.enum(["bank", "mobile"]),
  reference: z.string().trim().min(1).max(160),
  note: optionalText(1000),
});

/** Money received when the order is created. Becomes the order's first payment. */
export const advanceSchema = paymentCreateSchema.omit({ requestId: true });

/**
 * Material orders are priced line by line. Design and construction orders have no items:
 * they carry a service title and one agreed budget (the scope goes in `notes`).
 */
export const orderFieldsSchema = z.object({
  category: z.enum(["material", "design", "construction"]),
  customerName: z.string().trim().min(2).max(100),
  phone: optionalText(30),
  email: z.union([z.email(), z.literal(""), z.null()]).optional(),
  address: optionalText(300),
  notes: optionalText(2000),
  orderedAt: dateTime,
  items: z.array(z.object({
    description: z.string().trim().min(1).max(200),
    productId: optionalText(100),
    quantity,
    unit: z.string().trim().min(1).max(30),
    unitPrice: money,
  })).max(50).default([]),
  serviceTitle: optionalText(200),
  budget: money.nullable().optional(),
}).superRefine((value, ctx) => {
  if (!value.phone && !value.email) {
    ctx.addIssue({ code: "custom", message: "Phone or email is required", path: ["phone"] });
  }
  if (value.category === "material") {
    if (value.items.length < 1) ctx.addIssue({ code: "custom", message: "Add at least one item", path: ["items"] });
    return;
  }
  if (!value.serviceTitle?.trim()) ctx.addIssue({ code: "custom", message: "Enter the service title", path: ["serviceTitle"] });
  if (!value.budget || Number(value.budget) <= 0) ctx.addIssue({ code: "custom", message: "Enter the agreed budget", path: ["budget"] });
});

export const orderCreateSchema = orderFieldsSchema.safeExtend({
  requestId: z.uuid(),
  advance: advanceSchema.nullable().optional(),
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("orderLead"), id: z.string().min(1) }),
    z.object({ kind: z.literal("inquiryLead"), id: z.string().min(1) }),
    z.object({
      kind: z.literal("calBooking"),
      uid: z.string().min(1).max(200),
      occurredAt: dateTime,
      snapshot: z.record(z.string(), z.unknown()),
    }),
  ]).nullable().optional(),
});

export const orderStatusSchema = z.object({
  status: z.enum(["confirmed", "completed", "cancelled"]),
  acknowledgeWarnings: z.boolean().optional(),
});

export const milestoneCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  dueAt: dateTime.nullable().optional(),
  note: optionalText(1000),
});

export const milestoneUpdateSchema = milestoneCreateSchema.partial().extend({
  status: z.enum(["planned", "in_progress", "done"]).optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const paymentVoidSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export type OrderFields = z.infer<typeof orderFieldsSchema>;
