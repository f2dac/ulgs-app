import "server-only";
import { readFileSync } from "node:fs";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { HttpError } from "./http-error";

export { HttpError, errorResponse } from "./http-error";

let app: App | undefined;

function parseServiceAccount(raw: string) {
  const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  return JSON.parse(text);
}

export function adminApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) return (app = existing);
  // FIREBASE_SERVICE_ACCOUNT holds the key JSON (or base64) on Vercel; FIREBASE_SERVICE_ACCOUNT_FILE
  // points at the downloaded key file for local development.
  const sa =
    process.env.FIREBASE_SERVICE_ACCOUNT ??
    (process.env.FIREBASE_SERVICE_ACCOUNT_FILE ? readFileSync(process.env.FIREBASE_SERVICE_ACCOUNT_FILE, "utf8") : undefined);
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? process.env.GCLOUD_PROJECT;
  app = sa ? initializeApp({ credential: cert(parseServiceAccount(sa)), projectId }) : initializeApp({ projectId });
  return app;
}

export const adminAuth = () => getAuth(adminApp());
export const adminDb = () => getFirestore(adminApp());

/** Verify the Firebase ID token in an `Authorization: Bearer` header. */
export async function requireUser(req: Request) {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw new HttpError(401, "Sign in first");
  try {
    return await adminAuth().verifyIdToken(token);
  } catch {
    throw new HttpError(401, "Your session expired. Sign in again.");
  }
}

