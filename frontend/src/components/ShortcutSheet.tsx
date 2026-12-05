import { Dialog } from './ui/dialog'
import { shortcutGroups } from '../lib/shortcuts'

/** A key cap. `decorative` hides it from assistive technology when the control already exposes aria-keyshortcuts. */
export function Kbd({ children, decorative = false }: { children: string; decorative?: boolean }) { return <kbd className="kbd" aria-hidden={decorative || undefined}>{children}</kbd> }

/** Reference sheet opened with "?" or from the sidebar. */
export function ShortcutSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts" description="Press ? anytime to open this list. Shortcuts pause while you type.">
    <div className="shortcut-sheet">{shortcutGroups.map(group => <table key={group.title}>
      <caption>{group.title}</caption>
      <tbody>{group.items.map(item => <tr key={item.label}><td>{item.label}</td><td><span className="kbd-group">{item.keys.map((key, i) => <Kbd key={`${key}${i}`}>{key}</Kbd>)}</span></td></tr>)}</tbody>
    </table>)}</div>
  </Dialog>
}
