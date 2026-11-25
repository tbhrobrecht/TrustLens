import { expect, it } from 'vitest'
import type { Analysis } from '../api'
import { assessmentStatus, reviewNotice } from './assessment'

function review(requirements: boolean): Analysis {
  return { id: 'saved', created_at: '', mode: 'hybrid', model: 'local-model', findings: [], snapshot: { repository: 'repo', branch: 'main', revision: 'commit', source: 'github', scope: '', warnings: [], artifacts: [{ path: requirements ? 'worksheet.pdf' : 'code.py', kind: requirements ? 'requirements' : 'code', content: 'source', size_bytes: 6 }] } }
}

it('does not reinterpret legacy forced-zero reviews as clean completed assessments', () => {
  const saved = review(false)
  expect(assessmentStatus(saved)).toBe('missing_requirements')
  expect(reviewNotice(saved)).toBe('')
  expect(saved.assessment).toBeUndefined()
})

it('distinguishes a completed comparison with zero findings from missing input', () => {
  expect(assessmentStatus(review(true))).toBe('completed')
  expect(reviewNotice(review(true))).toContain('not a clean bill of health')
})

it('honors explicit assessment metadata and keeps missing provider configuration distinct', () => {
  const saved = review(true)
  saved.assessment = { status: 'missing_requirements', message: 'No baseline selected', requirement_paths: [], llm_inference_performed: false }
  expect(assessmentStatus(saved)).toBe('missing_requirements')
  saved.assessment = null; saved.mode = 'unconfigured'
  expect(assessmentStatus(saved)).toBe('not_run')
})
