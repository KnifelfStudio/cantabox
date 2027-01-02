import { computed, ref, watch, type Ref, type WatchSource } from 'vue'

type Row = { id: number }

/**
 * 列表的多选。翻页、排序保留选择；resetOn（筛选、搜索、按入站过滤）一变就清空，
 * 行不在 rows 里了（被删、定时刷新后被筛掉）也从选择里去掉：批量操作只作用于看得见的行。
 */
export function useRowSelection(rows: Ref<readonly Row[]>, pageRows: Ref<readonly Row[]>, resetOn: WatchSource[]) {
  const selected = ref(new Set<number>())
  const set = (ids: Iterable<number>) => (selected.value = new Set(ids))
  const without = (ids: ReadonlySet<number>) => [...selected.value].filter((id) => !ids.has(id))

  watch(resetOn, () => set([]))
  watch(rows, (now) => {
    const alive = new Set(now.map((r) => r.id))
    if ([...selected.value].some((id) => !alive.has(id))) set([...selected.value].filter((id) => alive.has(id)))
  })

  const onPage = computed(() => pageRows.value.filter((r) => selected.value.has(r.id)).length)
  const pageState = computed<boolean | 'indeterminate'>(() => (onPage.value === 0 ? false : onPage.value === pageRows.value.length ? true : 'indeterminate'))

  return {
    count: computed(() => selected.value.size),
    ids: computed(() => [...selected.value].sort((a, b) => a - b)),
    pageState,
    canSelectAll: computed(() => pageState.value === true && selected.value.size < rows.value.length),
    has: (id: number) => selected.value.has(id),
    toggle: (id: number, on: boolean) => set(on ? [...selected.value, id] : without(new Set([id]))),
    togglePage: (on: boolean) => {
      const page = new Set(pageRows.value.map((r) => r.id))
      set(on ? [...selected.value, ...page] : without(page))
    },
    selectAll: () => set(rows.value.map((r) => r.id)),
    clear: () => set([]),
  }
}
