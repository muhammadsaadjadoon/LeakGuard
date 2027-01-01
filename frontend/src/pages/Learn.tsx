import { useState } from 'react'

interface Leak { id: string; name: string; story: string; head: string[]; rows: string[][]; bad: number[]; fix: string; code: string }
const LEAKS: Leak[] = [
  { id: 'answer', name: 'Answer in the inputs', story: 'You predict whether a loan is repaid. One column is “collection agency”. It is only filled in for loans that were not repaid, so it is the answer in other words.', head: ['income', 'loan', 'collection_agency', 'repaid'], rows: [['42,000', '9,000', 'none', 'Yes'], ['31,000', '7,500', 'Agency B', 'No'], ['58,000', '12,000', 'none', 'Yes']], bad: [2], fix: 'Remove the column. No setting or model can make it safe.', code: 'X = df.drop(columns=["repaid", "collection_agency"])' },
  { id: 'late', name: 'Known too late', story: 'You predict on the day a customer signs up. “Total visits” is counted over the whole year after that. In real use the cell is still empty.', head: ['signed_up', 'plan', 'total_visits', 'stayed'], rows: [['3 Jan', 'Basic', '2', 'No'], ['4 Jan', 'Plus', '148', 'Yes'], ['9 Jan', 'Basic', '95', 'Yes']], bad: [2], fix: 'Write down when each column is recorded. Keep only what exists at the moment of the prediction.', code: 'known_at_signup = ["plan", "country", "device"]\nX = df[known_at_signup]' },
  { id: 'average', name: 'Averages from the future', story: '“Average rating of this shop” was computed over the full table, before the split. Each row now contains a little of its own answer and of everything that came later.', head: ['date', 'shop', 'shop_average', 'rating'], rows: [['1 Mar', 'A', '3.5', '5'], ['2 Mar', 'A', '3.5', '2'], ['1 Mar', 'B', '4.0', '4']], bad: [2], fix: 'For each row, use only the rows before it.', code: 'df = df.sort_values("date")\ndf["shop_average"] = (df.groupby("shop")["rating"]\n    .transform(lambda s: s.shift().expanding().mean()))' },
  { id: 'gap', name: 'Telling gaps', story: '“Refund date” is empty unless a refund happened. Even without reading the date, the model learns from the empty cell.', head: ['order', 'amount', 'refund_date', 'refunded'], rows: [['A-1', '20', 'empty', 'No'], ['A-2', '75', '12 May', 'Yes'], ['A-3', '18', 'empty', 'No']], bad: [2], fix: 'Remove the column. Filling the gaps with an average does not help, because the pattern stays.', code: 'X = df.drop(columns=["refunded", "refund_date"])' },
  { id: 'shuffle', name: 'Shuffled time', story: 'The rows have dates, but the split is random. The model trains on June to predict May, which nobody can do in real life.', head: ['date', 'sales', 'part'], rows: [['May', '120', 'test'], ['June', '180', 'train'], ['July', '175', 'test']], bad: [2], fix: 'Cut the timeline once. Train on the left, test on the right.', code: 'df = df.sort_values("date")\ncut = int(len(df) * 0.7)\ntrain, test = df.iloc[:cut], df.iloc[cut:]' },
  { id: 'copies', name: 'Copies on both sides', story: 'The same row, or the same patient, is in training and in testing. The model only has to remember it.', head: ['patient', 'scan', 'part'], rows: [['P-07', 'scan 1', 'train'], ['P-07', 'scan 2', 'test'], ['P-11', 'scan 1', 'train']], bad: [0], fix: 'Remove exact copies. Keep everything that belongs together on one side.', code: 'from sklearn.model_selection import GroupKFold\n\nparts = GroupKFold(5).split(X, y, groups=df["patient"])' },
  { id: 'prepare', name: 'Prepared before the split', story: 'Scaling, filling gaps or choosing columns on the full table lets the test rows influence the training. The effect is often small, and it is still a leak.', head: ['step', 'learns from', 'result'], rows: [['fit scaler', 'all rows', 'leak'], ['split', '', ''], ['train model', 'training rows', '']], bad: [2], fix: 'Put every step that learns something into one pipeline.', code: 'from sklearn.pipeline import make_pipeline\nfrom sklearn.preprocessing import StandardScaler\n\nmodel = make_pipeline(StandardScaler(), LogisticRegression())\nmodel.fit(X_train, y_train)' },
]

export default function Learn() {
  const [id, setId] = useState('answer')
  const x = LEAKS.find((l) => l.id === id)!
  return (
    <>
      <div className="head"><div><h1>Leak library</h1><p>Seven ways the answer gets into the inputs, and how to close each one.</p></div></div>
      <div className="learn">
        <div className="learn-nav" role="tablist" aria-label="Leaks" aria-orientation="vertical">{LEAKS.map((l) => <button key={l.id} role="tab" id={`l-${l.id}`} aria-selected={l.id === id} aria-controls="leak" onClick={() => setId(l.id)}>{l.name}</button>)}</div>
        <section className="panel" id="leak" role="tabpanel" aria-labelledby={`l-${id}`}>
          <h2>{x.name}</h2><p>{x.story}</p>
          <div className="table-wrap"><table><thead><tr>{x.head.map((h, i) => <th key={h} scope="col" className={x.bad.includes(i) ? 'cell-leak' : ''}>{h}</th>)}</tr></thead><tbody>{x.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={x.bad.includes(j) ? 'cell-leak' : ''}>{v}</td>)}</tr>)}</tbody></table></div>
          <h3>How to fix it</h3><p>{x.fix}</p><pre tabIndex={0}><code>{x.code}</code></pre>
        </section>
      </div>
    </>
  )
}
