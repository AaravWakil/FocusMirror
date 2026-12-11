import { useEffect, useState } from 'react'
import { call } from './api'

type Report = { this_week: number; last_week: number; best_hour: number | null; top: string | null }

export function WeeklyReport() {
  const [r, setReport] = useState<Report | null>(null)
  useEffect(() => {
    const load = () => call<Report>('/api/report').then(setReport).catch(() => undefined)
    load()
    window.addEventListener('fm-changed', load)
    return () => window.removeEventListener('fm-changed', load)
  }, [])

  const exportCsv = async () => {
    const { sessions } = await call<{ sessions: Record<string, unknown>[] }>('/api/export')
    if (!sessions.length) return
    const cell = (v: unknown) => `"${String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`
    const csv = [Object.keys(sessions[0]), ...sessions.map(Object.values)].map((row) => row.map(cell).join(',')).join('\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    link.download = 'focus-mirror-sessions.csv'
    link.click()
  }
  const erase = async () => {
    if (!window.confirm('Permanently delete your account and all study data?')) return
    await call('/api/account', { method: 'DELETE' })
    localStorage.clear()
    location.reload()
  }
  const stats = r && [
    ['Focused this week', `${Math.round(r.this_week)} min`],
    ['Change from last week', `${r.this_week >= r.last_week ? '+' : ''}${Math.round(r.this_week - r.last_week)} min`],
    ['Best study hour', r.best_hour === null ? 'No data' : `${r.best_hour}:00`],
    ['Most used site or app', r.top || 'No data'],
  ]
  return (
    <section className="card mt-6 p-5 sm:p-7">
      <h2 className="section-title">Weekly report</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        {stats?.map(([label, value]) => <div key={label}><p className="text-xs text-slate-500">{label}</p><p className="truncate text-xl font-bold">{value}</p></div>)}
      </div>
      <div className="mt-5 flex gap-4 text-xs font-semibold">
        <button className="text-violet-600" onClick={exportCsv}>Export sessions (CSV)</button>
        <button className="text-red-500" onClick={erase}>Delete my data</button>
      </div>
    </section>
  )
}
