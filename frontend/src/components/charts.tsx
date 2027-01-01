import { useEffect, useId, useRef, useState } from 'react'
import type { Column } from '../api'

export type Tone = 'leak' | 'clean' | 'mid'

/** 0 to 100 as an arc. */
export function TrustRing({ score, size = 180, label = 'Trust score' }: { score: number; size?: number; label?: string }) {
  const id = useId()
  const r = 52, len = 2 * Math.PI * r * 0.75
  const tone = score >= 80 ? 'clean' : score >= 50 ? 'review' : 'leak'
  const from = { clean: 'var(--clean)', review: 'var(--review)', leak: 'var(--leak)' }[tone]
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={`${label}: ${score} of 100`}>
      <svg viewBox="0 0 120 120" aria-hidden>
        <defs><linearGradient id={id} x1="0" y1="1" x2="1" y2="0"><stop stopColor={from} /><stop offset="1" stopColor={tone === 'clean' ? 'var(--brand)' : from} /></linearGradient></defs>
        <circle cx="60" cy="60" r={r} className="ring-bg" strokeDasharray={`${len} 999`} transform="rotate(135 60 60)" />
        <circle cx="60" cy="60" r={r} className="ring-fg" stroke={`url(#${id})`} strokeDasharray={`${(len * score) / 100} 999`} transform="rotate(135 60 60)" />
      </svg>
      <div className="ring-text"><b style={{ fontSize: size * 0.27 }}>{score}</b>{size > 110 && <span>{label}</span>}</div>
    </div>
  )
}

export interface DotRow { label: string; note?: string; value: number; low?: number; high?: number; tone: Tone }
export function DotScale({ rows, min, max, ticks, digits = 3 }: { rows: DotRow[]; min: number; max: number; ticks: { at: number; label: string }[]; digits?: number }) {
  const x = (v: number) => `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%`
  return (
    <div className="dots">
      {rows.map((r) => (
        <div className="dot-row" key={r.label}>
          <div className="dot-label">{r.label}{r.note && <small>{r.note}</small>}</div>
          <div className="dot-track">
            {ticks.map((t) => <i key={t.at} className="tick" style={{ left: x(t.at) }} />)}
            <i className={`bar ${r.tone}`} style={{ width: x(r.value) }} />
            {r.low !== undefined && r.high !== undefined && r.high - r.low > 0.002 && <i className={`range ${r.tone}`} style={{ left: x(r.low), width: `calc(${x(r.high)} - ${x(r.low)})` }} />}
            <i className={`dot ${r.tone}`} style={{ left: x(r.value) }} />
          </div>
          <div className="dot-value">{r.value.toFixed(digits)}</div>
        </div>
      ))}
      <div className="dot-row axis" aria-hidden><div /><div className="dot-track">{ticks.map((t) => <span key={t.at} style={{ left: x(t.at) }}>{t.label}</span>)}</div><div /></div>
    </div>
  )
}

