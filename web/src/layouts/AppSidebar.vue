<script setup lang="ts">
import { computed } from 'vue'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import logo from '../assets/logo.svg'
import { usePanelVersion } from '../composables/usePanelVersion'
import { t } from '../i18n'
import { toneDotClass } from '../utils/tone'
import AppNav from './AppNav.vue'
import SidebarSearch from './SidebarSearch.vue'

/** 侧栏：顶部品牌与搜索，中间菜单，底部版本。宽屏可收成图标栏，手机上是抽屉（都由 Sidebar 自己处理）。 */
const { view } = usePanelVersion()
const { setOpenMobile } = useSidebar()

const version = computed(() => {
  const v = view.value?.version ?? ''
  return /^\d/.test(v) ? `v${v}` : v
})
</script>

<template>
  <Sidebar collapsible="icon">
    <SidebarHeader>
      <SidebarMenu>
        <SidebarMenuItem>
          <!-- 收成图标栏时按钮会按自己的圆角裁掉内容，缺省的圆角大到把方图标裁成圆的 -->
          <SidebarMenuButton size="lg" class="group-data-[collapsible=icon]:rounded-md" as-child>
            <router-link :to="{ name: 'home' }" @click="setOpenMobile(false)">
              <!-- 与登录页、标签页图标、桌面客户端是同一个图标；旁边就是名字，所以 alt 留空 -->
              <img :src="logo" alt="" class="size-8" />
              <span class="text-base font-semibold">CantaBox</span>
            </router-link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <SidebarSearch />
    </SidebarHeader>
    <SidebarContent>
      <AppNav />
    </SidebarContent>
    <!-- 图标栏里放不下版本号，收起时不显示（有新版本时顶栏下面另有提示条） -->
    <SidebarFooter v-if="version" class="group-data-[collapsible=icon]:hidden">
      <span class="text-muted-foreground flex items-center gap-1.5 px-2 text-xs">
        {{ version }}
        <span
          v-if="view?.newer"
          class="size-2 rounded-full"
          :class="toneDotClass('error')"
          role="img"
          :aria-label="t('nav.updateAvailable')"
          :title="t('nav.updateAvailable')"
        />
      </span>
    </SidebarFooter>
    <SidebarRail />
  </Sidebar>
</template>
