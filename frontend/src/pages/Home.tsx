import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, num, type AuditCard, type Sample } from '../api'
import { AuditMark, auditText, AuditTitle } from '../components/AuditRow'
import { Bars } from '../components/charts'
import Stream from '../components/Stream'
import { useSession } from '../session'

export function Samples() {
  const { toast } = useSession()
  const navigate = useNavigate()
  const [list, setList] = useState<Sample[]>([])
  const [busy, setBusy] = useState('')
  useEffect(() => { api.samples().then(setList, () => undefined) }, [])
  const use = async (s: Sample) => {
    setBusy(s.id)
    try { navigate('/app/new', { state: { dataset: await api.useSample(s.id), title: s.title } }) } catch (e) { toast((e as Error).message, true); setBusy('') }
  }
  return <div className="three">{list.map((s) => <button key={s.id} className="sample" disabled={!!busy} onClick={() => void use(s)}><b>{s.title}</b><span>{s.about}</span><small>{busy === s.id ? 'Opening…' : `${s.kind}. ${s.source}.`}</small></button>)}</div>
}

export default function Home() {
  const { user } = useSession()
  const [audits, setAudits] = useState<AuditCard[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api.audits().then(setAudits, (e: Error) => setError(e.message)) }, [])
  const done = (audits ?? []).filter((a) => a.summary)
  const sum = (f: (a: AuditCard) => number) => done.reduce((n, a) => n + f(a), 0)
  const types: Record<string, number> = {}
  for (const a of done) for (const [k, v] of Object.entries(a.summary!.types)) types[k] = (types[k] ?? 0) + v
  const first = user?.guest ? '' : `, ${user?.name.split(' ')[0]}`
  return (
    <>
      <section className="welcome">
        <Stream count={7000} shift={[0.42, 0]} />
        <div><h1>{done.length ? `Welcome back${first}` : `Welcome${first}`}</h1><p>{done.length ? 'Got a new dataset or a score that looks too good? Check it before you trust it.' : 'Upload a table and find out if its columns give the answer away.'}</p><Link className="btn" to="/app/new">Start an audit</Link></div>
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      {user?.guest && <div className="guest"><span>You are working as a guest. Your audits are deleted after three days.</span><Link className="btn small" to="/register">Create account and keep them</Link></div>}
      {done.length > 0 && (
        <>
          <dl className="figures">
            <div><dt>Audits finished</dt><dd>{num(done.length)}</dd></div><div><dt>Columns checked</dt><dd>{num(sum((a) => a.summary!.columns))}</dd></div>
            <div><dt>Leaks found</dt><dd>{num(sum((a) => a.summary!.leaks))}</dd></div><div><dt>Average trust score</dt><dd>{Math.round(sum((a) => a.summary!.trust) / done.length)}</dd></div>
          </dl>
          <div className="wide">
            <section className="panel" aria-labelledby="h-r"><div className="panel-head"><h2 id="h-r">Recent audits</h2><Link className="btn quiet small" to="/app/audits">See all</Link></div>
              <ul className="audit-list short">{audits!.slice(0, 5).map((a) => <li key={a.id}><AuditMark a={a} /><AuditTitle a={a} /><span className="muted small extra">{auditText(a)}</span></li>)}</ul></section>
            <section className="panel" aria-labelledby="h-t"><h2 id="h-t">Leaks by type</h2>
              {Object.keys(types).length ? <Bars tone="leak" format={(n) => String(n)} rows={Object.entries(types).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} /> : <p className="muted">No leaks found so far.</p>}</section>
          </div>
        </>
      )}
      <section className="panel" aria-labelledby="h-s"><h2 id="h-s">{done.length ? 'Practise on a sample' : 'No file at hand? Start with a sample'}</h2><Samples /></section>
    </>
  )
}
