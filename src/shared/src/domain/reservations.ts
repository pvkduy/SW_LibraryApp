/**
 * Pure reservation & queue domain rules (UC-14, UC-29, POL-07).
 * Environment-agnostic: runs identically in browser, Deno, and Node.
 */

export const MAX_ACTIVE_RESERVATIONS_PER_USER = 3
export const MAX_WAITING_QUEUE_PER_BOOK = 5
export const RESERVATION_HOLD_HOURS = 48
export const RESERVATION_STRIKE_BAN_THRESHOLD = 3
export const RESERVATION_BAN_DAYS = 30

export interface ReservationEligibilityInput {
  accountStatus: string
  debtOutstanding: number
  reservationBanUntil?: string | null
  canReserve: boolean
  circulatingCopies: number
  availableCopies: number
  userActiveReservations: number
  bookWaitingQueueLength: number
  hasDuplicateActiveLoanOrReservation: boolean
  now?: Date
}

export type ReservationEligibilityResult =
  | { allowed: true }
  | { allowed: false; reason: string; message: string }

export function evaluateReservationEligibility(
  input: ReservationEligibilityInput,
): ReservationEligibilityResult {
  const now = input.now ?? new Date()

  if (input.accountStatus !== 'active') {
    return {
      allowed: false,
      reason: input.accountStatus === 'restricted' ? 'ACCOUNT_RESTRICTED' : 'ACCOUNT_NOT_ACTIVE',
      message: 'Your account must be active to place a reservation.',
    }
  }
  if (input.debtOutstanding > 0) {
    return {
      allowed: false,
      reason: 'DEBT_HOLD',
      message: 'Settle your outstanding balance before placing a reservation.',
    }
  }
  if (input.reservationBanUntil && new Date(input.reservationBanUntil).getTime() > now.getTime()) {
    return {
      allowed: false,
      reason: 'RESERVATION_BAN',
      message: 'Reservation privileges are temporarily suspended.',
    }
  }
  if (!input.canReserve) {
    return {
      allowed: false,
      reason: 'NOT_MEMBER',
      message: 'Reservations require an active library membership.',
    }
  }
  if (input.circulatingCopies <= 0) {
    return {
      allowed: false,
      reason: 'NOT_AVAILABLE',
      message: 'This title is not currently circulating.',
    }
  }
  if (input.availableCopies > 0) {
    return {
      allowed: false,
      reason: 'PRECONDITION_FAILED',
      message: 'Copies are currently available on the shelf — borrow directly instead.',
    }
  }
  if (input.hasDuplicateActiveLoanOrReservation) {
    return {
      allowed: false,
      reason: 'DUPLICATE',
      message: 'You already have an active loan or reservation for this title.',
    }
  }
  if (input.userActiveReservations >= MAX_ACTIVE_RESERVATIONS_PER_USER) {
    return {
      allowed: false,
      reason: 'RESERVATION_LIMIT_REACHED',
      message: `Maximum ${MAX_ACTIVE_RESERVATIONS_PER_USER} active reservations reached.`,
    }
  }
  if (input.bookWaitingQueueLength >= MAX_WAITING_QUEUE_PER_BOOK) {
    return {
      allowed: false,
      reason: 'QUEUE_FULL',
      message: `The reservation queue is full (${MAX_WAITING_QUEUE_PER_BOOK}/${MAX_WAITING_QUEUE_PER_BOOK}).`,
    }
  }

  return { allowed: true }
}
