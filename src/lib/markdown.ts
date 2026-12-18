import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import mark from 'markdown-it-mark'
import abbr from 'markdown-it-abbr'
import deflist from 'markdown-it-deflist'
import { full as emoji } from 'markdown-it-emoji'
import footnote from 'markdown-it-footnote'
import ins from 'markdown-it-ins'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import markdownLang from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import powershell from 'highlight.js/lib/languages/powershell'
import python from 'highlight.js/lib/languages/python'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import { frontmatterPattern } from './frontmatter'
import { comments, headings, safeHtml } from './markdown-extras'
import { math } from './math'

const languages = {
  bash, c, cpp, csharp, css, diff, go, java, javascript, json,
  markdown: markdownLang, php, powershell, python, rust, sql, typescript, xml, yaml,
}
for (const [name, lang] of Object.entries(languages)) hljs.registerLanguage(name, lang)

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  highlight: (code, lang) =>
    lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : '',
})
  .use(mark)
  .use(ins)
  .use(sub)
  .use(sup)
  .use(abbr)
  .use(deflist)
  .use(footnote)
  .use(emoji, { shortcuts: {} })
  .use(comments)
  .use(safeHtml)
  .use(math)
  .use(headings)

// Only a run of exactly two = or + is a highlight or insert marker. The plugins
// would otherwise pair up longer runs (like +=====+=====+) and swallow them.
md.inline.ruler.before('mark', 'long-runs', (state, silent) => {
  const ch = state.src[state.pos]
  if (ch !== '=' && ch !== '+') return false
  let end = state.pos
  while (end < state.posMax && state.src[end] === ch) end++
  if (end - state.pos < 3) return false
  if (!silent) state.pending += state.src.slice(state.pos, end)
  state.pos = end
  return true
})

// YAML frontmatter at the very top of a note, shown as a properties box.
md.block.ruler.before('hr', 'frontmatter', (state, startLine, _endLine, silent) => {
  if (startLine !== 0 || state.level !== 0) return false
  const m = frontmatterPattern.exec(state.src)
  if (!m) return false
  if (silent) return true
  const token = state.push('frontmatter', '', 0)
  token.content = m[1]
  state.line = m[0].replace(/\n$/, '').split('\n').length
  token.map = [0, state.line]
  return true
})

md.renderer.rules.frontmatter = (tokens, i) => {
  const esc = md.utils.escapeHtml
  const rows = tokens[i].content.split('\n').filter((l) => l.trim()).map((l) => {
    const kv = /^([\w][\w .-]*):\s*(.*)$/.exec(l)
    return kv
      ? `<div class="prop"><span class="key">${esc(kv[1])}</span><span>${esc(kv[2])}</span></div>`
      : `<div class="prop"><span class="key"></span><span>${esc(l.trim())}</span></div>`
  })
  return `<div class="frontmatter">${rows.join('')}</div>\n`
}

// Obsidian-style callouts: > [!note] Optional title   (+ or - makes it foldable)
md.core.ruler.after('block', 'callouts', (state) => {
  const t = state.tokens
  for (let i = 0; i + 2 < t.length; i++) {
    if (t[i].type !== 'blockquote_open' || t[i + 1].type !== 'paragraph_open' || t[i + 2].type !== 'inline') continue
    const [head, ...rest] = t[i + 2].content.split('\n')
    const m = /^\[!([\w-]+)\]([+-]?)(?:[ \t]+(.*))?$/.exec(head)
    if (!m) continue
    const type = m[1].toLowerCase()
    const fold = m[2]
    let close = i + 1
    while (t[close].type !== 'blockquote_close' || t[close].level !== t[i].level) close++
    t[i].tag = t[close].tag = fold ? 'details' : 'div'
    t[i].attrSet('class', 'callout')
    t[i].attrSet('data-callout', type)
    if (fold === '+') t[i].attrSet('open', '')

    const tag = fold ? 'summary' : 'div'
    const open = new state.Token('callout_title_open', tag, 1)
    open.attrSet('class', 'callout-title')
    open.block = true
    const text = new state.Token('inline', '', 0)
    text.content = m[3]?.trim() || type[0].toUpperCase() + type.slice(1)
    text.children = []
    const end = new state.Token('callout_title_close', tag, -1)
    end.block = true
    if (rest.length) {
      t[i + 2].content = rest.join('\n')
      t.splice(i + 1, 0, open, text, end)
    } else {
      t.splice(i + 1, 3, open, text, end)
    }
  }
})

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
