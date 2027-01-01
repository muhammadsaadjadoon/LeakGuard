import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Printer } from 'lucide-react'
import { api, metricName, num, show, type Audit } from '../api'
import { TrustRing } from '../components/charts'
import { VerdictTag } from '../components/ui'
import { useSession } from '../session'
import { headline } from './Audit'

export default function Report() {
  const { id = '' } = useParams()
  const { user } = useSession()
  const [a, setA] = useState<Audit | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api.audit(id).then((x) => { setA(x); document.title = `${x.name} | LeakGuard report` }, (e: Error) => setError(e.message)) }, [id])
  if (error) return <p className="error" role="alert">{error}</p>
  if (!a) return <p className="loading" role="status">Writing the report…</p>
  const r = a.result
  if (!r) return <p className="loading">This audit is not finished. <Link to={`/app/audits/${id}`}>Open it</Link></p>
  const m = metricName(r.metric)
  const kept = a.keep ?? r.keep
  return (
    <>
      <div className="paper-bar"><Link className="btn quiet" to={`/app/audits/${id}`}><ArrowLeft size={17} aria-hidden />Back to the audit</Link><button className="btn" onClick={() => window.print()}><Printer size={17} aria-hidden />Print or save as PDF</button></div>
      <main className="paper">
        <div className="paper-head"><span className="brand"><img src="/logo.svg" alt="" width="38" height="38" />LeakGuard</span><span className="small muted">{user && !user.guest && `${user.name}, `}{new Date(a.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span></div>
        <section className="verdict"><TrustRing score={r.trust.score} size={140} /><div><h1 className="break">{a.name}</h1><p><b>{headline(r)}.</b> The table {a.file} has {num(r.rows)} rows and {r.columns.length} input columns. The target is {r.target}.</p></div></section>
        <section><h2>Scores</h2><table><thead><tr><th scope="col">Situation</th><th scope="col">How it was measured</th><th scope="col" className="r">{m}</th></tr></thead><tbody>
          <tr><th scope="row">In testing</th><td>All columns, shuffled rows</td><td className="r">{show(r.scores.built?.score)}</td></tr>
          <tr><th scope="row">In real use</th><td>The same columns, with leaking cells still empty</td><td className="r">{show(r.scores.real?.score)}</td></tr>
          <tr><th scope="row">Leaks removed</th><td>Trusted columns, shuffled rows</td><td className="r">{show(r.scores.cleaned?.score)}</td></tr>
          <tr><th scope="row">After the fix</th><td>Trusted columns. {r.split_text}</td><td className="r">{show(r.scores.fixed?.score)}</td></tr></tbody></table>
          <p className="small muted">{r.metric === 'auc' ? 'AUC: 0.5 is a coin flip, 1.0 is perfect.' : 'R²: 0 is no better than the average, 1.0 is perfect.'} “After the fix” uses the columns suggested by the audit.</p></section>
        <section><h2>What to do</h2><ol className="todo">{r.actions.map((x) => <li key={x.title}><h3>{x.title}</h3>{x.columns.length > 0 && <p className="break">{x.columns.join(', ')}</p>}<p>{x.text}</p></li>)}</ol></section>
        <section><h2>Every column</h2><table><thead><tr><th scope="col">Column</th><th scope="col">Result</th><th scope="col">Why</th><th scope="col">In your model</th><th scope="col" className="r">{m} alone</th></tr></thead><tbody>{r.columns.map((c) => <tr key={c.name}><th scope="row" className="break">{c.name}</th><td><VerdictTag verdict={c.verdict} /></td><td>{c.leak_type ?? 'No problem found'}</td><td>{kept.includes(c.name) ? 'Kept' : 'Removed'}</td><td className="r">{c.score.toFixed(3)}</td></tr>)}</tbody></table></section>
        <section><h2>Limits</h2><p className="small muted">The checks cannot know when a column is recorded unless someone answers that question. {(() => { const n = r.columns.filter((c) => c.when === 'unsure').length; return n ? `For ${n} of ${r.columns.length} columns, nobody has confirmed the timing.` : 'The timing of every column was confirmed by the user.' })()} Scores come from models trained on {num(r.rows_modelled)} rows with standard settings.</p></section>
      </main>
    </>
  )
}
