import { it, expect, vi } from 'vitest'

const spy = vi.hoisted(() => ({ searches: [], indexes: [] }))
vi.mock('@west-duo/fuzzy-ko', async (importOriginal) => {
  const original = await importOriginal()
  return {
    ...original,
    createFuzzyIndex(items, options) {
      const index = original.createFuzzyIndex(items, options)
      spy.indexes.push(items.length)
      return {
        ...index,
        search(term, opts) { spy.searches.push(term); return index.search(term, opts) },
      }
    },
  }
})
import { createPreparedAffixFilter } from '../src/lib/affixList.js'

it('색인은 재사용하지만 같은 토큰도 다음 질의에서 새 점수 표를 구한다', () => {
  const finder = createPreparedAffixFilter([{ text: 'Fire Resistance' }, { text: 'Fire Damage' }])
  finder.find('fire fire | fire')
  expect(spy.indexes).toEqual([2])
  expect(spy.searches).toEqual(['fire'])
  finder.find('fire')
  expect(spy.indexes).toEqual([2])
  expect(spy.searches).toEqual(['fire', 'fire'])
  finder.clear()
  finder.find('fire')
  expect(spy.indexes).toEqual([2, 2])
  expect(spy.searches).toEqual(['fire', 'fire', 'fire'])
})
