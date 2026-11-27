import { createHash, randomBytes } from "node:crypto";
import { FieldValue, Timestamp, type DocumentReference, type Firestore } from "firebase-admin/firestore";
import { SignJWT, jwtVerify } from "jose";
import { getEntitlement, trialInfo, type CustomerDoc, type Entitlement, type Identity } from "./entitlement";
import { HttpError } from "./http-error";
import { randomCode } from "./licenses";

/** A device code must be approved in the browser within this time. */
export const CODE_TTL_MS = 10 * 60 * 1000;
export const POLL_SECONDS = 3;
/** App sessions are dropped after this long without use. */
export const SESSION_IDLE_MS = 90 * 24 * 60 * 60 * 1000;
/** A client that has not sent a heartbeat for this long no longer holds a seat. */
export const LEASE_TTL_MS = 10 * 60 * 1000;
export const LEASE_TOKEN_TTL_S = 15 * 60;
export const HEARTBEAT_SECONDS = Math.floor(LEASE_TTL_MS / 1000 / 2);

export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  platform: string;
  appVersion: string;
}

export interface DeviceCodeDoc {
  userCode: string;
  pollHash: string;
  status: "pending" | "approved" | "denied" | "consumed";
  device: DeviceInfo;
  uid: string | null;
  createdAt: Timestamp;
  expiresAt: Timestamp;
}

export interface SessionDoc {
  uid: string;
  deviceId: string;
  deviceName: string;
  createdAt: Timestamp;
  lastUsedAt: Timestamp;
  revoked: boolean;
}

export interface DeviceDoc {
  deviceId: string;
  name: string;
  platform: string;
  appVersion: string;
  online: boolean;
  lastSeen: Timestamp;
  firstSeen: Timestamp;
  releasedReason?: "signed-out" | "taken-over" | "released-from-account";
}

