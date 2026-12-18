import { expect, test } from 'vitest'
import { render } from './markdown'

const dom = (src: string) => {
  const el = document.createElement('div')
  el.innerHTML = render(src)
  return el
}

test('==text== is highlighted', () => {
  expect(dom('a ==before **March**== b').querySelector('mark')?.textContent).toBe('before March')
})

test.each([
  '+---------------+---------------+--------------------+\n| Fruit         | Price         | Advantages         |\n+===============+===============+====================+',
  'before=====middle=====after',
  'a===b===c',
  'x====y====z',
])('runs of three or more = stay literal: %s', (src) => {
  const el = dom(src)
  expect(el.querySelector('mark')).toBeNull()
  expect(el.textContent?.trim()).toBe(src)
})

test('a long run does not stop a real highlight on the same line', () => {
  const el = dom('a=====b=====c ==yes== d')
  expect(el.querySelector('mark')?.textContent).toBe('yes')
  expect(el.textContent?.trim()).toBe('a=====b=====c yes d')
})

const text = (src: string) => dom(src).textContent!.replace(/\s+/g, ' ').trim()

test.each([
  ['syntax highlighting', '```js\nconst a = 1\n```', '.hljs-keyword', 'const'],
  ['footnote reference', 'hi[^1]\n\n[^1]: the note', '.footnote-ref a', '[1]'],
  ['definition list', 'Term\n: meaning', 'dd', 'meaning'],
  ['abbreviation', 'I write HTML\n\n*[HTML]: HyperText', 'abbr[title=HyperText]', 'HTML'],
  ['subscript', 'H~2~O', 'sub', '2'],
  ['superscript', 'x^2^', 'sup', '2'],
  ['insert', 'on ++Tuesday++', 'ins', 'Tuesday'],
  ['strikethrough still works', '~~gone~~', 's', 'gone'],
  ['underline tag', 'a <u>b</u> c', 'u', 'b'],
  ['kbd tag', 'press <kbd>Ctrl</kbd>', 'kbd', 'Ctrl'],
])('%s', (_name, src, selector, expected) => {
  expect(dom(src).querySelector(selector)?.textContent).toBe(expected)
})

test('emoji shortcodes convert, smileys do not', () => {
  expect(text(':rocket: and :) and :D')).toBe('🚀 and :) and :D')
})

test('runs of three or more + stay literal', () => {
  expect(text('a+++++b+++++c')).toBe('a+++++b+++++c')
})

test('heading IDs: automatic, custom, and de-duplicated', () => {
  const el = dom('# My Heading\n\n## Other {#custom-id}\n\n# My Heading')
  expect([...el.querySelectorAll('h1, h2')].map((h) => h.id)).toEqual(['md-my-heading', 'md-custom-id', 'md-my-heading-1'])
  expect(el.querySelector('h2')!.textContent).toBe('Other')
})

test.each(['[TOC]', '[[toc]]'])('%s lists the headings', (marker) => {
  const el = dom(`${marker}\n\n# One\n\n## Two`)
  expect([...el.querySelectorAll('.toc a')].map((a) => a.getAttribute('href'))).toEqual(['#one', '#two'])
})

test('table of contents escapes heading text', () => {
  expect(dom('[TOC]\n\n# <img src=x onerror=alert(1)>').querySelector('img')).toBeNull()
})

test.each([
  ['a <!-- secret --> b', 'a b'],
  ['a %% secret %% b', 'a b'],
  ['a\n\n<!--\nsecret\n\nmore secret\n-->\n\nb', 'a b'],
  ['a\n\n%%\nsecret\n\nmore secret\n%%\n\nb', 'a b'],
  ['a <!-- never closed', 'a <!-- never closed'],
  ['100%% sure', '100%% sure'],
  ['`<!-- code -->` and `%% code %%`', '<!-- code --> and %% code %%'],
])('comments: %j', (src, expected) => {
  expect(text(src)).toBe(expected)
})

test.each([
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<iframe src="https://example.com"></iframe>',
  '<u onclick="alert(1)">x</u>',
  '<span style="color:red">x</span>',
])('unsafe HTML stays as text: %s', (src) => {
  const el = dom(src)
  expect(el.querySelector('script, img, iframe, u, span, [onclick], [onerror], [style]')).toBeNull()
})

