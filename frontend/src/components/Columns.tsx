import { useState } from 'react'
import { Search } from 'lucide-react'
import { num, type Column, type Task, type Verdict } from '../api'
import { Bars } from './charts'
import { Dialog, Segmented, StatusIcon, VerdictTag } from './ui'

export const CHECK_NAMES: Record<string, string> = {
  availability: 'Known in time', single_power: 'Too good alone', pure_values: 'Gives the answer away', missing_signal: 'Telling gaps',
  frozen_average: 'Average from the future', dated_later: 'Dated later', id_like: 'Hidden row number',
}

export function ColumnDetail({ column, outcome, task, onClose }: { column: Column; outcome: string; task: Task; onClose: () => void }) {
  const f = task === 'regression' ? (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 4 }) : (n: number) => `${(n * 100).toFixed(1)}%`
  return (
    <Dialog side title={column.name} onClose={onClose}>
      <VerdictTag verdict={column.verdict} />
      <h2 className="break">{column.name}</h2>
      {column.leak_type && <p><b>{column.leak_type}.</b> {column.fix}</p>}
      <p className="muted">{num(column.unique)} different values, {column.missing_pct}% empty</p>
      <h3>What the checks found</h3>
      <ul className="findings">{column.findings.map((x) => <li key={x.check}><StatusIcon status={x.status} /><div><b>{CHECK_NAMES[x.check]}</b><p>{x.message}</p></div></li>)}</ul>
      <h3>{outcome}</h3>
      <Bars tone={column.verdict === 'leak' ? 'leak' : column.verdict === 'review' ? 'mid' : 'clean'} format={f} rows={column.profile.map((p) => ({ label: p.value, note: `${num(p.rows)} rows`, value: p.mean }))} />
    </Dialog>
  )
}

export default function Columns({ columns, metric, onOpen }: { columns: Column[]; metric: string; onOpen: (name: string) => void }) {
  const [filter, setFilter] = useState<'all' | Verdict>('all')
  const [query, setQuery] = useState('')
  const count = (v: Verdict) => columns.filter((c) => c.verdict === v).length
  const shown = columns.filter((c) => (filter === 'all' || c.verdict === filter) && c.name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <div className="toolbar">
        <Segmented label="Show" value={filter} onChange={setFilter} options={[
          { value: 'all', label: `All ${columns.length}` }, { value: 'leak', label: `Leaks ${count('leak')}` }, { value: 'review', label: `Review ${count('review')}` }, { value: 'clean', label: `Clean ${count('clean')}` }]} />
        <label className="search"><Search size={16} aria-hidden /><span className="sr">Find a column</span><input type="search" placeholder="Find a column" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      </div>
      <div className="table-wrap">
        <table className="rows">
          <thead><tr><th scope="col">Column</th><th scope="col">Result</th><th scope="col">Why</th><th scope="col" className="r">{metric} alone</th></tr></thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.name} onClick={() => onOpen(c.name)}>
                <td><button type="button" className="link" onClick={(e) => { e.stopPropagation(); onOpen(c.name) }}>{c.name}</button></td>
                <td><VerdictTag verdict={c.verdict} /></td>
                <td>{c.leak_type ?? 'No problem found'}</td>
                <td className="r"><span className="mini" aria-hidden><i className={c.verdict === 'leak' ? 'leak' : c.verdict === 'review' ? 'mid' : 'clean'} style={{ width: `${c.strength * 100}%` }} /></span>{c.score.toFixed(3)}</td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={4} className="muted">No column matches. Clear the search or choose All.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