export interface SeatInfo {
  deviceId: string;
  name: string;
  platform: string;
  lastSeen: string;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function normalizeUserCode(raw: string): string {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

// ---------- Device code flow ----------

/** The app asks for a code, opens the browser at verifyUrl, then polls with pollToken. */
export async function startDeviceCode(db: Firestore, device: DeviceInfo, siteUrl: string) {
  const pollToken = `ulgs_p_${randomBytes(32).toString("base64url")}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const c = randomCode(8);
    const userCode = `${c.slice(0, 4)}-${c.slice(4)}`;
    const now = Date.now();
    try {
      await db.collection("device_codes").doc(userCode).create({
        userCode,
        pollHash: sha256(pollToken),
        status: "pending",
        device,
        uid: null,
        createdAt: Timestamp.fromMillis(now),
        expiresAt: Timestamp.fromMillis(now + CODE_TTL_MS),
      } satisfies DeviceCodeDoc);
      return {
        userCode,
        pollToken,
        verifyUrl: `${siteUrl}/link?code=${userCode}`,
        expiresIn: CODE_TTL_MS / 1000,
        interval: POLL_SECONDS,
      };
    } catch (e) {
      if ((e as { code?: number }).code === 6) continue;
      throw e;
    }
  }
  throw new Error("Could not allocate a device code");
}

async function pendingCode(db: Firestore, raw: string) {
  const ref = db.collection("device_codes").doc(normalizeUserCode(raw));
  const snap = await ref.get();
  const doc = snap.data() as DeviceCodeDoc | undefined;
  if (!doc) throw new HttpError(404, "That code was not found. Start sign-in again from the app.", "CODE_NOT_FOUND");
  if (doc.expiresAt.toMillis() < Date.now()) throw new HttpError(410, "That code expired. Start sign-in again from the app.", "CODE_EXPIRED");
  if (doc.status !== "pending") throw new HttpError(410, "That code was already used.", "CODE_USED");
  return { ref, doc };
}

/** For the approval page: what is asking to sign in. */
export async function describeCode(db: Firestore, raw: string) {
  const { doc } = await pendingCode(db, raw);
  return { userCode: doc.userCode, device: doc.device, expiresAt: doc.expiresAt.toDate().toISOString() };
}

export async function decideCode(db: Firestore, raw: string, uid: string, approve: boolean) {
  const { ref } = await pendingCode(db, raw);
  await ref.update({ status: approve ? "approved" : "denied", uid });
}

/** The app polls until the code is approved, then receives its session token once. */
export async function pollDeviceCode(db: Firestore, pollToken: string) {
  const snap = await db.collection("device_codes").where("pollHash", "==", sha256(pollToken)).limit(1).get();
  const ref = snap.docs[0]?.ref;
  if (!ref) throw new HttpError(404, "Unknown sign-in request", "CODE_NOT_FOUND");
  return db.runTransaction(async (tx) => {
    const doc = (await tx.get(ref)).data() as DeviceCodeDoc;
    if (doc.status === "denied") throw new HttpError(403, "Sign-in was declined in the browser", "DENIED");
    if (doc.status === "consumed") throw new HttpError(410, "This sign-in was already completed", "CODE_USED");
    if (doc.status === "pending") {
      if (doc.expiresAt.toMillis() < Date.now()) throw new HttpError(410, "The sign-in code expired", "CODE_EXPIRED");
      return { status: "pending" as const, interval: POLL_SECONDS };
    }
    const sessionToken = `ulgs_s_${randomBytes(32).toString("base64url")}`;
    const now = Timestamp.now();
    tx.create(db.collection("app_sessions").doc(sha256(sessionToken)), {
      uid: doc.uid!,
      deviceId: doc.device.deviceId,
      deviceName: doc.device.deviceName,
      createdAt: now,
      lastUsedAt: now,
      revoked: false,
    } satisfies SessionDoc);
    tx.update(ref, { status: "consumed" });
    return { status: "approved" as const, sessionToken, uid: doc.uid! };
  });
}

// ---------- Sessions ----------

export interface AppSession {
  ref: DocumentReference;
  session: SessionDoc;
  identity: Identity & { name: string | null };
}

export async function requireAppSession(
  db: Firestore,
  req: Request,
  lookupUser: (uid: string) => Promise<{ email?: string; emailVerified: boolean; displayName?: string; disabled: boolean }>,
): Promise<AppSession> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token.startsWith("ulgs_s_")) throw new HttpError(401, "Sign in to ULGS first", "NO_SESSION");
  const ref = db.collection("app_sessions").doc(sha256(token));
  const snap = await ref.get();
  const session = snap.data() as SessionDoc | undefined;
  if (!session || session.revoked || session.lastUsedAt.toMillis() + SESSION_IDLE_MS < Date.now()) {
    throw new HttpError(401, "You were signed out. Sign in again.", "SESSION_ENDED");
  }
  const user = await lookupUser(session.uid).catch(() => null);
  if (!user || user.disabled) throw new HttpError(401, "This account is no longer available", "SESSION_ENDED");
  return {
    ref,
    session,
    identity: { uid: session.uid, email: user.email ?? null, emailVerified: user.emailVerified, name: user.displayName ?? null },
  };
}

export async function revokeSessions(db: Firestore, uid: string, deviceId?: string) {
  let q = db.collection("app_sessions").where("uid", "==", uid);
  if (deviceId) q = q.where("deviceId", "==", deviceId);
  const snap = await q.get();
  await Promise.all(snap.docs.filter((d) => !d.data().revoked).map((d) => d.ref.update({ revoked: true })));
}

// ---------- Leases ----------

function secret(): Uint8Array {
  const s = process.env.LICENSE_SIGNING_SECRET;
  if (!s || s.length < 32) throw new Error("LICENSE_SIGNING_SECRET must be at least 32 characters");
  return new TextEncoder().encode(s);
}

export interface LeaseClaims {
  sub: string;
  dev: string;
  tier: string;
  max: number | null;
}

export async function signLease(c: LeaseClaims): Promise<{ token: string; expiresAt: string }> {
  const exp = Math.floor(Date.now() / 1000) + LEASE_TOKEN_TTL_S;
  const token = await new SignJWT({ dev: c.dev, tier: c.tier, max: c.max })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("ulgs-web")
    .setAudience("ulgs-desktop")
    .setSubject(c.sub)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(secret());
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export async function verifyLease(token: string): Promise<LeaseClaims> {
  const { payload } = await jwtVerify(token, secret(), { issuer: "ulgs-web", audience: "ulgs-desktop" });
  return payload as unknown as LeaseClaims;
}

// ---------- Seats ----------

const devicesOf = (db: Firestore, uid: string) => db.collection("customers").doc(uid).collection("devices");

function isOnline(d: DeviceDoc, now: number) {
  return d.online && d.lastSeen.toMillis() + LEASE_TTL_MS > now;
}

function seat(d: DeviceDoc): SeatInfo {
  return { deviceId: d.deviceId, name: d.name, platform: d.platform, lastSeen: d.lastSeen.toDate().toISOString() };
}

function notEntitled(ent: Entitlement): HttpError {
  if (ent.trial.used) {
    return new HttpError(403, "Your 3-day trial has ended. Pick a plan to keep switching.", "TRIAL_ENDED");
  }
  return new HttpError(403, "This account has no ULGS plan yet", "NO_PLAN");
}

export interface ActivateResult {
  entitlement: Entitlement;
  lease: { token: string; expiresAt: string };
  onlineClients: number;
  heartbeatSeconds: number;
  trialStarted: boolean;
}

/**
 * Claim a seat for this computer under the signed-in account. Starts the 3-day trial the
 * first time an account without a plan signs in, once per account and once per computer.
 * Personal and trial accounts get one computer online; a second gets 409 SEAT_IN_USE
 * unless it asks to take over.
 */
export async function activate(
  db: Firestore,
  id: Identity,
  device: DeviceInfo,
  takeOver = false,
): Promise<ActivateResult> {
  let ent = await getEntitlement(db, id);
  let trialStarted = false;

  if (ent.tier === "none" && !ent.trial.used) {
    const custRef = db.collection("customers").doc(id.uid);
    const devTrialRef = db.collection("trial_devices").doc(device.deviceId);
    const started = await db.runTransaction(async (tx) => {
      const [cust, devTrial] = await Promise.all([tx.get(custRef), tx.get(devTrialRef)]);
      const c = cust.data() as CustomerDoc | undefined;
      if (c?.trialStartedAt) return c.trialStartedAt;
      if (devTrial.exists && devTrial.data()?.uid !== id.uid) {
        throw new HttpError(403, "This computer already used a free trial. Pick a plan to keep switching.", "TRIAL_USED_ON_DEVICE");
      }
      const now = Timestamp.now();
      tx.set(custRef, { uid: id.uid, email: id.email, trialStartedAt: now, trialDeviceId: device.deviceId }, { merge: true });
      tx.set(devTrialRef, { uid: id.uid, at: now });
      return now;
    });
    const trial = trialInfo({ uid: id.uid, trialStartedAt: started });
    ent = trial.active ? { tier: "trial", maxActiveClients: 1, via: null, trial } : { ...ent, trial };
    trialStarted = trial.active;
  }
  if (ent.tier === "none") throw notEntitled(ent);

  const col = devicesOf(db, id.uid);
  const online = await db.runTransaction(async (tx) => {
    const now = Date.now();
    const devices = (await tx.get(col)).docs.map((d) => d.data() as DeviceDoc);
    const others = devices.filter((d) => d.deviceId !== device.deviceId && isOnline(d, now));
    const max = ent.maxActiveClients;
    if (max !== null && others.length >= max) {
      if (!takeOver) {
        throw Object.assign(new HttpError(409, "Your account is already online on another computer", "SEAT_IN_USE"), {
          seats: others.map(seat),
        });
      }
      for (const d of others) tx.update(col.doc(d.deviceId), { online: false, releasedReason: "taken-over" });
    }
    const ts = Timestamp.fromMillis(now);
    const existing = devices.find((d) => d.deviceId === device.deviceId);
    tx.set(
      col.doc(device.deviceId),
      {
        deviceId: device.deviceId,
        name: device.deviceName.slice(0, 80),
        platform: device.platform.slice(0, 40),
        appVersion: device.appVersion.slice(0, 40),
        online: true,
        lastSeen: ts,
        firstSeen: existing?.firstSeen ?? ts,
        releasedReason: FieldValue.delete(),
      },
      { merge: true },
    );
    return (max !== null && takeOver ? 0 : others.length) + 1;
  });

  return {
    entitlement: ent,
    lease: await signLease({ sub: id.uid, dev: device.deviceId, tier: ent.tier, max: ent.maxActiveClients }),
    onlineClients: online,
    heartbeatSeconds: HEARTBEAT_SECONDS,
    trialStarted,
  };
}

/** Keep a seat alive and re-check the plan. Fails with SEAT_TAKEN when another computer took over. */
export async function heartbeat(db: Firestore, id: Identity, deviceId: string) {
  const ent = await getEntitlement(db, id);
  if (ent.tier === "none") throw notEntitled(ent);
  const col = devicesOf(db, id.uid);
  const ref = col.doc(deviceId);
  await db.runTransaction(async (tx) => {
    const now = Date.now();
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(409, "This computer is not signed in", "NOT_ACTIVATED");
    const dev = snap.data() as DeviceDoc;
    if (!dev.online) {
      const msg =
        dev.releasedReason === "taken-over"
          ? "Your account was signed in on another computer"
          : "This computer was signed out from your account page";
      throw new HttpError(409, msg, "SEAT_TAKEN");
    }
    if (ent.maxActiveClients !== null) {
      const others = (await tx.get(col)).docs
        .map((d) => d.data() as DeviceDoc)
        .filter((d) => d.deviceId !== deviceId && isOnline(d, now));
      // Lease lapsed, or the plan shrank (an Enterprise member was removed): keep the seat only if it fits.
      if (others.length >= ent.maxActiveClients) {
        tx.update(ref, { online: false, releasedReason: "taken-over" });
        throw new HttpError(409, "Your account is already online on another computer", "SEAT_TAKEN");
      }
    }
    tx.update(ref, { lastSeen: Timestamp.fromMillis(now) });
  });
  return {
    entitlement: ent,
    lease: await signLease({ sub: id.uid, dev: deviceId, tier: ent.tier, max: ent.maxActiveClients }),
    heartbeatSeconds: HEARTBEAT_SECONDS,
  };
}

export async function releaseSeat(db: Firestore, uid: string, deviceId: string, reason: DeviceDoc["releasedReason"]) {
  const ref = devicesOf(db, uid).doc(deviceId);
  const snap = await ref.get();
  if (!snap.exists) return false;
  await ref.update({ online: false, releasedReason: reason });
  return true;
}

export async function listDevices(db: Firestore, uid: string, now = Date.now()) {
  const snap = await devicesOf(db, uid).get();
  return snap.docs
    .map((d) => d.data() as DeviceDoc)
    .map((d) => ({ ...seat(d), online: isOnline(d, now), appVersion: d.appVersion }))
    .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeen.localeCompare(a.lastSeen));
}
