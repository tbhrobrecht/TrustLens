import { expect, it } from 'vitest'
import type { Artifact } from '../api'
import { citationLabel, pdfPageForLine } from './source-citation'

const pdf: Artifact = { path: 'worksheet.pdf', kind: 'requirements', content: 'one\n\ntwo', size_bytes: 8, media_type: 'application/pdf', pages: [{ page: 1, start_line: 1, end_line: 1 }, { page: 2, start_line: 3, end_line: 3 }] }

it('derives page references from stored mappings rather than model-provided page numbers', () => {
  expect(pdfPageForLine(pdf, 3)).toBe(2)
  expect(citationLabel({ path: pdf.path, start_line: 3, end_line: 3 }, [pdf])).toContain('PDF p.2')
  expect(citationLabel({ path: pdf.path, start_line: 1, end_line: 3 }, [pdf])).toContain('PDF p.1–2')
  expect(citationLabel({ path: 'code.py', start_line: 2, end_line: 2 }, [pdf])).toBe('L2')
})
