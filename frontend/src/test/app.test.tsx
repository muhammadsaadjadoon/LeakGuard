import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import type { Audit, Column, Verdict } from '../api'
import { LeakMap } from '../components/charts'

const col = (name: string, verdict: Verdict, score: number): Column => ({
  name, verdict, suspect: verdict === 'leak', score, strength: (score - 0.5) * 2, kind: 'number', when: 'unsure', leak_type: verdict === 'leak' ? 'Answer in the inputs' : null, fix: verdict === 'leak' ? 'Remove it.' : null,
  missing_pct: 0, unique: 9, statistics_only: verdict, findings: [{ check: 'single_power', status: verdict === 'leak' ? 'fail' : 'pass', value: score, message: `AUC ${score}` }], profile: [{ value: 'a', rows: 5, mean: 0.5 }],
})
const s = (score: number) => ({ score, low: score, high: score, parts: 1, columns: 2 })
const audit: Audit = {
  id: 'x1', name: 'My audit', file: 'a.csv', status: 'done', progress: 100, step: 'Finished', created: '2027-01-01T00:00:00Z', keep: ['age', 'plan'],
  summary: { trust: 60, leaks: 1, review: 0, columns: 3, rows: 500, metric: 'auc', task: 'binary', target: 'y', built: 1, real: 0.5, fixed: 0.8, types: { 'Answer in the inputs': 1 } },
  setup: { target: 'y', time: null, group: null, answers: {} },
  result: {
    task: 'binary', metric: 'auc', classes: ['No', 'Yes'], target: 'y', time: null, group: null, rows: 500, rows_used: 500, rows_scanned: 500, rows_modelled: 500, notes: [],
    outcome: [{ label: 'No', rows: 400 }, { label: 'Yes', rows: 100 }], columns: [col('answer', 'leak', 1), col('age', 'clean', 0.7), col('plan', 'clean', 0.6)], leaks: ['answer'], keep: ['age', 'plan'],
    row_checks: { copies: 0, copies_pct: 0, shared_after_shuffle_pct: 0, groups_shared_pct: null }, scores: { built: s(1), real: s(0.5), cleaned: s(0.81), fixed: s(0.8) },
    split: 'copies', split_text: 'Three parts', trust: { score: 60, parts: [{ label: '1 leaking column', points: -40 }] }, actions: [{ title: 'Remove the leaking columns', columns: ['answer'], text: 'They leak.' }],
  },
}
const user = { id: 1, name: 'Saad Jadoon', email: 's@example.com', role: 'AI Engineer', avatar: null, guest: false, since: '2027-01-01T00:00:00Z' }
const study = JSON.parse(readFileSync('../backend/leakguard/case_study/results.json', 'utf8'))
const dataset = {
  id: 'd1', name: 'my_file.csv', rows: 500, preview: [['1', 'a', 'Yes']], suggested: { target: 'y', time: null, group: null },
  columns: ['age', 'closed_on', 'y'].map((name) => ({ name, kind: 'category', unique: 2, missing_pct: 0, can_be_target: true, can_be_time: false, can_be_group: false, maybe_late: name === 'closed_on' })),
}
let me: typeof user | null
const calls: { url: string; method: string; body: string }[] = []
const reply = (body: unknown, status = 200) => Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status }))

beforeEach(() => {
  me = user
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ url, method, body: typeof init.body === 'string' ? init.body : '' })
    if (url === '/api/me') return reply({ user: me })
    if (url === '/api/auth/login') return reply({ detail: 'Email or password is not correct.' }, 401)
    if (url === '/api/samples') return reply([{ id: 'churn', title: 'Customer churn', about: '', kind: '', source: '' }])
    if (url === '/api/datasets') return reply(dataset, 201)
    if (url === '/api/audits' && method === 'POST') return reply({ ...audit, result: null }, 201)
    if (url === '/api/audits') return reply([audit])
    if (url.endsWith('/score')) return reply({ ...s(0.7), split_text: 'Three parts' })
    if (url.startsWith('/api/audits/x1')) return reply(audit)
    if (url === '/api/case-study') return reply(study)
    return reply({ detail: 'Not found' }, 404)
  }))
})
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)

