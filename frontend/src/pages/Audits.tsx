import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Search, Trash2 } from 'lucide-react'
import { api, type AuditCard } from '../api'
import { AuditMark, auditText, AuditTitle } from '../components/AuditRow'
import { Dialog } from '../components/ui'
import { useSession } from '../session'

export default function Audits() {
  const { toast, refresh } = useSession()
  const navigate = useNavigate()
  const [list, setList] = useState<AuditCard[] | null>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [gone, setGone] = useState<AuditCard | null>(null)
  const load = useCallback(() => { api.audits().then(setList, (e: Error) => { setList([]); toast(e.message, true) }) }, [toast])
  useEffect(load, [load])
  const running = list?.some((a) => a.status === 'running')
  useEffect(() => { if (!running) return; const t = setInterval(load, 1500); return () => clearInterval(t) }, [running, load])
  if (!list) return <p className="loading" role="status">Loading your audits…</p>
  const q = query.trim().toLowerCase()
  const shown = list.filter((a) => `${a.name} ${a.file} ${a.summary?.target ?? ''}`.toLowerCase().includes(q))
  const remove = async () => {
    try { await api.deleteAudit(gone!.id); setPicked((p) => p.filter((x) => x !== gone!.id)); toast('Audit deleted'); load(); refresh() } catch (e) { toast((e as Error).message, true) }
    setGone(null)
  }
  return (
    <>
      <div className="head"><div><h1>Audits</h1><p>Select two to compare them side by side.</p></div>
        <div className="row">{picked.length === 2 && <button className="btn small" onClick={() => navigate(`/app/compare?a=${picked[0]}&b=${picked[1]}`)}>Compare the two</button>}
          {list.length > 0 && <label className="search"><Search size={16} aria-hidden /><span className="sr">Find an audit</span><input type="search" placeholder="Find an audit" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}</div></div>
      <section className="panel" aria-label="Your audits">
        {!list.length ? <div className="empty"><img src="/logo.svg" alt="" width="84" height="84" /><h2>No audits yet</h2><p>Your finished audits are kept here, with their reports and downloads.</p><Link className="btn" to="/app/new">Start an audit</Link></div>
          : !shown.length ? <p className="muted">No audit matches “{query}”.</p>
            : <ul className="audit-list">{shown.map((a) => (
              <li key={a.id}>
                <input type="checkbox" className="pick" aria-label={`Select ${a.name}`} checked={picked.includes(a.id)} disabled={a.status !== 'done'} onChange={(e) => setPicked((p) => (e.target.checked ? [...p.slice(-1), a.id] : p.filter((x) => x !== a.id)))} />
                <AuditMark a={a} /><AuditTitle a={a} /><span className="muted small extra">{auditText(a)}</span>
                <button className="icon-btn" onClick={() => setGone(a)} aria-label={`Delete ${a.name}`}><Trash2 size={17} /></button>
              </li>))}</ul>}
      </section>
      {gone && <Dialog title="Delete audit" onClose={() => setGone(null)}><h2>Delete “{gone.name}”?</h2><p className="muted">The report is removed. The uploaded file is removed too, unless another audit uses it. This cannot be undone.</p><button className="btn danger" onClick={() => void remove()}>Delete audit</button></Dialog>}
    </>
  )
}
