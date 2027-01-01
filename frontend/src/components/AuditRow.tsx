import { Link } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
import { ago, plural, type AuditCard } from '../api'
import { TrustRing } from './charts'

export function AuditMark({ a }: { a: AuditCard }) {
  if (a.status === 'done' && a.summary) return <TrustRing score={a.summary.trust} size={56} />
  return a.status === 'failed' ? <span className="fail-mark" title="Did not finish"><TriangleAlert size={20} /></span> : <span className="spin" role="status" aria-label="Running" />
}
export function AuditTitle({ a }: { a: AuditCard }) {
  return <div><Link className="title" to={`/app/audits/${a.id}`}>{a.name}</Link><small>{a.file}, {ago(a.created)}</small></div>
}
export function auditText(a: AuditCard): string {
  if (a.status === 'running') return `${a.step}, ${a.progress}%`
  if (a.status === 'failed' || !a.summary) return a.step
  return a.summary.leaks ? `${plural(a.summary.leaks, 'leak')} in ${plural(a.summary.columns, 'column')}` : `No leaks in ${plural(a.summary.columns, 'column')}`
}
