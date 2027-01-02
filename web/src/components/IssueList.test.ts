// @vitest-environment happy-dom
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import type { Issue } from '../utils/overviewIssues'
import IssueList from './IssueList.vue'

afterEach(() => (document.body.innerHTML = ''))

it('每条带去处理的按钮：能当场做的执行，其余跳到对应的地方', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/inbounds', name: 'inbounds', component: {} }] })
  const issues: Issue[] = [
    { key: 'core', tone: 'error', title: '核心已停止', detail: '', action: '启动', run: 'start' },
    { key: 'port', tone: 'error', title: 'JP 未监听', detail: '', action: '去改端口', to: { name: 'inbounds', query: { edit: '2' } } },
    { key: 'disk', tone: 'error', title: '磁盘快满了', detail: '', action: '' },
  ]
  const run = vi.fn()
  const el = document.body.appendChild(document.createElement('div'))
  const app = createApp(IssueList, { issues, busy: null, onRun: run }).use(i18n).use(router)
  app.mount(el)
  await nextTick()
  const items = [...el.querySelectorAll('li')]
  items[0].querySelector('button')!.click()
  expect(run).toHaveBeenCalledWith('start')
  expect(items[1].querySelector('a')!.getAttribute('href')).toBe('/inbounds?edit=2')
  expect(items[2].querySelector('a, button')).toBeNull()
  app.unmount()
})
