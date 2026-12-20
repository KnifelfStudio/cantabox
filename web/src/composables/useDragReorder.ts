import { ref } from 'vue'

// 放下后它占据目标的位置：往下拖落在目标之后，往上拖落在目标之前，提示线画在对应的一边（用伪元素，不占版面；行要是 relative）。
const DROP_BEFORE = 'before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-primary'
const DROP_AFTER = 'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary'

/**
 * 有序列表的原生 HTML5 拖放：拖起时记下位置，放下时交给 onMove(from, to)。规则列表（RuleList）与入站表格共用。
 * 触屏不支持 HTML5 拖放，键盘与触屏的替代（上移、下移）由使用方提供。
 */
export function useDragReorder(onMove: (from: number, to: number) => void) {
  const from = ref<number | null>(null)
  const over = ref<number | null>(null)

  function start(i: number, e: DragEvent) {
    from.value = i
    // Firefox 不 setData 就不开始拖动。
    e.dataTransfer?.setData('text/plain', String(i))
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  }
  function end() {
    from.value = over.value = null
  }
  function drop(to: number) {
    const f = from.value
    end()
    if (f !== null && f !== to) onMove(f, to)
  }
  function dropClass(i: number) {
    const f = from.value
    if (f === null || over.value !== i || f === i) return ''
    return f < i ? DROP_AFTER : DROP_BEFORE
  }

  return { start, end, drop, dropClass, enter: (i: number) => (over.value = i) }
}
