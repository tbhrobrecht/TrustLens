import { useEffect, useState } from 'react'
import { ListFilter, Search, X } from 'lucide-react'
import { statusLabel } from './FindingDetail'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import type { ReviewFilters, ReviewSort } from '../lib/review'

type FilterProps = {
  filters: ReviewFilters; sort: ReviewSort; pending: number;
  onFilter: <K extends keyof ReviewFilters>(key: K, value: ReviewFilters[K]) => void;
  onSort: (sort: ReviewSort) => void;
}
function FilterControls({ filters, sort, pending, onFilter, onSort, compact = false }: FilterProps & { compact?: boolean }) {
  return <div className={compact ? 'toolbar-filters' : 'form-stack'}>
    <label><span className={compact ? 'visually-hidden' : undefined}>Status</span><select aria-label="Filter by review status" title="Review status" value={filters.status} onChange={e => onFilter('status', e.target.value as ReviewFilters['status'])}><option value="all">All statuses</option>{Object.entries(statusLabel).map(([id, label]) => <option key={id} value={id}>{label}{id === 'pending' ? ` (${pending})` : ''}</option>)}</select></label>
    <label><span className={compact ? 'visually-hidden' : undefined}>Impact</span><select aria-label="Filter by impact" title="Potential impact" value={filters.impact} onChange={e => onFilter('impact', e.target.value as ReviewFilters['impact'])}><option value="all">All impacts</option>{(['high', 'medium', 'low'] as const).map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)} impact</option>)}</select></label>
    <label><span className={compact ? 'visually-hidden' : undefined}>Category</span><select aria-label="Filter by category" title="Assumption category" value={filters.category} onChange={e => onFilter('category', e.target.value as ReviewFilters['category'])}><option value="all">All categories</option>{(['policy', 'behavior', 'data', 'security', 'reliability'] as const).map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></label>
    <label><span className={compact ? 'visually-hidden' : undefined}>Sort</span><select aria-label="Sort assumptions" title="Sort candidates; review priority puts pending first, then highest impact" value={sort} onChange={e => onSort(e.target.value as ReviewSort)}><option value="priority">Review priority</option><option value="impact">Highest impact</option><option value="title">Title A–Z</option><option value="source">File A–Z</option></select></label>
  </div>
}

export function ReviewToolbar(props: FilterProps & {
  narrow: boolean; visible: number; total: number; comparisons: number;
  onCompare: () => void; onClearComparison: () => void; onClearFilters: () => void;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  useEffect(() => { if (!props.narrow) setFiltersOpen(false) }, [props.narrow])
  const activeFilters = Number(props.filters.status !== 'all') + Number(props.filters.impact !== 'all') + Number(props.filters.category !== 'all')
  const hasFilters = activeFilters > 0 || !!props.filters.search
  return <>
    <div className={`pool-toolbar ${props.narrow ? 'compact-mobile' : ''}`} aria-label="Assumption review tools">
      <div className="toolbar-primary"><div className="toolbar-search"><label className="search-field"><Search size={16} /><input type="search" aria-label="Search assumptions" placeholder="Search assumptions, evidence, files, decisions" value={props.filters.search} onChange={e => props.onFilter('search', e.target.value)} /></label>{props.narrow && <Button variant="outline" aria-label="Filters and sorting" onClick={() => setFiltersOpen(true)}><ListFilter size={16} />Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}</Button>}</div>
        <div className="toolbar-actions"><span role="status" className="queue-count" aria-label={`${props.visible} of ${props.total} candidates`}>{props.visible} / {props.total}<span className="count-label"> candidates</span></span>
          <Button variant="outline" size="sm" disabled={props.comparisons !== 2} onClick={props.onCompare}>Compare ({props.comparisons}/2)</Button>
          {props.comparisons > 0 && <Button variant="ghost" size="icon" title="Clear comparison" aria-label="Clear comparison" onClick={props.onClearComparison}><X size={15} /></Button>}
          {hasFilters && !props.narrow && <Button variant="ghost" size="sm" title="Clear filters" aria-label="Clear filters" onClick={props.onClearFilters}>Reset</Button>}
        </div>
      </div>
      {!props.narrow && <FilterControls {...props} compact />}
    </div>
    {props.narrow && <Dialog open={filtersOpen} onOpenChange={setFiltersOpen} title="Filter and sort assumptions" description="Filters update the current queue. Your selected snapshot is preserved."><FilterControls {...props} /><div className="filter-dialog-actions"><Button variant="outline" onClick={props.onClearFilters}>Clear filters</Button><Button onClick={() => setFiltersOpen(false)}>Done</Button></div></Dialog>}
  </>
}