test('an unclosed tag does not leak into the rest of the note', () => {
  const el = dom('a <u>b\n\nnext paragraph')
  expect(el.querySelector('u')).toBeNull()
  expect(el.textContent).toContain('a <u>b')
})

test('<br> is a line break', () => {
  expect(dom('one<br>two').querySelector('br')).not.toBeNull()
})

test('task checkboxes keep their source line after comments and frontmatter', () => {
  const el = dom('---\ntitle: x\n---\n<!--\nhidden\n-->\n\n- [ ] task')
  expect(el.querySelector('input')?.dataset.line).toBe('7')
})

test.each(['stray </u> here', '**bold </u> text**', '</kbd>', '<u>a</kbd>b'])('stray closing tags are just text: %s', (src) => {
  expect(dom(src).querySelector('u, kbd')).toBeNull()
})

const tex = (src: string) =>
  [...dom(src).querySelectorAll<HTMLElement>('.math')].map((e) => {
    const n = 'display' in e.dataset ? 2 : 1
    return e.textContent!.slice(n, -n)
  })

test.each([
  ['inline math', 'so $E = mc^2$ holds', ['E = mc^2']],
  ['two inline', '$a$ and $\\alpha + \\beta$', ['a', '\\alpha + \\beta']],
  ['currency is not math', 'it costs $5 and $10', []],
  ['currency then real math', 'costs $5 but $x$ is math', ['x']],
  ['escaped dollar', 'costs \\$100 and \\$200', []],
  ['space inside is not math', 'a $ b $ c', []],
  ['code span is not math', 'use `$x$` here', []],
  ['inline display', 'see $$\\sum x$$ now', ['\\sum x']],
  ['single-line block', '$$ a^2 + b^2 $$', [' a^2 + b^2 ']],
  ['multi-line block', '$$\n\\int_0^1 x\\,dx\n$$', ['\n\\int_0^1 x\\,dx\n'.trim()]],
  ['block with blank line inside', '$$\na\n\nb\n$$', ['a\n\nb']],
  ['math fence', '```math\nx^2\n```', ['x^2']],
])('math: %s', (_n, src, expected) => {
  expect(tex(src).map((t) => t?.trim())).toEqual(expected.map((t) => t.trim()))
})

test('display math is a block, inline math is not', () => {
  expect(dom('$$x$$').querySelector('.math-display')).not.toBeNull()
  expect(dom('a $x$ b').querySelector('.math-display')).toBeNull()
})

test('math text is escaped, never HTML', () => {
  const el = dom('$<img src=x onerror=alert(1)>$')
  expect(el.querySelector('img')).toBeNull()
  expect(el.querySelector('.math')?.textContent).toBe('$<img src=x onerror=alert(1)>$')
})

test('a mermaid fence becomes a diagram placeholder, not highlighted code', () => {
  const pre = dom('```mermaid\ngraph TD\n  A-->B\n```').querySelector('pre.mermaid')
  expect(pre?.textContent).toBe('graph TD\n  A-->B\n')
  expect(pre?.querySelector('.hljs')).toBeNull()
})

test('math inside a task item keeps the checkbox line', () => {
  expect(dom('$$\nx\n$$\n\n- [ ] do $x$').querySelector('input')?.dataset.line).toBe('4')
})

test('hydrating renders real math with KaTeX', async () => {
  const { hydrate } = await import('./hydrate')
  const node = document.createElement('div')
  document.body.append(node)
  node.innerHTML = render('inline $x^2$ and\n\n$$\\frac{a}{b}$$\n\nand $\\badmacro$')
  hydrate(node, { html: '', dark: false })
  await new Promise((r) => setTimeout(r, 1500))
  expect(node.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2)
  expect(node.querySelector('.math-display .katex-display')).not.toBeNull()
  expect(node.querySelector('[data-math]')).toBeNull()
})

test('TeX and diagram code containing --> or ]> survives', () => {
  expect(tex('$x\\in[0,1]>0$')).toEqual(['x\\in[0,1]>0'])
  expect(dom('```mermaid\nA-->B\n```').querySelector('pre.mermaid')?.textContent).toBe('A-->B\n')
})
