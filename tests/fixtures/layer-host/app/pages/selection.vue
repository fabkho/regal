<script setup lang="ts">
// A host with its own selection delegate: the row reports the activation,
// measure/hold/release and invalidations, and shows a labelled 2D fallback
// from the same synthetic Books when WebGL is unavailable (tests/e2e/row-selection.test.ts).
import type { RegalLibraryFile } from '#layers/regal/shared/types/libraryFile'
import type { RowSelection, RowSelectionDelegate } from '#layers/regal/app/utils/row/selection'
import rawLibrary from '../../public/books/library.json'

useHead({ title: 'Selection — host' })
const withPublicAssets = (book: RegalLibraryFile['books'][number]): RegalLibraryFile['books'][number] => {
  const assets = book.assets
  if (!assets) return book
  const url = (value: string | undefined) => value && !/^(?:https?:|data:|blob:|\/)/.test(value) ? `/books/${value}` : value
  return { ...book, assets: { ...assets, front: url(assets.front), spine: url(assets.spine), back: url(assets.back) } }
}
const initial = rawLibrary as unknown as RegalLibraryFile
const library = ref<RegalLibraryFile>({ ...initial, books: initial.books.map(withPublicAssets) })

interface SelectionFixture {
  selection: RowSelection
  measure: () => unknown
  hold: () => boolean
  release: () => void
  events: () => string[]
  invalidations: () => string[]
  removeBook: (id: string) => void
  renameBook: (id: string, title: string) => void
}

const events: string[] = []
const invalidations: string[] = []

const selection: RowSelectionDelegate = (selected) => {
  events.push(`${selected.trigger}|${selected.origin}|${selected.id}`)
  selected.onInvalidate(reason => invalidations.push(reason))
  const fixture: SelectionFixture = {
    selection: selected,
    measure: () => selected.measure(),
    hold: () => selected.hold(),
    release: () => selected.release(),
    events: () => [...events],
    invalidations: () => [...invalidations],
    removeBook: (id) => {
      const document = library.value
      library.value = { ...document, books: document.books.filter(book => book.id !== id) }
    },
    renameBook: (id, title) => {
      const document = library.value
      library.value = { ...document, books: document.books.map(book => book.id === id ? { ...book, title } : book) }
    },
  }
  ;(window as unknown as { __rowSelection?: SelectionFixture }).__rowSelection = fixture
  return true
}
</script>

<template>
  <div class="selection-page">
    <h1>Selection</h1>
    <RegalBooksRow
      class="selection-page__row"
      label="Shelf"
      :library="library"
      :selection="selection"
    >
      <template #fallback="{ books, reason }">
        <div
          class="selection-page__fallback"
          role="list"
          aria-label="Shelf 2D fallback"
          :data-reason="reason"
        >
          <button
            v-for="book in books"
            :key="book.id"
            type="button"
            role="listitem"
            class="selection-page__fallback-book"
            :data-book-id="book.id"
          >
            {{ book.title }}
          </button>
        </div>
      </template>
    </RegalBooksRow>
  </div>
</template>

<style scoped>
.selection-page {
  padding: 1rem;
}

.selection-page__row {
  width: 360px;
  height: 300px;
}

.selection-page__fallback {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  align-items: flex-start;
}

.selection-page__fallback-book {
  font: inherit;
}
</style>
