import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Download, FileText, Pencil, RefreshCw } from 'lucide-react'
import { api, metricName, num, plural, show, type Audit, type Result } from '../api'
import Columns, { ColumnDetail } from '../components/Columns'
import { Bars, LeakMap, TrustRing } from '../components/charts'
import FixStudio from '../components/FixStudio'
import Stream from '../components/Stream'
import { Dialog } from '../components/ui'
import { useSession } from '../session'

export function headline(r: Result): string {
  if (r.leaks.length) return r.leaks.length === 1 ? 'One column gives the answer away' : `${r.leaks.length} columns give the answer away`
  if (r.columns.some((c) => c.suspect)) return 'Some columns look like the answer'
  return r.columns.some((c) => c.verdict === 'review') ? 'No clear leak, but some columns need your eye' : 'No leaks found'
}
export function outcomeTitle(r: Result): string {
  if (r.task === 'regression') return `Average ${r.target}, by value`
  if (r.task === 'binary') return `Share of ${r.target} = ${r.classes[1]}, by value`
  return 'Share of the least common class, by value'
}

export default function AuditPage() {
  const { id = '' } = useParams()
  const { toast, refresh } = useSession()
  const [a, setA] = useState<Audit | null>(null)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    let timer = 0
    const get = () => api.audit(id).then((x) => { if (!alive.current) return; setA(x); if (x.status === 'running') timer = window.setTimeout(get, 500); else refresh() }, (e: Error) => { if (alive.current) setError(e.message) })
    void get()
    return () => { alive.current = false; clearTimeout(timer) }
  }, [id, refresh])

  if (error) return <div className="panel"><div className="empty"><h1>This audit cannot be opened</h1><p>{error}</p><Link className="btn" to="/app/audits">See your audits</Link></div></div>
  if (!a) return <p className="loading" role="status">Opening the audit…</p>
  if (a.status === 'running') return (
    <section className="running" aria-label="Audit in progress"><Stream count={13000} shift={[0, 0.16]} />
      <div><h1>{a.name}</h1><b>{a.progress}%</b><div className="progress" role="progressbar" aria-valuenow={a.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Audit progress"><i style={{ width: `${a.progress}%` }} /></div><p role="status">{a.step}</p></div></section>
  )
  if (a.status === 'failed' || !a.result) return (
    <div className="panel"><div className="empty"><h1>This audit did not finish</h1><p>{a.step}</p><div className="row"><button className="btn" onClick={() => { api.rerun(id).then(() => window.location.reload(), (e: Error) => toast(e.message, true)) }}><RefreshCw size={17} aria-hidden />Run it again</button><Link className="btn quiet" to="/app/new">Start a new audit</Link></div></div></div>
  )
  return (
    <>
      <div className="head"><div><h1 className="break">{a.name}</h1><p>{a.file}, {num(a.result.rows)} rows. Predicting {a.result.target}.</p></div>
        <div className="row"><button className="btn quiet small" onClick={() => setRenaming(true)}><Pencil size={16} aria-hidden />Rename</button><Link className="btn quiet small" to={`/app/audits/${id}/report`}><FileText size={16} aria-hidden />Report</Link></div></div>
      <Finished a={a} r={a.result} onKeep={(keep) => setA({ ...a, keep })} />
      {renaming && <Rename name={a.name} onClose={() => setRenaming(false)} onSave={async (name) => { try { const r = await api.changeAudit(id, { name }); setA({ ...a, name: r.name }); setRenaming(false); toast('Audit renamed') } catch (e) { toast((e as Error).message, true) } }} />}
    </>
  )
}

function Rename({ name, onClose, onSave }: { name: string; onClose: () => void; onSave: (n: string) => Promise<void> }) {
  const [v, setV] = useState(name)
  return <Dialog title="Rename audit" onClose={onClose}><form className="stack" onSubmit={(e) => { e.preventDefault(); void onSave(v) }}><h2>Rename audit</h2><label className="field">Name<input value={v} maxLength={120} required onChange={(e) => setV(e.target.value)} /></label><button className="btn" disabled={!v.trim()}>Save name</button></form></Dialog>
}

const TABS = [['overview', 'Overview'], ['columns', 'Columns'], ['fix', 'Fix studio'], ['export', 'Downloads']] as const

function Finished({ a, r, onKeep }: { a: Audit; r: Result; onKeep: (k: string[]) => void }) {
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab')! : 'overview'
  const set = (k: string, v: string | null) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p }, { replace: true })
  const open = r.columns.find((c) => c.name === params.get('column'))
  const m = metricName(r.metric)
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Audit">{TABS.map(([k, t]) => <button key={k} role="tab" id={`t-${k}`} aria-selected={tab === k} aria-controls="tab-body" onClick={() => set('tab', k === 'overview' ? null : k)}>{t}</button>)}</div>
      <div id="tab-body" role="tabpanel" aria-labelledby={`t-${tab}`} style={{ display: 'grid', gap: 22, gridTemplateColumns: 'minmax(0, 1fr)' }}>
        {tab === 'overview' && <Overview r={r} m={m} onOpen={(n) => set('column', n)} onFix={() => set('tab', 'fix')} />}
        {tab === 'columns' && <section className="panel" aria-label="Columns"><Columns columns={r.columns} metric={m} onOpen={(n) => set('column', n)} /></section>}
        {tab === 'fix' && <FixStudio a={a} r={r} m={m} onKeep={onKeep} onDownloads={() => set('tab', 'export')} />}
        {tab === 'export' && <Exports a={a} />}
      </div>
      {open && <ColumnDetail key={open.name} column={open} outcome={outcomeTitle(r)} task={r.task} onClose={() => set('column', null)} />}
    </>
  )
}

