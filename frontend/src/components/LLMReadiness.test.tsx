import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { api, type LLMStatus } from '../api'
import { LLMReadiness } from './LLMReadiness'

vi.mock('../api', () => ({ api: { llmStatus: vi.fn(), verifyLLM: vi.fn() } }))
const ready: LLMStatus = { configured: true, model: 'qwen3:8b', endpoint_scope: 'loopback', reachable: true, model_available: true, inference_verified: null, verified_at: null, error_code: null }
beforeEach(() => vi.resetAllMocks())

it('distinguishes configuration and model listing from verified inference', async () => {
  vi.mocked(api.llmStatus).mockResolvedValue(ready)
  vi.mocked(api.verifyLLM).mockResolvedValue({ ...ready, inference_verified: true, verified_at: '2026-11-24T12:00:00Z' })
  render(<LLMReadiness />)
  expect(await screen.findByText(/Configured: Yes/)).toHaveTextContent('Reachable: Yes · Model available: Yes · Verified inference: Not checked')
  expect(api.verifyLLM).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Verify with synthetic input' }))
  expect(await screen.findByText(/Verified inference: Yes/)).toBeInTheDocument()
})

it('shows failed inference without implying the server or model is missing', async () => {
  vi.mocked(api.llmStatus).mockResolvedValue(ready)
  vi.mocked(api.verifyLLM).mockResolvedValue({ ...ready, inference_verified: false, error_code: 'malformed_response' })
  render(<LLMReadiness />)
  await screen.findByText(/Configured: Yes/)
  await userEvent.click(screen.getByRole('button', { name: 'Verify with synthetic input' }))
  expect(await screen.findByText(/Verified inference: No/)).toHaveTextContent('Model available: Yes')
  expect(screen.getByText('LLM check: malformed response')).toBeInTheDocument()
})

it('does not infer model availability when the server cannot be reached', async () => {
  vi.mocked(api.llmStatus).mockResolvedValue({ ...ready, reachable: false, model_available: null, error_code: 'unreachable' })
  render(<LLMReadiness />)
  expect(await screen.findByText(/Reachable: No/)).toHaveTextContent('Model available: Not checked')
  expect(screen.getByRole('button', { name: 'Verify with synthetic input' })).toBeDisabled()
})

it('discloses the configured division between semantic findings and static graph links', async () => {
  vi.mocked(api.llmStatus).mockResolvedValue({ ...ready, output_scope: 'findings' })
  render(<LLMReadiness />)
  expect(await screen.findByText('LLM assumption findings · Static graph links')).toBeInTheDocument()
})

it.each([['qwen3:8b', 'Yes'], ['another-model', 'Not checked']])('binds historical inference verification to model %s', async (model, expected) => {
  vi.mocked(api.llmStatus).mockResolvedValue({ ...ready, last_verification: { model, inference_verified: true, verified_at: '2026-11-24T07:31:00Z' } })
  render(<LLMReadiness />)
  expect(await screen.findByText(/Configured: Yes/)).toHaveTextContent(`Verified inference: ${expected}`)
  expect(screen.getByText(/Last successful inference:/)).toHaveTextContent(model)
})
