import type { Column, Verdict } from './api'

const col = (name: string, verdict: Verdict, score: number, leak_type: string | null = null): Column => ({
  name, verdict, score, strength: (score - 0.5) * 2, leak_type, kind: 'number', when: 'unsure', fix: null, missing_pct: 0, unique: 0, statistics_only: verdict, findings: [], profile: [],
})
/** Results of the built-in churn sample, shown on the landing page. */
export const DEMO: Column[] = [
  col('account_closed_on', 'leak', 1, 'Known too late'), col('cancel_reason', 'leak', 1, 'Telling gaps'), col('retention_offer_sent', 'review', 0.853, 'Very strong column'),
  col('customer_id', 'review', 0.5, 'Identifier'), col('support_calls_30d', 'clean', 0.634), col('months_active', 'clean', 0.599), col('logins_30d', 'clean', 0.538),
  col('plan', 'clean', 0.508), col('monthly_fee', 'clean', 0.5), col('region', 'clean', 0.5),
]