export function Bars({ rows, tone = 'mid', format }: { rows: { label: string; note?: string; value: number }[]; tone?: Tone; format: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9)
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${format(r.value)}`}>
          <span className="bar-label">{r.label}{r.note && <small>{r.note}</small>}</span>
          <span className="bar-track"><i className={tone} style={{ width: `${(Math.abs(r.value) / max) * 100}%` }} /></span>
          <span className="bar-value">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  )
}

const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

/** The target sits in the middle. The closer a column is, the better it predicts the target alone. */
export function LeakMap({ columns, target, metric, onOpen }: { columns: Column[]; target: string; metric: string; onOpen?: (name: string) => void }) {
  const [hover, setHover] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return
    const o = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 520))
    o.observe(box.current)
    return () => o.disconnect()
  }, [])
  const shown = columns.slice(0, narrow ? 20 : 36)
  // A narrow screen gets its own, taller drawing, so names stay readable.
  const [W, H, wide, inner, span] = narrow ? [400, 460, 0.86, 66, 132] : [780, 540, 1.36, 78, 162]
  const cx = W / 2, cy = H / 2
  const R = (s: number) => inner + (1 - Math.max(0, Math.min(1, s))) * span
  const nodes = shown.map((c, i) => {
    const ang = -Math.PI / 2 + i * 2.399963 + 0.5
    const rad = R(c.strength)
    return { c, x: cx + rad * Math.cos(ang) * wide, y: cy + rad * Math.sin(ang), size: c.verdict === 'leak' ? 15 : c.verdict === 'review' ? 11 : 8 }
  })
  // Place names one by one, most serious first. A name that fits nowhere appears on hover.
  type Box = [number, number, number, number]
  const taken: Box[] = [...nodes.map((n): Box => [n.x - n.size - 2, n.y - n.size - 2, n.x + n.size + 2, n.y + n.size + 2]), [cx - 46, cy - 46, cx + 46, cy + 46]]
  const labels = nodes.map((n, i) => {
    const text = short(n.c.name, narrow ? 17 : 26), w = text.length * 7.3, first = n.x >= cx ? 1 : -1
    const spots = [[first, 0], [-first, 0], [0, 1], [0, -1]].map(([sx, sy]) => {
      const x = sx === 0 ? n.x - w / 2 : sx > 0 ? n.x + n.size + 7 : n.x - n.size - 7 - w
      const y = n.y + sy * (n.size + 12)
      return { x, y, box: [x, y - 9, x + w, y + 9] as Box }
    })
    const spot = spots.find((s) => s.box[0] >= 2 && s.box[2] <= W - 2 && s.box[1] > 2 && s.box[3] < H - 2 && taken.every((t, j) => j === i || s.box[2] <= t[0] || s.box[0] >= t[2] || s.box[3] <= t[1] || s.box[1] >= t[3]))
    if (spot) taken.push(spot.box)
    return { text, w, spot }
  })
  const active = nodes.find((n) => n.c.name === hover)
  const floor = metric === 'AUC' ? 0.5 : 0
  return (
    <div className="map" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Leak map. Columns closer to the middle predict the target better.">
        <defs>
          <radialGradient id="core"><stop stopColor="#5b7dff" /><stop offset="1" stopColor="#6a3df5" /></radialGradient>
          <radialGradient id="halo"><stop stopColor="var(--brand)" stopOpacity=".38" /><stop offset="1" stopColor="var(--brand)" stopOpacity="0" /></radialGradient>
        </defs>
        <circle cx={cx} cy={cy} r="150" fill="url(#halo)" />
        {[0.9, 0.6, 0.3, 0].map((s) => <ellipse key={s} cx={cx} cy={cy} rx={R(s) * wide} ry={R(s)} className="orbit" />)}
        {nodes.filter((n) => n.c.verdict === 'leak' || n === active).map((n) => <line key={n.c.name} x1={cx} y1={cy} x2={n.x} y2={n.y} className={`link-line ${n.c.verdict}`} />)}
        {[0.9, 0.6, 0.3, 0].map((s) => <text key={s} x={cx} y={cy + R(s) + 4} className="orbit-label" textAnchor="middle">{(floor + s * (1 - floor)).toFixed(2)}</text>)}
        <circle cx={cx} cy={cy} r="44" fill="url(#core)" />
        <text x={cx} y={cy - 4} textAnchor="middle" className="core-label">Target</text>
        <text x={cx} y={cy + 12} textAnchor="middle" className="core-name">{short(target, 11)}</text>
        {nodes.map((n, i) => {
          const { text, w, spot } = labels[i]
          const on = n === active
          return (
            <g key={n.c.name} className={`node ${n.c.verdict} ${hover && !on ? 'dim' : ''}`} role="button" tabIndex={0}
              aria-label={`${n.c.name}: ${n.c.verdict}, ${metric} ${n.c.score.toFixed(3)} alone`}
              onPointerEnter={() => setHover(n.c.name)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(n.c.name)} onBlur={() => setHover(null)}
              onClick={() => onOpen?.(n.c.name)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.(n.c.name) } }}>
              <circle cx={n.x} cy={n.y} r="24" fill="transparent" />
              {n.c.verdict === 'leak' && <circle cx={n.x} cy={n.y} r={n.size} className="pulse" />}
              <circle cx={n.x} cy={n.y} r={n.size} className="body" />
              {n.c.verdict === 'leak' && <path d={`M${n.x} ${n.y - 8}c3.6 4.4 5.4 6.6 5.4 9.4a5.4 5.4 0 0 1-10.8 0c0-2.8 1.8-5 5.4-9.4z`} className="drop" />}
              {n.c.verdict === 'review' && <text x={n.x} y={n.y + 4.5} textAnchor="middle" className="bang">!</text>}
              {(spot || on) && <text x={spot ? spot.x : Math.max(2, Math.min(W - w - 2, n.x - w / 2))} y={(spot ? spot.y : n.y - n.size - 12) + 4} className="node-label">{text}</text>}
            </g>
          )
        })}
      </svg>
      <p className="map-note" aria-live="polite">
        {active ? <><b>{active.c.name}</b> {active.c.leak_type ?? 'No problem found'}. {metric} {active.c.score.toFixed(3)} alone.</> : `The rings show ${metric} for one column alone. Closer to the middle means a stronger column.${columns.length > shown.length ? ` The ${shown.length} most important columns are shown.` : ''}`}
      </p>
    </div>
  )
}

export interface Curve { name: string; tone: Tone; dash?: boolean; points: number[][] }
const at = (pts: number[][], x: number) => {
  const i = pts.findIndex((p) => p[0] >= x)
  if (i <= 0) return pts[Math.max(i, 0)][1]
  const [a, b] = [pts[i - 1], pts[i]]
  return b[0] === a[0] ? b[1] : a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1])
}
export function RocChart({ curves }: { curves: Curve[] }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(520)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return
    const o = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)))
    o.observe(box.current)
    return () => o.disconnect()
  }, [])
  const h = Math.min(360, w * 0.72), m = { l: 46, r: 14, t: 12, b: 42 }
  const X = (v: number) => m.l + v * (w - m.l - m.r), Y = (v: number) => h - m.b - v * (h - m.t - m.b)
  return (
    <div>
      <ul className="legend">{curves.map((c) => <li key={c.name}><i className={`${c.tone} ${c.dash ? 'dash' : ''}`} />{c.name}</li>)}</ul>
      <div className="roc" ref={box}>
        <svg width={w} height={h} role="img" tabIndex={0} aria-label="Real cases found against false alarms. Use the left and right arrow keys to read values."
          onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(); setHover(Math.min(1, Math.max(0, (e.clientX - r.left - m.l) / (w - m.l - m.r)))) }}
          onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
          onKeyDown={(e) => { const s = { ArrowRight: 0.05, ArrowLeft: -0.05 }[e.key]; if (s) { e.preventDefault(); setHover((v) => Math.min(1, Math.max(0, (v ?? 0) + s))) } }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}><line x1={X(0)} x2={X(1)} y1={Y(t)} y2={Y(t)} className="grid" /><text x={m.l - 8} y={Y(t) + 4} textAnchor="end">{t * 100}%</text><text x={X(t)} y={h - m.b + 18} textAnchor={t === 1 ? 'end' : 'middle'}>{t * 100}%</text></g>
          ))}
          <text x={X(0.5)} y={h - 5} textAnchor="middle">False alarms</text>
          {curves.map((c) => <path key={c.name} className={`curve ${c.tone}`} strokeDasharray={c.dash ? '7 5' : undefined} d={c.points.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('')} />)}
          {hover !== null && <g><line x1={X(hover)} x2={X(hover)} y1={Y(0)} y2={Y(1)} className="cross" />{curves.map((c) => <circle key={c.name} cx={X(hover)} cy={Y(at(c.points, hover))} r="5" className={`mark ${c.tone}`} />)}</g>}
        </svg>
        {hover !== null && (
          <div className="tip" style={hover > 0.5 ? { right: w - X(hover) + 12, top: 12 } : { left: X(hover) + 12, top: 12 }}>
            <b>At {(hover * 100).toFixed(0)}% false alarms</b>{curves.map((c) => <span key={c.name}><i className={c.tone} />{c.name}: {(at(c.points, hover) * 100).toFixed(0)}% found</span>)}
          </div>
        )}
      </div>
    </div>
  )
}
