// RegalBooksRow's optional selection delegate (docs/nuxt-layer.md): the gate
// runs before Regal's own pick/breakout/history/focus; a handled path leaves
// the row untouched; hold freezes it; release restores it idempotently;
// invalidation fires once; the #fallback slot covers no WebGL. TresCanvas is
// stubbed, the mesh bridge is faked so this runs without WebGL.
import { beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { h, nextTick } from 'vue'
import { RegalBooksRow, RowCard } from '#components'
import { useRuntimeConfig, useState } from '#imports'
import type { Book } from '#layers/regal/shared/types/book'
import type { RowSelection, RowSelectionDelegate, RowSelectionInvalidation, RowSelectionMeasure } from '#layers/regal/app/utils/row/selection'

const BOOK: Book = {
  id: 'fx-row-1',
  title: 'A Synthetic Row Book',
  seriesTitle: null,
  author: 'Ada Example',
  additionalAuthors: [],
  isbn10: null,
  isbn13: null,
  pages: 200,
  binding: 'Paperback',
  yearPublished: 2020,
  originalYear: 2020,
  rating: 4,
  status: 'read',
  tags: [],
  dateRead: '2025-03-01',
  dateAdded: '2025-01-01',
  review: null,
  reviewHasSpoiler: false,
  readCount: 1,
  description: 'A made-up blurb.',
}

const OTHER: Book = { ...BOOK, id: 'fx-row-2', title: 'A Second Synthetic Book' }

const MEASURE: RowSelectionMeasure = {
  bookId: BOOK.id,
  face: 'front',
  rect: { left: 10, top: 20, width: 30, height: 40 },
  clip: { left: 10, top: 20, width: 30, height: 40 },
  corners: {
    front: [[10, 20], [20, 20], [20, 40], [10, 40]],
    back: [[10, 20], [20, 20], [20, 40], [10, 40]],
    spine: [[10, 20], [20, 20], [20, 40], [10, 40]],
    fore: [[10, 20], [20, 20], [20, 40], [10, 40]],
    head: [[10, 20], [20, 20], [20, 40], [10, 40]],
    tail: [[10, 20], [20, 20], [20, 40], [10, 40]],
  },
  pose: { position: [0, 0, 0], quaternion: [0, 0, 0, 1], thickness: 0.02, height: 0.2, depth: 0.13 },
  camera: { fov: 30, aspect: 1, position: [0, 0.3, 1], quaternion: [0, 0, 0, 1], viewOffset: null },
  canvas: { rect: { left: 0, top: 0, width: 340, height: 298 }, cssWidth: 340, cssHeight: 298, pixelRatio: 1 },
  time: 0,
}

type CardState = {
  pick: { bookId: string | null, face: 'front' | 'back' }
  held: string | null
  unavailable: string | null
  ctx: {
    focused: { value: string | null }
    held: { value: string | null }
    meshSelection: { measure: (id: string) => RowSelectionMeasure | null, hold: (id: string) => boolean, release: (id: string) => void } | null
    invalidateSelection: ((reason: RowSelectionInvalidation) => void) | null
  }
}

type RowOptions = NonNullable<Parameters<typeof mountSuspended<typeof RegalBooksRow>>[1]>

async function mountRow(options: RowOptions = {}) {
  const wrapper = await mountSuspended(RegalBooksRow, {
    ...options,
    global: { stubs: { TresCanvas: true } },
  })
  await nextTick()
  await nextTick()
  return wrapper
}

/** Fakes RowBooks' mesh half so the card's gate/hold/release runs without a WebGL scene. */
function fakeMesh(card: CardState) {
  const calls = { measure: 0, hold: [] as string[], release: [] as string[] }
  card.ctx.meshSelection = {
    measure: () => {
      calls.measure++
      return MEASURE
    },
    hold: (id) => {
      calls.hold.push(id)
      card.ctx.held.value = id
      return id === BOOK.id
    },
    release: (id) => {
      calls.release.push(id)
      if (card.ctx.held.value === id) card.ctx.held.value = null
    },
  }
  return calls
}

const regalConfig = () => useRuntimeConfig().public.regal as { librarySrc: string }

beforeEach(() => {
  useState('regal:library-loaded').value = regalConfig().librarySrc
  useState<Book[]>('library:books').value = [BOOK]
  useState('library:error').value = null
})

describe('RegalBooksRow selection gate', () => {
  it('intercepts scroller Enter before pick/breakout/history/focus, with measure/hold/release', async () => {
    const selections: RowSelection[] = []
    const selection: RowSelectionDelegate = (selected) => {
      selections.push(selected)
      return true
    }
    const wrapper = await mountRow({ props: { selection } })
    const card = wrapper.findComponent(RowCard).vm as unknown as CardState
    const calls = fakeMesh(card)
    card.ctx.focused.value = BOOK.id
    const scroller = wrapper.find('.row-card__scroller')
    const scrollerElement = scroller.element as HTMLElement
    scrollerElement.focus()
    const beforeActive = document.activeElement
    const beforeHistory = { length: history.length, state: JSON.stringify(history.state) }
    const beforeScroll = scroller.element.scrollLeft

    await scroller.trigger('keydown', { key: 'Enter' })
    await nextTick()

    expect(selections).toHaveLength(1)
    const selected = selections[0]!
    expect(selected.id).toBe(BOOK.id)
    expect(selected.book.title).toBe(BOOK.title)
    expect(selected.trigger).toBe('keyboard')
    expect(selected.origin).toBe('scroller')
    expect(selected.event).toBeInstanceOf(KeyboardEvent)

    // No Regal default mutation of any kind.
    expect(card.pick.bookId).toBeNull()
    expect(wrapper.find('.row-card').attributes('data-picked')).toBe('')
    expect(wrapper.find('.row-card__details').exists()).toBe(false)
    expect(wrapper.find('.row-card__view--out').exists()).toBe(false)
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.activeElement).toBe(beforeActive)
    expect(scroller.element.scrollLeft).toBe(beforeScroll)
    expect({ length: history.length, state: JSON.stringify(history.state) }).toEqual(beforeHistory)

    expect(selected.measure()).toEqual(MEASURE)
    expect(calls.measure).toBe(1)
    expect(selected.hold()).toBe(true)
    expect(selected.hold()).toBe(true)
    await nextTick()
    expect(calls.hold).toEqual([BOOK.id])
    expect(card.ctx.held.value).toBe(BOOK.id)
    expect(wrapper.find('.row-card').attributes('data-held')).toBe(BOOK.id)
    expect(wrapper.find('.row-card').classes()).toContain('row-card--held')

    // Measure stays valid while held (from the actual mesh's pose before hiding).
    expect(selected.measure()).toEqual(MEASURE)

    selected.release()
    selected.release()
    await nextTick()
    expect(calls.release).toEqual([BOOK.id])
    expect(card.ctx.held.value).toBeNull()
    expect(wrapper.find('.row-card').attributes('data-held')).toBe('')
    expect(card.pick.bookId).toBeNull()
    expect(history.state?.regalRowPick).toBeUndefined()
  })

  it('intercepts the accessible list before centreBook (no scroll change) and reports its origin', async () => {
    const selections: RowSelection[] = []
    const selection: RowSelectionDelegate = (selected) => {
      selections.push(selected)
      return true
    }
    const wrapper = await mountRow({ props: { selection } })
    const card = wrapper.findComponent(RowCard).vm as unknown as CardState
    fakeMesh(card)
    const scroller = wrapper.find('.row-card__scroller')
    scroller.element.scrollLeft = 50

    const button = wrapper.find('.regal-book-list__button')
    button.element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    await nextTick()

    expect(selections).toHaveLength(1)
    expect(selections[0]!.id).toBe(BOOK.id)
    expect(selections[0]!.trigger).toBe('pointer')
    expect(selections[0]!.origin).toBe('accessible-list')
    expect(card.pick.bookId).toBeNull()
    expect(scroller.element.scrollLeft).toBe(50)
    expect(wrapper.find('.row-card__details').exists()).toBe(false)
  })

  it('sends a same-Book list request through the gate; put-away stays default', async () => {
    const selections: RowSelection[] = []
    const selection: RowSelectionDelegate = (selected) => {
      selections.push(selected)
      return false
    }
    const wrapper = await mountRow({ props: { selection } })
    const card = wrapper.findComponent(RowCard).vm as unknown as CardState
    fakeMesh(card)
    card.pick = { bookId: BOOK.id, face: 'front' }
    await nextTick()
    // Same Book on the accessible list: still runs the one gate, then default resets face to front.
    wrapper.find('.regal-book-list__button').element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await nextTick()
    expect(selections).toHaveLength(1)
    expect(selections[0]!.id).toBe(BOOK.id)
    expect(selections[0]!.origin).toBe('accessible-list')
    expect(card.pick).toEqual({ bookId: BOOK.id, face: 'front' })
    // Escape / put-away still works by default.
    card.pick = { bookId: BOOK.id, face: 'back' }
    await nextTick()
    history.back = (() => {}) as typeof history.back
    card.pick = { bookId: null, face: 'front' }
    await nextTick()
  })

  it('runs Regal\'s default path when the delegate returns false or throws', async () => {
    const wrapper = await mountRow({ props: { selection: () => false } })
    const card = wrapper.findComponent(RowCard).vm as unknown as CardState
    fakeMesh(card)
    card.ctx.focused.value = BOOK.id
    await wrapper.find('.row-card__scroller').trigger('keydown', { key: 'Enter' })
    await nextTick()
    await nextTick()
    expect(card.pick.bookId).toBe(BOOK.id)
    expect(wrapper.find('.row-card__details').exists()).toBe(true)
    expect(wrapper.find('.row-card').attributes('data-picked')).toBe(BOOK.id)
    expect(history.state?.regalRowPick).toBe(true)
    history.back = (() => {}) as typeof history.back
    card.pick = { bookId: null, face: 'front' }
    await nextTick()

    const wrapper2 = await mountRow({
      props: {
        selection: () => {
          throw new Error('host failed')
        },
      },
    })
    const card2 = wrapper2.findComponent(RowCard).vm as unknown as CardState
    fakeMesh(card2)
    card2.ctx.focused.value = BOOK.id
    await wrapper2.find('.row-card__scroller').trigger('keydown', { key: 'Enter' })
    await nextTick()
    await nextTick()
    expect(card2.pick.bookId).toBe(BOOK.id)
    expect(wrapper2.find('.row-card__details').exists()).toBe(true)
  })

  it('exposes requestSelect for hosts with their own list (handled and default paths)', async () => {
    const selections: RowSelection[] = []
    const selection: RowSelectionDelegate = (selected) => {
      selections.push(selected)
      return true
    }
    const wrapper = await mountRow({ props: { selection, accessibleList: false } })
    const card = wrapper.findComponent(RowCard).vm as unknown as CardState
    fakeMesh(card)
    const exposed = wrapper.vm as unknown as { requestSelect: (id: string, trigger?: string) => boolean }
    expect(exposed.requestSelect(BOOK.id)).toBe(true)
    expect(selections[0]!.trigger).toBe('host')
    expect(selections[0]!.origin).toBe('host')
    expect(selections[0]!.id).toBe(BOOK.id)
    expect(card.pick.bookId).toBeNull()
    expect(exposed.requestSelect('missing-id')).toBe(false)

    const plain = await mountRow({ props: { accessibleList: false } })
    const card2 = plain.findComponent(RowCard).vm as unknown as CardState
    const exposed2 = plain.vm as unknown as { requestSelect: (id: string) => boolean }
    expect(exposed2.requestSelect(BOOK.id)).toBe(false)
    await nextTick()
    expect(card2.pick.bookId).toBe(BOOK.id)
  })
})

