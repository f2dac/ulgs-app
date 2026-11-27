import { listDevices } from "@/lib/app-auth";
import { coveringLicenses, getEntitlement } from "@/lib/entitlement";
import { adminDb, errorResponse, requireUser } from "@/lib/firebase-admin";
import { isEntitled, serializeOwnedLicense, type LicenseDoc } from "@/lib/licenses";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const db = adminDb();
    const id = { uid: user.uid, email: user.email ?? null, emailVerified: Boolean(user.email_verified) };
    const [owned, covering, entitlement, devices, customer] = await Promise.all([
      db.collection("licenses").where("uid", "==", user.uid).get(),
      coveringLicenses(db, id),
      getEntitlement(db, id),
      listDevices(db, user.uid),
      db.collection("customers").doc(user.uid).get(),
    ]);
    const licenses = owned.docs.map((d) => serializeOwnedLicense(d.data() as LicenseDoc));
    licenses.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    const memberOf = covering
      .filter((l) => l.uid !== user.uid && isEntitled(l))
      .map((l) => ({ tier: l.tier, planId: l.planId, ownerEmail: l.email }));
    return Response.json({
      entitlement,
      devices,
      licenses,
      memberOf,
      emailVerified: id.emailVerified,
      hasBilling: Boolean(customer.data()?.stripeCustomerId),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
