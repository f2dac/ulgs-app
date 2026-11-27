export type PlanId = "personal" | "enterprise-monthly" | "enterprise-yearly";
export type LicenseTier = "personal" | "enterprise";

export interface Plan {
  id: PlanId;
  tier: LicenseTier;
  name: string;
  tagline: string;
  amount: number; // USD cents
  cadence: "once" | "month" | "year";
  /** Max concurrently online clients. null = unlimited. */
  maxActiveClients: number | null;
  priceEnv: string;
  features: string[];
  allowQuantity: boolean;
}

export const PLANS: Record<PlanId, Plan> = {
  personal: {
    id: "personal",
    tier: "personal",
    name: "Personal Lifetime",
    tagline: "Pay once. Switch forever.",
    amount: 1100,
    cadence: "once",
    maxActiveClients: 1,
    priceEnv: "STRIPE_PRICE_PERSONAL",
    allowQuantity: true,
    features: [
      "1 client online at a time",
      "All 22 providers and 21 coding agents",
      "OpenAI-compatible translating proxy",
      "Lifetime updates for v2.x",
    ],
  },
  "enterprise-monthly": {
    id: "enterprise-monthly",
    tier: "enterprise",
    name: "Enterprise",
    tagline: "Unlimited clients for the whole team.",
    amount: 4900,
    cadence: "month",
    maxActiveClients: null,
    priceEnv: "STRIPE_PRICE_ENTERPRISE_MONTHLY",
    allowQuantity: false,
    features: [
      "Unlimited clients online",
      "One license key for the whole team",
      "Priority support",
      "Cancel anytime from your account",
    ],
  },
  "enterprise-yearly": {
    id: "enterprise-yearly",
    tier: "enterprise",
    name: "Enterprise Yearly",
    tagline: "Two months on us.",
    amount: 49000,
    cadence: "year",
    maxActiveClients: null,
    priceEnv: "STRIPE_PRICE_ENTERPRISE_YEARLY",
    allowQuantity: false,
    features: [
      "Everything in Enterprise",
      "Save $98 a year",
      "Unlimited clients online",
      "Priority support",
    ],
  },
};

export const PLAN_IDS = Object.keys(PLANS) as PlanId[];

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === "string" && v in PLANS;
}

export function formatUsd(cents: number): string {
  const whole = cents % 100 === 0;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function cadenceLabel(p: Plan): string {
  return p.cadence === "once" ? "one-time" : p.cadence === "month" ? "/ month" : "/ year";
}

/** Server only: resolve the Stripe price id for a plan from env. */
export function priceIdFor(id: PlanId): string {
  const v = process.env[PLANS[id].priceEnv];
  if (!v) throw new Error(`Missing env ${PLANS[id].priceEnv}`);
  return v;
}

export function planForPriceId(priceId: string): Plan | undefined {
  return Object.values(PLANS).find((p) => process.env[p.priceEnv] === priceId);
}
