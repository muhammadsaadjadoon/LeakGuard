import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, metricName, num, show, type Audit } from '../api'
import { TrustRing } from '../components/charts'
import { VerdictTag } from '../components/ui'

export default function Compare() {
  const [params] = useSearchParams()
  const [pair, setPair] = useState<Audit[] | null>(null)
  const [error, setError] = useState('')
  const a = params.get('a') ?? '', b = params.get('b') ?? ''
  useEffect(() => { Promise.all([api.audit(a), api.audit(b)]).then(setPair, (e: Error) => setError(e.message)) }, [a, b])
  if (error || (pair && pair.some((x) => !x.result))) return <div className="panel"><div className="empty"><h1>Choose two finished audits</h1><p>{error || 'One of them is not finished.'}</p><Link className="btn" to="/app/audits">See your audits</Link></div></div>
  if (!pair) return <p className="loading" role="status">Opening both audits…</p>
  const [x, y] = pair
  const X = x.result!, Y = y.result!
  const rows: [string, string, string][] = [
    ['Target', X.target, Y.target], ['Rows', num(X.rows), num(Y.rows)], ['Columns', num(X.columns.length), num(Y.columns.length)], ['Leaks', num(X.leaks.length), num(Y.leaks.length)],
    ['Measure', metricName(X.metric), metricName(Y.metric)], ['In testing', show(X.scores.built?.score), show(Y.scores.built?.score)], ['In real use', show(X.scores.real?.score), show(Y.scores.real?.score)],
    ['After the fix', show(X.scores.fixed?.score), show(Y.scores.fixed?.score)], ['Tested by', X.split_text, Y.split_text],
  ]
  const verdict = (r: typeof X, n: string) => r.columns.find((c) => c.name === n)?.verdict
  const names = [...new Set([...X.columns, ...Y.columns].map((c) => c.name))]
  const differ = names.filter((n) => verdict(X, n) !== verdict(Y, n))
  return (
    <>
      <div className="head"><div><h1>Compare audits</h1>{X.metric !== Y.metric && <p>These audits use different measures, so their scores cannot be compared directly.</p>}</div></div>
      <div className="two">{pair.map((p, i) => <section className="panel" key={`${p.id}-${i}`} style={{ justifyItems: 'center', textAlign: 'center' }}><TrustRing score={p.result!.trust.score} size={160} /><h2 className="break"><Link to={`/app/audits/${p.id}`}>{p.name}</Link></h2></section>)}</div>
      <section className="panel" aria-label="Side by side"><div className="table-wrap"><table><thead><tr><th scope="col" /><th scope="col">{x.name}</th><th scope="col">{y.name}</th></tr></thead><tbody>{rows.map(([k, p, q]) => <tr key={k}><th scope="row">{k}</th><td>{p}</td><td>{q}</td></tr>)}</tbody></table></div></section>
      <section className="panel" aria-labelledby="cp-d"><h2 id="cp-d">Columns with a different result</h2>{differ.length ? <div className="table-wrap"><table><tbody>{differ.map((n) => <tr key={n}><th scope="row" className="break">{n}</th>{[X, Y].map((r, i) => { const v = verdict(r, n); return <td key={i}>{v ? <VerdictTag verdict={v} /> : <span className="muted">Not in this audit</span>}</td> })}</tr>)}</tbody></table></div> : <p className="muted">Every column has the same result in both.</p>}</section>
    </>
  )
}
