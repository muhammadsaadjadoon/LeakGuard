import { useState } from 'react'
import { api, num, plural, type SplitReport } from '../api'
import Drop from '../components/Drop'
import { Hint } from '../components/ui'

export default function SplitCheck() {
  const [train, setTrain] = useState<File | null>(null)
  const [test, setTest] = useState<File | null>(null)
  const [r, setR] = useState<SplitReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async () => {
    setBusy(true); setError(''); setR(null)
    try { setR(await api.splitCheck(train!, test!)) } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const slot = (label: string, f: File | null, set: (f: File) => void, id: string) => <Drop compact testId={id} title={label} text={f ? <b className="break">{f.name}</b> : 'CSV, Excel or Parquet'} button={f ? 'Choose another file' : 'Choose a file'} onFile={(x) => { set(x); setR(null) }} busy={busy} />
  return (
    <>
      <div className="head"><div><h1>Split checker</h1><p>Already split your data? Upload both files and see if the test set is really new to the model.</p></div></div>
      <div className="two">{slot('Training file', train, setTrain, 'train')}{slot('Test file', test, setTest, 'test')}</div>
      <div className="row"><button className="btn" onClick={() => void run()} disabled={!train || !test || busy}>{busy ? 'Comparing…' : 'Compare the files'}</button><Hint>Nothing is saved.</Hint></div>
      {error && <p className="error" role="alert">{error}</p>}
      {r && <>
        <section className="panel" aria-labelledby="s-v"><h2 id="s-v">{r.problems ? `${plural(r.problems, 'problem')} found` : 'This split looks honest'}</h2>
          <ul className="todo">
            <li><h3>{r.copies ? `${num(r.copies)} test rows are copies of training rows` : 'No copied rows'}</h3><p>{r.copies ? `That is ${r.copies_pct}% of the test file. The model has already seen their answers. Remove them from one of the files.` : `All ${num(r.test_rows)} test rows are new.`}</p></li>
            {r.ids.map((i) => <li key={i.column}><h3>{i.shared ? `${num(i.shared)} test rows share a ${i.column} with training` : `No shared ${i.column}`}</h3><p>{i.shared ? `${i.pct}% of the test rows. If this ID stands for a person or a thing, the model may simply recognise it. Split by ${i.column} instead.` : 'Every value in the test file is new.'}</p></li>)}
            {r.times.map((t) => <li key={t.column}><h3>{t.train_after_test_start_pct ? `${t.column}: ${t.train_after_test_start_pct}% of the training rows are not older than the test period` : `${t.column} is in the right order`}</h3><p>Training runs from {t.train_start} to {t.train_end}, testing from {t.test_start} to {t.test_end}.{t.train_after_test_start_pct > 0 && ' Move the cut so that all training rows come first.'}</p></li>)}
            {(r.only_train.length > 0 || r.only_test.length > 0) && <li><h3>The columns are not the same</h3><p className="break">{r.only_train.length > 0 && `Only in training: ${r.only_train.join(', ')}. `}{r.only_test.length > 0 && `Only in testing: ${r.only_test.join(', ')}.`}</p></li>}
          </ul></section>
        {r.examples.length > 0 && <section className="panel" aria-labelledby="s-e"><h2 id="s-e">Some of the copied rows</h2><div className="table-wrap"><table className="peek"><thead><tr>{r.example_columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead><tbody>{r.examples.map((x, i) => <tr key={i}>{x.map((v, j) => <td key={j}>{v ?? <span className="muted">empty</span>}</td>)}</tr>)}</tbody></table></div></section>}
      </>}
    </>
  )
}
