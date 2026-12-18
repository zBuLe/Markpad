// Heading IDs, [TOC], hidden comments, and a small allowlist of HTML tags.
import type MarkdownItFactory from 'markdown-it'
type MarkdownIt = InstanceType<typeof MarkdownItFactory>

/** Prefix for generated IDs, so a heading called "Title" can't clobber anything on the page. */
export const ID_PREFIX = 'md-'

const slugify = (text: string) =>
  text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s/g, '-')

export function headings(md: MarkdownIt) {
  md.core.ruler.push('heading-ids', (state) => {
    const t = state.tokens
    const used = new Set<string>()
    const list: { level: number; id: string; text: string }[] = []

    for (let i = 0; i + 1 < t.length; i++) {
      if (t[i].type !== 'heading_open') continue
      const children = t[i + 1].children ?? []
      const last = children[children.length - 1]
      let custom: string | undefined
      if (last?.type === 'text') {
        last.content = last.content.replace(/\s*\{#([\w-]+)\}\s*$/, (_, id: string) => {
          custom = id
          return ''
        })
      }
      const text = children
        .filter((c) => ['text', 'code_inline', 'emoji', 'text_special'].includes(c.type))
        .map((c) => c.content)
        .join('')
      const base = custom ?? (slugify(text) || 'section')
      let id = base
      for (let n = 1; used.has(id); n++) id = `${base}-${n}`
      used.add(id)
      t[i].attrSet('id', ID_PREFIX + id)
      list.push({ level: Number(t[i].tag.slice(1)), id, text })
    }

    for (let i = 0; i + 2 < t.length; i++) {
      if (t[i].type !== 'paragraph_open' || t[i + 1].type !== 'inline') continue
      if (!/^(\[toc\]|\[\[toc\]\])$/i.test(t[i + 1].content.trim())) continue
      const top = Math.min(...list.map((h) => h.level))
      const esc = md.utils.escapeHtml
      const nav = new state.Token('html_block', '', 0)
      nav.content = list.length
        ? `<nav class="toc">${list
            .map((h) => `<a class="toc-${h.level - top}" href="#${esc(h.id)}">${esc(h.text)}</a>`)
            .join('')}</nav>\n`
        : ''
      t.splice(i, 3, nav)
    }
  })
}

const MARKERS = [
  ['<!--', '-->'],
  ['%%', '%%'],
] as const

export function comments(md: MarkdownIt) {
  // Comments on their own line(s), which may contain blank lines.
  md.block.ruler.before(
    'paragraph',
    'comment-block',
    (state, startLine, endLine, silent) => {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false
      const text = (l: number) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l])
      const marker = MARKERS.find(([open]) => text(startLine).startsWith(open))
      if (!marker) return false
      const [open, close] = marker
      for (let l = startLine; l < endLine; l++) {
        if (l > startLine && state.sCount[l] < state.blkIndent) break
        const s = l === startLine ? text(l).slice(open.length) : text(l)
        const at = s.indexOf(close)
        if (at < 0) continue
        // Text after the closing marker: leave it to the inline rule.
        if (s.slice(at + close.length).trim()) return false
        if (!silent) state.line = l + 1
        return true
      }
      return false
    },
    { alt: ['paragraph'] },
  )

  md.inline.ruler.before('text', 'comment-inline', (state) => {
    for (const [open, close] of MARKERS) {
      if (!state.src.startsWith(open, state.pos)) continue
      const end = state.src.indexOf(close, state.pos + open.length)
      if (end < 0 || end + close.length > state.posMax) return false
      state.pos = end + close.length
      return true
    }
    return false
  })
}

// Only these, and only without attributes. Everything else stays visible as text.
const TAG = /^<(\/?)(br|u|ins|sub|sup|mark|kbd)\s*(\/?)>/i

export function safeHtml(md: MarkdownIt) {
  md.inline.ruler.before('text', 'safe-html', (state, silent) => {
    if (state.src[state.pos] !== '<') return false
    const m = TAG.exec(state.src.slice(state.pos, state.pos + 16))
    if (!m) return false
    const name = m[2].toLowerCase()
    if (name === 'br' ? m[1] : m[3]) return false
    if (!silent) {
      // Nesting stays 0: markdown-it's delimiter stack crashes on an unmatched closing token.
      const token = state.push('safe_html', name, 0)
      token.content = m[0]
    }
    state.pos += m[0].length
    return true
  })

  md.renderer.rules.safe_html = (tokens, i) => {
    const { tag, content } = tokens[i]
    return content.startsWith('</') ? `</${tag}>` : `<${tag}>`
  }

  // A tag without its partner becomes text, so a stray <u> can't underline the rest of the note.
  md.core.ruler.after('inline', 'safe-html-balance', (state) => {
    for (const block of state.tokens) {
      if (block.type !== 'inline' || !block.children) continue
      const stack: typeof block.children = []
      const bad = new Set<(typeof block.children)[number]>()
      for (const tok of block.children) {
        if (tok.type !== 'safe_html' || tok.tag === 'br') continue
        if (!tok.content.startsWith('</')) stack.push(tok)
        else if (stack[stack.length - 1]?.tag === tok.tag) stack.pop()
        else bad.add(tok)
      }
      for (const tok of [...stack, ...bad]) {
        tok.type = 'text'
        tok.tag = ''
      }
    }
  })
}
