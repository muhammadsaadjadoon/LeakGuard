import { useEffect, useRef, useState } from 'react'
import { api, plural, show, type Audit, type Result } from '../api'
import { useSession } from '../session'
import { VerdictTag } from './ui'

/** Switch columns on and off. The honest score follows. */
export default function FixStudio({ a, r, m, onKeep, onDownloads }: { a: Audit; r: Result; m: string; onKeep: (k: string[]) => void; onDownloads: () => void }) {
  const { toast } = useSession()
  const saved = a.keep ?? r.keep
  const [keep, setKeep] = useState(saved)
  const [score, setScore] = useState<number | null>(r.scores.fixed?.score ?? null)
  const [wait, setWait] = useState(false)
  const [error, setError] = useState('')
  const [tries, setTries] = useState<{ text: string; score: number }[]>(r.scores.fixed ? [{ text: 'Suggested by the audit', score: r.scores.fixed.score }] : [])
  const last = useRef('')
  const key = keep.join('\u0000')
  const suggested = r.keep.join('\u0000')
  const started = useRef(false)

  useEffect(() => {
    if (!started.current) { started.current = true; if (key === suggested) return }
    if (!keep.length) return
    const c = new AbortController()
    const t = setTimeout(() => {
      api.score(a.id, keep, c.signal).then((x) => {
        setScore(x.score); setError(''); setWait(false)
        setTries((l) => [...l, { text: last.current || 'Your saved choice', score: x.score }].slice(-7))
      }, (e: Error) => { if (!c.signal.aborted) { setError(e.message); setWait(false) } })
    }, 500)
    return () => { clearTimeout(t); c.abort() }
    // The choice of columns is the only thing that starts a new score.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key, a.id])

  const choose = (next: string[]) => {
    setKeep(next)
    if (next.length) { setWait(true); return }
    setScore(null); setWait(false); setError('Keep at least one column.')
  }
  const flip = (name: string) => {
    const on = keep.includes(name)
    last.current = `${on ? 'Without' : 'With'} ${name}`
    choose(on ? keep.filter((k) => k !== name) : r.columns.map((c) => c.name).filter((c) => c === name || keep.includes(c)))
  }
  const risky = r.columns.filter((c) => c.suspect && keep.includes(c.name))
  const changed = key !== saved.join('\u0000')
  const save = async () => { try { onKeep((await api.changeAudit(a.id, { keep })).keep); toast('Choice saved. The downloads now use it.') } catch (e) { toast((e as Error).message, true) } }
  return (
    <div className="studio">
      <section className="panel" aria-labelledby="f-c">
        <div className="panel-head"><h2 id="f-c">Columns in your model</h2>{key !== suggested && <button className="btn quiet small" onClick={() => { last.current = 'Suggested by the audit'; choose(r.keep) }}>Use the suggestion</button>}</div>
        <ul className="toggles">{r.columns.map((c) => { const on = keep.includes(c.name); return <li key={c.name} className={on ? '' : 'off'}><button type="button" className="switch" role="switch" aria-checked={on} aria-label={`Use ${c.name}`} onClick={() => flip(c.name)} /><span className="name">{c.name}</span><VerdictTag verdict={c.verdict} /></li> })}</ul>
      </section>
      <section className="panel sticky" aria-labelledby="f-s">
        <h2 id="f-s">Honest {m}</h2>
        <p className={`huge ${wait ? 'wait' : ''}`} aria-live="polite" aria-busy={wait}>{show(score)}</p>
        <p className="muted">{wait ? 'Training on your choice…' : `${plural(keep.length, 'column')}. ${r.split_text}.`}</p>
        {error && <p className="error" role="alert">{error}</p>}
        {risky.length > 0 && <p className="error">Do not trust this score yet. {risky.map((c) => c.name).join(', ')} {risky.length === 1 ? 'gives' : 'give'} the target away. Keep {risky.length === 1 ? 'it' : 'them'} only if you are sure about the timing.</p>}
        <h3>What you tried</h3>
        <ul className="tries">{tries.map((t, i) => <li key={i}><span>{t.text}</span><b>{t.score.toFixed(3)}</b></li>)}</ul>
        <div className="row"><button className="btn" onClick={() => void save()} disabled={!changed || !keep.length || wait}>{changed ? 'Save this choice' : 'Saved'}</button><button className="btn quiet" onClick={onDownloads}>Go to downloads</button></div>
      </section>
    </div>
  )
}
