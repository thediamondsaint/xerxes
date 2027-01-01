import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@hermes/plugin-sdk', async () => (await import('./group-test-utils')).pluginSdkMock({}))

import { useStickToBottom } from './canonical-group-details'

const api: { jumpToLatest: () => void; pinned: boolean } = { jumpToLatest: () => {}, pinned: true }

function Transcript({ item, swapped }: { item: string; swapped?: boolean }) {
  const stick = useStickToBottom()

  api.jumpToLatest = stick.jumpToLatest
  api.pinned = stick.pinned

  return <div ref={stick.ref} role="log">{swapped ? <section>{item}</section> : <div>{item}</div>}</div>
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function harness(initial: { item: string }) {
  let resize!: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  const view = render(<Transcript item={initial.item} />)
  const log = screen.getByRole('log')
  const box = { height: 500, top: 0, viewport: 100 }
  Object.defineProperties(log, {
    scrollHeight: { get: () => box.height },
    clientHeight: { get: () => box.viewport },
    scrollTop: { get: () => box.top, set: value => { box.top = Math.min(value, box.height - box.viewport) } }
  })

  return { box, log, resize: () => act(resize), view }
}

it('follows added messages, approvals and viewport changes, but preserves a reader’s place', () => {
  const { box, log, resize, view } = harness({ item: 'History' })
  resize()
  expect(box.top).toBe(400)

  for (const item of ['New sent message', 'Approval card']) {
    box.height += 400
    view.rerender(<Transcript item={item} />)
    // Layout can dispatch scroll before ResizeObserver while scrollTop stays put.
    fireEvent.scroll(log)
    resize()
    expect(box.top).toBe(box.height - box.viewport)
  }

  log.scrollTop = 200
  fireEvent.scroll(log)
  expect(api.pinned).toBe(false)
  box.height += 300
  resize()
  expect(box.top).toBe(200)

  log.scrollTop = box.height - box.viewport
  fireEvent.scroll(log)
  box.viewport = 50
  fireEvent.scroll(log)
  resize()
  expect(box.top).toBe(box.height - box.viewport)
})

it('keeps following when the panel swaps the content it was watching', async () => {
  const { box, log, resize, view } = harness({ item: 'Loading history' })
  resize()
  expect(box.top).toBe(400)

  // The placeholder gives way to the transcript: the observed node leaves the DOM and the scroll
  // position resets. Reading that as the reader scrolling up is what stranded the log mid-history.
  box.height = 900
  box.top = 0
  fireEvent.scroll(log)
  view.rerender(<Transcript item="History" swapped />)
  await act(async () => {})
  resize()
  expect(api.pinned).toBe(true)
  expect(box.top).toBe(box.height - box.viewport)
})

it('keeps following while a reply streams in, and yields when the reader scrolls up', () => {
  const { box, log, resize } = harness({ item: 'History' })
  resize()

  // A streaming reply: the content grows in small steps under a viewport that does not move, and the
  // browser may dispatch a scroll alongside the growth. None of it may unpin the log.
  for (let step = 0; step < 6; step++) {
    box.height += 120
    fireEvent.scroll(log)
    resize()
    expect(api.pinned).toBe(true)
    expect(box.top).toBe(box.height - box.viewport)
  }

  // The reader takes over mid-stream: a real upward move, larger than the growth in that same event.
  box.height += 40
  log.scrollTop = box.height - box.viewport - 300
  fireEvent.scroll(log)
  expect(api.pinned).toBe(false)

  // Growth after that leaves the reader where they put themselves.
  const held = box.top
  box.height += 400
  resize()
  expect(box.top).toBe(held)
})

it('returns to the newest entry on demand and starts following again', () => {
  const { box, log, resize, view } = harness({ item: 'History' })
  resize()

  log.scrollTop = 0
  fireEvent.scroll(log)
  expect(api.pinned).toBe(false)

  act(() => { api.jumpToLatest() })
  expect(api.pinned).toBe(true)
  expect(box.top).toBe(box.height - box.viewport)

  box.height += 500
  view.rerender(<Transcript item="Reply" />)
  resize()
  expect(box.top).toBe(box.height - box.viewport)
})
