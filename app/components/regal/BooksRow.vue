<script setup lang="ts">
// Embed (Regal as a Nuxt layer): the Library as one horizontal row, the Stack
// turned 90°, for a card in a host page (a profile, a year in review). Its
// own Pick: it can share a page with RegalBooksStage or other rows. Give it a
// size from the host (it fills its box; min-height 18rem). A library file
// that can't be shown gets an error card instead of the 3D.
//
// Theming (docs/nuxt-layer.md: "Theming"): the same as RegalBooksStage. The card, its
// labels and buttons, the focus label (the tooltip) and the details (the
// detail panel) read the `--regal-*` tokens, also where they move to <body>
// on break-out; `theme` picks the light/dark set or follows the host,
// `unstyled` leaves only structure and layout, and the slots below replace
// the focus label's and the details' content.
import type { Book } from '#layers/regal/shared/types/book'
import type { RegalLibraryFile } from '#layers/regal/shared/types/libraryFile'
import type { Face } from '#layers/regal/app/utils/books/pick'
import type { RegalTheme } from '#layers/regal/app/utils/theme/tokens'
import type { RowIntroMode } from '#layers/regal/app/utils/row/intro'
import type { RowSelectionDelegate, RowSelectionOrigin, RowSelectionTrigger, RowUnavailableReason } from '#layers/regal/app/utils/row/selection'
import { rowBooks } from '#layers/regal/app/utils/row/layout'

const props = withDefaults(defineProps<{
  /** Where a picked Book is looked at: in the card, over the whole viewport, or the viewport on narrow screens only. */
  inspect?: 'card' | 'viewport' | 'auto'
  /** Only the newest this many Books (read and being read). */
  limit?: number | null
  /** Only the Books read in this year; the row then starts at January. */
  year?: number | null
  /** What the row is, for assistive technology. */
  label?: string
  /** Colour scheme of the card, its focus label and details; default `runtimeConfig.public.regal.theme` ('light'). */
  theme?: RegalTheme
  /** Structure and minimal layout CSS only: no colours, frame or type of Regal's. */
  unstyled?: boolean
  /**
   * Regal's Back button while a Book is out. `false` hides it: Escape, the
   * browser's Back, a tap beside the Book and the details' `close` still put
   * it back (a host with its own close in `#detail`). `#back` replaces it.
   */
  backButton?: boolean
  /**
   * Turning a Book taken out: `'free'` spins it about both axes like a
   * trackball (drag up/down tips it, left/right turns it); `'turntable'` turns
   * it left/right and tips it a little (the Stage's).
   */
  rotate?: 'free' | 'turntable'
  /**
   * The Books for assistive technology: a visually hidden list beside the canvas
   * (title, author, month finished, rating in words), each a button that takes the
   * Book out like a tap; it shows the same Books as the row (`limit`, `year`).
   * `false` for a host that renders its own.
   */
  accessibleList?: boolean
  /**
   * When the row's intro (the Books coming into place) plays: `'visible'` when
   * the row first shows (at least a third of it in the viewport; a row mounted
   * off screen holds its Books until then), `'mount'` as soon as its Spines are
   * drawn, wherever it is, `'none'` never (the Books just show). Reduce Motion:
   * never.
   */
  intro?: RowIntroMode
  /**
   * The Library as a document in memory (the library file's format,
   * docs/library-file.md) instead of the file at `runtimeConfig.public.regal.librarySrc`:
   * validated and shown at once, nothing fetched. For a host that builds a
   * Library on the device (an app's member shelves). Images: absolute URLs.
   */
  library?: RegalLibraryFile | null
  /**
   * Optional host selection delegate: called synchronously before Regal's own
   * inspect/breakout/history/focus; returning true leaves the row untouched.
   * Without it the row behaves exactly as before.
   */
  selection?: RowSelectionDelegate | null
}>(), { inspect: 'card', limit: null, year: null, label: '', theme: undefined, unstyled: false, backButton: true, rotate: 'free', accessibleList: true, intro: 'visible', library: null, selection: null })

