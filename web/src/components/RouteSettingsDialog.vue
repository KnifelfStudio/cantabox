<script setup lang="ts">
// 路由设置：没有任何规则命中的连接从哪里出去（兜底出站），以及其中要不要拒绝去服务器内网与本机的。保存会让核心重启，失败（如被服务端拒绝）把原因留在对话框里，成功才关。
import { computed, reactive, ref, useId, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { errorText } from '../api/errors'
import type { RouteSettingsInput } from '../api/routeRules'
import { t } from '../i18n'
import FormDialog from './FormDialog.vue'
import FormField from './FormField.vue'
import Notice from './Notice.vue'
import SwitchField from './SwitchField.vue'

const props = defineProps<{
  modelValue: boolean
  /** 服务端现在的兜底出站。 */
  final: string
  /** 服务端现在是否禁止访问内网与本机。 */
  blockPrivate: boolean
  /** 可选的出站（内置的在前）。 */
  outbounds: string[]
  submit: (input: RouteSettingsInput) => Promise<void>
}>()
const emit = defineEmits<{ 'update:modelValue': [open: boolean] }>()

const form = reactive<RouteSettingsInput>({ final: props.final, block_private: props.blockPrivate })
const busy = ref(false)
const error = ref('')
const formId = useId()

// 每次打开都从服务端现在的值开始。
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    form.final = props.final
    form.block_private = props.blockPrivate
    error.value = ''
  },
)
const dirty = computed(() => form.final !== props.final || form.block_private !== props.blockPrivate)

async function save() {
  busy.value = true
  error.value = ''
  try {
    await props.submit({ ...form })
    emit('update:modelValue', false)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <FormDialog :model-value="modelValue" :title="t('routeRules.settings')" :busy="busy" @update:model-value="emit('update:modelValue', $event)">
    <form :id="formId" @submit.prevent="save">
      <FieldGroup>
        <Notice v-if="error" tone="error">{{ error }}</Notice>
        <FormField v-slot="{ id, describedby }" :label="t('routeRules.final')" :description="t('routeRules.finalHelp')">
          <!-- 兜底出站没有"不选"：读到的值是空（还没取到设置）时触发器显示占位，而不是一片空白 -->
          <Select :model-value="form.final || undefined" :disabled="busy" @update:model-value="form.final = String($event)">
            <SelectTrigger :id="id" class="w-full" :aria-describedby="describedby">
              <SelectValue class="data-placeholder:text-muted-foreground" :placeholder="t('routing.form.pick')" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="o in outbounds" :key="o" :value="o">{{ o }}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <SwitchField v-model="form.block_private" :label="t('routeRules.blockPrivate')" :description="t('routeRules.blockPrivateHelp')" :disabled="busy" />
      </FieldGroup>
    </form>

    <template #footer>
      <Button type="button" variant="outline" :disabled="busy" @click="emit('update:modelValue', false)">{{ t('common.cancel') }}</Button>
      <Button type="submit" :form="formId" :disabled="!dirty || busy">
        <Spinner v-if="busy" data-icon="inline-start" />
        {{ t('common.save') }}
      </Button>
    </template>
  </FormDialog>
</template>
