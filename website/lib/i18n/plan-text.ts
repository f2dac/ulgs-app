import type { Plan, PlanId } from "../plans";
import type { Messages } from "./en";

export function planName(m: Messages, id: PlanId): string {
  return id === "personal" ? m.pricing.personalName : id === "enterprise-monthly" ? m.pricing.entName : m.pricing.entYearlyName;
}

export function cadenceText(m: Messages, p: Plan): string {
  return p.cadence === "once" ? m.pricing.oneTime : p.cadence === "month" ? m.pricing.perMonth : m.pricing.perYear;
}
