import { expect, it } from 'vitest'

import { dispatchDirective, dispatchHandle } from './group-task-dispatch'

it('addresses the member by handle and names the delegation tool', () => {
  const text = dispatchDirective('programmer', 'write the failing test first')

  expect(text.startsWith('@programmer ')).toBe(true)
  expect(text).toContain('delegate_task')
  expect(text.endsWith('write the failing test first')).toBe(true)
})

it('never doubles an @ the stored handle already carries', () => {
  expect(dispatchHandle('@reviewer')).toBe('@reviewer')
  expect(dispatchHandle('  reviewer  ')).toBe('@reviewer')
  expect(dispatchHandle('@')).toBe('')
})

it('posts no address when there is no handle to address', () => {
  const text = dispatchDirective('', 'summarise the diff')

  expect(text.startsWith('@')).toBe(false)
  expect(text).toContain('summarise the diff')
})

it('keeps the goal verbatim and refuses a blank one', () => {
  const goal = 'Check `pnpm run lint`\nand report the exact error, not a summary.'

  expect(dispatchDirective('programmer', `  ${goal}  `)).toContain(goal)
  expect(dispatchDirective('programmer', '   ')).toBe('')
  expect(dispatchDirective('programmer', '')).toBe('')
})
