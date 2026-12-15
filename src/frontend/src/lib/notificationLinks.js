/**
 * Shared deep-link resolution for Reader and Admin notifications.
 * Maps notification `type`, `ref_type`, `ref_id`, and legacy title patterns
 * to concrete in-app destinations.
 */

export function getReaderNotificationLink(notification) {
  if (!notification) return null
  const { type, ref_type: refType, ref_id: refId, title = '' } = notification

  // Direct catalog book links (e.g., wishlist_available, suggestion_received)
  if ((refType === 'book' || type === 'wishlist_available' || type === 'suggestion_received') && refId) {
    return { kind: 'book', bookId: refId, label: 'View book' }
  }

  // Book suggestions (in_batch / rejected — async resolver upgrades to Book Detail if already received)
  if (
    type === 'suggestion_in_batch' ||
    type === 'suggestion_rejected' ||
    refType === 'suggestion_group'
  ) {
    return { kind: 'suggestions', tab: 'history', groupId: refId || null, label: 'View suggestions' }
  }

  // Reservation queue & pickup holds
  if (
    type === 'reservation_ready' ||
    type === 'reservation_cancelled' ||
    type === 'hold_expired' ||
    refType === 'reservation'
  ) {
    return { kind: 'reservations', reservationId: refId || null, label: 'View reservations' }
  }

  // Loan returns -> History (where student can rate & review)
  if (type === 'return') {
    return { kind: 'loans', tab: 'history', label: 'View loan history' }
  }

  // Lost loans -> Fines tab
  if (type === 'lost') {
    return { kind: 'loans', tab: 'fines', finesTab: 'unpaid', label: 'View fines' }
  }

  // Fines / charge payment notifications
  if (
    refType === 'fines' ||
    refType === 'charge' ||
    (type === 'general' && /fine payment/i.test(title))
  ) {
    const isCompleted = /completed/i.test(title)
    return {
      kind: 'loans',
      tab: 'fines',
      finesTab: isCompleted ? 'history' : 'unpaid',
      label: isCompleted ? 'View paid receipts' : 'View fines',
    }
  }

  // Active loan notifications (handover, reminders, renewals, pickup/payment holds)
  if (
    type === 'handover' ||
    type === 'reminder' ||
    type === 'pickup_warning' ||
    type === 'payment_expired' ||
    refType === 'loan_item' ||
    (type === 'general' && /loan renewed/i.test(title))
  ) {
    return { kind: 'loans', tab: 'active', label: 'View my loans' }
  }

  // Membership notifications -> Profile Membership plans
  if (
    type === 'membership_activated' ||
    type === 'membership_terminated' ||
    type === 'membership_expiring' ||
    refType === 'membership' ||
    (type === 'general' && /membership/i.test(title))
  ) {
    return { kind: 'membership', label: 'View membership' }
  }

  // Account standing / profile notifications
  if (
    type === 'account_restored' ||
    type === 'account_inactive' ||
    refType === 'profile' ||
    (type === 'general' && /profile updated/i.test(title))
  ) {
    return { kind: 'profile', label: 'View profile' }
  }

  return null
}

export async function resolveReaderNotificationLink(notification, supabase) {
  const base = getReaderNotificationLink(notification)
  if (!base) return null

  // If a suggestion was later received & cataloged with copies, route directly to Book Detail
  if (base.kind === 'suggestions' && base.groupId && supabase) {
    try {
      const { data } = await supabase
        .from('suggestion_groups')
        .select('book_id, status')
        .eq('id', base.groupId)
        .maybeSingle()

      if (data?.book_id) {
        const { data: book } = await supabase
          .from('books')
          .select('id, status, total_copies')
          .eq('id', data.book_id)
          .maybeSingle()

        if (book && book.status === 'active' && Number(book.total_copies || 0) > 0) {
          return { kind: 'book', bookId: book.id, label: 'View book' }
        }
      }
    } catch {
      // Fall back to Suggestions history tab
    }
  }

  return base
}

export function getAdminNotificationLink(notification) {
  if (!notification) return null
  const { type, ref_type: refType, ref_id: refId, title = '' } = notification

  // Restricted account ready for restoration review
  if (type === 'account_restore_ready') {
    return {
      page: 'people',
      options: { studentId: refId || null, statusFilter: refId ? undefined : 'ready_to_restore' },
      label: 'Review & restore',
    }
  }

  // Student profile-linked events (fine payments, restoration review, status changes)
  if (refType === 'profile') {
    const isRestore = /restore/i.test(title)
    return {
      page: 'people',
      options: { studentId: refId || null, statusFilter: !refId && isRestore ? 'ready_to_restore' : undefined },
      label: isRestore ? 'Review & restore' : 'View student',
    }
  }

  // Legacy fine / restore notifications without ref_type
  if (type === 'general' && /restore review|account restoration/i.test(title)) {
    return {
      page: 'people',
      options: { statusFilter: 'ready_to_restore' },
      label: 'Review & restore',
    }
  }
  if (type === 'general' && /paid library fines/i.test(title)) {
    return { page: 'people', options: {}, label: 'View students' }
  }

  // Membership purchase alerts (async resolver looks up student uid for People drawer)
  if (
    refType === 'membership' ||
    type === 'membership_activated' ||
    type === 'membership_terminated' ||
    (type === 'general' && /membership/i.test(title))
  ) {
    return {
      page: 'money',
      options: {},
      membershipId: refId || null,
      label: refId ? 'View student' : 'View ledger',
    }
  }

  // Book suggestions & acquisitions
  if (
    refType === 'suggestion_group' ||
    type === 'suggestion_received' ||
    type === 'suggestion_in_batch' ||
    type === 'suggestion_rejected'
  ) {
    return { page: 'acquisitions', options: {}, label: 'View acquisitions' }
  }

  // Book catalog
  if (refType === 'book' && refId) {
    return { page: 'books', options: { tab: 'catalog' }, label: 'View catalog' }
  }

  // Reservation queues & reminders
  if (
    refType === 'reservation' ||
    type === 'reservation_ready' ||
    type === 'reservation_cancelled' ||
    type === 'hold_expired'
  ) {
    return { page: 'queues', options: {}, label: 'View queues' }
  }

  if (type === 'reminder') {
    return { page: 'queues', options: {}, label: 'View reminders' }
  }

  // Circulation events (handover, return, lost)
  if (type === 'lost' || type === 'handover' || type === 'return' || refType === 'loan_item') {
    return { page: 'circulation', options: {}, label: 'View circulation' }
  }

  // Financial receipts / charges
  if (refType === 'receipt' || refType === 'charge') {
    return { page: 'money', options: {}, label: 'View ledger' }
  }

  return null
}

export async function resolveAdminNotificationLink(notification, supabase) {
  const base = getAdminNotificationLink(notification)
  if (!base) return null

  // For membership notifications, jump straight to that student in People if resolvable
  if (base.membershipId && supabase) {
    try {
      const { data } = await supabase
        .from('memberships')
        .select('uid')
        .eq('id', base.membershipId)
        .maybeSingle()

      if (data?.uid) {
        return {
          page: 'people',
          options: { studentId: data.uid },
          label: 'View student',
        }
      }
    } catch {
      // Fall back to Money ledger
    }
  }

  return base
}
