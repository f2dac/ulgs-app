import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb, errorResponse, HttpError, requireUser } from "@/lib/firebase-admin";
import { EMAIL_PATTERN, MAX_MEMBERS, memberEmailsOf, normalizeEmail, type LicenseDoc } from "@/lib/licenses";

export const runtime = "nodejs";

const Body = z.object({
  key: z.string().min(10).max(64),
  email: z.string().max(254),
  action: z.enum(["add", "remove"]),
});

/**
 * The owner of a license manages who it covers. Enterprise: any number of team emails.
 * Personal: one email, so adding replaces whoever held it (a gift to a friend, or back to yourself).
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "Send key, email and action", "BAD_REQUEST");
    const email = normalizeEmail(parsed.data.email);
    if (!EMAIL_PATTERN.test(email)) throw new HttpError(400, "That email does not look right", "BAD_EMAIL");
    const db = adminDb();
    const ref = db.collection("licenses").doc(parsed.data.key);
    const memberEmails = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const lic = snap.data() as LicenseDoc | undefined;
      if (!lic || lic.uid !== user.uid) throw new HttpError(404, "License not found", "NOT_FOUND");
      const current = memberEmailsOf(lic);
      if (parsed.data.action === "remove") {
        tx.update(ref, { memberEmails: current.filter((e) => e !== email) });
        return current.filter((e) => e !== email);
      }
      if (lic.tier === "personal") {
        tx.update(ref, { memberEmails: [email] });
        return [email];
      }
      if (current.includes(email)) return current;
      if (current.length >= MAX_MEMBERS) throw new HttpError(400, `A team can have up to ${MAX_MEMBERS} members`, "TOO_MANY");
      tx.update(ref, { memberEmails: FieldValue.arrayUnion(email) });
      return [...current, email];
    });
    return Response.json({ memberEmails });
  } catch (e) {
    return errorResponse(e);
  }
}