function Overview({ r, m, onOpen, onFix }: { r: Result; m: string; onOpen: (n: string) => void; onFix: () => void }) {
  const { built, real, fixed } = r.scores
  const lost = built && fixed ? built.score - fixed.score : 0
  return (
    <>
      <section className="panel verdict" aria-label="Verdict"><TrustRing score={r.trust.score} size={196} />
        <div><h2>{headline(r)}</h2>
          <p>{r.columns.some((c) => c.suspect) ? `A model trained on this table looks better than it is.${lost > 0.02 ? ` Its ${m} drops from ${show(built?.score)} to ${show(fixed?.score)} once the leaks are gone.` : ''}` : 'The checks found nothing that clearly comes from the future.'}</p>
          <ul className="points" aria-label="How the trust score is made"><li><span>Starting score</span><span>100</span></li>{r.trust.parts.filter((p) => p.points).map((p) => <li key={p.label}><span>{p.label}</span><span>{p.points}</span></li>)}</ul></div></section>
      <section className="panel" aria-labelledby="o-s"><h2 id="o-s">What the model promises, and what it delivers</h2>
        <div className="three-scores">
          <div><h3>In testing</h3><b className={r.columns.some((c) => c.suspect) ? 'leak-t' : ''}>{show(built?.score)}</b><p>Every column, shuffled rows. This is what most people report.</p></div>
          <div><h3>In real use</h3><b className={r.columns.some((c) => c.suspect) ? 'leak-t' : ''}>{show(real?.score)}</b><p>The same model, with the leaking cells still empty.</p></div>
          <div><h3>After the fix</h3><b className="clean-t">{show(fixed?.score)}</b><p>Only the columns you can trust. {r.split_text}.</p></div>
        </div>
        <p className="muted small">{r.metric === 'auc' ? 'AUC: 0.5 is a coin flip, 1.0 is perfect.' : 'R²: 0 is no better than the average, 1.0 is perfect.'} Models were trained on {num(r.rows_modelled)} rows.{r.notes.length > 0 && ` ${r.notes.join(' ')}`}</p></section>
      <div className="wide">
        <section className="panel" aria-labelledby="o-m"><h2 id="o-m">Leak map</h2><LeakMap columns={r.columns} target={r.target} metric={m} onOpen={onOpen} /></section>
        <section className="panel" aria-labelledby="o-a"><h2 id="o-a">What to do next</h2>
          <ol className="todo">{r.actions.map((x) => <li key={x.title}><h3>{x.title}</h3>{x.columns.length > 0 && <div className="names">{x.columns.map((c) => <span key={c}>{c}</span>)}</div>}<p>{x.text}</p></li>)}</ol><button className="btn" onClick={onFix}>Open the fix studio</button></section>
      </div>
      <div className="two">
        <section className="panel" aria-labelledby="o-t"><h2 id="o-t">Your target: {r.target}</h2><Bars format={num} rows={r.outcome.map((o) => ({ label: o.label, value: o.rows }))} /></section>
        <section className="panel" aria-labelledby="o-r"><h2 id="o-r">Rows</h2>
          <ul className="todo">
            <li><h3>{r.row_checks.copies ? plural(r.row_checks.copies, 'repeated row') : 'No repeated rows'}</h3><p>{r.row_checks.copies ? `After a normal shuffle, ${r.row_checks.shared_after_shuffle_pct}% of the test rows also sit in the training data.` : 'No row repeats the inputs of another row.'}</p></li>
            {r.row_checks.groups_shared_pct !== null && <li><h3>{r.row_checks.groups_shared_pct}% of test rows belong to a known {r.group}</h3><p>That is fine if you will predict for the same {r.group} again. If you will only see new ones, leave time empty and let the audit split by group.</p></li>}
            <li><h3>{r.split_text}</h3><p>This is how the score after the fix was measured.</p></li>
          </ul></section>
      </div>
    </>
  )
}

function Exports({ a }: { a: Audit }) {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  useEffect(() => { fetch(`/api/audits/${a.id}/train_clean.py`).then((r) => (r.ok ? r.text() : '')).then(setCode, () => undefined) }, [a.id, a.keep])
  return (
    <>
      <div className="three">
        <section className="panel"><h2>Clean data</h2><p className="muted">Your rows with only the {plural(a.keep?.length ?? 0, 'column')} you kept, plus target, time and group.</p><a className="btn" href={`/api/audits/${a.id}/clean.csv`} download><Download size={17} aria-hidden />Download CSV</a></section>
        <section className="panel"><h2>Training script</h2><p className="muted">A complete scikit-learn pipeline with the honest split. Put it next to your original file.</p><a className="btn" href={`/api/audits/${a.id}/train_clean.py`} download><Download size={17} aria-hidden />Download Python</a></section>
        <section className="panel"><h2>Report</h2><p className="muted">A page for your team or teacher. Print it, or save it as a PDF.</p><button className="btn" onClick={() => navigate(`/app/audits/${a.id}/report`)}><FileText size={17} aria-hidden />Open report</button></section>
      </div>
      {code && <section className="panel" aria-labelledby="e-c"><h2 id="e-c">train_clean.py</h2><pre className="tall" tabIndex={0}><code>{code}</code></pre></section>}
    </>
  )
}
