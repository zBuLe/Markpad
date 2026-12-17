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
