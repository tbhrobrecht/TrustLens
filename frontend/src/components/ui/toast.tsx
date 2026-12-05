import { useEffect, useId, useRef, useSyncExternalStore } from 'react'
import { X } from 'lucide-react'

// Toasts report the result of an action (a decision saved, a review loaded).
// Persistent state of the review stays in in-flow banners instead.

export type ToastOptions = {
  title: string
  description?: string
  action?: { label: string; onClick: () => void }
  tone?: 'default' | 'error'
  /** Milliseconds before auto-dismissal. Errors never auto-dismiss. */
  duration?: number
}
type Toast = ToastOptions & { id: number }

const maxToasts = 3
let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => { for (const listener of listeners) listener() }

export function toast(options: ToastOptions) {
  const id = nextId++
  toasts = [...toasts, { ...options, id }].slice(-maxToasts)
  emit()
  return id
}
export function dismissToast(id: number) {
  if (!toasts.some(t => t.id === id)) return
  toasts = toasts.filter(t => t.id !== id)
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    // Toasts belong to a mounted app; never carry them into the next one (or the next test).
    if (!listeners.size) toasts = []
  }
}

/** Renders the toast stack. Mount once, near the root. */
export function Toaster() {
  const items = useSyncExternalStore(subscribe, () => toasts, () => toasts)
  return <section className="toast-viewport" aria-label="Notifications">{items.map(t => <ToastItem key={t.id} toast={t} />)}</section>
}

function ToastItem({ toast: t }: { toast: Toast }) {
  const persistent = t.tone === 'error'
  const titleId = useId()
  const hold = useRef({ hover: false, focus: false })
  const remaining = useRef(t.duration ?? 5000)
  const started = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Pause while the pointer is over the toast or focus is inside it; resume with the time left.
  const sync = () => {
    if (persistent) return
    const held = hold.current.hover || hold.current.focus
    if (held && timer.current !== undefined) {
      clearTimeout(timer.current); timer.current = undefined
      remaining.current = Math.max(1500, remaining.current - (Date.now() - started.current))
    } else if (!held && timer.current === undefined) {
      started.current = Date.now()
      timer.current = setTimeout(() => dismissToast(t.id), remaining.current)
    }
  }
  const set = (key: 'hover' | 'focus', value: boolean) => { hold.current[key] = value; sync() }
  useEffect(() => { sync(); return () => { clearTimeout(timer.current); timer.current = undefined } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={`toast ${persistent ? 'toast-error' : ''}`} role={persistent ? 'alert' : 'status'} aria-atomic="true" aria-labelledby={titleId}
    onPointerEnter={() => set('hover', true)} onPointerLeave={() => set('hover', false)}
    onFocus={() => set('focus', true)} onBlur={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) set('focus', false) }}>
    <strong id={titleId}>{t.title}</strong>
    {t.description && <p>{t.description}</p>}
    {t.action && <button type="button" className="toast-action" onClick={() => { t.action!.onClick(); dismissToast(t.id) }}>{t.action.label}</button>}
    <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><X size={14} /></button>
  </div>
}
