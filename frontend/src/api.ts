export type Verdict = 'leak' | 'review' | 'clean'
export type Status = 'pass' | 'warn' | 'fail' | 'none'
export type When = 'before' | 'after' | 'unsure'
export type Task = 'binary' | 'multiclass' | 'regression'

export interface User { id: number; name: string; email: string | null; role: string; avatar: string | null; guest: boolean; since: string }
export interface Finding { check: string; status: Status; value: number | null; message: string }
export interface Column {
  name: string; kind: string; verdict: Verdict; when: When; leak_type: string | null; fix: string | null
  suspect?: boolean; score: number; strength: number; missing_pct: number; unique: number; statistics_only: Verdict
  findings: Finding[]; profile: { value: string; rows: number; mean: number }[]; stage?: string
}
export interface Score { score: number; low: number; high: number; parts: number; columns: number }
export interface Result {
  task: Task; metric: 'auc' | 'r2'; classes: string[]; target: string; time: string | null; group: string | null
  rows: number; rows_used: number; rows_scanned: number; rows_modelled: number; notes: string[]
  outcome: { label: string; rows: number }[]; columns: Column[]; leaks: string[]; keep: string[]
  row_checks: { copies: number; copies_pct: number; shared_after_shuffle_pct: number; groups_shared_pct: number | null; groups?: number }
  scores: Record<'built' | 'real' | 'cleaned' | 'fixed', Score | null>
  split: string; split_text: string; trust: { score: number; parts: { label: string; points: number }[] }
  actions: { title: string; columns: string[]; text: string }[]
}
export interface Summary {
  trust: number; leaks: number; review: number; columns: number; rows: number; metric: 'auc' | 'r2'; task: Task; target: string
  built: number | null; real: number | null; fixed: number | null; types: Record<string, number>
}
export interface AuditCard {
  id: string; name: string; file: string; status: 'running' | 'done' | 'failed'; progress: number; step: string; summary: Summary | null; created: string
}
export interface Audit extends AuditCard { setup: { target: string; time: string | null; group: string | null; answers: Record<string, When> }; result: Result | null; keep: string[] | null }
export interface DatasetColumn {
  name: string; kind: string; unique: number; missing_pct: number; can_be_target: boolean; can_be_time: boolean; can_be_group: boolean; maybe_late: boolean
}
export interface Dataset {
  id: string; name: string; rows: number; columns: DatasetColumn[]; preview: (string | null)[][]
  suggested: { target: string | null; time: string | null; group: string | null }
}
export interface Sample { id: string; title: string; about: string; kind: string; source: string }
export interface SplitReport {
  train_rows: number; test_rows: number; shared_columns: number; only_train: string[]; only_test: string[]; copies: number; copies_pct: number
  ids: { column: string; shared: number; pct: number }[]
  times: { column: string; train_start: string; train_end: string; test_start: string; test_end: string; train_after_test_start_pct: number }[]
  problems: number; example_columns: string[]; examples: (string | null)[][]
}
interface StudyScores { auc: number; auc_low: number; auc_high: number; pr_auc: number; brier: number; base_rate: number }
export interface StudyTarget {
  label: string; question: string; columns: Column[]; steps: (StudyScores & { id: string; name: string; columns: number; test_rows: number })[]
  production: StudyScores & { roc: number[][] }; roc: { leaky: number[][]; honest: number[][] }
  split: { embargoed: number; shared_templates: number; train_end: string; test_start: string; overlap: Record<string, { rows: number }> }
}
export interface CaseStudy { dataset: { rows: number; companies: number; start: string; end: string }; targets: Record<string, StudyTarget> }

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, { ...init, headers: { 'X-LeakGuard': '1', ...init.headers } })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError('The LeakGuard server is not answering. Start it with "python run.py" and try again.', 0)
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    let text = `The server could not finish this request (code ${res.status}).`
    if (typeof body?.detail === 'string') text = body.detail
    else if (Array.isArray(body?.detail)) text = explain(body.detail[0])
    if (res.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('leakguard-signed-out'))
    throw new ApiError(text, res.status)
  }
  return res
}

function explain(d: { loc?: string[]; msg?: string }): string {
  const field = d.loc?.at(-1) ?? ''
  if (field === 'email') return 'Enter a valid email address.'
  if (field === 'password' || field === 'new') return 'The password needs at least 8 characters.'
  if (field === 'name') return 'Enter a name with 1 to 80 characters.'
  return d.msg ?? 'Check the form and try again.'
}

const json = async <T,>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> => {
  const res = await send(path, { method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) })
  return (res.status === 204 ? undefined : await res.json()) as T
}
const files = async <T,>(path: string, parts: Record<string, File>): Promise<T> => {
  const f = new FormData()
  for (const [k, v] of Object.entries(parts)) f.append(k, v)
  return (await send(path, { method: 'POST', body: f })).json() as Promise<T>
}

export const api = {
  me: () => json<{ user: User | null }>('/me'),
  register: (name: string, email: string, password: string) => json<{ user: User }>('/auth/register', 'POST', { name, email, password }),
  login: (email: string, password: string) => json<{ user: User }>('/auth/login', 'POST', { email, password }),
  guest: () => json<{ user: User }>('/auth/guest', 'POST'),
  logout: () => json<void>('/auth/logout', 'POST'),
  profile: (body: { name?: string; role?: string; avatar?: string }) => json<{ user: User }>('/me', 'PATCH', body),
  password: (current: string, next: string) => json<void>('/me/password', 'POST', { current, new: next }),
  deleteAccount: (password: string) => json<void>('/me/delete', 'POST', { password }),
  samples: () => json<Sample[]>('/samples'),
  useSample: (id: string) => json<Dataset>(`/datasets/sample/${id}`, 'POST'),
  upload: (file: File) => files<Dataset>('/datasets', { file }),
  splitCheck: (train: File, test: File) => files<SplitReport>('/split-check', { train, test }),
  audits: () => json<AuditCard[]>('/audits'),
  audit: (id: string, signal?: AbortSignal) => json<Audit>(`/audits/${id}`, 'GET', undefined, signal),
  newAudit: (body: { dataset_id: string; name: string; target: string; time: string | null; group: string | null; answers: Record<string, When> }) => json<AuditCard>('/audits', 'POST', body),
  changeAudit: (id: string, body: { name?: string; keep?: string[] }) => json<{ name: string; keep: string[] }>(`/audits/${id}`, 'PATCH', body),
  rerun: (id: string) => json<AuditCard>(`/audits/${id}/rerun`, 'POST'),
  deleteAudit: (id: string) => json<void>(`/audits/${id}`, 'DELETE'),
  score: (id: string, keep: string[], signal?: AbortSignal) => json<Score & { split_text: string }>(`/audits/${id}/score`, 'POST', { keep }, signal),
  caseStudy: () => json<CaseStudy>('/case-study'),
}

export const num = (n: number) => n.toLocaleString('en-US')
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
export const metricName = (m: 'auc' | 'r2') => (m === 'auc' ? 'AUC' : 'R²')
export const show = (n: number | null | undefined) => (n === null || n === undefined ? 'n/a' : n.toFixed(3))
export function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