describe('RegalBooksRow selection hold, invalidation and fallback', () => {
  it('freezes the held row (scroll/wheel/keys) and invalidates once on resize, release restores', async () => {
    let handle: RowSelection | null = null
    const reasons: RowSelectionInvalidation[] = []
    const selection: RowSelectionDelegate = (selected) => {
      handle = selected
      selected.onInvalidate(reason => reasons.push(reason))
      return true
    }
    const wrapper = await mountRow({ props: { selection } })
    const card = wrapper.findComponent(RowCard).vm as unknown as CardState
    const calls = fakeMesh(card)
    card.ctx.focused.value = BOOK.id
    const scroller = wrapper.find('.row-card__scroller')
    scroller.element.scrollLeft = 40
    await scroller.trigger('keydown', { key: 'Enter' })
    await nextTick()

    expect(handle!.hold()).toBe(true)
    await nextTick()
    // A slipped scroll is undone while held.
    scroller.element.scrollLeft = 200
    await scroller.trigger('scroll')
    expect(scroller.element.scrollLeft).toBe(40)
    // Wheel and keyboard scroll keys are swallowed.
    const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true })
    scroller.element.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(true)
    const arrow = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    scroller.element.dispatchEvent(arrow)
    expect(arrow.defaultPrevented).toBe(true)
    expect(card.pick.bookId).toBeNull()

    // Resize invalidates once for the active hold (a second resize is ignored until re-held).
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(reasons).toEqual(['resize'])
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(reasons).toEqual(['resize'])

    handle!.release()
    await nextTick()
    expect(card.ctx.held.value).toBeNull()
    expect(calls.release).toEqual([BOOK.id])
    expect(scroller.element.scrollLeft).toBe(40)

    // Re-hold then unmount: invalidates 'unmount' and releases the mesh.
    expect(handle!.hold()).toBe(true)
    await nextTick()
    wrapper.unmount()
    expect(reasons).toEqual(['resize', 'unmount'])
    expect(calls.release).toEqual([BOOK.id, BOOK.id])
    expect(card.ctx.held.value).toBeNull()
  })

  it('invalidates removed and source-changed and releases, never creating a pick or history marker', async () => {
    let handle: RowSelection | null = null
    const reasons: RowSelectionInvalidation[] = []
    const selection: RowSelectionDelegate = (selected) => {
      handle = selected
      selected.onInvalidate(reason => reasons.push(reason))
      return true
    }
    const wrapper = await mountRow({ props: { selection } })
    const card = wrapper.findComponent(RowCard).vm as unknown as CardState
    fakeMesh(card)
    // A second Book keeps the card mounted when the held Book is removed.
    useState<Book[]>('library:books').value = [BOOK, OTHER]
    await nextTick()
    card.ctx.focused.value = BOOK.id
    await wrapper.find('.row-card__scroller').trigger('keydown', { key: 'Enter' })
    await nextTick()
    handle!.hold()
    await nextTick()
    history.back = (() => {}) as typeof history.back

    // Same id, changed Book record: source-changed; row releases the mesh.
    useState<Book[]>('library:books').value = [{ ...BOOK, title: 'Renamed' }, OTHER]
    await nextTick()
    await nextTick()
    await nextTick()
    expect(reasons).toEqual(['source-changed'])
    expect(card.ctx.held.value).toBeNull()
    expect(card.pick.bookId).toBeNull()
    expect(wrapper.find('.row-card__details').exists()).toBe(false)

    // A new activation after the source change holds again, then the Book disappears: removed.
    card.ctx.focused.value = BOOK.id
    await wrapper.find('.row-card__scroller').trigger('keydown', { key: 'Enter' })
    await nextTick()
    handle!.hold()
    await nextTick()
    useState<Book[]>('library:books').value = [OTHER]
    await nextTick()
    await nextTick()
    expect(reasons).toEqual(['source-changed', 'removed'])
    expect(card.ctx.held.value).toBeNull()
    expect(card.pick.bookId).toBeNull()
  })

  it('renders the #fallback slot with the books and reason when WebGL is unavailable', async () => {
    const wrapper = await mountRow({
      props: { selection: () => true },
      slots: {
        fallback: ({ books, reason }: { books: Book[], reason: string }) => h('div', { 'class': 'host-fallback', 'data-reason': reason }, books.map(book => book.title).join('|')),
      },
    })
    const card = wrapper.findComponent(RowCard).vm as unknown as CardState
    card.unavailable = 'no-webgl'
    await nextTick()
    await nextTick()
    const fallback = wrapper.find('.row-card__fallback')
    expect(fallback.exists()).toBe(true)
    expect(fallback.attributes('data-reason')).toBe('no-webgl')
    expect(wrapper.find('.host-fallback').text()).toBe(BOOK.title)
    expect(wrapper.find('canvas').exists()).toBe(false)
  })
})
