<script lang="ts">
  import { onMount } from 'svelte'
  import { EditorState } from '@codemirror/state'
  import { EditorView, keymap, placeholder, drawSelection } from '@codemirror/view'
  import { history, historyKeymap, defaultKeymap, indentWithTab } from '@codemirror/commands'
  import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
  import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
  import { tags as t } from '@lezer/highlight'

  type Props = {
    id: string
    getContent: (id: string) => string
    onchange: (id: string, text: string) => void
    oncursor: (line: number) => void
  }
  let { id, getContent, onchange, oncursor }: Props = $props()

  let host: HTMLDivElement
  let view: EditorView | undefined = $state.raw()
  let current = ''
  // One state per note, so each tab keeps its own undo history and cursor.
  const states = new Map<string, EditorState>()

  const style = HighlightStyle.define([
    { tag: t.heading, fontWeight: '700', color: 'var(--text)' },
    { tag: t.strong, fontWeight: '700' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.strikethrough, textDecoration: 'line-through' },
    { tag: [t.link, t.url], color: 'var(--accent)' },
    { tag: t.monospace, color: 'var(--code)' },
    { tag: [t.processingInstruction, t.contentSeparator, t.quote], color: 'var(--muted)' },
  ])

  const create = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        history(),
        drawSelection(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        markdown({ base: markdownLanguage }),
        syntaxHighlighting(style),
        EditorView.lineWrapping,
        placeholder('Start writing…'),
        EditorView.contentAttributes.of({ spellcheck: 'true', autocapitalize: 'sentences', 'aria-label': 'Note editor' }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onchange(current, u.state.doc.toString())
          if (u.docChanged || u.selectionSet) oncursor(u.state.doc.lineAt(u.state.selection.main.head).number)
        }),
      ],
    })

  onMount(() => {
    current = id
    view = new EditorView({ state: create(getContent(id)), parent: host })
    return () => view?.destroy()
  })

  $effect(() => {
    if (!view || id === current) return
    states.set(current, view.state)
    current = id
    view.setState(states.get(id) ?? create(getContent(id)))
    oncursor(view.state.doc.lineAt(view.state.selection.main.head).number)
  })

  export function focus() {
    view?.focus()
  }

  /** Apply a change made outside the editor (e.g. ticking a task in read view). */
  export function replaceAll(text: string) {
    view?.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
  }

  export function forget(noteId: string) {
    states.delete(noteId)
  }

  export function wrap(before: string, after = before) {
    if (!view) return
    const { from, to } = view.state.selection.main
    const text = view.state.sliceDoc(from, to)
    view.dispatch({
      changes: { from, to, insert: before + text + after },
      selection: { anchor: from + before.length, head: to + before.length },
      userEvent: 'input',
    })
    view.focus()
  }

  export function prefix(mark: string) {
    if (!view) return
    const { state } = view
    const { from, to } = state.selection.main
    const changes = []
    for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
      const line = state.doc.line(n)
      changes.push(
        line.text.startsWith(mark)
          ? { from: line.from, to: line.from + mark.length }
          : { from: line.from, insert: mark },
      )
    }
    const set = state.changes(changes)
    view.dispatch({ changes: set, selection: state.selection.map(set, 1), userEvent: 'input' })
    view.focus()
  }
</script>

<div class="editor" bind:this={host}></div>

<style>
  .editor { height: 100%; }
  .editor :global(.cm-editor) { height: 100%; color: var(--text); }
  .editor :global(.cm-editor.cm-focused) { outline: none; }
  .editor :global(.cm-scroller) {
    font-family: ui-monospace, 'Cascadia Code', Consolas, monospace;
    font-size: 16px;
    line-height: 1.6;
  }
  .editor :global(.cm-content) {
    max-width: 860px;
    margin: 0 auto;
    padding: 16px 12px 30vh;
    caret-color: var(--text);
  }
  .editor :global(.cm-cursor) { border-left-color: var(--text); }
  .editor :global(.cm-selectionBackground) { background: var(--selection) !important; }
</style>
