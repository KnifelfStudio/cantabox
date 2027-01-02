<script setup lang="ts">
/** 服务器卡片里的一道：名称与大数字，几行小字说明，右边（默认插槽）是曲线或用量条。窄卡片里小字挪到数字下面。 */
defineProps<{ label: string; value: string; notes: string[]; valueClass?: string }>()
</script>

<template>
  <div class="grid grow grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-3 border-t py-2.5 tabular-nums @min-[24rem]:grid-cols-[5.5rem_4.75rem_minmax(0,1fr)]">
    <div>
      <p class="text-xs text-muted-foreground">{{ label }}</p>
      <p class="text-lg leading-6 font-semibold whitespace-nowrap" :class="valueClass">{{ value }}</p>
    </div>
    <div class="col-start-1 flex flex-wrap gap-x-1 text-xs text-muted-foreground @min-[24rem]:col-start-2 @min-[24rem]:flex-col">
      <span v-for="n in notes" :key="n" class="whitespace-nowrap">{{ n }}</span>
    </div>
    <div class="col-start-2 row-span-2 row-start-1 min-w-0 @min-[24rem]:col-start-3 @min-[24rem]:row-span-1"><slot /></div>
  </div>
</template>
