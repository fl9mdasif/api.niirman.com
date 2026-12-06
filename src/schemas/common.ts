// Shared API contract: update the corresponding web repository schema when this shape changes.
import { z } from "zod";

/** Bangladesh mobile number: 01[3-9] plus 8 digits, optionally prefixed with +88 or 88. */
export const bdPhoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^(?:\+?88)?01[3-9]\d{8}$/, "Enter a valid Bangladesh mobile number"));

export const imageSchema = z.object({
  src: z.string().min(1),
  alt: z.string().min(1),
});
export type Image = z.infer<typeof imageSchema>;

/** One row of a spec sheet, for example { label: "Grade", value: "500W TMT" }. */
export const specItemSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
});
export type SpecItem = z.infer<typeof specItemSchema>;
