import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'

const STANDARD_ENTITLEMENTS = {
  tier: 'standard',
  max_items: 3,
  loan_days_options: [7],
  renewals_per_loan: 1,
  can_reserve: false,
}

export function useEntitlements(userId) {
  const [entitlements, setEntitlements] = useState(STANDARD_ENTITLEMENTS)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    if (!userId) {
      setEntitlements(STANDARD_ENTITLEMENTS)
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error } = await supabase.rpc('resolve_entitlements', { p_user_id: userId })
    if (!error && data) setEntitlements({ ...STANDARD_ENTITLEMENTS, ...data })
    else setEntitlements(STANDARD_ENTITLEMENTS)
    setLoading(false)
  }, [userId])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => {
    window.addEventListener('shelfhelp:membership-changed', refresh)
    return () => window.removeEventListener('shelfhelp:membership-changed', refresh)
  }, [refresh])

  return { entitlements, loading, refresh }
}
