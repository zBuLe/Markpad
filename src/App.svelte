<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { registerSW } from 'virtual:pwa-register'
  import Editor from './lib/Editor.svelte'
  import { render, toggleTask } from './lib/markdown'
  import { frontmatterPattern } from './lib/frontmatter'
  import { ID_PREFIX } from './lib/markdown-extras'
  import { hydrate } from './lib/hydrate'
  import * as db from './lib/storage'
  import type { Note } from './lib/storage'

  let ready = $state(false)
  let loadError = $state('')
  let notes = $state<Note[]>([])
  let tabs = $state<string[]>([])
  let active = $state('')
  let mode = $state<'edit' | 'read'>('edit')
  let drawer = $state(false)
  let line = $state(1)
  let status = $state<'Saved' | 'Saving…' | 'Could not save!'>('Saved')
  let renaming = $state<string | null>(null)
  let renameValue = $state('')
  let confirming = $state<string | null>(null)
  let editor: Editor | undefined = $state()
  let fileInput: HTMLInputElement
  let updateReady = $state(false)

  const themes = ['system', 'light', 'dark'] as const
  type Theme = (typeof themes)[number]
  let theme = $state<Theme>((localStorage.getItem('theme') as Theme) || 'system')
  const media = matchMedia('(prefers-color-scheme: dark)')
  let systemDark = $state(media.matches)

  const note = $derived(notes.find((n) => n.id === active))
  const words = $derived(note?.content.trim() ? note.content.trim().split(/\s+/).length : 0)
  const html = $derived(mode === 'read' && note ? render(note.content) : '')
  const dark = $derived(theme === 'dark' || (theme === 'system' && systemDark))
  const sorted = $derived([...notes].sort((a, b) => b.updated - a.updated))

  function title(n: Note) {
    if (n.name) return n.name
    const fm = frontmatterPattern.exec(n.content)
    const fmTitle = fm && /^title:[ \t]*["']?(.+?)["']?[ \t]*$/m.exec(fm[1])
    if (fmTitle) return fmTitle[1].slice(0, 60)
    const body = fm ? n.content.slice(fm[0].length) : n.content
    const first = body.split('\n').find((l) => l.trim())
    const clean = first?.replace(/^[\s#>*+-]*(\[![\w-]+\][+-]?|\[[ xX]\])?/, '').replace(/[*_`~]|==/g, '').trim()
    return clean ? clean.slice(0, 60) : 'Untitled'
  }

  const dirty = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined

  function markDirty(id: string) {
    dirty.add(id)
    status = 'Saving…'
    clearTimeout(timer)
    timer = setTimeout(flush, 300)
  }

  async function flush() {
    clearTimeout(timer)
    const ids = [...dirty]
    dirty.clear()
    try {
      await Promise.all(
        ids.map((id) => {
          const n = notes.find((n) => n.id === id)
          return n && db.saveNote($state.snapshot(n))
        }),
      )
      if (!dirty.size) status = 'Saved'
    } catch (e) {
      console.error(e)
      ids.forEach((id) => dirty.add(id))
      status = 'Could not save!'
    }
  }

  function change(id: string, text: string) {
    const n = notes.find((n) => n.id === id)
    if (!n || n.content === text) return
    n.content = text
    n.updated = Date.now()
    markDirty(id)
  }

  function open(id: string) {
    if (!tabs.includes(id)) tabs.push(id)
    active = id
    drawer = false
  }

  function add(content = '', name: string | null = null) {
    const n: Note = { id: crypto.randomUUID(), name, content, updated: Date.now() }
    notes.push(n)
    markDirty(n.id)
    open(n.id)
    return n
  }

  async function newNote() {
    add()
    mode = 'edit'
    await tick()
    editor?.focus()
  }

  function drop(id: string) {
    const i = tabs.indexOf(id)
    if (i < 0) return
    tabs.splice(i, 1)
    if (active === id) {
      if (tabs.length) active = tabs[Math.min(i, tabs.length - 1)]
      else add()
    }
  }

  function remove(id: string) {
    notes = notes.filter((n) => n.id !== id)
    dirty.delete(id)
    editor?.forget(id)
    db.deleteNote(id).catch(() => (status = 'Could not save!'))
    drop(id)
    confirming = null
  }

  function closeTab(id: string) {
    const n = notes.find((n) => n.id === id)
    // Don't leave empty untitled notes piling up in the list.
    if (n && !n.name && !n.content.trim()) remove(id)
    else drop(id)
  }

  function startRename(n: Note) {
    renaming = n.id
    renameValue = title(n)
  }

  function finishRename() {
    const n = notes.find((n) => n.id === renaming)
    const v = renameValue.trim()
    if (n && v && v !== title(n)) {
      n.name = v
      markDirty(n.id)
    }
    renaming = null
  }

  async function importFiles() {
    for (const f of fileInput.files ?? []) {
      add((await f.text()).replace(/\r\n?/g, '\n'), f.name.replace(/\.(md|markdown|txt)$/i, ''))
    }
    fileInput.value = ''
  }

  function exportNote() {
    if (!note) return
    const url = URL.createObjectURL(new Blob([note.content], { type: 'text/markdown' }))
    const a = document.createElement('a')
    a.href = url
    a.download = title(note).replace(/[\\/:*?"<>|]/g, '-') + '.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function toggleMode() {
    mode = mode === 'edit' ? 'read' : 'edit'
    if (mode === 'edit') tick().then(() => editor?.focus())
  }

  let tip = $state('')
  let tipTimer: ReturnType<typeof setTimeout> | undefined

  function jumpTo(href: string) {
    let id = href.slice(1)
    try {
      id = decodeURIComponent(id)
    } catch {}
    const target = document.getElementById(ID_PREFIX + id) ?? document.getElementById(id)
    if (!target?.closest('.prose')) return
    for (let d = target.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true
    target.scrollIntoView({ block: 'start' })
  }

  function onReadClick(e: MouseEvent) {
    const el = e.target
    if (!(el instanceof Element)) return
    const link = el.closest('a[href^="#"]')
    if (link) {
      e.preventDefault()
      jumpTo(link.getAttribute('href')!)
      return
    }
    // There's no hover on a phone, so a tap shows what an abbreviation stands for.
    const abbr = el.closest('abbr[title]')
    if (abbr) {
      tip = `${abbr.textContent}: ${abbr.getAttribute('title')}`
      clearTimeout(tipTimer)
      tipTimer = setTimeout(() => (tip = ''), 3500)
      return
    }
    if (!(el instanceof HTMLInputElement) || !el.dataset.line || !note) return
    editor?.replaceAll(toggleTask(note.content, Number(el.dataset.line)))
  }

  function onKey(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    if (mod && !e.shiftKey && !e.altKey && ['e', 's', 'o'].includes(k)) {
      e.preventDefault()
      e.stopPropagation()
      if (k === 'e') toggleMode()
      if (k === 's') exportNote()
      if (k === 'o') fileInput.click()
    } else if (e.altKey && !mod && e.code === 'KeyN') {
      e.preventDefault()
      newNote()
    } else if (e.key === 'Escape' && drawer) drawer = false
  }

  $effect(() => {
    localStorage.setItem('theme', theme)
    const dark = theme === 'dark' || (theme === 'system' && systemDark)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#272727' : '#f3f4f6')
  })

  $effect(() => {
    if (!ready) return
    db.saveSession({ tabs: $state.snapshot(tabs), active, mode }).catch(() => {})
  })

  onMount(() => {
    const onScheme = () => (systemDark = media.matches)
    media.addEventListener('change', onScheme)
    const onHide = () => dirty.size && flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    window.addEventListener('keydown', onKey, true)

    const updateSW = registerSW({
      onNeedRefresh: () => (updateReady = true),
    })
    applyUpdate = async () => {
      await flush()
      updateSW(true)
    }

    ;(async () => {
      try {
        const [stored, s] = await Promise.all([db.loadNotes(), db.loadSession()])
        notes = stored
        tabs = s?.tabs.filter((id) => stored.some((n) => n.id === id)) ?? []
        mode = s?.mode ?? 'edit'
        if (tabs.length) active = tabs.includes(s!.active) ? s!.active : tabs[0]
        else if (stored.length) open(sorted[0].id)
        else add()
        ready = true
        navigator.storage?.persist?.()
      } catch (e) {
        console.error(e)
        loadError = 'Markpad could not open its storage in this browser. Private windows or blocked site data can cause this.'
      }
    })()
  })

  let applyUpdate = $state(() => {})
</script>

{#if loadError}
  <p class="error">{loadError}</p>
{:else if ready}
  <div class="app">
    <header>
      <button class="icon" onclick={() => (drawer = true)} aria-label="Notes" title="Notes">☰</button>
      <div class="tabs">
        {#each tabs as id (id)}
          {@const n = notes.find((n) => n.id === id)}
          {#if n}
            <div class="tab" class:on={id === active}>
              <button class="tab-title" onclick={() => (active = id)}>{title(n)}</button>
              <button class="tab-close" onclick={() => closeTab(id)} aria-label="Close tab">×</button>
            </div>
          {/if}
        {/each}
        <button class="icon" onclick={newNote} aria-label="New note" title="New note (Alt+N)">+</button>
      </div>
      <div class="mobile-title">{note ? title(note) : ''}</div>
      <button class="mode" onclick={toggleMode} title="Toggle edit/read (Ctrl+E)">
        {mode === 'edit' ? 'Read' : 'Edit'}
      </button>
    </header>

    <main>
      <div class="pane" class:hidden={mode !== 'edit'}>
        <Editor bind:this={editor} id={active} getContent={(id) => notes.find((n) => n.id === id)?.content ?? ''}
          onchange={change} oncursor={(l) => (line = l)} />
      </div>
      {#if mode === 'read'}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <article class="pane read" onclick={onReadClick}>
          <div class="prose" use:hydrate={{ html, dark }}>
            {#if note?.content.trim()}{@html html}{:else}<p class="empty">Nothing to read yet.</p>{/if}
          </div>
        </article>
      {/if}
    </main>

    {#if tip && mode === 'read'}<div class="tip" role="status">{tip}</div>{/if}

    {#if mode === 'edit'}
      <!-- preventDefault keeps focus in the editor, so the Android keyboard stays open -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="toolbar" onpointerdown={(e) => e.preventDefault()}>
        <button onclick={() => editor?.wrap('**')} aria-label="Bold"><b>B</b></button>
        <button onclick={() => editor?.wrap('*')} aria-label="Italic"><i>I</i></button>
        <button onclick={() => editor?.prefix('# ')} aria-label="Heading">H</button>
        <button onclick={() => editor?.prefix('- ')} aria-label="List">•</button>
        <button onclick={() => editor?.prefix('- [ ] ')} aria-label="Task">☑</button>
        <button onclick={() => editor?.wrap('[', '](url)')} aria-label="Link">🔗</button>
        <button onclick={() => editor?.wrap('`')} aria-label="Code">&lt;&gt;</button>
      </div>
    {/if}

    <footer>
      <span role="status" class:bad={status === 'Could not save!'}>{status}</span>
      <span>{words} {words === 1 ? 'word' : 'words'}</span>
      {#if updateReady}<button class="update" onclick={applyUpdate}>Update available</button>{/if}
      {#if mode === 'edit'}<span class="right">Ln {line}</span>{/if}
    </footer>
  </div>

  {#if drawer}
    <button class="scrim" onclick={() => (drawer = false)} aria-label="Close notes"></button>
    <aside>
      <div class="aside-head">
        <strong>Markpad</strong>
        <button class="icon" onclick={() => (drawer = false)} aria-label="Close">×</button>
      </div>
      <div class="actions">
        <button onclick={newNote}>New note</button>
        <button onclick={() => fileInput.click()}>Open .md file</button>
        <button onclick={exportNote}>Export current note</button>
        <button onclick={() => (theme = themes[(themes.indexOf(theme) + 1) % 3])}>Theme: {theme}</button>
      </div>
      <ul>
        {#each sorted as n (n.id)}
          <li class:on={n.id === active}>
            {#if renaming === n.id}
              <!-- svelte-ignore a11y_autofocus -->
              <input bind:value={renameValue} autofocus aria-label="Note name" onblur={finishRename}
                onkeydown={(e) => {
                  if (e.key === 'Enter') finishRename()
                  if (e.key === 'Escape') { e.stopPropagation(); renaming = null }
                }} />
            {:else if confirming === n.id}
              <span class="ask">Delete for good?</span>
              <button class="danger" onclick={() => remove(n.id)}>Delete</button>
              <button onclick={() => (confirming = null)}>Cancel</button>
            {:else}
              <button class="note-title" onclick={() => open(n.id)}>{title(n)}</button>
              <button class="icon" onclick={() => startRename(n)} aria-label="Rename" title="Rename">✎</button>
              <button class="icon" onclick={() => (confirming = n.id)} aria-label="Delete" title="Delete">🗑</button>
            {/if}
          </li>
        {/each}
      </ul>
    </aside>
  {/if}
{/if}

<input type="file" hidden bind:this={fileInput} onchange={importFiles} multiple
  accept=".md,.markdown,.txt,text/markdown,text/plain" />

<style>
  .app { display: flex; flex-direction: column; height: 100%; height: 100dvh; }
  .error { padding: 24px; }
  header {
    display: flex; align-items: center; gap: 4px;
    padding: 6px; padding-top: calc(6px + env(safe-area-inset-top));
    background: var(--panel); border-bottom: 1px solid var(--border);
  }
  .icon { min-width: 36px; height: 36px; font-size: 18px; flex-shrink: 0; }
  .tabs {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px;
    overflow-x: auto; scrollbar-width: thin;
  }
  .tab {
    display: flex; align-items: center; height: 36px; border-radius: 8px;
    color: var(--muted); flex: 0 1 200px; min-width: 110px;
  }
  .tab.on { background: var(--bg); color: var(--text); }
  .tab-title {
    flex: 1; min-width: 0; height: 100%; padding: 0 6px 0 12px; text-align: left;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 14px;
  }
  .tab-title:hover { background: none; }
  .tab-close { width: 28px; height: 28px; margin-right: 4px; flex-shrink: 0; }
  .mobile-title { display: none; }
  .mode {
    height: 36px; padding: 0 14px; background: var(--bg);
    border: 1px solid var(--border); font-size: 14px; flex-shrink: 0;
  }
  main { flex: 1; min-height: 0; position: relative; }
  .pane { position: absolute; inset: 0; }
  .pane.hidden { visibility: hidden; }
  .read { overflow-y: auto; }
  .empty { color: var(--muted); }
  .tip {
    position: fixed; left: 50%; bottom: 48px; transform: translateX(-50%); z-index: 5;
    width: max-content; max-width: calc(100% - 32px); padding: 8px 12px; border-radius: 8px;
    background: var(--text); color: var(--bg); font-size: 14px; pointer-events: none;
  }
  .toolbar {
    display: none; justify-content: space-around; padding: 4px;
    background: var(--panel); border-top: 1px solid var(--border);
  }
  .toolbar button { flex: 1; height: 42px; }
  footer {
    display: flex; align-items: center; gap: 16px;
    padding: 4px 12px; padding-bottom: calc(4px + env(safe-area-inset-bottom));
    font-size: 12px; color: var(--muted);
    background: var(--panel); border-top: 1px solid var(--border);
  }
  .right { margin-left: auto; }
  .bad { color: #dc2626; font-weight: 600; }
  .update { color: var(--accent); text-decoration: underline; }
  .scrim {
    position: fixed; inset: 0; background: #0006; border-radius: 0; z-index: 10; cursor: default;
  }
  .scrim:hover { background: #0006; }
  aside {
    position: fixed; z-index: 11; top: 0; bottom: 0; left: 0; width: min(300px, 85vw);
    display: flex; flex-direction: column;
    background: var(--panel); border-right: 1px solid var(--border);
    padding: calc(8px + env(safe-area-inset-top)) 8px calc(8px + env(safe-area-inset-bottom));
  }
  .aside-head { display: flex; align-items: center; justify-content: space-between; padding-left: 10px; }
  .actions { display: flex; flex-direction: column; padding: 8px 0; border-bottom: 1px solid var(--border); }
  .actions button { text-align: left; padding: 10px; }
  ul { list-style: none; margin: 0; padding: 8px 0; overflow-y: auto; flex: 1; }
  li { display: flex; align-items: center; border-radius: 8px; min-height: 42px; }
  li.on { background: var(--bg); }
  .note-title {
    flex: 1; min-width: 0; text-align: left; padding: 10px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  li input {
    flex: 1; min-width: 0; padding: 8px; background: var(--bg);
    border: 1px solid var(--accent); border-radius: 8px;
  }
  .ask { flex: 1; padding-left: 10px; font-size: 13px; }
  li button:not(.note-title):not(.icon) { padding: 8px; font-size: 13px; }
  .danger { color: #dc2626; }

  @media (max-width: 700px) {
    .tabs { display: none; }
    .mobile-title {
      display: block; flex: 1; min-width: 0; padding: 0 6px; font-weight: 600;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .toolbar { display: flex; }
  }
</style>
