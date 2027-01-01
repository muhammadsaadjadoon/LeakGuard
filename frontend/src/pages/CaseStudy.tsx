import { useEffect, useState } from 'react'
import { api, num, type CaseStudy as Study, type Column } from '../api'
import { ColumnDetail } from '../components/Columns'
import { DotScale, RocChart } from '../components/charts'
import { Segmented } from '../components/ui'

const STAGES = [['filing', 'Customer files'], ['routing', 'Sent to the company'], ['reply', 'Company replies'], ['publication', 'Text is published']]

export default function CaseStudy() {
  const [s, setS] = useState<Study | null>(null)
  const [error, setError] = useState('')
  const [id, setId] = useState<'target_monetary_relief' | 'target_untimely'>('target_monetary_relief')
  const [open, setOpen] = useState<Column | null>(null)
  useEffect(() => { api.caseStudy().then(setS, (e: Error) => setError(e.message)) }, [])
  if (error) return <p className="error" role="alert">{error}</p>
  if (!s) return <p className="loading" role="status">Opening the case study…</p>
  const t = s.targets[id]
  const [first, late, back, honest] = t.steps
  const leaks = t.columns.filter((c) => c.verdict === 'leak')
  const missed = leaks.filter((c) => c.statistics_only === 'clean').length
  const chip = (c: Column) => <li key={c.name}><button type="button" className={`chip ${c.verdict}`} onClick={() => setOpen(c)}>{c.name}</button></li>
  const parts: [string, number, string][] = [
    ['Late columns', first.auc - late.auc, 'They were written after the prediction.'], ['Averages that include the future', late.auc - back.auc, 'A small number that is easy to miss.'],
    ['Shuffled split', back.auc - honest.auc, 'This step also moves the test to newer complaints, so part of it is a real change over time.']]
  const most = Math.max(...parts.map((p) => p[1]))
  return (
    <>
      <div className="head"><div><h1>Case study: {num(s.dataset.rows)} bank complaints</h1><p>Real complaints about {num(s.dataset.companies)} US companies, {s.dataset.start.slice(0, 4)} to {s.dataset.end.slice(0, 4)}. {t.question}</p></div>
        <Segmented label="Question" value={id} onChange={setId} options={[{ value: 'target_monetary_relief', label: 'Money back' }, { value: 'target_untimely', label: 'Late reply' }]} /></div>
      <section className="panel" aria-label="Scores"><div className="three-scores">
        <div><h3>In testing</h3><b className="leak-t">{first.auc.toFixed(3)}</b><p>All {first.columns} columns, shuffled rows.</p></div>
        <div><h3>In real use</h3><b className="leak-t">{t.production.auc.toFixed(3)}</b><p>The late columns are still empty. A coin flip scores 0.5.</p></div>
        <div><h3>After the fix</h3><b className="clean-t">{honest.auc.toFixed(3)}</b><p>{honest.columns} columns, tested on {num(honest.test_rows)} newer complaints.</p></div></div></section>
      <section className="panel" aria-labelledby="c-m"><h2 id="c-m">When does each column become known?</h2>
        <div className="lane">{STAGES.map(([k, title]) => <div key={k} className={`stage ${k}`}><h3>{title}</h3><ul>{t.columns.filter((c) => c.stage === k).map(chip)}</ul></div>)}<div className="now"><span>Prediction is made here</span></div></div>
        <div className="alltime"><h3>Computed over all rows, past and future</h3><ul>{t.columns.filter((c) => c.stage === 'all_time').map(chip)}</ul></div>
        <p>{missed} of the {leaks.length} leaks look normal to every statistical check. Only the question “when is this filled in?” caught them.</p></section>
      <div className="two">
        <section className="panel" aria-labelledby="c-s"><h2 id="c-s">One leak removed at a time</h2>
          <DotScale min={0.5} max={1} ticks={[{ at: 0.5, label: '0.5 coin flip' }, { at: 1, label: '1.0' }]} rows={[
            { label: 'First version', note: 'In testing', value: first.auc, tone: 'leak' }, { label: 'First version, released', note: 'In real use', value: t.production.auc, tone: 'leak' },
            { label: 'Late columns removed', value: late.auc, low: late.auc_low, high: late.auc_high, tone: 'mid' }, { label: 'Look-back averages', value: back.auc, low: back.auc_low, high: back.auc_high, tone: 'mid' },
            { label: 'Split by time', note: 'Fixed version', value: honest.auc, low: honest.auc_low, high: honest.auc_high, tone: 'clean' }]} />
          <ul className="todo">{parts.map(([label, d, note]) => <li key={label}><h3>{label}: {d.toFixed(3)} AUC</h3><p>{d === most && 'The largest part. '}{note}</p></li>)}</ul></section>
        <section className="panel" aria-labelledby="c-r"><h2 id="c-r">Real cases found for each false alarm</h2>
          <RocChart curves={[{ name: 'In testing', tone: 'leak', points: t.roc.leaky }, { name: 'In real use', tone: 'leak', dash: true, points: t.production.roc }, { name: 'After the fix', tone: 'clean', points: t.roc.honest }]} />
          <h3>How the split was made honest</h3><p className="muted">Training ends on {t.split.train_end} and testing starts on {t.split.test_start}. The {num(t.split.embargoed)} rows in between are left out, because their outcome was not final yet. {num(t.split.overlap.random.rows)} test rows shared a copied text with training before the fix, and {t.split.overlap.honest.rows || 'none'} after it.</p></section>
      </div>
      <p className="muted small">Source: Consumer Financial Protection Bureau, Consumer Complaint Database, file of 31 December 2026. Complaints do not represent all bank customers. The two all-time averages were added on purpose to study that mistake.</p>
      {open && <ColumnDetail key={open.name} column={open} outcome={`${t.label}, by value`} task="binary" onClose={() => setOpen(null)} />}
    </>
  )
}
