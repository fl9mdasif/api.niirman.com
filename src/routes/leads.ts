import { Router } from "express";
import { inquiryLeadSchema, orderLeadSchema } from "../schemas";
import { db } from "../db";
import { createWindowCounter, rateLimit, verifyTurnstile } from "../security";

export const leads = Router();

// Anyone on the internet can post here and every post becomes a database row, so: at most 8
// leads per visitor per 10 minutes (shared by both forms), and a real Turnstile check when a
// secret key is configured. Without TURNSTILE_SECRET_KEY (local development) only the limit applies.
const leadLimit = rateLimit(createWindowCounter({ windowMs: 10 * 60_000, max: 8 }));

async function passesBotCheck(token: string, ip: string | undefined) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  return secret ? verifyTurnstile(token, ip, secret) : true;
}

const botCheckFailed = { ok: false, error: "The security check failed. Please reload the page and try again." };

leads.post("/leads", leadLimit, async (req, res, next) => {
  const result = orderLeadSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues.map(({ path, message }) => ({ path, message })) });
    return;
  }

  if (!(await passesBotCheck(result.data.turnstileToken, req.ip))) {
    res.status(400).json(botCheckFailed);
    return;
  }

  // Only pick the fields the OrderLead table actually has: `type` and the (always-empty)
  // honeypot `website` are part of the input schema but aren't columns, and Prisma rejects
  // any extra key outright.
  const { productId, productName, fullName, phone, whatsapp, district, address, quantity, unit, preferredDate, note } =
    result.data;
  const lead = { productId, productName, fullName, phone, whatsapp, district, address, quantity, unit, preferredDate, note };

  try {
    if (db) {
      await db.orderLead.create({ data: lead });
      res.status(201).json({ ok: true, stored: true });
      return;
    }
    // No database yet: say the lead was received but not stored, so the caller is honest with the visitor.
    console.info("Order lead received (not stored, no database):", lead.productName, lead.district);
    res.status(202).json({ ok: true, stored: false });
  } catch (error) {
    next(error);
  }
});

// A general "send us a message" request from the Contact page. Separate from /leads
// (order leads) so neither route's validation or storage can affect the other.
leads.post("/leads/inquiry", leadLimit, async (req, res, next) => {
  const result = inquiryLeadSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues.map(({ path, message }) => ({ path, message })) });
    return;
  }

  if (!(await passesBotCheck(result.data.turnstileToken, req.ip))) {
    res.status(400).json(botCheckFailed);
    return;
  }

  const { fullName, phone, email, subject, message } = result.data;
  const lead = { fullName, phone, email, subject, message };

  try {
    if (db) {
      await db.inquiryLead.create({ data: lead });
      res.status(201).json({ ok: true, stored: true });
      return;
    }
    res.status(503).json({ ok: false, error: "Messages are temporarily unavailable. Please try again later or call us." });
  } catch (error) {
    next(error);
  }
});
