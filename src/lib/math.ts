// Syntax for math ($...$, $$...$$, ```math) and diagrams (```mermaid).
// This only emits placeholders; hydrate.ts turns them into real math and SVG,
// loading KaTeX and Mermaid only when a note actually uses them.
import type MarkdownItFactory from 'markdown-it'

type MarkdownIt = InstanceType<typeof MarkdownItFactory>

// The TeX itself lives in the element's text, not in an attribute: DOMPurify deletes any
// attribute containing "-->" or "]>", which both show up in real TeX and diagrams.
const placeholder = (esc: (s: string) => string, tex: string, display: boolean) =>
  `<${display ? 'div' : 'span'} class="math${display ? ' math-display' : ''}" data-math${
    display ? ' data-display' : ''
  }>${esc(display ? `$$${tex}$$` : `$${tex}$`)}</${display ? 'div' : 'span'}>`

export function math(md: MarkdownIt) {
  const esc = md.utils.escapeHtml

  // Inline $x$ and $$x$$. Pandoc's rules: the opening $ can't be followed by a space, the
  // closing $ can't follow a space or precede a digit, so "costs $5 and $10" stays text.
  md.inline.ruler.before('escape', 'math', (state, silent) => {
    const src = state.src
    const start = state.pos
    if (src[start] !== '$') return false
    const display = src[start + 1] === '$'
    const open = display ? 2 : 1
    if (start + open >= state.posMax) return false
    if (!display && /\s/.test(src[start + open])) return false

    let end = start + open
    for (; end < state.posMax; end++) {
      const ch = src[end]
      if (ch === '\\') {
        end++
        continue
      }
      if (ch !== '$') continue
      if (display) {
        if (src[end + 1] === '$') break
        continue
      }
      // A $ that can't close inline math means this wasn't math at all.
      if (/\s/.test(src[end - 1]) || /\d/.test(src[end + 1] ?? '')) return false
      break
    }
    if (end >= state.posMax) return false
    const tex = src.slice(start + open, end)
    if (!tex.trim()) return false
    if (!silent) {
      const token = state.push('math', '', 0)
      token.content = tex
      token.meta = { display }
    }
    state.pos = end + open
    return true
  })

  // $$ on its own line(s), possibly spanning blank lines.
  md.block.ruler.before(
    'fence',
    'math-block',
    (state, startLine, endLine, silent) => {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false
      const line = (l: number) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l])
      const first = line(startLine)
      if (!first.startsWith('$$')) return false

      let tex: string | undefined
      let last = startLine
      const rest = first.slice(2)
      const same = rest.indexOf('$$')
      if (same >= 0) {
        if (rest.slice(same + 2).trim()) return false
        tex = rest.slice(0, same)
      } else {
        const body = [rest]
        for (let l = startLine + 1; l < endLine; l++) {
          const text = line(l)
          const at = text.indexOf('$$')
          if (at >= 0) {
            if (text.slice(at + 2).trim()) return false
            body.push(text.slice(0, at))
            tex = body.join('\n')
            last = l
            break
          }
          body.push(text)
        }
      }
      if (tex === undefined || !tex.trim()) return false
      if (silent) return true
      const token = state.push('math', '', 0)
      token.block = true
      token.content = tex.trim()
      token.meta = { display: true }
      token.map = [startLine, last + 1]
      state.line = last + 1
      return true
    },
    { alt: ['paragraph', 'reference', 'blockquote', 'list'] },
  )

  md.renderer.rules.math = (tokens, i) => {
    const t = tokens[i]
    return placeholder(esc, t.content, Boolean(t.meta?.display)) + (t.block ? '\n' : '')
  }

  const fence = md.renderer.rules.fence!
  md.renderer.rules.fence = (tokens, i, options, env, self) => {
    const lang = tokens[i].info.trim().split(/\s+/)[0].toLowerCase()
    if (lang === 'math') return placeholder(esc, tokens[i].content.trim(), true) + '\n'
    if (lang === 'mermaid') {
      const code = tokens[i].content
      return `<pre class="mermaid" data-mermaid><code>${esc(code)}</code></pre>\n`
    }
    return fence(tokens, i, options, env, self)
  }
}
