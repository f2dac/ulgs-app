import { z } from "zod";
import { adminAuth, adminDb } from "./firebase-admin";
import { requireAppSession } from "./app-auth";
import { HttpError } from "./http-error";

export const DeviceBody = z.object({
  deviceId: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/),
  deviceName: z.string().max(120).default("Unnamed computer"),
  platform: z.string().max(40).default("unknown"),
  appVersion: z.string().max(40).default("unknown"),
  takeOver: z.boolean().optional(),
});

export async function parseDevice(req: Request) {
  const parsed = DeviceBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Send deviceId", "BAD_REQUEST");
  return parsed.data;
}

/** Resolve the app's `Authorization: Bearer ulgs_s_…` session to a Firebase user. */
export function appSession(req: Request) {
  return requireAppSession(adminDb(), req, async (uid) => {
    const u = await adminAuth().getUser(uid);
    return { email: u.email, emailVerified: u.emailVerified, displayName: u.displayName, disabled: u.disabled };
  });
}
