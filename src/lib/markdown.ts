import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'

const md = new MarkdownIt({ html: false, linkify: true, breaks: true })

// GFM task lists. Each checkbox remembers its source line so it can be toggled.
md.core.ruler.after('inline', 'task-lists', (state) => {
  const t = state.tokens
  for (let i = 2; i < t.length; i++) {
    if (t[i].type !== 'inline' || t[i - 1].type !== 'paragraph_open' || t[i - 2].type !== 'list_item_open') continue
    const first = t[i].children?.[0]
    const m = first?.type === 'text' && /^\[([ xX])\](\s+|$)/.exec(first.content)
    if (!first || !m || !t[i].map) continue
    first.content = first.content.slice(m[0].length)
    const box = new state.Token('html_inline', '', 0)
    box.content = `<input type="checkbox" data-line="${t[i].map![0]}"${m[1] === ' ' ? '' : ' checked'}> `
    t[i].children!.unshift(box)
    t[i - 2].attrJoin('class', 'task-item')
  }
})

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && !node.getAttribute('href')?.startsWith('#')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

export const render = (src: string) => DOMPurify.sanitize(md.render(src), { ADD_ATTR: ['target'] })

export function toggleTask(src: string, line: number): string {
  const lines = src.split('\n')
  if (lines[line] === undefined) return src
  lines[line] = lines[line].replace(/\[([ xX])\]/, (_, c) => (c === ' ' ? '[x]' : '[ ]'))
  return lines.join('\n')
}
