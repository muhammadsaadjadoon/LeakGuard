import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, num, type Dataset, type When } from '../api'
import Drop from '../components/Drop'
import { Hint } from '../components/ui'
import { useSession } from '../session'
import { Samples } from './Home'

const pretty = (file: string) => file.replace(/\.[^.]+$/, '').replaceAll(/[_-]+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase()).slice(0, 100) || 'My audit'

export default function NewAudit() {
  const given = useLocation().state as { dataset?: Dataset; title?: string } | null
  return <Wizard key={given?.dataset?.id ?? 'empty'} given={given?.dataset ?? null} title={given?.title} />
}

function Wizard({ given, title }: { given: Dataset | null; title?: string }) {
  const { refresh } = useSession()
  const navigate = useNavigate()
  const [data, setData] = useState(given)
  const [step, setStep] = useState(given ? 1 : 0)
  const [name, setName] = useState(title ?? '')
  const [pick, setPick] = useState({ target: given?.suggested.target ?? '', time: given?.suggested.time ?? '', group: given?.suggested.group ?? '' })
  const [answers, setAnswers] = useState<Record<string, When>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const upload = async (f: File) => {
    setBusy(true); setError('')
    try {
      const d = await api.upload(f)
      setData(d); setName(pretty(d.name)); setAnswers({}); setStep(1)
      setPick({ target: d.suggested.target ?? '', time: d.suggested.time ?? '', group: d.suggested.group ?? '' })
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const run = async () => {
    setBusy(true); setError('')
    try {
      const known = Object.fromEntries(Object.entries(answers).filter(([k, v]) => v !== 'unsure' && inputs.some((c) => c.name === k)))
      const a = await api.newAudit({ dataset_id: data!.id, name, target: pick.target, time: pick.time || null, group: pick.group || null, answers: known })
      refresh()
      navigate(`/app/audits/${a.id}`)
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  const inputs = data?.columns.filter((c) => ![pick.target, pick.time, pick.group].includes(c.name)) ?? []
  const clash = [pick.target, pick.time, pick.group].filter(Boolean)
  const same = new Set(clash).size < clash.length
  const select = (key: 'target' | 'time' | 'group', label: string, help: string, names: string[], optional: boolean) => (
    <label className="field">{label}<select value={pick[key]} onChange={(e) => setPick({ ...pick, [key]: e.target.value })}>{(optional || !pick[key]) && <option value="">{optional ? 'None' : 'Choose a column'}</option>}{names.map((n) => <option key={n}>{n}</option>)}</select><small>{help}</small></label>
  )
  const target = data?.columns.find((c) => c.name === pick.target)
  const all = (w: When) => setAnswers(Object.fromEntries(inputs.map((c) => [c.name, answers[c.name] === 'after' ? 'after' : c.maybe_late ? answers[c.name] ?? 'unsure' : w])))
  return (
    <>
      <div className="head"><div><h1>New audit</h1>{data && step > 0 && <p>{data.name}, {num(data.rows)} rows and {data.columns.length} columns</p>}</div>{step > 0 && <button className="btn quiet small" onClick={() => { setStep(0); setData(null); setError('') }}>Use another file</button>}</div>
      <ol className="stepper" aria-label="Progress">{['Upload', 'Set up', 'Timing'].map((s, i) => <li key={s} className={i === step ? 'on' : i < step ? 'past' : ''} aria-current={i === step ? 'step' : undefined}>{s}</li>)}</ol>
      {error && <p className="error" role="alert">{error}</p>}

      {step === 0 && <>
        <Drop title="Drop your table here" text="CSV, Excel or Parquet, up to 100 MB. It needs one column to predict." button="Choose a file" onFile={(f) => void upload(f)} busy={busy} />
        <section className="panel" aria-labelledby="n-s"><h2 id="n-s">Or open a sample</h2><Samples /></section>
      </>}

      {step === 1 && data && <>
        <section className="panel" aria-labelledby="n-1"><h2 id="n-1">What do you want to predict?</h2>
          <div className="three">
            {select('target', 'Target', target ? (target.unique === 2 ? 'Two outcomes. The audit measures AUC.' : target.kind === 'number' && target.unique > 20 ? 'A number. The audit measures R².' : `${target.unique} classes. The audit measures AUC.`) : 'The column your model should predict.', data.columns.filter((c) => c.can_be_target).map((c) => c.name), false)}
            {select('time', 'Time of the prediction', 'Lets the audit train on the past and test on the future.', data.columns.filter((c) => c.can_be_time).map((c) => c.name), true)}
            {select('group', 'Group', 'Such as customer or company. Finds averages from the future.', data.columns.filter((c) => c.can_be_group).map((c) => c.name), true)}
          </div>
          <label className="field" style={{ maxWidth: 420 }}>Audit name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
          {same && <p className="error">Target, time and group must be three different columns.</p>}
          <button className="btn" onClick={() => setStep(2)} disabled={!pick.target || same || !name.trim()}>Continue</button>
        </section>
        <section className="panel" aria-labelledby="n-p"><h2 id="n-p">First rows</h2><div className="table-wrap"><table className="peek"><thead><tr>{data.columns.map((c) => <th key={c.name} scope="col">{c.name}</th>)}</tr></thead><tbody>{data.preview.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v ?? <span className="muted">empty</span>}</td>)}</tr>)}</tbody></table></div></section>
      </>}

      {step === 2 && data && (
        <section className="panel" aria-labelledby="n-2">
          <div className="panel-head"><h2 id="n-2">When is each column filled in?</h2><button className="btn quiet small" onClick={() => all('before')}>Mark the rest as before</button></div>
          <p className="muted">Picture the moment you make a prediction. Is this cell already filled in? This is the one check that statistics cannot do for you. Leave it on “Not sure” if you do not know.</p>
          <ul className="timing">{inputs.map((c) => {
            const v = answers[c.name] ?? 'unsure'
            return <li key={c.name}><div><b>{c.name}</b>{c.maybe_late && v === 'unsure' ? <small className="late">The name sounds like something that is filled in later.</small> : <small>{c.kind === 'category' ? `${num(c.unique)} values` : c.kind === 'number' ? 'Number' : c.kind === 'date' ? 'Date' : 'Free text'}{c.missing_pct > 0 && `, ${c.missing_pct}% empty`}</small>}</div>
              <div className="when" role="group" aria-label={`When is ${c.name} filled in?`}>{([['before', 'Before'], ['after', 'After'], ['unsure', 'Not sure']] as const).map(([k, t]) => <button key={k} type="button" className={k} aria-pressed={v === k} onClick={() => setAnswers({ ...answers, [c.name]: k })}>{t}</button>)}</div></li>
          })}</ul>
          <div className="row"><button className="btn" onClick={() => void run()} disabled={busy || !inputs.length}>{busy ? 'Starting…' : 'Run the audit'}</button><button className="btn quiet" onClick={() => setStep(1)}>Back</button></div>
          <Hint>Your file stays on this computer. It is deleted together with the audit.</Hint>
        </section>
      )}
    </>
  )
}
