import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleCheck, CircleHelp, CircleMinus, Droplet, TriangleAlert, X } from 'lucide-react'
import type { Status, User, Verdict } from '../api'

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}

const VERDICT = { leak: ['Leak', Droplet], review: ['Review', TriangleAlert], clean: ['Clean', CircleCheck] } as const
export function VerdictTag({ verdict }: { verdict: Verdict }) {
  const [text, Icon] = VERDICT[verdict]
  return <span className={`tag ${verdict}`}><Icon size={13} aria-hidden />{text}</span>
}

const STATUS = { fail: ['Failed', Droplet, 'leak'], warn: ['Needs a look', TriangleAlert, 'review'], pass: ['Passed', CircleCheck, 'clean'], none: ['Not checked', CircleMinus, 'none'] } as const
export function StatusIcon({ status }: { status: Status }) {
  const [label, Icon, tone] = STATUS[status]
  return <span className={`status ${tone}`} title={label}><Icon size={17} aria-hidden /><span className="sr">{label}</span></span>
}

export function Avatar({ user, size = 38 }: { user: User; size?: number }) {
  if (user.avatar) return <img className="avatar" src={user.avatar} alt="" width={size} height={size} />
  const letters = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>{letters}</span>
}

export function Hint({ children }: { children: ReactNode }) {
  return <span className="hint"><CircleHelp size={15} aria-hidden />{children}</span>
}

/** A side panel or a centred box, built on the browser's own dialog so focus and Escape work. */
export function Dialog({ title, onClose, side = false, children }: { title: string; onClose: () => void; side?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (d && !d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', '') } }, [])
  const close = () => { if (ref.current?.close) ref.current.close(); else onClose() }
  return (
    <dialog ref={ref} className={side ? 'drawer' : 'box'} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) close() }}>
      <div className="dialog-in">
        <button type="button" className="icon-btn close" onClick={close} aria-label="Close"><X size={18} /></button>
        {children}
      </div>
    </dialog>
  )
}

/** Counts up once when it appears. Shows the final value at once if motion is reduced. */
export function Count({ to, digits = 0 }: { to: number; digits?: number }) {
  const [v, setV] = useState(to)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let f = 0
    const o = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      o.disconnect()
      const t0 = performance.now()
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 1100)
        setV(to * (1 - (1 - k) ** 4))
        if (k < 1) f = requestAnimationFrame(step); else setV(to)
      }
      f = requestAnimationFrame(step)
    })
    o.observe(ref.current)
    return () => { o.disconnect(); cancelAnimationFrame(f) }
  }, [to])
  return <span ref={ref}>{v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}</span>
}
