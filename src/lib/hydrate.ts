// Svelte action: after the rendered markdown is in the page, turn math and
// diagram placeholders into the real thing. KaTeX and Mermaid are big, so they
// are only fetched the first time a note needs them.
import { tick } from 'svelte'

type Options = { html: string; dark: boolean }

const svgCache = new Map<string, string>()
let counter = 0

async function renderMath(node: HTMLElement) {
  const items = [...node.querySelectorAll<HTMLElement>('.math[data-math]')]
  if (!items.length) return
  const [{ default: katex }] = await Promise.all([import('katex'), import('katex/dist/katex.min.css')])
  for (const el of items) {
    if (!el.isConnected) continue
    const display = 'display' in el.dataset
    const trim = display ? 2 : 1
    katex.render(el.textContent!.slice(trim, -trim), el, {
      displayMode: display,
      throwOnError: false,
      trust: false,
      strict: 'ignore',
      maxExpand: 1000,
    })
    el.removeAttribute('data-math')
  }
}

async function renderDiagrams(node: HTMLElement, dark: boolean) {
  // New placeholders, plus finished diagrams drawn for the other theme.
  const items = [...node.querySelectorAll<HTMLElement>('pre.mermaid[data-mermaid], .diagram[data-source]')].filter(
    (el) => el.dataset.dark !== String(dark),
  )
  if (!items.length) return
  const { default: mermaid } = await import('mermaid')
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: dark ? 'dark' : 'default',
    fontFamily: 'inherit',
  })
  for (const el of items) {
    const code = el.dataset.source ?? el.textContent ?? ''
    const key = `${dark}\n${code}`
    const box = document.createElement('div')
    try {
      let svg = svgCache.get(key)
      if (!svg) {
        svg = (await mermaid.render(`mermaid-${counter++}`, code)).svg
        svgCache.set(key, svg)
      }
      if (!el.isConnected) continue
      box.className = 'diagram'
      box.dataset.source = code
      box.dataset.dark = String(dark)
      box.innerHTML = svg
    } catch (e) {
      // Mermaid leaves a half-built element in the page when it fails.
      document.querySelectorAll(`[id^="dmermaid-"]`).forEach((n) => n.remove())
      if (!el.isConnected) continue
      box.className = 'diagram-error'
      box.textContent = `Diagram error: ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}`
      box.append(el.cloneNode(true))
      box.lastElementChild!.removeAttribute('data-mermaid')
    }
    el.replaceWith(box)
  }
}

export function hydrate(node: HTMLElement, opts: Options) {
  let run = 0
  async function go({ dark }: Options) {
    const mine = ++run
    await tick() // let {@html} put the new content in first
    if (mine !== run) return
    await Promise.allSettled([renderMath(node), renderDiagrams(node, dark)])
  }
  go(opts)
  return {
    update(next: Options) {
      go(next)
    },
    destroy() {
      run++
    },
  }
}