test('landing page invites a visitor', async () => {
  me = null
  open('/')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Catch your model cheating')
  expect((await screen.findAllByRole('button', { name: 'Try it without an account' })).length).toBeGreaterThan(0)
})

test('the workspace asks for a sign in, and a wrong password is explained', async () => {
  me = null
  open('/app')
  await userEvent.type(await screen.findByLabelText('Email'), 'a@b.co')
  await userEvent.type(screen.getByLabelText('Password'), 'wrong')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Email or password is not correct.')
})

test('signing in returns to the page that was asked for', async () => {
  me = null
  const base = fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>
  vi.stubGlobal('fetch', vi.fn((u: string, i?: RequestInit) => (u === '/api/auth/login' ? reply({ user }) : base(u, i))))
  open('/app/split')
  await userEvent.type(await screen.findByLabelText('Email'), 'a@b.co')
  await userEvent.type(screen.getByLabelText('Password'), 'right')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Split checker' })).toBeTruthy()
})

test('home shows the totals', async () => {
  open('/app')
  expect(await screen.findByText('Welcome back, Saad')).toBeTruthy()
  expect(screen.getByText('1 leak in 3 columns')).toBeTruthy()
})

test('a file goes through the three steps with the user\'s answers', async () => {
  open('/app/new')
  await userEvent.upload(await screen.findByTestId('file'), new File(['x'], 'my_file.csv'))
  expect((await screen.findByLabelText('Audit name') as HTMLInputElement).value).toBe('My file')
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByText(/sounds like something that is filled in later/)).toBeTruthy()
  await userEvent.click(within(screen.getByRole('group', { name: 'When is closed_on filled in?' })).getByRole('button', { name: 'After' }))
  await userEvent.click(screen.getByRole('button', { name: 'Run the audit' }))
  await screen.findByText('Leak map')
  const sent = calls.find((c) => c.url === '/api/audits' && c.method === 'POST')!
  expect(JSON.parse(sent.body)).toMatchObject({ target: 'y', time: null, answers: { closed_on: 'after' } })
})

test('the report shows the verdict and opens a column', async () => {
  open('/app/audits/x1')
  expect(await screen.findByText('One column gives the answer away')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: /^answer: leak/ }))
  expect(screen.getByRole('dialog', { name: 'answer' }).textContent).toContain('Remove it.')
})

test('the fix studio scores a new choice and warns about leaks', async () => {
  open('/app/audits/x1?tab=fix')
  await userEvent.click(await screen.findByRole('switch', { name: 'Use answer' }))
  expect(screen.getByText(/Do not trust this score yet/)).toBeTruthy()
  expect(await screen.findByText('With answer', {}, { timeout: 3000 })).toBeTruthy()
  expect(JSON.parse(calls.find((c) => c.url.endsWith('/score'))!.body)).toEqual({ keep: ['answer', 'age', 'plan'] })
})

test.each([['/app/audits', 'Audits'], ['/app/learn', 'Leak library'], ['/app/case-study', /150,000/], ['/app/profile', 'Profile'], ['/app/split', 'Split checker'], ['/app/compare?a=x1&b=x1', 'Compare audits'], ['/app/audits/x1/report', 'My audit']])('%s opens', async (path, title) => {
  open(path)
  expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
})

test('names on the leak map never cover each other', () => {
  const many = Array.from({ length: 36 }, (_, i) => col(`a_rather_long_column_${i}`, i < 5 ? 'leak' : i < 9 ? 'review' : 'clean', 1 - i * 0.013))
  const { container } = render(<LeakMap columns={many} target="y" metric="AUC" />)
  const boxes = [...container.querySelectorAll('.node-label')].map((t) => ({ x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), w: t.textContent!.length * 7.3 }))
  expect(boxes.length).toBeGreaterThan(5)
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(a.x + a.w <= b.x || b.x + b.w <= a.x || Math.abs(a.y - b.y) >= 18).toBe(true)))
})
