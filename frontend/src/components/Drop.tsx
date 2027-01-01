import { useRef, useState, type ReactNode } from 'react'
import { FileUp } from 'lucide-react'

export default function Drop({ title, text, button, onFile, busy, compact, testId }: { title: string; text: ReactNode; button: string; onFile: (f: File) => void; busy?: boolean; compact?: boolean; testId?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <section className={`drop ${over ? 'over' : ''} ${compact ? 'compact' : ''}`} aria-label={title}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f && !busy) onFile(f) }}>
      {!compact && <span className="disc"><FileUp size={32} aria-hidden /></span>}
      <h2>{title}</h2><p className="muted">{text}</p>
      <button type="button" className={`btn ${compact ? 'quiet small' : ''}`} onClick={() => input.current?.click()} disabled={busy}>{busy ? 'Reading the file…' : button}</button>
      <input ref={input} type="file" hidden data-testid={testId ?? 'file'} accept=".csv,.tsv,.txt,.xlsx,.xlsm,.parquet,.pq" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
    </section>
  )
}
