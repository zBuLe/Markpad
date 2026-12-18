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
