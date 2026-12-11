const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
export const WS_BASE = API_BASE
  ? API_BASE.replace(/^http/, 'ws')
  : `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = localStorage.getItem('fm-token')
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...(init?.body instanceof Blob ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init?.headers },
  })
  if (response.status === 401 && token) { localStorage.removeItem('fm-token'); location.reload() }
  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try { const body = await response.json(); message = body.detail || message } catch {}
    throw new Error(message)
  }
  return response.json() as Promise<T>
}

export type ApiSession = {
  id: number
  started_at: string
  ended_at: string | null
  subject: string | null
  task: string | null
  focus_rating: number | null
  completed: number
  notes: string | null
  duration_minutes: number | null
  focus_seconds: number | null
  away_seconds: number | null
  interruptions: number | null
  focus_percentage: number | null
}
export type DashboardData = {
  streak: number
  study: { sessions: number; total_hours: number; average_rating: number; completion_rate: number; completed_tasks: number }
  monitoring: { sessions: number; focus_seconds: number; away_seconds: number; focus_percentage: number; interruptions: number }
  daily: { day: string; focus: number; focus_minutes: number; total_minutes: number }[]
  recent_sessions: ApiSession[]
  environment: { recorded_at: string; lux: number; motion: number | null; source: string } | null
}
export const wsUrl = (path: string) => `${WS_BASE}${path}?token=${localStorage.getItem('fm-token') || ''}`
export const call = request

export const api = {
  health: () => request<{status:string}>('/api/health'),
  dashboard: (period: 'week' | 'month' = 'week') => request<DashboardData>(`/api/dashboard?period=${period}`),
  sessions: () => request<ApiSession[]>('/api/sessions'),
  createSession: (body: {subject:string;task:string;started_at:string;ended_at:string;focus_rating:number|null;completed:boolean;notes:string;duration_minutes:number}) =>
    request<{id:number;saved:boolean}>('/api/sessions', { method: 'POST', body: JSON.stringify(body) }),
  environment: (mode='simulator', port='COM3') =>
    request<{lux:number;motion:number|null;source:string;recorded_at:string}>('/api/environment/read', { method:'POST', body:JSON.stringify({mode,port}) }),
  saveSnapshot: (blob: Blob) =>
    request<{saved:boolean;filename:string}>('/api/snapshots', { method:'POST', body:blob }),
  trackingState: (state: 'active' | 'paused' | 'stopped') =>
    request<{state:string}>('/api/tracking/state', { method:'POST', body:JSON.stringify({state}) }),
  activitySummary: (days=7, current=false) =>
    request<{source:'website'|'app';name:string;seconds:number}[]>(`/api/activity/summary?days=${days}&current=${current}`),
  foregroundApp: () => request<{name:string;supported:boolean}>('/api/activity/foreground'),
  activityHeartbeat: (source:'website'|'app', name:string, seconds:number) =>
    request<{saved:boolean}>('/api/activity/heartbeat', { method:'POST', body:JSON.stringify({source,name,seconds}) }),
}
