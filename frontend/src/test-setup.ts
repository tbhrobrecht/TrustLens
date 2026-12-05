import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(cleanup)
// The app writes the view and review into the URL; never leak it into the next test.
afterEach(() => { window.history.replaceState(null, '', '/') })
