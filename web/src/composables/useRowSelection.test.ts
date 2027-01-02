import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useRowSelection } from './useRowSelection'

const list = (...ids: number[]) => ids.map((id) => ({ id }))

function setup() {
  const rows = ref(list(1, 2, 3, 4, 5))
  const pageRows = ref(list(1, 2))
  const query = ref('')
  const selection = effectScope().run(() => useRowSelection(rows, pageRows, [query]))!
  return { rows, pageRows, query, selection }
}

describe('useRowSelection', () => {
  it('表头勾选只管当前页，别页的选择保留', async () => {
    const { pageRows, selection } = setup()
    expect(selection.pageState.value).toBe(false)
    selection.toggle(2, true)
    expect(selection.pageState.value).toBe('indeterminate')
    selection.togglePage(true)
    expect(selection.pageState.value).toBe(true)
    pageRows.value = list(3, 4)
    await nextTick()
    expect(selection.pageState.value).toBe(false)
    selection.togglePage(true)
    selection.togglePage(false)
    expect(selection.ids.value).toEqual([1, 2])
  })

  it('本页全选、别页还有没选的时才给「选中全部」', () => {
    const { selection } = setup()
    selection.toggle(1, true)
    expect(selection.canSelectAll.value).toBe(false)
    selection.togglePage(true)
    expect(selection.canSelectAll.value).toBe(true)
    selection.selectAll()
    expect(selection.ids.value).toEqual([1, 2, 3, 4, 5])
    expect(selection.canSelectAll.value).toBe(false)
  })

  it('换页与换排序保留选择，筛选条件一变就清空', async () => {
    const { rows, pageRows, query, selection } = setup()
    selection.toggle(5, true)
    rows.value = list(5, 4, 3, 2, 1)
    pageRows.value = list(5, 4)
    await nextTick()
    expect(selection.ids.value).toEqual([5])
    query.value = 'a'
    await nextTick()
    expect(selection.count.value).toBe(0)
  })

  it('行不在列表里了就从选择里去掉', async () => {
    const { rows, selection } = setup()
    selection.selectAll()
    rows.value = list(1, 3)
    await nextTick()
    expect(selection.ids.value).toEqual([1, 3])
  })
})
