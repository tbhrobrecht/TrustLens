import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { Button } from './button'

export function Dialog({ open, onOpenChange, title, description, children, wide = false, busy = false }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; children: ReactNode; wide?: boolean; busy?: boolean }) {
  const returnFocus = useRef<HTMLElement | null>(null)
  const body = useRef<HTMLDivElement>(null)
  return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal><DialogPrimitive.Overlay className="dialog-overlay" />
      <DialogPrimitive.Content className={`dialog-content ${wide ? 'dialog-wide' : ''}`} onOpenAutoFocus={event => {
        returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const firstControl = body.current?.querySelector<HTMLElement>('input:not(:disabled):not([tabindex="-1"]), textarea:not(:disabled):not([tabindex="-1"]), select:not(:disabled):not([tabindex="-1"]), button:not(:disabled):not([tabindex="-1"]), a[href]:not([tabindex="-1"]), [tabindex="0"]')
        if (firstControl) { event.preventDefault(); firstControl.focus({ preventScroll: true }) }
      }} onCloseAutoFocus={event => {
        event.preventDefault()
        const target = returnFocus.current?.isConnected ? returnFocus.current : document.getElementById('main-content')
        target?.focus({ preventScroll: true })
      }}>
        <div className="dialog-header">
          <DialogPrimitive.Title className="dialog-title">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="dialog-description">{description}</DialogPrimitive.Description>
          <DialogPrimitive.Close asChild><Button variant="ghost" size="icon" className="dialog-close" aria-label="Close dialog" disabled={busy}><X size={18} /></Button></DialogPrimitive.Close>
        </div>
        <div className="dialog-body" ref={body} aria-busy={busy}>{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
}

