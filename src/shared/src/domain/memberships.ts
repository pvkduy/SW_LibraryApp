/**
 * Pure membership domain rules (UC-05, FR-MEM-01..10).
 * Environment-agnostic: runs identically in browser, Deno, and Node.
 */

export const MEMBERSHIP_EXPIRING_SOON_DAYS = 7

export interface MembershipWindow {
  start_date: string
  end_date: string
  terminated_at?: string | null
}

export function isMembershipActive(membership: MembershipWindow, now: Date = new Date()): boolean {
  if (membership.terminated_at) return false
  const start = new Date(membership.start_date).getTime()
  const end = new Date(membership.end_date).getTime()
  const ts = now.getTime()
  return !Number.isNaN(start) && !Number.isNaN(end) && start <= ts && end > ts
}

export function isMembershipExpiringSoon(
  membership: MembershipWindow,
  now: Date = new Date(),
  thresholdDays: number = MEMBERSHIP_EXPIRING_SOON_DAYS,
): boolean {
  if (!isMembershipActive(membership, now)) return false
  const end = new Date(membership.end_date).getTime()
  return end - now.getTime() <= thresholdDays * 86_400_000
}

export function computeRenewalFeeVnd(durationDays: number, feePer7Days = 5000): number {
  const weeks = Math.max(1, Math.ceil(Math.max(1, durationDays) / 7))
  return weeks * feePer7Days
}
