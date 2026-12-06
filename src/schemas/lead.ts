// Shared API contract: update the corresponding web repository schema when this shape changes.
import { z } from "zod";
import { bdPhoneSchema } from "./common";

/** Optional field where an empty form input ("" or spaces) counts as not filled in. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? undefined : value), schema.optional());

/** "Buy Now" order request (agent.md §6.3). Sales are offline: this only collects a lead. */
export const orderLeadSchema = z
  .object({
    type: z.literal("order"),
    productId: z.string().min(1).max(100),
    productName: z.string().min(1).max(200),
    fullName: z.string().trim().min(2).max(100),
    phone: bdPhoneSchema,
    whatsappSameAsPhone: z.boolean().default(false),
    whatsapp: optional(bdPhoneSchema),
    district: z.string().trim().min(2).max(60),
    address: z.string().trim().min(5).max(300),
    quantity: z.number().positive().max(1_000_000),
    unit: z.string().trim().min(1).max(30),
    /** ISO date, YYYY-MM-DD. */
    preferredDate: optional(z.iso.date()),
    note: optional(z.string().trim().max(1000)),
    /** Hidden field; real people leave it empty. */
    website: z.string().max(0, "Spam check failed").optional(),
    turnstileToken: z.string().min(1),
  })
  .transform(({ whatsappSameAsPhone, whatsapp, ...lead }) => ({
    ...lead,
    whatsapp: whatsappSameAsPhone ? lead.phone : whatsapp,
  }));

export type OrderLeadInput = z.input<typeof orderLeadSchema>;
export type OrderLead = z.output<typeof orderLeadSchema>;

/** A general "send us a message" request from the Contact page. No product is involved. */
export const inquiryLeadSchema = z.object({
  type: z.literal("inquiry"),
  fullName: z.string().trim().min(2).max(100),
  phone: bdPhoneSchema,
  email: optional(z.string().trim().email()),
  subject: z.string().trim().min(2).max(120),
  message: z.string().trim().min(1, "Please enter a message.").max(2000, "Keep your message under 2,000 characters."),
  /** Hidden field; real people leave it empty. */
  website: z.string().max(0, "Spam check failed").optional(),
  turnstileToken: z.string().min(1),
});

export type InquiryLeadInput = z.input<typeof inquiryLeadSchema>;
export type InquiryLead = z.output<typeof inquiryLeadSchema>;
