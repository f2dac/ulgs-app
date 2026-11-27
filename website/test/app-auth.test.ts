// Runs against the real Firestore when FIREBASE_SERVICE_ACCOUNT_FILE points at a service account
// key (test data uses uids and device ids starting with "test-" and is deleted around each test).
// Without it, runs against the emulator: `bun run emulators` in another terminal, then `bun run test`.
import { readFileSync } from "node:fs";
const SA_FILE = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
const REAL = Boolean(SA_FILE);
if (!REAL) {
  process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
  process.env.GCLOUD_PROJECT ??= "demo-ulgs";
}
process.env.LICENSE_SIGNING_SECRET ??= "test-secret-test-secret-test-secret-0123";
process.env.STRIPE_PRICE_PERSONAL = "price_personal";
process.env.STRIPE_PRICE_ENTERPRISE_MONTHLY = "price_ent_m";
process.env.STRIPE_PRICE_ENTERPRISE_YEARLY = "price_ent_y";

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { cert, initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import type Stripe from "stripe";
import {
  activate,
  decideCode,
  describeCode,
  heartbeat,
  LEASE_TTL_MS,
  pollDeviceCode,
  releaseSeat,
  requireAppSession,
  startDeviceCode,
  verifyLease,
} from "../lib/app-auth";
import { fulfillCheckout, once, syncSubscription } from "../lib/billing";
import { getEntitlement, TRIAL_MS, type Identity } from "../lib/entitlement";
import { HttpError } from "../lib/http-error";
import { createLicense, generateLicenseKey, isEntitled } from "../lib/licenses";

const app =
  getApps()[0] ??
  (REAL
    ? initializeApp({ credential: cert(JSON.parse(readFileSync(SA_FILE!, "utf8"))) })
    : initializeApp({ projectId: "demo-ulgs" }));
const db = getFirestore(app);
const TEST_UIDS = ["test-u1", "test-u2", "test-buyer", "test-team", "test-member", "test-x", "test-friend"];

async function clear() {
  if (!REAL) {
    await fetch("http://127.0.0.1:8080/emulator/v1/projects/demo-ulgs/databases/(default)/documents", { method: "DELETE" });
    return;
  }
  const refs = [
    ...(await db.collection("licenses").where("uid", "in", TEST_UIDS).get()).docs.map((d) => d.ref),
    ...(await db.collection("app_sessions").where("uid", "in", TEST_UIDS).get()).docs.map((d) => d.ref),
    ...(await db.collection("device_codes").where("device.deviceName", "==", "test-device").get()).docs.map((d) => d.ref),
    ...TEST_UIDS.map((u) => db.collection("customers").doc(u)),
    ...(await db.collection("trial_devices").where("uid", "in", TEST_UIDS).get()).docs.map((d) => d.ref),
  ];
  await Promise.all(refs.map((r) => db.recursiveDelete(r)));
  const ev = await db.collection("stripe_events").where("test", "==", true).get();
  await Promise.all(ev.docs.map((d) => d.ref.delete()));
  await db.doc("stripe_events/evt_test_once").delete();
}

const who = (uid: string, email = `${uid}@example.com`, emailVerified = true): Identity => ({ uid, email, emailVerified });
const dev = (id: string) => ({ deviceId: `test-${id}`, deviceName: "test-device", platform: "win32", appVersion: "2.1.0" });

async function code(err: Promise<unknown>): Promise<string | undefined> {
  try {
    await err;
  } catch (e) {
    return e instanceof HttpError ? e.code : String(e);
  }
  return undefined;
}

async function personal(uid: string, memberEmails: string[], status: "active" | "refunded" = "active") {
  return createLicense(db, {
    uid,
    email: `${uid}@example.com`,
    tier: "personal",
    planId: "personal",
    maxActiveClients: 1,
    status,
    memberEmails,
    stripeCustomerId: null,
    stripeSessionId: null,
  });
}

async function enterprise(uid: string, memberEmails: string[] = []) {
  return createLicense(db, {
    uid,
    email: `${uid}@example.com`,
    tier: "enterprise",
    planId: "enterprise-monthly",
    maxActiveClients: null,
    status: "active",
    memberEmails,
    stripeCustomerId: null,
    stripeSessionId: null,
    stripeSubscriptionId: "sub_test",
    currentPeriodEnd: new Date(Date.now() + 30 * 86400e3),
  });
}

beforeEach(clear);
afterAll(clear);

describe("browser sign-in (device code)", () => {
  test("code is pending, then approved in the browser, then hands over a session once", async () => {
    const start = await startDeviceCode(db, dev("pc-a"), "https://ulgs.test");
    expect(start.userCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(start.verifyUrl).toBe(`https://ulgs.test/link?code=${start.userCode}`);
    expect((await pollDeviceCode(db, start.pollToken)).status).toBe("pending");

    const seen = await describeCode(db, start.userCode.toLowerCase().replace("-", ""));
    expect(seen.device.deviceId).toBe("test-pc-a");
    await decideCode(db, start.userCode, "test-u1", true);

    const done = await pollDeviceCode(db, start.pollToken);
    expect(done.status).toBe("approved");
    if (done.status !== "approved") return;
    expect(done.sessionToken).toStartWith("ulgs_s_");
    expect(await code(pollDeviceCode(db, start.pollToken))).toBe("CODE_USED");

    const req = new Request("https://x", { headers: { authorization: `Bearer ${done.sessionToken}` } });
    const s = await requireAppSession(db, req, async () => ({ email: "u1@example.com", emailVerified: true, disabled: false }));
    expect(s.identity.uid).toBe("test-u1");
    expect(s.session.deviceId).toBe("test-pc-a");
  });

  test("declined code ends the attempt; unknown session is refused", async () => {
    const start = await startDeviceCode(db, dev("pc-b"), "https://ulgs.test");
    await decideCode(db, start.userCode, "test-u1", false);
    expect(await code(pollDeviceCode(db, start.pollToken))).toBe("DENIED");
    const req = new Request("https://x", { headers: { authorization: "Bearer ulgs_s_nope" } });
    expect(await code(requireAppSession(db, req, async () => ({ emailVerified: true, disabled: false })))).toBe("SESSION_ENDED");
  });
});

describe("3-day free trial", () => {
  test("first sign-in without a plan starts the trial with 1 computer", async () => {
    const r = await activate(db, who("test-u1"), dev("pc-t1"));
    expect(r.trialStarted).toBe(true);
    expect(r.entitlement.tier).toBe("trial");
    expect(r.entitlement.maxActiveClients).toBe(1);
    const ends = Date.parse(r.entitlement.trial.endsAt!);
    expect(Math.abs(ends - (Date.now() + TRIAL_MS))).toBeLessThan(60_000);
    const lease = await verifyLease(r.lease.token);
    expect(lease.sub).toBe("test-u1");
    expect(lease.tier).toBe("trial");
    // second sign-in does not restart it
    expect((await activate(db, who("test-u1"), dev("pc-t1"))).trialStarted).toBe(false);
  });

  test("an ended trial refuses with TRIAL_ENDED", async () => {
    await db.collection("customers").doc("test-u1").set({ uid: "test-u1", trialStartedAt: Timestamp.fromMillis(Date.now() - TRIAL_MS - 1000) });
    expect(await code(activate(db, who("test-u1"), dev("pc-t2")))).toBe("TRIAL_ENDED");
  });

  test("one trial per computer, even with a new account", async () => {
    await activate(db, who("test-u1"), dev("pc-t3"));
    expect(await code(activate(db, who("test-u2"), dev("pc-t3")))).toBe("TRIAL_USED_ON_DEVICE");
  });
});

describe("seats follow the account", () => {
  test("Personal: second computer is refused, take over moves the seat, old one learns on heartbeat", async () => {
    await personal("test-u1", ["test-u1@example.com"]);
    const id = who("test-u1");
    const a = await activate(db, id, dev("pc-1"));
    expect(a.entitlement.tier).toBe("personal");
    expect(a.trialStarted).toBe(false);
    const refused = await activate(db, id, dev("pc-2")).catch((e) => e);
    expect(refused.code).toBe("SEAT_IN_USE");
    expect(refused.seats[0].deviceId).toBe("test-pc-1");
    await activate(db, id, dev("pc-2"), true);
    expect(await code(heartbeat(db, id, "test-pc-1"))).toBe("SEAT_TAKEN");
    expect((await heartbeat(db, id, "test-pc-2")).entitlement.tier).toBe("personal");
    await releaseSeat(db, "test-u1", "test-pc-2", "signed-out");
    expect((await activate(db, id, dev("pc-1"))).onlineClients).toBe(1);
  });

  test("a computer that stopped sending heartbeats loses the seat after the lease TTL", async () => {
    await personal("test-u1", ["test-u1@example.com"]);
    const id = who("test-u1");
    await activate(db, id, dev("pc-1"));
    await db.doc("customers/test-u1/devices/test-pc-1").update({ lastSeen: Timestamp.fromMillis(Date.now() - LEASE_TTL_MS - 1000) });
    expect((await activate(db, id, dev("pc-2"))).onlineClients).toBe(1);
  });

  test("a Personal license given to a friend covers the friend, not the buyer", async () => {
    await personal("test-buyer", ["test-friend@example.com"]);
    expect((await getEntitlement(db, who("test-friend"))).tier).toBe("personal");
    expect((await getEntitlement(db, who("test-buyer"))).tier).toBe("none");
    // an unverified email does not pick up someone else's license
    expect((await getEntitlement(db, who("test-friend", "test-friend@example.com", false))).tier).toBe("none");
  });

  test("refunded Personal gives no access", async () => {
    await personal("test-u1", ["test-u1@example.com"], "refunded");
    expect((await getEntitlement(db, who("test-u1"))).tier).toBe("none");
  });
});

describe("Enterprise teams", () => {
  test("owner and verified members get unlimited computers; removing a member ends access", async () => {
    const key = await enterprise("test-team", ["test-member@example.com"]);
    const owner = await activate(db, who("test-team"), dev("pc-o1"));
    expect(owner.entitlement.tier).toBe("enterprise");
    expect(owner.entitlement.maxActiveClients).toBeNull();
    const member = who("test-member");
    for (let i = 0; i < 5; i++) await activate(db, member, dev(`pc-m${i}`));
    const hb = await heartbeat(db, member, "test-pc-m0");
    expect(hb.entitlement.tier).toBe("enterprise");
    expect(hb.entitlement.via?.ownerEmail).toBe("test-team@example.com");

    await db.doc(`licenses/${key}`).update({ memberEmails: [] });
    // no plan of their own and the trial was never started: heartbeat now refuses
    expect(await code(heartbeat(db, member, "test-pc-m0"))).toBe("NO_PLAN");
  });

  test("Enterprise beats Personal when both apply", async () => {
    await personal("test-u1", ["test-member@example.com"]);
    await enterprise("test-team", ["test-member@example.com"]);
    expect((await getEntitlement(db, who("test-member"))).tier).toBe("enterprise");
  });

  test("past_due keeps working inside the grace period, canceled does not", () => {
    const end = Timestamp.fromMillis(Date.now() - 60_000);
    expect(isEntitled({ tier: "enterprise", status: "past_due", currentPeriodEnd: end })).toBe(true);
    const old = Timestamp.fromMillis(Date.now() - 10 * 86400e3);
    expect(isEntitled({ tier: "enterprise", status: "past_due", currentPeriodEnd: old })).toBe(false);
    expect(isEntitled({ tier: "enterprise", status: "canceled", currentPeriodEnd: null })).toBe(false);
  });

  test("license ids are readable", () => {
    expect(generateLicenseKey()).toMatch(/^ULGS-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  });
});

function fakeStripe(session: Partial<Stripe.Checkout.Session>): Stripe {
  return {
    checkout: { sessions: { retrieve: async () => session } },
  } as unknown as Stripe;
}

describe("fulfillment", () => {
  test("paid cart with 2 Personal issues 2 licenses, once", async () => {
    const stripe = fakeStripe({
      id: "cs_test_A",
      payment_status: "paid",
      client_reference_id: "test-buyer",
      customer: "cus_X",
      customer_details: { email: "b@example.com" } as Stripe.Checkout.Session.CustomerDetails,
      line_items: { data: [{ price: { id: "price_personal" }, quantity: 2 }] } as unknown as Stripe.ApiList<Stripe.LineItem>,
    });
    const keys = await fulfillCheckout(db, stripe, "cs_test_A");
    expect(keys.length).toBe(2);
    const again = await fulfillCheckout(db, stripe, "cs_test_A");
    expect(again.sort()).toEqual([...keys].sort());
    const docs = (await db.collection("licenses").where("uid", "==", "test-buyer").get()).docs.map((d) => d.data());
    expect(docs.length).toBe(2);
    // the first copy covers the buyer, the second waits to be given to a friend
    expect(docs.map((d) => d.memberEmails.length).sort()).toEqual([0, 1]);
    expect(docs.flatMap((d) => d.memberEmails)).toEqual(["b@example.com"]);
  });

  test("unpaid session issues nothing", async () => {
    const stripe = fakeStripe({ id: "cs_test_B", payment_status: "unpaid", client_reference_id: "test-x" });
    expect(await fulfillCheckout(db, stripe, "cs_test_B")).toEqual([]);
  });

  test("enterprise subscription issues one license and follows the subscription", async () => {
    const sub = {
      id: "sub_E",
      status: "active",
      cancel_at_period_end: false,
      items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30, price: { id: "price_ent_m" } }] },
    } as unknown as Stripe.Subscription;
    const stripe = fakeStripe({
      id: "cs_test_E",
      payment_status: "paid",
      client_reference_id: "test-team",
      customer: "cus_T",
      subscription: sub,
      line_items: { data: [{ price: { id: "price_ent_m" }, quantity: 1 }] } as unknown as Stripe.ApiList<Stripe.LineItem>,
    });
    const [key] = await fulfillCheckout(db, stripe, "cs_test_E");
    const lic = (await db.doc(`licenses/${key}`).get()).data()!;
    expect(lic.tier).toBe("enterprise");
    expect(lic.maxActiveClients).toBeNull();

    await syncSubscription(db, {
      ...sub,
      status: "canceled",
      items: { data: [{ current_period_end: 1, price: { id: "price_ent_y" } }] },
    } as unknown as Stripe.Subscription);
    const after = (await db.doc(`licenses/${key}`).get()).data()!;
    expect(after.status).toBe("canceled");
    expect(after.planId).toBe("enterprise-yearly");
  });

  test("webhook events run once", async () => {
    let n = 0;
    expect(await once(db, "evt_test_once", async () => void n++)).toBe(true);
    expect(await once(db, "evt_test_once", async () => void n++)).toBe(false);
    expect(n).toBe(1);
  });
});
