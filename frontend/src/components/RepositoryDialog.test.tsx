import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { api } from '../api'
import { RepositoryDialog } from './RepositoryDialog'

vi.mock('../api', () => ({ api: { benchmarks: vi.fn(), llmStatus: vi.fn(), verifyLLM: vi.fn() } }))
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.llmStatus).mockResolvedValue({ configured: false, model: null, endpoint_scope: 'loopback', reachable: null, model_available: null, inference_verified: null, verified_at: null, error_code: null })
})

it('selects a synthetic scenario and requests automatic analysis without ground truth', async () => {
  const user = userEvent.setup(), onRun = vi.fn().mockResolvedValue(undefined)
  vi.mocked(api.benchmarks).mockResolvedValue([{ id: 'shipping_basis', domain: 'shipping' }])
  render(<RepositoryDialog open onOpenChange={vi.fn()} onRun={onRun} busy={false} />)
  await user.click(screen.getByRole('button', { name: /Research benchmark/ }))
  await screen.findByRole('option', { name: 'shipping / shipping_basis' })
  await user.click(screen.getByRole('button', { name: /Start review/ }))
  await waitFor(() => expect(onRun).toHaveBeenCalledWith({ source: 'benchmark', repository_url: '', branch: 'main', scope: '', max_files: 30, benchmark_id: 'shipping_basis' }))
  expect(JSON.stringify(onRun.mock.calls)).not.toContain('ground_truth')
})

it('allows an explicit semantic-plus-static request on the existing repository flow', async () => {
  const user = userEvent.setup(), onRun = vi.fn().mockResolvedValue(undefined)
  render(<RepositoryDialog open onOpenChange={vi.fn()} onRun={onRun} busy={false} />)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Analysis method' }), 'hybrid')
  await user.click(screen.getByRole('button', { name: /Start review/ }))
  expect(onRun).toHaveBeenCalledWith({ source: 'demo', repository_url: '', branch: 'main', scope: '', max_files: 30, analysis_method: 'hybrid' })
})

it('requests the configured local working tree with bounded scope', async () => {
  const user = userEvent.setup(), onRun = vi.fn().mockResolvedValue(undefined)
  render(<RepositoryDialog open onOpenChange={vi.fn()} onRun={onRun} busy={false} />)
  await user.click(screen.getByRole('button', { name: /Local repository/ }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Analysis method' }), 'hybrid')
  await user.type(screen.getByLabelText(/File or folder scope/), 'src')
  await user.click(screen.getByRole('button', { name: /Start review/ }))
  expect(onRun).toHaveBeenCalledWith({ source: 'local', repository_url: '', branch: 'main', scope: 'src', max_files: 30, analysis_method: 'hybrid' })
  expect(screen.queryByText(/original demo uses explicitly labeled/)).not.toBeInTheDocument()
})

it('includes an explicitly selected worksheet alongside a focused code scope', async () => {
  const user = userEvent.setup(), onRun = vi.fn().mockResolvedValue(undefined)
  render(<RepositoryDialog open onOpenChange={vi.fn()} onRun={onRun} busy={false} />)
  await user.type(screen.getByLabelText(/File or folder scope/), 'game.py')
  await user.type(screen.getByLabelText(/Requirements baseline paths/), 'workstations/game_py_student_worksheet.pdf')
  await user.click(screen.getByRole('button', { name: /Start review/ }))
  expect(onRun).toHaveBeenCalledWith({ source: 'demo', repository_url: '', branch: 'main', scope: 'game.py', max_files: 30, requirement_paths: ['workstations/game_py_student_worksheet.pdf'] })
})

it('reports a failed benchmark listing instead of inventing scenario data', async () => {
  const user = userEvent.setup()
  vi.mocked(api.benchmarks).mockRejectedValue(new Error('offline'))
  render(<RepositoryDialog open onOpenChange={vi.fn()} onRun={vi.fn()} busy={false} />)
  await user.click(screen.getByRole('button', { name: /Research benchmark/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load benchmark scenarios')
})

it('keeps repository inputs available for retry after a failed analysis', async () => {
  const user = userEvent.setup(), onRun = vi.fn().mockRejectedValueOnce(new Error('Provider timed out')).mockResolvedValueOnce(undefined)
  render(<RepositoryDialog open onOpenChange={vi.fn()} onRun={onRun} busy={false} />)
  await user.click(screen.getByRole('button', { name: /Public GitHub/ }))
  await user.type(screen.getByLabelText('Repository URL'), 'https://github.com/example/project')
  await user.click(screen.getByRole('button', { name: 'Start review' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Provider timed out')
  expect(screen.getByLabelText('Repository URL')).toHaveValue('https://github.com/example/project')
  await user.click(screen.getByRole('button', { name: 'Start review' }))
  await waitFor(() => expect(onRun).toHaveBeenCalledTimes(2))
})

it('retries unavailable scenarios and clears source-specific failures when switching to the demo', async () => {
  const user = userEvent.setup()
  vi.mocked(api.benchmarks).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([{ id: 'shipping_basis', domain: 'shipping' }])
  render(<RepositoryDialog open onOpenChange={vi.fn()} onRun={vi.fn()} busy={false} />)
  await user.click(screen.getByRole('button', { name: /Research benchmark/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load benchmark scenarios')
  await user.click(screen.getByRole('button', { name: 'Retry scenarios' }))
  await screen.findByRole('option', { name: 'shipping / shipping_basis' })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Local demo/ }))
  expect(screen.getByRole('button', { name: 'Start review' })).toBeEnabled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