defineSlots<{
  /** The focus label's content (title and stars under the Book in focus). */
  'tooltip'?: (scope: { book: Book }) => unknown
  /** The whole details' content. */
  'detail'?: (scope: { book: Book, close: () => void, flip: () => void, face: Face, sheet: boolean }) => unknown
  /** The details' head: title and the line under it. */
  'detail-header'?: (scope: { book: Book }) => unknown
  /** The line under the title (author, date read, stars). */
  'detail-meta'?: (scope: { book: Book, meta: string[] }) => unknown
  /** The blurb (wide cards and broken out); also shown for Books without one when passed. */
  'detail-about'?: (scope: { book: Book, description: string | null }) => unknown
  /** Turn over · drag or flick to turn. */
  'detail-actions'?: (scope: { book: Book, close: () => void, flip: () => void, face: Face }) => unknown
  /** Instead of Regal's Back button while a Book is out (top left of the card, or of the screen broken out). */
  'back'?: (scope: { book: Book, close: () => void, broken: boolean }) => unknown
  /** Shown when the 3D can't render (no WebGL, context lost, a renderer error): a labelled 2D surface from the same Books. */
  'fallback'?: (scope: { books: Book[], reason: RowUnavailableReason }) => unknown
}>()

useRegalLibrary(undefined, { library: () => props.library })
const { books, source, error } = useLibrary()
const shown = computed(() => rowBooks(books.value, { limit: props.limit, year: props.year }))
const ariaLabel = computed(() => props.label || (props.year ? `Books read in ${props.year}` : 'Books read'))

const root = ref<HTMLElement | null>(null)
const card = ref<{ requestSelect: (book: Book, trigger: RowSelectionTrigger, origin: RowSelectionOrigin) => boolean } | null>(null)
const { rootAttrs } = provideRegalUi({
  theme: () => props.theme,
  unstyled: () => props.unstyled,
  root,
  slots: useSlots(),
})

/** Host-driven activation (its own list/keyboard buttons): same gate, default row path when unhandled. */
function requestSelect(id: string, trigger: RowSelectionTrigger = 'host', origin: RowSelectionOrigin = 'host'): boolean {
  const book = shown.value.find(candidate => candidate.id === id)
  if (!book) return false
  return card.value?.requestSelect(book, trigger, origin) ?? false
}

defineExpose({ requestSelect })
</script>

<template>
  <div
    ref="root"
    v-bind="rootAttrs"
    class="regal-books-row"
  >
    <LibraryFileError
      v-if="error"
      class="regal-books-row__error"
      :error="error"
      :src="source?.src"
    />
    <RowCard
      v-else-if="shown.length"
      ref="card"
      class="regal-books-row__card"
      :books="shown"
      :inspect="props.inspect"
      :start="props.year ? 'oldest' : 'newest'"
      :label="ariaLabel"
      :back-button="props.backButton"
      :rotate="props.rotate"
      :accessible-list="props.accessibleList"
      :intro="props.intro"
      :selection="props.selection"
    >
      <template
        v-if="$slots.fallback"
        #fallback="scope"
      >
        <slot
          name="fallback"
          v-bind="scope"
        />
      </template>
    </RowCard>
    <p
      v-else-if="source"
      class="regal-books-row__status"
    >
      No books to show
    </p>
  </div>
</template>

<style scoped>
.regal-books-row {
  position: relative;
  display: grid;
  min-height: 18rem;
  color: var(--_regal-ink);
  font-family: var(--_regal-font-body);
  font-size: var(--_regal-size-base);
  line-height: 1.4;
}

.regal-books-row :deep(*),
.regal-books-row :deep(*::before),
.regal-books-row :deep(*::after) {
  box-sizing: border-box;
}

.regal-books-row__card {
  min-height: 0;
}

.regal-books-row__error {
  margin: 1rem;
}

.regal-books-row__status {
  place-self: center;
  margin: 0;
  color: var(--_regal-ink-faint);
  font-size: var(--_regal-size-body);
  text-transform: var(--_regal-label-case);
  letter-spacing: var(--_regal-label-tracking);
}
</style>

<style src="../../assets/css/regal-theme.css"></style>
