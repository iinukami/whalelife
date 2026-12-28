<script setup vapor lang="ts">
/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { computed, onMounted, ref, watch } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Alert from '@/components/ui/Alert.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Checkbox from '@/components/ui/Checkbox.vue'
import ConfirmBar from '@/components/ui/ConfirmBar.vue'
import Field from '@/components/ui/Field.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import Switch from '@/components/ui/Switch.vue'
import Textarea from '@/components/ui/Textarea.vue'
import { api, post } from '@/lib/api'
import { navigate } from '@/lib/router'
import {
  MODEL_TYPES,
  PROTOCOLS,
  DEEPSEEK_REASONING_EFFORT_LEVELS,
  REASONING_EFFORT_LEVELS,
  clearReferences,
  emptyModel,
  emptyProvider,
  groupProviderModels,
  normalizeReasoningCompatibility,
  personaDraft,
  reasoningCompatibilitySummary,
  savePayload,
  typeLabels,
} from '@/lib/model-config'
import type {
  ConfigSnapshot,
  ModelDraft,
  PluginModelPreset,
  ProviderDraft,
  ReasoningCompatibility,
} from '@/lib/model-config'
import { PROVIDER_TEMPLATES, templateById, type ProviderTemplate } from '@/lib/provider-templates'

const emit = defineEmits<{ (event: 'refresh'): void }>()

type ProviderRow = ProviderDraft & {
  uiKey: string
  saved: boolean
  // 输入中暂时为空、无效或重名的 ID 只属于表单。模型始终引用最后一个有效且唯一的 ID。
  pendingId?: string
  has_key: boolean
  api_key: string
  clear_key: boolean
}
type ModelRow = ModelDraft & { uiKey: string; saved: boolean; purposeEdited?: boolean }

type ModelListItem = { id: string; context_window: number | null }
type TestResult = { ok: boolean; message: string; latency_ms?: number; dimensions?: number }
type CompatResult = {
  verified: boolean
  message: string
  requests?: number
  input_tokens?: number
  output_tokens?: number
  response_field?: string
  request_field?: string
  stage?: string
  compatibility?: ReasoningCompatibility | null
  applied?: boolean
}

const config = ref<ConfigSnapshot | null>(null)
const providers = ref<ProviderRow[]>([])
const models = ref<ModelRow[]>([])
const presets = ref<PluginModelPreset[]>([])
const selectedPresetKey = ref('')
const selectedTemplateId = ref('')
const providerPresetSelectKey = ref('')
const appliedPresetNotice = ref('')
const bindings = ref<Record<string, string | null>>({})
const personaModels = ref<Record<string, string | null>>({})
const baseline = ref('')
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const selectedProviderKey = ref('')
const purposeFilter = ref('')
const refreshBlocked = ref(false)

let loadSeq = 0
let keySeq = 0
function nextKey() {
  keySeq += 1
  return 'row-' + keySeq
}

// 连接编辑态（对象引用随 id 变化仍稳定，用 uiKey 标识行）
const editingProviderKey = ref('')
const editingProviderSnapshot = ref<ProviderRow | null>(null)
const editingProviderRemoveOnCancel = ref(false)
const providerErrors = ref<Record<string, string>>({})
const deleteProviderKey = ref('')

// 模型编辑态与当前表单草稿字段
const editingModelKey = ref('')
const editingModelSnapshot = ref<ModelRow | null>(null)
const editingModelRemoveOnCancel = ref(false)
const modelFormErrors = ref<Record<string, string>>({})
const deleteModelKey = ref('')
const modelParamsText = ref('')
const modelParamsError = ref('')
const modelDimensionsText = ref('')
const modelDimensionsError = ref('')
const modelContextText = ref('')
const modelContextError = ref('')
const modelList = ref<{ uiKey: string; details: ModelListItem[] } | null>(null)
const modelListLoading = ref('')
const modelListError = ref('')
const testingId = ref('')
const testResults = ref<Record<string, TestResult>>({})
const compatRunning = ref('')
const compatResults = ref<Record<string, CompatResult>>({})

function cloneJson<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

function copyProvider(source: ProviderDraft, uiKey: string, saved = true): ProviderRow {
  return {
    uiKey,
    saved,
    id: source.id ?? '',
    name: source.name ?? '',
    protocol: source.protocol ?? 'openai-compatible',
    base_url: source.base_url ?? '',
    enabled: source.enabled !== false,
    timeout_seconds: typeof source.timeout_seconds === 'number' ? source.timeout_seconds : 120,
    proxy_url: source.proxy_url ?? '',
    has_key: source.has_key === true,
    api_key: '',
    clear_key: false,
  }
}

function cloneProviderRow(row: ProviderRow): ProviderRow {
  return { ...row }
}

function copyModel(source: ModelDraft, uiKey: string, saved = true): ModelRow {
  const parameters =
    source.parameters && typeof source.parameters === 'object' && !Array.isArray(source.parameters)
      ? cloneJson(source.parameters)
      : {}
  return {
    uiKey,
    saved,
    id: source.id ?? '',
    name: source.name ?? '',
    provider: source.provider ?? '',
    model: source.model ?? '',
    type: source.type ?? 'chat',
    enabled: source.enabled !== false,
    parameters,
    dimensions: source.dimensions ?? null,
    context_window: source.context_window ?? null,
    ...(source.reasoning_language != null ? { reasoning_language: source.reasoning_language } : {}),
    ...(source.reasoning_compatibility != null
      ? { reasoning_compatibility: normalizeReasoningCompatibility(source.reasoning_compatibility) }
      : {}),
    ...(source.configuration_error != null ? { configuration_error: source.configuration_error } : {}),
  }
}

function cloneModelRow(row: ModelRow): ModelRow {
  return {
    ...row,
    parameters: cloneJson(row.parameters ?? {}),
    ...(row.reasoning_compatibility !== undefined
      ? { reasoning_compatibility: cloneJson(row.reasoning_compatibility) }
      : {}),
  }
}

function canonicalProvider(provider: ProviderDraft) {
  return {
    id: provider.id,
    name: provider.name,
    protocol: provider.protocol,
    base_url: provider.base_url,
    enabled: provider.enabled,
    timeout_seconds: provider.timeout_seconds,
    proxy_url: provider.proxy_url,
    has_key: provider.has_key === true,
    api_key: provider.api_key ?? '',
    clear_key: provider.clear_key === true,
  }
}

function canonicalModel(model: ModelDraft) {
  return {
    id: model.id,
    name: model.name,
    provider: model.provider,
    model: model.model,
    type: model.type,
    enabled: model.enabled,
    parameters: model.parameters ?? {},
    dimensions: model.dimensions ?? null,
    context_window: model.context_window ?? null,
    reasoning_language:
      typeof model.reasoning_language === 'string' && model.reasoning_language.trim()
        ? model.reasoning_language.trim()
        : null,
    reasoning_compatibility: normalizeReasoningCompatibility(model.reasoning_compatibility),
  }
}

function canonicalState() {
  return JSON.stringify({
    providers: providers.value.map(canonicalProvider),
    models: models.value.map((row) => canonicalModel(modelForSubmission(row))),
    bindings: bindings.value,
    personaModels: personaModels.value,
  })
}

const dirty = computed(() => !!config.value && canonicalState() !== baseline.value)
// 无效的 JSON 或数字还没写入模型对象。跳转和刷新也不能静默丢掉这些输入。
const hasDraft = computed(() => dirty.value || !!(modelParamsError.value || modelDimensionsError.value || modelContextError.value))
watch(hasDraft, (pending) => {
  if (!pending) refreshBlocked.value = false
})

// 选择使用稳定的界面键。模型的连接 ID 仍由原表单维护，切换视图不改草稿。
const providerModels = computed(() => groupProviderModels(providers.value, models.value))
// 改属尚未完成时，取消仍会恢复原连接。保留该 ID，避免中途新增连接误领模型。
const modelReferences = computed(() => editingModelSnapshot.value
  ? [...models.value, editingModelSnapshot.value]
  : models.value)
const activeProvider = computed(() => {
  if (selectedProviderKey.value === 'unassigned' && providerModels.value.unassigned.length) return undefined
  return providers.value.find((row) => row.uiKey === selectedProviderKey.value) ?? providers.value[0]
})
const currentModels = computed(() => {
  const provider = activeProvider.value
  return provider ? providerModels.value.groups.get(provider.id) ?? [] : providerModels.value.unassigned
})

// 只清掉上一个草稿的模板指引，保留保存、删除等操作的回执。
function clearPresetNotice() {
  if (notice.value === appliedPresetNotice.value) notice.value = ''
  appliedPresetNotice.value = ''
}

function selectProvider(key: string) {
  if (key !== selectedProviderKey.value) {
    clearPresetNotice()
    purposeFilter.value = ''
    deleteProviderKey.value = ''
    deleteModelKey.value = ''
  }
  selectedProviderKey.value = key
}

function revealModel(model: ModelRow) {
  selectProvider(providerForModel(model)?.uiKey ?? 'unassigned')
  if (purposeFilter.value !== model.type) purposeFilter.value = ''
}

// 模型表单只有一份未解析的文本。换服务商可以原样返回，打开另一份表单前先保护无效输入。
function canReplaceModelEditor() {
  const current = models.value.find((model) => model.uiKey === editingModelKey.value)
  if (!current || !currentModelTextProblem(current)) return true
  revealModel(current)
  error.value = '请先修正或取消当前模型表单中的无效输入。'
  return false
}

function protocolLabel(protocol: string) {
  if (protocol === 'openai-compatible') return 'OpenAI 兼容'
  if (protocol === 'dashscope') return 'DashScope'
  return protocol || '未设置协议'
}

function modelTitle(model: ModelRow) {
  return model.name.trim() || model.model.trim() || '未命名模型'
}

const originalModels = computed(() => new Map(config.value?.models.map((row) => [row.id, row])))
function modelChanged(model: ModelRow) {
  const original = originalModels.value.get(model.id)
  return !model.saved || !original ||
    JSON.stringify(canonicalModel(modelForSubmission(model))) !== JSON.stringify(canonicalModel(original))
}

const pendingProviders = computed(() => {
  const ids = new Set<string>()
  for (const row of providers.value) {
    if (row.pendingId !== undefined || !providerIsSavedUnchanged(row)) ids.add(row.id)
  }
  const savedIds = new Set<string>()
  for (const row of models.value) {
    if (row.saved) savedIds.add(row.id)
    if (modelChanged(row) || (row.uiKey === editingModelKey.value && currentModelTextProblem(row))) {
      ids.add(row.provider)
      const previous = row.saved && originalModels.value.get(row.id)
      if (previous) ids.add(previous.provider)
    }
  }
  for (const original of originalModels.value.values()) {
    if (!savedIds.has(original.id)) ids.add(original.provider)
  }
  return ids
})

// 用途数只统计当前服务商。该服务商正在编辑的模型保留在界面上。
const purposeOptions = computed(() => {
  const counts = new Map<string, number>()
  for (const model of currentModels.value) counts.set(model.type, (counts.get(model.type) ?? 0) + 1)
  return [
    { value: '', label: '全部', count: currentModels.value.length },
    ...MODEL_TYPES.filter((type) => counts.has(type) || type === purposeFilter.value || type === 'chat' || type === 'embedding')
      .map((type) => ({ value: type, label: typeLabels[type], count: counts.get(type) ?? 0 })),
  ]
})
const filteredModels = computed(() => currentModels.value.filter((model) =>
  !purposeFilter.value || model.uiKey === editingModelKey.value || model.type === purposeFilter.value
))

function clearProviderEditorState() {
  editingProviderKey.value = ''
  editingProviderSnapshot.value = null
  editingProviderRemoveOnCancel.value = false
  providerPresetSelectKey.value = ''
}

function clearModelEditorState() {
  editingModelKey.value = ''
  editingModelSnapshot.value = null
  editingModelRemoveOnCancel.value = false
  modelParamsText.value = ''
  modelParamsError.value = ''
  modelDimensionsText.value = ''
  modelDimensionsError.value = ''
  modelContextText.value = ''
  modelContextError.value = ''
}

function applySnapshot(data: ConfigSnapshot) {
  const selectedId = activeProvider.value?.id
  config.value = data
  providers.value = (Array.isArray(data?.providers) ? data.providers : []).map((provider) =>
    copyProvider(provider, nextKey(), true),
  )
  models.value = (Array.isArray(data?.models) ? data.models : []).map((model) =>
    copyModel(model, nextKey(), true),
  )
  bindings.value = { ...(data?.bindings ?? {}) }
  personaModels.value = personaDraft(data)
  baseline.value = canonicalState()
  selectProvider(providers.value.find((item) => item.id === selectedId)?.uiKey ?? providers.value[0]?.uiKey ?? 'unassigned')
  purposeFilter.value = ''
  providerErrors.value = {}
  modelFormErrors.value = {}
  deleteProviderKey.value = ''
  deleteModelKey.value = ''
  testResults.value = {}
  compatResults.value = {}
  clearProviderEditorState()
  clearModelEditorState()
}

async function load() {
  const seq = ++loadSeq
  refreshBlocked.value = false
  resetModelList()
  loading.value = true
  error.value = ''
  notice.value = ''
  try {
    const [data, presetResponse] = await Promise.all([
      api<ConfigSnapshot>('/api/model-config'),
      api<{ presets?: PluginModelPreset[] }>('/api/model-config/presets').catch(() => ({ presets: [] })),
    ])
    if (seq !== loadSeq) return
    applySnapshot(data)
    presets.value = Array.isArray(presetResponse?.presets)
      ? presetResponse.presets.filter(
          (item): item is PluginModelPreset =>
            !!item &&
            typeof item.id === 'string' &&
            typeof item.label === 'string' &&
            typeof item.protocol === 'string' &&
            typeof item.baseUrl === 'string',
        )
      : []
    selectedPresetKey.value = ''
    appliedPresetNotice.value = ''
  } catch (caught: any) {
    if (seq !== loadSeq) return
    error.value = String(caught?.message ?? '无法读取模型配置')
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

function refresh() {
  if (loading.value || saving.value) return
  if (hasDraft.value) {
    refreshBlocked.value = true
    return
  }
  void load()
}

defineExpose({ refresh })

async function discard() {
  if (saving.value) return
  await load()
  if (!error.value) notice.value = '已放弃未保存改动。'
}

function providerForModel(model: ModelDraft) {
  return providers.value.find((provider) => provider.id === model.provider)
}

const providerOptions = computed(() => providers.value.map((provider) => {
  const name = provider.name.trim() || provider.id
  return {
    value: provider.id,
    label: (name || '未命名连接') + (provider.enabled ? '' : '（已停用）'),
    detail: name !== provider.id ? provider.id : '',
  }
}))

function modelProviderOptions(model: ModelDraft) {
  if (providerForModel(model)) return providerOptions.value
  const label = model.provider ? model.provider + '（连接不存在）' : '请选择连接'
  return [{ value: model.provider, label }, ...providerOptions.value]
}

function protocolOptions(current: string) {
  const list: string[] = [...PROTOCOLS]
  if (current && !list.includes(current)) list.push(current)
  return list.map((value) => ({ value, label: value }))
}

function modelTypeOptions(current: string) {
  const list: string[] = [...MODEL_TYPES]
  if (current && !list.includes(current)) list.push(current)
  return list.map((value) => ({ value, label: typeLabels[value] ?? value }))
}

function isModelType(value: string) {
  return (MODEL_TYPES as readonly string[]).includes(value)
}

function normalizedBaseUrl(value: string) {
  try {
    const url = new URL(value.trim())
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null
    return url.href.replace(/\/+$/, '')
  } catch {
    return null
  }
}

function validId(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(value)
}

function providerIdProblem(provider: ProviderRow, id: string) {
  if (!validId(id))
    return '连接 ID 需为 1–80 个字母、数字、点、短横线或下划线，且以字母或数字开头'
  if (providers.value.some((other) => other.uiKey !== provider.uiKey && other.id === id))
    return '连接 ID 不能重复'
  if (id !== provider.id && modelReferences.value.some((model) => model.provider === id))
    return '未关联模型仍在使用该 ID，请先修改模型的所属连接。'
  return ''
}

function providerFormProblem(provider: ProviderRow) {
  const problem = providerIdProblem(provider, provider.pendingId ?? provider.id)
  if (problem) return problem
  // 编辑期间其他草稿可能已改名或移除，完成和保存时再核实一次。
  if (provider.pendingId !== undefined) setProviderId(provider, provider.pendingId)
  if (!provider.name.trim()) return '请填写连接名称'
  if (!/^[a-z][a-z0-9._-]{0,63}$/.test(provider.protocol))
    return '协议标识需为 1–64 个小写字母、数字、点、短横线或下划线，并以字母开头'
  if (!provider.base_url.trim()) return '请填写 API 地址'
  let parsed: URL
  try {
    parsed = new URL(provider.base_url.trim())
  } catch {
    return 'API 地址必须是完整的 HTTP 或 HTTPS 地址'
  }
  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  )
    return 'API 地址仅支持 HTTP/HTTPS，不可包含用户名、密码、查询参数或片段'
  if (
    !Number.isInteger(provider.timeout_seconds) ||
    provider.timeout_seconds < 1 ||
    provider.timeout_seconds > 600
  )
    return '请求超时必须为 1–600 秒的整数'
  if ((provider.api_key ?? '').trim() && provider.clear_key)
    return '不能同时输入新密钥并清除密钥'
  const original = config.value?.providers.find((item) => item.id === provider.id)
  if (original?.has_key && !(provider.api_key ?? '').trim() && !provider.clear_key) {
    const current = normalizedBaseUrl(provider.base_url)
    if (current !== original.base_url || provider.protocol !== original.protocol)
      return '修改 API 地址或协议后请重新输入密钥，或明确清除旧密钥'
  }
  return ''
}

function willClearReasoning(model: ModelRow) {
  if (!model.reasoning_language && !model.reasoning_compatibility) return false
  const provider = providerForModel(model)
  if (!provider || provider.protocol === 'openai-compatible') return false
  // 原配置本来就无效时沿用原有校验，不能因编辑其他连接而顺带清除。
  if (!provider.saved || !model.saved) return true
  return config.value?.providers.find((item) => item.id === provider.id)?.protocol !== provider.protocol ||
    config.value?.models.find((item) => item.id === model.id)?.provider !== model.provider
}

// 用途和协议都可以临时切换。校验、测试和保存共用按当前设置生成的副本，
// 不改写原草稿。未编辑过用途的旧记录仍须经过原有的字段校验。
function modelForSubmission(model: ModelRow): ModelRow {
  const omitChat = model.purposeEdited && model.type !== 'chat'
  const omitDimensions = model.purposeEdited && model.type !== 'embedding'
  return {
    ...model,
    ...(omitDimensions ? { dimensions: null } : {}),
    ...(omitChat ? { context_window: null } : {}),
    ...(omitChat || willClearReasoning(model)
      ? { reasoning_language: null, reasoning_compatibility: null }
      : {}),
  }
}

function hasChatSettings(model: ModelDraft) {
  return model.context_window != null || !!model.reasoning_language ||
    !!normalizeReasoningCompatibility(model.reasoning_compatibility)
}

function purposeWarning(model: ModelRow) {
  if (!model.saved || !model.purposeEdited) return ''
  const original = config.value?.models.find((item) => item.id === model.id)
  if (!original || original.type === model.type) return ''
  if (original.type === 'embedding' && original.dimensions != null)
    return '保存新用途后将清除预期向量维度。'
  if (original.type === 'chat' && hasChatSettings(original))
    return '保存新用途后将清除原有的上下文窗口和思考设置。'
  return ''
}

const clearingKeys = computed(() => providers.value.filter((row) => row.clear_key).length)
const hiddenSettingChanges = computed(() => {
  const visible = new Set(filteredModels.value)
  return models.value.filter((model) =>
    !visible.has(model) && (purposeWarning(model) || (model.type === 'chat' && willClearReasoning(model)))
  ).length
})

function modelFormProblem(row: ModelRow) {
  const model = modelForSubmission(row)
  if (editingModelKey.value === model.uiKey) {
    const local = currentModelTextProblem(model)
    if (local) return local
  }
  if (!validId(model.id))
    return '模型 ID 需为 1–80 个字母、数字、点、短横线或下划线，且以字母或数字开头'
  if (models.value.some((other) => other.uiKey !== model.uiKey && other.id === model.id))
    return '模型 ID 不能重复'
  if (!model.name.trim()) return '请填写模型显示名称'
  if (!model.provider || !providers.value.some((provider) => provider.id === model.provider))
    return '请选择所属连接'
  if (!model.model.trim()) return '请填写模型标识'
  if (!isModelType(model.type)) return '模型用途无效'
  if (model.type !== 'embedding' && model.dimensions != null)
    return '预期向量维度仅适用于向量模型'
  if (model.type !== 'chat' && model.context_window != null)
    return '上下文窗口仅适用于对话模型'
  if (
    model.dimensions != null &&
    (!Number.isInteger(model.dimensions) || model.dimensions < 1 || model.dimensions > 65536)
  )
    return '预期向量维度必须为空或 1–65536 的整数'
  if (
    model.context_window != null &&
    (!Number.isInteger(model.context_window) ||
      model.context_window < 1 ||
      model.context_window > 10000000)
  )
    return '上下文窗口必须为空或 1–10000000 的整数'
  if (!model.parameters || typeof model.parameters !== 'object' || Array.isArray(model.parameters))
    return '模型参数必须是 JSON 对象'
  const provider = providerForModel(model)
  const language =
    typeof model.reasoning_language === 'string' ? model.reasoning_language.trim() : ''
  if (language) {
    if (language !== 'zh') return '思考语言当前仅支持留空（跟随模型）或 zh（优先中文）'
    if (model.type !== 'chat' || provider?.protocol !== 'openai-compatible')
      return '思考语言仅适用于 OpenAI 兼容协议的对话模型'
  }
  if (
    normalizeReasoningCompatibility(model.reasoning_compatibility) &&
    (model.type !== 'chat' || provider?.protocol !== 'openai-compatible')
  )
    return '思考字段兼容设置仅适用于 OpenAI 兼容协议的对话模型'
  return ''
}

function providerIsSavedUnchanged(provider: ProviderRow) {
  if (!provider.saved) return false
  const original = config.value?.providers.find((item) => item.id === provider.id)
  if (!original) return false
  if ((provider.api_key ?? '') !== '' || provider.clear_key) return false
  return (
    original.name === provider.name &&
    original.protocol === provider.protocol &&
    normalizedBaseUrl(provider.base_url) === original.base_url &&
    original.enabled === provider.enabled &&
    original.timeout_seconds === provider.timeout_seconds &&
    original.proxy_url === provider.proxy_url
  )
}

function isModelSavedUnchanged(model: ModelRow) {
  if (modelChanged(model)) return false
  const provider = providerForModel(model)
  return !!provider && providerIsSavedUnchanged(provider)
}

function providerDraftPayload(provider: ProviderRow) {
  const name = provider.name.trim()
  return {
    id: provider.id,
    ...(name ? { name: provider.name } : {}),
    protocol: provider.protocol,
    base_url: provider.base_url,
    enabled: provider.enabled,
    timeout_seconds: provider.timeout_seconds,
    proxy_url: provider.proxy_url,
    ...(provider.api_key ? { api_key: provider.api_key } : {}),
    ...(provider.clear_key ? { clear_key: true } : {}),
  }
}

function modelDraftPayload(row: ModelRow) {
  const model = modelForSubmission(row)
  const name = model.name.trim()
  return {
    id: model.id,
    ...(name ? { name: model.name } : {}),
    provider: model.provider,
    model: model.model,
    type: model.type,
    enabled: model.enabled,
    parameters: model.parameters ?? {},
    dimensions: model.dimensions ?? null,
    context_window: model.context_window ?? null,
    reasoning_language:
      typeof model.reasoning_language === 'string' && model.reasoning_language.trim()
        ? model.reasoning_language.trim()
        : null,
    reasoning_compatibility: normalizeReasoningCompatibility(model.reasoning_compatibility),
  }
}

// ---------- 连接操作 ----------
function addProvider() {
  if (saving.value) return
  const base = emptyProvider(providers.value, modelReferences.value)
  const key = nextKey()
  providers.value.push({
    uiKey: key,
    saved: false,
    id: base.id,
    name: base.name,
    protocol: base.protocol,
    base_url: base.base_url,
    enabled: base.enabled,
    timeout_seconds: base.timeout_seconds,
    proxy_url: base.proxy_url,
    has_key: false,
    api_key: '',
    clear_key: false,
  })
  const created = providers.value.find((provider) => provider.uiKey === key)
  if (!created) return
  selectProvider(created.uiKey)
  editingProviderKey.value = created.uiKey
  editingProviderSnapshot.value = cloneProviderRow(created)
  editingProviderRemoveOnCancel.value = true
  deleteProviderKey.value = ''
  delete providerErrors.value[created.uiKey]
}

function startProviderEdit(provider: ProviderRow) {
  if (saving.value) return
  editingProviderKey.value = provider.uiKey
  editingProviderSnapshot.value = cloneProviderRow(provider)
  editingProviderRemoveOnCancel.value = false
  provider.api_key = provider.api_key ?? ''
  provider.clear_key = provider.clear_key === true
  delete providerErrors.value[provider.uiKey]
  deleteProviderKey.value = ''
}

function finishProviderEdit(provider: ProviderRow) {
  const problem = providerFormProblem(provider)
  if (problem) {
    providerErrors.value[provider.uiKey] = problem
    return
  }
  delete providerErrors.value[provider.uiKey]
  if (editingProviderKey.value === provider.uiKey) clearProviderEditorState()
}

function cancelProviderEdit(provider: ProviderRow) {
  const key = provider.uiKey
  if (editingProviderRemoveOnCancel.value) {
    if (models.value.some((model) => model.provider === provider.id)) {
      providerErrors.value[key] = '仍有模型引用该连接，无法取消新增；请先删除引用它的模型。'
      return
    }
    const index = providers.value.findIndex((item) => item.uiKey === key)
    if (index >= 0) providers.value.splice(index, 1)
    selectProvider(providers.value[0]?.uiKey ?? 'unassigned')
  } else if (editingProviderSnapshot.value) {
    const index = providers.value.findIndex((item) => item.uiKey === key)
    if (!provider.saved) setProviderId(provider, editingProviderSnapshot.value.id)
    if (index >= 0) providers.value.splice(index, 1, cloneProviderRow(editingProviderSnapshot.value))
  }
  clearPresetNotice()
  delete providerErrors.value[key]
  if (editingProviderKey.value === key) clearProviderEditorState()
}

function requestDeleteProvider(provider: ProviderRow) {
  deleteProviderKey.value = ''
  const referencing = models.value.filter((model) => model.provider === provider.id)
  if (referencing.length) {
    const names = referencing
      .slice(0, 3)
      .map((model) => model.name || model.id)
      .join('、')
    providerErrors.value[provider.uiKey] =
      '仍有 ' +
      referencing.length +
      ' 个模型引用该连接（' +
      names +
      (referencing.length > 3 ? ' 等' : '') +
      '），请先删除这些模型后再删除连接。'
    return
  }
  delete providerErrors.value[provider.uiKey]
  deleteProviderKey.value = provider.uiKey
}

function confirmDeleteProvider(provider: ProviderRow) {
  const referencing = models.value.filter((model) => model.provider === provider.id)
  if (referencing.length) {
    providerErrors.value[provider.uiKey] =
      '仍有 ' + referencing.length + ' 个模型引用该连接，请先删除这些模型后再删除连接。'
    deleteProviderKey.value = ''
    return
  }
  const index = providers.value.findIndex((item) => item.uiKey === provider.uiKey)
  if (index >= 0) providers.value.splice(index, 1)
  selectProvider(providers.value[0]?.uiKey ?? 'unassigned')
  delete providerErrors.value[provider.uiKey]
  if (editingProviderKey.value === provider.uiKey) clearProviderEditorState()
  deleteProviderKey.value = ''
}

function setProviderEnabled(provider: ProviderRow, value: boolean) {
  provider.enabled = value
}

function setProviderName(provider: ProviderRow, value: string) {
  provider.name = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderId(provider: ProviderRow, value: string) {
  if (provider.saved) return
  const problem = providerIdProblem(provider, value)
  if (problem) {
    provider.pendingId = value
    providerErrors.value[provider.uiKey] = problem
    return
  }
  delete provider.pendingId
  const previous = provider.id
  provider.id = value
  delete providerErrors.value[provider.uiKey]
  if (previous && previous !== value) {
    for (const model of models.value) if (model.provider === previous) model.provider = value
    if (editingModelSnapshot.value?.provider === previous) editingModelSnapshot.value.provider = value
  }
}

function setProviderProtocol(provider: ProviderRow, value: string) {
  provider.protocol = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderBaseUrl(provider: ProviderRow, value: string) {
  provider.base_url = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderKey(provider: ProviderRow, value: string) {
  provider.api_key = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderProxy(provider: ProviderRow, value: string) {
  provider.proxy_url = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderTimeout(provider: ProviderRow, raw: string) {
  const trimmed = raw.trim()
  delete providerErrors.value[provider.uiKey]
  if (!trimmed) {
    provider.timeout_seconds = 120
    return
  }
  const value = Number(trimmed)
  if (Number.isInteger(value)) provider.timeout_seconds = value
}

function setProviderClearKey(provider: ProviderRow, checked: boolean) {
  provider.clear_key = checked
  if (checked) provider.api_key = ''
  delete providerErrors.value[provider.uiKey]
}

function presetKey(preset: PluginModelPreset) {
  return (preset.owner ?? '') + '::' + preset.id
}

function presetLabel(preset: PluginModelPreset) {
  const typesText = Array.isArray(preset.types)
    ? preset.types.map((type) => typeLabels[type] ?? type).join('/')
    : ''
  return (
    preset.label +
    (preset.owner ? ' · ' + preset.owner : '') +
    (typesText ? '（' + typesText + '）' : '')
  )
}

function presetOptions(fill: boolean) {
  const items = presets.value.map((preset) => ({ preset, label: presetLabel(preset) }))
  const labels = new Set<string>()
  const duplicateLabels = new Set<string>()
  for (const { label } of items) {
    if (labels.has(label)) duplicateLabels.add(label)
    labels.add(label)
  }
  return [
    { value: '', label: fill ? '选择插件预设快速填入…' : '从插件预设新建连接…' },
    ...items.map(({ preset, label }) => ({
      value: presetKey(preset),
      label,
      detail: [duplicateLabels.has(label) && preset.id, fill && preset.baseUrl].filter(Boolean).join(' · '),
    })),
  ]
}
const newPresetOptions = computed(() => presetOptions(false))
const fillPresetOptions = computed(() => presetOptions(true))

function fillProviderFromPreset(provider: ProviderRow, key: string) {
  providerPresetSelectKey.value = key
  if (!key || saving.value) return
  const preset = presets.value.find((item) => presetKey(item) === key)
  if (!preset) return
  provider.name = preset.label
  setProviderProtocol(provider, preset.protocol)
  provider.base_url = preset.baseUrl
  appliedPresetNotice.value =
    '已从插件 ' +
    (preset.owner || '未知插件') +
    ' 预设填充连接「' +
    preset.label +
    '」；请核对 API 地址并填写密钥。' +
    (preset.note ? ' 说明：' + preset.note : '')
  notice.value = appliedPresetNotice.value
  providerPresetSelectKey.value = ''
}

function applyPresetAsNewDraft(key: string) {
  if (!canReplaceModelEditor()) return
  selectedPresetKey.value = key
  if (!key || saving.value) return
  const preset = presets.value.find((item) => presetKey(item) === key)
  if (!preset) return
  const baseProvider = emptyProvider(providers.value, modelReferences.value)
  const providerUiKey = nextKey()
  const providerRow: ProviderRow = {
    uiKey: providerUiKey,
    saved: false,
    id: baseProvider.id,
    name: preset.label,
    protocol: preset.protocol,
    base_url: preset.baseUrl,
    enabled: true,
    timeout_seconds: baseProvider.timeout_seconds,
    proxy_url: '',
    has_key: false,
    api_key: '',
    clear_key: false,
  }
  providers.value.push(providerRow)
  const createdProvider = providers.value.find((item) => item.uiKey === providerUiKey)
  if (createdProvider) {
    selectProvider(createdProvider.uiKey)
    editingProviderKey.value = createdProvider.uiKey
    editingProviderSnapshot.value = cloneProviderRow(createdProvider)
    editingProviderRemoveOnCancel.value = true
    deleteProviderKey.value = ''
    delete providerErrors.value[createdProvider.uiKey]
  }
  const presetType =
    Array.isArray(preset.types) && preset.types.length && isModelType(preset.types[0])
      ? preset.types[0]
      : 'chat'
  const baseModel = emptyModel(models.value, providerRow.id)
  const modelUiKey = nextKey()
  models.value.push({
    uiKey: modelUiKey,
    saved: false,
    id: baseModel.id,
    name: preset.label + ' ' + (typeLabels[presetType] ?? presetType),
    provider: providerRow.id,
    model: '',
    type: presetType,
    enabled: true,
    parameters: {},
    dimensions: null,
    context_window: null,
  })
  const createdModel = models.value.find((item) => item.uiKey === modelUiKey)
  if (createdModel) openModelEditor(createdModel, true)
  appliedPresetNotice.value =
    '已根据插件 ' +
    (preset.owner || '未知插件') +
    ' 预设创建连接与模型草稿「' +
    preset.label +
    '」，请核对地址、填写密钥与模型标识后保存。' +
    (preset.note ? ' 说明：' + preset.note : '')
  notice.value = appliedPresetNotice.value
  selectedPresetKey.value = ''
}

// 内置模板新建：与插件预设共用同一套草稿流程，只是来源换成主干内置模板。
function templateLabel(template: ProviderTemplate) {
  if (template.types.length === MODEL_TYPES.length) return template.label
  const typesText = template.types.map((type) => typeLabels[type] ?? type).join('/')
  return template.label + (typesText ? '（' + typesText + '）' : '')
}

const templateOptions = PROVIDER_TEMPLATES.map((template) => ({ value: template.id, label: templateLabel(template) }))

function applyTemplateAsNewDraft(id: string) {
  if (!canReplaceModelEditor()) return
  selectedTemplateId.value = id
  if (!id || saving.value) return
  const template = templateById(id)
  if (!template) return
  const baseProvider = emptyProvider(providers.value, modelReferences.value)
  const providerUiKey = nextKey()
  const providerRow: ProviderRow = {
    uiKey: providerUiKey,
    saved: false,
    id: baseProvider.id,
    name: template.label,
    protocol: template.protocol,
    base_url: template.baseUrl,
    enabled: true,
    timeout_seconds: baseProvider.timeout_seconds,
    proxy_url: '',
    has_key: false,
    api_key: '',
    clear_key: false,
  }
  providers.value.push(providerRow)
  const createdProvider = providers.value.find((item) => item.uiKey === providerUiKey)
  if (createdProvider) {
    selectProvider(createdProvider.uiKey)
    editingProviderKey.value = createdProvider.uiKey
    editingProviderSnapshot.value = cloneProviderRow(createdProvider)
    editingProviderRemoveOnCancel.value = true
    deleteProviderKey.value = ''
    delete providerErrors.value[createdProvider.uiKey]
  }
  const modelType = template.types[0] ?? 'chat'
  const baseModel = emptyModel(models.value, providerRow.id)
  const modelUiKey = nextKey()
  models.value.push({
    uiKey: modelUiKey,
    saved: false,
    id: baseModel.id,
    name: template.label + ' ' + (typeLabels[modelType] ?? modelType),
    provider: providerRow.id,
    model: '',
    type: modelType,
    enabled: true,
    parameters: {},
    dimensions: null,
    context_window: null,
  })
  const createdModel = models.value.find((item) => item.uiKey === modelUiKey)
  if (createdModel) openModelEditor(createdModel, true)
  appliedPresetNotice.value =
    '已按模板创建连接与模型草稿「' +
    template.label +
    '」，请核对地址、填写密钥' +
    (template.example ? '与模型标识（如 ' + template.example + '）' : '与模型标识') +
    '后保存。' +
    (template.note ? ' 说明：' + template.note : '')
  notice.value = appliedPresetNotice.value
  selectedTemplateId.value = ''
}

// ---------- 模型操作 ----------
function addModel() {
  const provider = activeProvider.value
  if (saving.value || !provider || !canReplaceModelEditor()) return
  const base = emptyModel(models.value, provider.id)
  const key = nextKey()
  models.value.push({
    uiKey: key,
    saved: false,
    id: base.id,
    name: base.name,
    provider: base.provider,
    model: base.model,
    type: base.type,
    enabled: base.enabled,
    parameters: {},
    dimensions: base.dimensions ?? null,
    context_window: base.context_window ?? null,
  })
  const created = models.value.find((model) => model.uiKey === key)
  if (created) openModelEditor(created, true)
}

function openModelEditor(model: ModelRow, removeOnCancel: boolean) {
  revealModel(model)
  editingModelKey.value = model.uiKey
  editingModelSnapshot.value = cloneModelRow(model)
  editingModelRemoveOnCancel.value = removeOnCancel
  modelParamsText.value = JSON.stringify(model.parameters ?? {}, null, 2)
  modelParamsError.value = ''
  modelDimensionsText.value = model.dimensions == null ? '' : String(model.dimensions)
  modelDimensionsError.value = ''
  modelContextText.value = model.context_window == null ? '' : String(model.context_window)
  modelContextError.value = ''
  delete modelFormErrors.value[model.uiKey]
  deleteModelKey.value = ''
}

function startModelEdit(model: ModelRow) {
  if (saving.value || !canReplaceModelEditor()) return
  openModelEditor(model, false)
}

function closeModelEditor() {
  clearModelEditorState()
}

function finishModelEdit(model: ModelRow) {
  const problem = modelFormProblem(model)
  if (problem) {
    modelFormErrors.value[model.uiKey] = problem
    return
  }
  delete modelFormErrors.value[model.uiKey]
  if (editingModelKey.value === model.uiKey) closeModelEditor()
}

function cancelModelEdit(model: ModelRow) {
  const key = model.uiKey
  if (editingModelRemoveOnCancel.value) {
    const index = models.value.findIndex((item) => item.uiKey === key)
    if (index >= 0) models.value.splice(index, 1)
  } else if (editingModelSnapshot.value) {
    const index = models.value.findIndex((item) => item.uiKey === key)
    if (index >= 0) models.value.splice(index, 1, cloneModelRow(editingModelSnapshot.value))
    revealModel(editingModelSnapshot.value)
  }
  delete modelFormErrors.value[key]
  delete testResults.value[key]
  delete compatResults.value[key]
  if (editingModelKey.value === key) closeModelEditor()
}

function requestDeleteModel(model: ModelRow) {
  if (saving.value) return
  deleteModelKey.value = model.uiKey
}

function confirmDeleteModel(model: ModelRow) {
  const key = model.uiKey
  const index = models.value.findIndex((item) => item.uiKey === key)
  if (index < 0) return
  // 新草稿的 ID 可能暂时与已保存模型相同，绑定仍属于已保存模型。
  if (model.saved) clearReferences(model.id, bindings.value, personaModels.value)
  models.value.splice(index, 1)
  delete modelFormErrors.value[key]
  delete testResults.value[key]
  delete compatResults.value[key]
  if (editingModelKey.value === key) closeModelEditor()
  deleteModelKey.value = ''
  notice.value = model.saved
    ? '已移除模型，保存配置后将取消相关的默认模型和人格模型设置。'
    : '已移除未保存的模型草稿。'
}

function setModelEnabled(model: ModelRow, value: boolean) {
  model.enabled = value
}

function setModelName(model: ModelRow, value: string) {
  model.name = value
  delete modelFormErrors.value[model.uiKey]
}

function setModelId(model: ModelRow, value: string) {
  model.id = value
  delete modelFormErrors.value[model.uiKey]
}

function setModelIdentifier(model: ModelRow, value: string) {
  model.model = value
  delete modelFormErrors.value[model.uiKey]
}

function setModelProvider(model: ModelRow, value: string) {
  model.provider = value
  revealModel(model)
  delete modelFormErrors.value[model.uiKey]
}

function setModelType(model: ModelRow, value: string) {
  if (model.type === value) return
  model.type = value
  if (purposeFilter.value && purposeFilter.value !== value) purposeFilter.value = ''
  model.purposeEdited = true
  delete modelFormErrors.value[model.uiKey]
}

function onParamsInput(model: ModelRow, raw: string) {
  modelParamsText.value = raw
  delete modelFormErrors.value[model.uiKey]
  const trimmed = raw.trim()
  if (!trimmed) {
    model.parameters = {}
    modelParamsError.value = ''
    return
  }
  try {
    const parsed = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      modelParamsError.value = '模型参数必须是 JSON 对象'
      return
    }
    model.parameters = parsed
    modelParamsError.value = ''
  } catch (caught: any) {
    modelParamsError.value = 'JSON 解析失败：' + String(caught?.message ?? caught)
  }
}

function onDimensionsInput(model: ModelRow, raw: string) {
  modelDimensionsText.value = raw
  delete modelFormErrors.value[model.uiKey]
  const trimmed = raw.trim()
  if (!trimmed) {
    model.dimensions = null
    modelDimensionsError.value = ''
    return
  }
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < 1 || value > 65536) {
    modelDimensionsError.value = '预期向量维度必须为 1–65536 的整数'
    return
  }
  model.dimensions = value
  modelDimensionsError.value = ''
}

function onContextInput(model: ModelRow, raw: string) {
  modelContextText.value = raw
  delete modelFormErrors.value[model.uiKey]
  const trimmed = raw.trim()
  if (!trimmed) {
    model.context_window = null
    modelContextError.value = ''
    return
  }
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < 1 || value > 10000000) {
    modelContextError.value = '上下文窗口必须为 1–10000000 的整数'
    return
  }
  model.context_window = value
  modelContextError.value = ''
}

function reasoningEffortLevels(model: ModelRow) {
  const provider = providerForModel(model)
  let isDeepSeek = false
  if (provider?.base_url) {
    try {
      isDeepSeek = new URL(provider.base_url).hostname.toLowerCase() === 'api.deepseek.com'
    } catch {
      isDeepSeek = false
    }
  }
  return isDeepSeek ? DEEPSEEK_REASONING_EFFORT_LEVELS : REASONING_EFFORT_LEVELS
}

function reasoningEffortValue(model: ModelRow): string {
  const parameters = model.parameters
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) return ''
  if (!Object.prototype.hasOwnProperty.call(parameters, 'reasoning_effort')) return ''
  const raw = parameters.reasoning_effort
  const levels = reasoningEffortLevels(model)
  if (typeof raw === 'string' && levels.some((item) => item.value === raw)) return raw
  return 'custom'
}

function effortOptions(model: ModelRow) {
  const options = [
    { value: '', label: '默认（不指定）' },
    ...reasoningEffortLevels(model).map(({ value, label }) => ({ value, label: label + '（' + value + '）' })),
  ]
  if (reasoningEffortValue(model) === 'custom') {
    options.push({ value: 'custom', label: '自定义（保留现有 JSON 参数）' })
  }
  return options
}

function reasoningEffortNote(model: ModelRow): string {
  if (editingModelKey.value === model.uiKey && modelParamsError.value)
    return '下方模型参数 JSON 存在语法错误，请先修正后再调整思考等级。'
  const parameters = model.parameters as Record<string, any>
  if (parameters?.thinking && typeof parameters.thinking === 'object' && parameters.thinking.type === 'disabled')
    return '模型参数中已设置 thinking.type = "disabled"，调整等级不会自动开启思考。'
  if (reasoningEffortValue(model) === 'custom')
    return 'JSON 中已包含自定义 reasoning_effort，主动选择其他档位才会覆盖。'
  return '默认不指定等级，由服务决定；同步写入下方 parameters.reasoning_effort，留空将移除该键。'
}

function setModelReasoningEffort(model: ModelRow, value: string) {
  if (value === 'custom') return
  if (editingModelKey.value === model.uiKey && modelParamsError.value) {
    modelFormErrors.value[model.uiKey] = '请先修正下方模型参数 JSON 错误，再调整思考等级'
    return
  }
  const base =
    model.parameters && typeof model.parameters === 'object' && !Array.isArray(model.parameters)
      ? cloneJson(model.parameters)
      : {}
  if (value) base.reasoning_effort = value
  else delete base.reasoning_effort
  model.parameters = base
  if (editingModelKey.value === model.uiKey) {
    modelParamsText.value = JSON.stringify(base, null, 2)
    modelParamsError.value = ''
  }
  delete modelFormErrors.value[model.uiKey]
}

function modelReasoningLanguageValue(model: ModelRow): string {
  return typeof model.reasoning_language === 'string' ? model.reasoning_language : ''
}

function languageOptions(model: ModelRow) {
  const options = [
    { value: '', label: '跟随模型（不设）' },
    { value: 'zh', label: '优先中文（zh）' },
  ]
  const value = modelReasoningLanguageValue(model)
  if (value && value !== 'zh') options.push({ value, label: '自定义（' + value + '）' })
  return options
}

function setModelReasoningLanguage(model: ModelRow, value: string) {
  const trimmed = value.trim()
  model.reasoning_language = trimmed ? trimmed : null
  delete modelFormErrors.value[model.uiKey]
}

function setModelCompatFillMissing(model: ModelRow, checked: boolean) {
  const current = normalizeReasoningCompatibility(model.reasoning_compatibility) ?? {}
  const next: ReasoningCompatibility = { ...current }
  if (checked) next.fill_missing = true
  else delete next.fill_missing
  model.reasoning_compatibility = normalizeReasoningCompatibility(next)
  delete modelFormErrors.value[model.uiKey]
}

function applyCompatResult(model: ModelRow, result: CompatResult) {
  const mapping = normalizeReasoningCompatibility(result.compatibility)
  if (!result.verified || !mapping) return
  const existing = normalizeReasoningCompatibility(model.reasoning_compatibility)
  model.reasoning_compatibility = normalizeReasoningCompatibility({
    ...(existing?.fill_missing ? { fill_missing: true } : {}),
    ...(mapping.response_field ? { response_field: mapping.response_field } : {}),
    ...(mapping.request_field ? { request_field: mapping.request_field } : {}),
  })
  result.applied = true
  delete modelFormErrors.value[model.uiKey]
  notice.value = '已将兼容性探测结果填入当前模型草稿，点击「保存配置」后生效。'
}

function clearModelCompatibility(model: ModelRow) {
  model.reasoning_compatibility = null
  const latest = compatResults.value[model.uiKey]
  if (latest) latest.applied = false
  delete modelFormErrors.value[model.uiKey]
  notice.value = '已清除当前模型的思考字段兼容性草稿，保存配置后生效。'
}

function currentModelTextProblem(model: ModelRow) {
  if (modelParamsError.value) return modelParamsError.value
  if (model.type === 'embedding') return modelDimensionsError.value
  if (model.type === 'chat') return modelContextError.value
  return ''
}

function draftProbeProblem(model: ModelRow) {
  if (editingModelKey.value === model.uiKey) {
    const local = currentModelTextProblem(model)
    if (local) return local
  }
  if (!providerForModel(model)) return '请先选择所属连接。'
  if (!model.model.trim()) return '请先填写模型标识。'
  if (!model.parameters || typeof model.parameters !== 'object' || Array.isArray(model.parameters))
    return '模型参数必须是 JSON 对象。'
  return ''
}

// ---------- 模型列表 ----------
let modelListSeq = 0
const modelListProvider = computed(() => {
  const row = models.value.find((model) => model.uiKey === editingModelKey.value)
  return row && providerForModel(row)
})

function resetModelList() {
  modelListSeq++
  modelList.value = null
  modelListLoading.value = ''
  modelListError.value = ''
}

// 连接可在模型编辑期间改地址、协议或应用预设。同步作废旧请求，
// 即使切回同一连接，也不能让之前的结果、错误或结束状态覆盖新请求。
watch([editingModelKey, modelListProvider], resetModelList, { deep: true, flush: 'sync' })

async function fetchModelList(model: ModelRow) {
  if (modelListLoading.value || saving.value || loading.value || editingModelKey.value !== model.uiKey)
    return
  const provider = modelListProvider.value
  if (!provider) {
    modelListError.value = '请先选择所属连接。'
    return
  }
  const key = model.uiKey
  const seq = ++modelListSeq
  modelListLoading.value = key
  modelListError.value = ''
  modelList.value = null
  try {
    const raw = providerIsSavedUnchanged(provider)
      ? await post<any>('/api/model-config/models', { providerId: provider.id })
      : await post<any>('/api/model-config/models/draft', {
          provider: providerDraftPayload(provider),
        })
    if (seq !== modelListSeq) return
    const ids: string[] = Array.isArray(raw?.models)
      ? raw.models.filter((value: unknown): value is string => typeof value === 'string')
      : []
    const detailsRaw: any[] = Array.isArray(raw?.details) ? raw.details : []
    const contextMap = new Map<string, number | null>()
    for (const entry of detailsRaw) {
      if (typeof entry?.id === 'string') {
        contextMap.set(
          entry.id,
          typeof entry.context_window === 'number' ? entry.context_window : null,
        )
      }
    }
    const ordered: string[] = []
    for (const id of ids) if (!ordered.includes(id)) ordered.push(id)
    for (const entry of detailsRaw) {
      if (typeof entry?.id === 'string' && !ordered.includes(entry.id)) ordered.push(entry.id)
    }
    const details: ModelListItem[] = ordered.map((id) => ({
      id,
      context_window: contextMap.get(id) ?? null,
    }))
    modelList.value = { uiKey: key, details }
  } catch (caught: any) {
    if (seq !== modelListSeq) return
    modelListError.value = String(caught?.message ?? '获取模型列表失败')
  } finally {
    if (seq === modelListSeq) modelListLoading.value = ''
  }
}

function applyModelListItem(model: ModelRow, item: ModelListItem) {
  const list = modelList.value
  if (
    saving.value || loading.value || editingModelKey.value !== model.uiKey ||
    list?.uiKey !== model.uiKey || !list.details.includes(item)
  ) return
  model.model = item.id
  if (model.type === 'chat' && typeof item.context_window === 'number') {
    model.context_window = item.context_window
    modelContextText.value = String(item.context_window)
    modelContextError.value = ''
  }
  delete modelFormErrors.value[model.uiKey]
}

// ---------- 连通测试与兼容性探测 ----------
function applyTestResponse(key: string, response: any) {
  const ok = response?.ok !== false
  const result: TestResult = {
    ok,
    message: String(response?.message ?? (ok ? '连接成功' : '测试失败')),
  }
  if (typeof response?.latency_ms === 'number') result.latency_ms = response.latency_ms
  if (typeof response?.dimensions === 'number') result.dimensions = response.dimensions
  testResults.value[key] = result
}

// 测试以发起时的连接和模型为准。改属、换密钥或修改参数后，旧结果不再代表当前行。
async function runTest(model: ModelRow, saved = false) {
  if (testingId.value || compatRunning.value || saving.value) return
  const provider = providerForModel(model)
  const key = model.uiKey
  const problem = saved ? '' : draftProbeProblem(model)
  if (problem || !provider) {
    testResults.value[key] = { ok: false, message: problem || '请先选择所属连接。' }
    return
  }
  const snapshot = compatibilityProbeSignature(model)
  const current = () => models.value.includes(model) && compatibilityProbeSignature(model) === snapshot
  testingId.value = key
  delete testResults.value[key]
  try {
    const response = saved
      ? await post<any>('/api/model-config/test', { modelId: model.id })
      : await post<any>('/api/model-config/probe', {
          provider: providerDraftPayload(provider),
          model: modelDraftPayload(model),
        })
    if (current()) applyTestResponse(key, response)
  } catch (caught: any) {
    if (current()) testResults.value[key] = { ok: false, message: String(caught?.message ?? '测试失败') }
  } finally {
    testingId.value = ''
  }
}

function canProbeCompatibility(model: ModelRow) {
  const provider = providerForModel(model)
  return model.type === 'chat' && provider?.protocol === 'openai-compatible'
}

function stageLabel(stage?: string) {
  if (stage === 'sample') return '采样'
  if (stage === 'mapping') return 'AI 映射'
  if (stage === 'tool') return '工具请求验证'
  if (stage === 'continuation') return '工具续轮验证'
  return stage ?? ''
}

// 兼容性探测最多调用模型 4 次并产生用量；可随时取消（中止请求后服务端会取消未完成的检测）。
let compatAbort: AbortController | null = null

// 用于判断探测期间草稿是否变化：连接协议/地址/密钥、模型标识与参数都算。
function compatibilityProbeSignature(model: ModelRow, ignoreMapping = false) {
  const provider = providerForModel(model)
  return JSON.stringify({
    provider: provider ? providerDraftPayload(provider) : null,
    model: { ...modelDraftPayload(model), ...(ignoreMapping ? { reasoning_compatibility: null } : {}) },
  })
}

// 兼容检测会自行填入映射，清除后也允许再次应用。其他配置变化需重新检测。
watch(() => {
  const signatures = new Map<string, string>()
  for (const row of models.value) {
    if (testResults.value[row.uiKey] || compatResults.value[row.uiKey]) {
      signatures.set(row.uiKey, compatibilityProbeSignature(row, true))
    }
  }
  return signatures
}, (current, prior) => {
  for (const [key, signature] of prior) {
    if (current.get(key) !== signature) {
      delete testResults.value[key]
      delete compatResults.value[key]
    }
  }
})

const hiddenProbe = computed(() => compatRunning.value &&
  !filteredModels.value.some((row) => row.uiKey === compatRunning.value))

function cancelCompatibility() {
  compatAbort?.abort()
}

async function probeCompatibility(model: ModelRow) {
  if (compatRunning.value || testingId.value || saving.value) return
  if (!canProbeCompatibility(model)) {
    compatResults.value[model.uiKey] = {
      verified: false,
      message: '兼容性探测仅支持 OpenAI 兼容协议的对话模型。',
    }
    return
  }
  const problem = draftProbeProblem(model)
  if (problem) {
    compatResults.value[model.uiKey] = { verified: false, message: problem }
    return
  }
  const provider = providerForModel(model)
  if (!provider) return
  const key = model.uiKey
  compatRunning.value = key
  delete compatResults.value[key]
  const controller = new AbortController()
  compatAbort = controller
  // 记录发起探测时的连接与模型参数：回包时若草稿已改动，丢弃过期结果，不写进新配置。
  const probeSnapshot = compatibilityProbeSignature(model)
  try {
    const raw = await post<any>('/api/model-config/compatibility', {
      provider: providerDraftPayload(provider),
      model: modelDraftPayload(model),
    }, { signal: controller.signal })
    if (!models.value.includes(model)) return
    if (controller.signal.aborted) throw new Error('兼容检测已取消')
    if (compatibilityProbeSignature(model) !== probeSnapshot) {
      compatResults.value[key] = {
        verified: false,
        message: '探测期间模型配置已变化，已丢弃这次结果；请用当前草稿重新探测。',
      }
      return
    }
    const verified = raw?.verified === true
    const usage = raw?.usage ?? {}
    const diagnostic = raw?.diagnostic ?? {}
    const compatibility = normalizeReasoningCompatibility(raw?.compatibility)
    const result: CompatResult = {
      verified,
      message: String(raw?.message ?? (verified ? '兼容性探测通过' : '兼容性探测未通过')),
    }
    if (typeof raw?.requests === 'number') result.requests = raw.requests
    if (typeof usage?.input_tokens === 'number') result.input_tokens = usage.input_tokens
    if (typeof usage?.output_tokens === 'number') result.output_tokens = usage.output_tokens
    if (typeof compatibility?.response_field === 'string')
      result.response_field = compatibility.response_field
    if (typeof compatibility?.request_field === 'string')
      result.request_field = compatibility.request_field
    if (typeof diagnostic?.stage === 'string') result.stage = diagnostic.stage
    if (verified && compatibility) {
      result.compatibility = compatibility
      const existing = normalizeReasoningCompatibility(model.reasoning_compatibility)
      model.reasoning_compatibility = normalizeReasoningCompatibility({
        ...(existing?.fill_missing ? { fill_missing: true } : {}),
        ...(compatibility.response_field ? { response_field: compatibility.response_field } : {}),
        ...(compatibility.request_field ? { request_field: compatibility.request_field } : {}),
      })
      result.applied = true
      notice.value = '兼容性探测通过，已自动填入「' + (provider.name || provider.id) + ' / ' + modelTitle(model) + '」的模型草稿，点击「保存配置」后生效。'
    }
    compatResults.value[key] = result
  } catch (caught: any) {
    const aborted = controller.signal.aborted || caught?.name === 'AbortError'
    compatResults.value[key] = {
      verified: false,
      message: aborted
        ? '兼容检测已取消，未应用任何设置。'
        : String(caught?.message ?? '兼容性探测失败'),
    }
  } finally {
    if (compatAbort === controller) compatAbort = null
    compatRunning.value = ''
  }
}

// ---------- 保存 ----------
async function save() {
  const snapshot = config.value
  if (!snapshot || saving.value || loading.value) return
  error.value = ''
  notice.value = ''
  if (editingProviderKey.value) {
    const current = providers.value.find((provider) => provider.uiKey === editingProviderKey.value)
    if (current) {
      const problem = providerFormProblem(current)
      if (problem) {
        selectProvider(current.uiKey)
        providerErrors.value[current.uiKey] = problem
        error.value = '请先修正当前连接表单中的错误：' + problem
        return
      }
    }
  }
  if (editingModelKey.value) {
    const current = models.value.find((model) => model.uiKey === editingModelKey.value)
    if (current) {
      const problem = modelFormProblem(current)
      if (problem) {
        revealModel(current)
        modelFormErrors.value[current.uiKey] = problem
        error.value = '请先修正当前模型表单中的错误：' + problem
        return
      }
    }
  }
  for (const provider of providers.value) {
    const problem = providerFormProblem(provider)
    if (problem) {
      selectProvider(provider.uiKey)
      providerErrors.value[provider.uiKey] = problem
      if (editingProviderKey.value !== provider.uiKey) {
        editingProviderKey.value = provider.uiKey
        editingProviderSnapshot.value = cloneProviderRow(provider)
        editingProviderRemoveOnCancel.value = false
      }
      error.value = '请先修正连接表单中的错误：' + problem
      return
    }
    delete providerErrors.value[provider.uiKey]
  }
  for (const model of models.value) {
    const problem = modelFormProblem(model)
    if (problem) {
      if (editingModelKey.value !== model.uiKey) openModelEditor(model, false)
      modelFormErrors.value[model.uiKey] = problem
      error.value = '请先修正模型表单中的错误：' + problem
      return
    }
    delete modelFormErrors.value[model.uiKey]
  }
  saving.value = true
  try {
    const payload = savePayload(
      snapshot,
      providers.value,
      models.value.map(modelForSubmission),
      bindings.value,
      personaModels.value,
    )
    const updated = await post<ConfigSnapshot>('/api/model-config', payload)
    applySnapshot(updated)
    notice.value = '配置已保存，将用于下一次请求。'
    emit('refresh')
  } catch (caught: any) {
    if (caught?.status === 409) error.value = '配置已被其他窗口修改，请刷新后重试'
    else error.value = String(caught?.message ?? '保存失败')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <PageHeader
    eyebrow="工作空间"
    title="模型服务"
    description="第 1 步添加服务商，第 2 步选择模型。API 密钥只保存在运行 WhaleLife 的主机上。"
  >
    <template #actions>
      <span v-if="hasDraft" class="text-xs text-muted-foreground">请先保存或取消改动</span>
      <Button
        variant="outline"
        size="sm"
        :disabled="loading || saving || hasDraft"
        @click="navigate('bindings')"
      >
        前往使用配置<Icon name="chevron-down" class="-rotate-90" />
      </Button>
    </template>
  </PageHeader>

  <Alert v-if="error" tone="danger" role="alert" class="mb-4 break-all">{{ error }}</Alert>
  <Alert v-if="notice" tone="success" role="status" class="mb-4 break-all">{{ notice }}</Alert>
  <Alert v-if="hiddenProbe" tone="info" role="status" class="mb-4">
    <span class="flex flex-wrap items-center justify-between gap-2">
      <span>其他模型正在进行兼容性探测，最多调用模型 4 次。</span>
      <Button variant="outline" size="sm" @click="cancelCompatibility">取消检测</Button>
    </span>
  </Alert>
  <Alert v-if="refreshBlocked && hasDraft" tone="warning" class="mb-4">
    模型服务有未保存的输入，已保留当前内容。请先保存或取消改动，再刷新。
  </Alert>

  <div v-if="loading" class="mb-4 text-sm text-muted-foreground">正在读取模型配置…</div>

  <template v-if="config">
    <div class="@container" :inert="loading">
      <div
        class="grid min-w-0 grid-cols-1 items-start @3xl:grid-cols-[18rem_minmax(0,1fr)]"
        :class="providers.length || models.length ? 'gap-5' : 'overflow-hidden rounded-xl border border-border bg-card'"
      >
        <section
          aria-label="服务商列表"
          class="min-w-0 bg-card"
          :class="providers.length || models.length
            ? 'rounded-xl border border-border'
            : 'border-b border-border @3xl:self-stretch @3xl:border-r @3xl:border-b-0'"
        >
          <div class="flex flex-col gap-3 p-4">
            <div class="flex items-center gap-2">
              <h2 class="text-base font-semibold">服务商</h2>
              <Badge variant="secondary" class="rounded-full px-2 py-1 tabular-nums">{{ providers.length }}</Badge>
              <Button
                class="ml-auto gap-1.5 dark:text-background"
                size="sm"
                aria-label="新增连接"
                :disabled="saving"
                @click="addProvider"
              >
                <Icon name="plus" />新增
              </Button>
            </div>
            <Select
              aria-label="从模板新建连接"
              placeholder="从模板新建连接…"
              content-class="min-w-[min(19rem,calc(100vw-1rem))] max-h-[var(--reka-select-content-available-height)]"
              :model-value="selectedTemplateId"
              :disabled="saving || loading"
              @update:model-value="applyTemplateAsNewDraft"
              :options="templateOptions"
            />
            <Select
              v-if="presets.length"
              aria-label="从插件预设新建草稿"
              :model-value="selectedPresetKey"
              :disabled="saving || loading"
              @update:model-value="applyPresetAsNewDraft($event)"
              :options="newPresetOptions"
            />
          </div>

          <div v-if="providers.length || models.length" class="flex flex-col gap-1 border-t border-border p-2">
            <button
              v-for="item in providers"
              :key="item.uiKey"
              :data-provider-key="item.uiKey"
              :aria-pressed="activeProvider?.uiKey === item.uiKey"
              :disabled="saving"
              type="button"
              class="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg px-3 py-3 text-left transition-colors"
              :class="activeProvider?.uiKey === item.uiKey ? 'bg-primary-soft text-accent-foreground' : 'hover:bg-muted'"
              @click="selectProvider(item.uiKey)"
            >
              <span class="size-2 shrink-0 rounded-full" :class="item.enabled ? 'bg-success' : 'bg-muted-foreground/50'">
                <span class="sr-only">{{ item.enabled ? "已启用" : "已停用" }}</span>
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-semibold" :title="item.name ? item.name + ' · ' + item.id : item.id">
                  {{ item.name || item.id || "未命名连接" }}
                </span>
                <span class="mt-0.5 block truncate text-xs text-muted-foreground">{{ protocolLabel(item.protocol) }}</span>
              </span>
              <span
                v-if="pendingProviders.has(item.id)"
                class="size-1.5 shrink-0 rounded-full bg-warning"
                title="有未保存的改动"
              ><span class="sr-only">有未保存的改动</span></span>
              <span class="min-w-6 rounded-md bg-background/80 px-1.5 py-0.5 text-center text-xs font-medium tabular-nums">
                {{ providerModels.groups.get(item.id)?.length ?? 0 }}<span class="sr-only"> 个模型</span>
              </span>
            </button>
            <button
              v-if="providerModels.unassigned.length"
              type="button"
              :aria-pressed="!activeProvider"
              :disabled="saving"
              class="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-3 text-sm font-medium"
              :class="!activeProvider ? 'bg-primary-soft text-accent-foreground' : 'hover:bg-muted'"
              @click="selectProvider('unassigned')"
            >
              <Icon name="alert" class="text-warning" />未关联模型
              <Badge class="ml-auto" variant="warning">{{ providerModels.unassigned.length }}</Badge>
            </button>
          </div>
        </section>

        <div v-if="!providers.length && !models.length" class="flex flex-col items-center gap-2 bg-linear-to-br from-primary-soft/60 to-card px-5 py-10 text-center">
          <span class="mb-1 grid size-11 place-items-center rounded-xl bg-primary-soft text-accent-foreground">
            <Icon name="sliders" class="size-6" />
          </span>
          <h2 class="text-base font-semibold">添加第一个服务商</h2>
          <p class="max-w-sm text-balance text-[13px] leading-relaxed text-muted-foreground">
            从模板快速填入 API 地址，或点击「新增」手动配置。连接建好后，就可以添加模型了。
          </p>
        </div>

        <div v-else class="@container/detail flex min-w-0 flex-col gap-5">
          <Card
            v-for="provider in activeProvider ? [activeProvider] : []"
            :key="provider.uiKey"
            data-provider-detail
            class="min-w-0 gap-4 p-4 @xl/detail:p-5"
          >
            <div class="flex min-w-0 flex-col gap-4 @xl/detail:flex-row @xl/detail:items-center">
              <div class="flex min-w-0 flex-1 items-center gap-3">
                <span class="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-accent-foreground">
                  <Icon name="sliders" class="size-6" />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 class="min-w-0 truncate text-base font-semibold" :title="provider.name || provider.id">
                      {{ editingProviderKey === provider.uiKey
                        ? (provider.saved ? "编辑连接" : "新增连接")
                        : provider.name || provider.id || "未命名连接" }}
                    </h2>
                    <Badge variant="secondary" class="max-w-full rounded-full py-1">
                      <span class="truncate">{{ protocolLabel(provider.protocol) }}</span>
                    </Badge>
                    <Badge
                      :variant="provider.api_key ? 'warning' : provider.has_key && !provider.clear_key ? 'success' : 'secondary'"
                      class="rounded-full py-1"
                      :title="provider.clear_key ? '保存配置时将清除原密钥' : undefined"
                    >
                      {{ provider.api_key ? "待保存新密钥" : provider.has_key && !provider.clear_key ? "已保存密钥" : "未配置密钥" }}
                    </Badge>
                  </div>
                  <div v-if="editingProviderKey !== provider.uiKey" class="mt-1.5 flex items-center gap-3 text-xs text-muted-foreground">
                    <span class="truncate font-mono" :title="provider.base_url">{{ provider.base_url || "未填写 API 地址" }}</span>
                    <span v-if="provider.timeout_seconds !== 120" class="shrink-0">超时 {{ provider.timeout_seconds }} 秒</span>
                    <span v-if="provider.proxy_url" class="shrink-0" :title="provider.proxy_url">已用代理</span>
                  </div>
                </div>
              </div>
              <div class="ml-auto flex shrink-0 items-center gap-1">
                <label :for="'provider-enabled-' + provider.uiKey" class="mr-1 text-xs text-muted-foreground">
                  {{ provider.enabled ? "已启用" : "已停用" }}
                </label>
                <Switch
                  :id="'provider-enabled-' + provider.uiKey"
                  :model-value="provider.enabled"
                  :disabled="saving"
                  @update:model-value="setProviderEnabled(provider, $event)"
                />
                <template v-if="editingProviderKey !== provider.uiKey">
                  <Button variant="outline" size="sm" class="ml-3" :disabled="saving" @click="startProviderEdit(provider)">编辑</Button>
                  <Button variant="ghost" size="sm" class="text-destructive hover:text-destructive" :disabled="saving" @click="requestDeleteProvider(provider)">删除</Button>
                </template>
              </div>
            </div>
            <div v-if="editingProviderKey === provider.uiKey" class="flex min-w-0 flex-col gap-4 border-t border-border pt-4">
              <div
                v-if="presets.length"
                class="rounded-lg border border-border bg-muted/40 p-3"
              >
                <Field
                  label="从插件预设填充"
                  :for="'provider-preset-' + provider.uiKey"
                  hint="选择插件提供的公开服务地址与协议；填充后仍可手动调整，密钥需自行填写。"
                >
                  <Select
                    :id="'provider-preset-' + provider.uiKey"
                    :model-value="providerPresetSelectKey"
                    :disabled="saving"
                    @update:model-value="fillProviderFromPreset(provider, $event)"
                    :options="fillPresetOptions"
                  />
                </Field>
              </div>
              <div class="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
                <Field label="名称" required :for="'provider-name-' + provider.uiKey">
                  <Input
                    :id="'provider-name-' + provider.uiKey"
                    :model-value="provider.name"
                    placeholder="例如：DeepSeek 官方"
                    :disabled="saving"
                    @update:model-value="setProviderName(provider, $event)"
                  />
                </Field>
                <Field
                  label="连接 ID"
                  required
                  :for="'provider-id-' + provider.uiKey"
                  :hint="
                    provider.saved
                      ? '已保存连接的 ID 不可修改。'
                      : '1–80 个字母、数字、点、短横线或下划线，且以字母或数字开头。'
                  "
                >
                  <Input
                    :id="'provider-id-' + provider.uiKey"
                    :model-value="provider.pendingId ?? provider.id"
                    :disabled="saving || provider.saved"
                    placeholder="例如：deepseek"
                    @update:model-value="setProviderId(provider, $event)"
                  />
                </Field>
                <Field
                  label="协议"
                  required
                  :for="'provider-protocol-' + provider.uiKey"
                  hint="OpenAI 兼容协议支持模型列表、连通测试与兼容性探测；DashScope 原生协议当前仅支持向量模型。"
                >
                  <Select
                    :id="'provider-protocol-' + provider.uiKey"
                    :model-value="provider.protocol"
                    :disabled="saving"
                    @update:model-value="setProviderProtocol(provider, $event)"
                    :options="protocolOptions(provider.protocol)"
                  />
                </Field>
                <Field
                  label="API 地址"
                  required
                  :for="'provider-url-' + provider.uiKey"
                  hint="完整的 HTTP 或 HTTPS 地址，不能包含用户名、密码、查询参数或片段。"
                >
                  <Input
                    :id="'provider-url-' + provider.uiKey"
                    :model-value="provider.base_url"
                    placeholder="https://api.example.com/v1"
                    :disabled="saving"
                    @update:model-value="setProviderBaseUrl(provider, $event)"
                  />
                </Field>
                <Field
                  label="API Key"
                  :for="'provider-key-' + provider.uiKey"
                  :hint="
                    provider.has_key
                      ? '留空保留原密钥。修改地址或协议后，请重新输入或清除原密钥。'
                      : '保存配置后，密钥仅存放在运行 WhaleLife 的主机上。'
                  "
                >
                  <Input
                    :id="'provider-key-' + provider.uiKey"
                    type="password"
                    :model-value="provider.api_key"
                    :placeholder="provider.has_key ? '留空保留已有密钥' : '请输入 API 密钥'"
                    autocomplete="new-password"
                    :disabled="saving || provider.clear_key"
                    @update:model-value="setProviderKey(provider, $event)"
                  />
                </Field>
                <Field
                  label="超时时间（秒）"
                  :for="'provider-timeout-' + provider.uiKey"
                  hint="1–600 秒的整数，默认 120。"
                >
                  <Input
                    :id="'provider-timeout-' + provider.uiKey"
                    type="number"
                    :model-value="String(provider.timeout_seconds)"
                    :disabled="saving"
                    @update:model-value="setProviderTimeout(provider, $event)"
                  />
                </Field>
                <div class="md:col-span-2">
                  <Field
                    label="代理地址"
                    :for="'provider-proxy-' + provider.uiKey"
                    hint="可选；仅支持 HTTP/HTTPS 代理，不包含用户名、密码、查询参数或片段。"
                  >
                    <Input
                      :id="'provider-proxy-' + provider.uiKey"
                      :model-value="provider.proxy_url"
                      placeholder="http://127.0.0.1:7890"
                      :disabled="saving"
                      @update:model-value="setProviderProxy(provider, $event)"
                    />
                  </Field>
                </div>
                <div
                  v-if="provider.has_key"
                  class="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 px-3 py-2 md:col-span-2"
                >
                  <div class="min-w-0">
                    <label
                      :for="'provider-clear-key-' + provider.uiKey"
                      class="text-[13px] font-medium"
                    >清除已保存密钥</label>
                    <p class="text-[11px] leading-normal text-muted-foreground">
                      勾选后保存配置时移除主干中保存的密钥；与输入新密钥不能同时进行。
                    </p>
                  </div>
                  <Checkbox
                    :id="'provider-clear-key-' + provider.uiKey"
                    :model-value="provider.clear_key"
                    :disabled="saving"
                    @update:model-value="setProviderClearKey(provider, $event)"
                  />
                </div>
              </div>
            </div>
            <Alert v-if="providerErrors[provider.uiKey]" tone="danger" role="alert" class="break-all">
              {{ providerErrors[provider.uiKey] }}
            </Alert>
            <ConfirmBar
              v-if="deleteProviderKey === provider.uiKey"
              :message="'确认删除连接「' + (provider.name || provider.id) + '」？保存配置后生效。'"
              confirm-label="确认删除"
              :busy="saving"
              @confirm="confirmDeleteProvider(provider)"
              @cancel="deleteProviderKey = ''"
            />
            <div v-if="editingProviderKey === provider.uiKey" class="flex items-center justify-end gap-2 border-t border-border pt-4">
              <Button variant="ghost" size="sm" :disabled="saving" @click="cancelProviderEdit(provider)">取消</Button>
              <Button size="sm" :disabled="saving" @click="finishProviderEdit(provider)"><Icon name="check" />完成</Button>
            </div>
          </Card>
          <Alert v-if="!activeProvider" tone="warning">
            原连接不存在。请编辑模型并选择所属连接，或删除不再需要的模型。
          </Alert>

          <section aria-label="模型列表" class="min-w-0 rounded-xl border border-border bg-card">
            <div class="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 @xl/detail:px-5">
              <div class="flex items-center gap-2">
                <h2 class="text-base font-semibold">模型列表</h2>
                <Badge variant="secondary" class="rounded-full px-2 py-1 tabular-nums">{{ currentModels.length }}</Badge>
              </div>
              <div
                v-if="currentModels.length"
                role="group"
                aria-label="按用途筛选"
                class="order-last flex w-full flex-wrap gap-1 @xl/detail:order-none @xl/detail:w-auto @xl/detail:flex-1"
              >
                <button
                  v-for="option in purposeOptions"
                  :key="option.value"
                  type="button"
                  :data-value="option.value"
                  :aria-pressed="purposeFilter === option.value"
                  :disabled="saving"
                  class="flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors"
                  :class="purposeFilter === option.value ? 'bg-primary-soft text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'"
                  @click="purposeFilter = option.value"
                >
                  {{ option.label }}<span class="tabular-nums">{{ option.count }}</span>
                </button>
              </div>
              <Button v-if="activeProvider && currentModels.length" class="ml-auto dark:text-background" size="sm" :disabled="saving" @click="addModel">
                <Icon name="plus" />新增模型
              </Button>
            </div>

            <div v-if="filteredModels.length" class="divide-y divide-border border-t border-border">
              <article
                v-for="model in filteredModels"
                :key="model.uiKey"
                :data-model-key="model.uiKey"
                class="flex min-w-0 flex-col gap-3 px-4 py-4 @xl/detail:px-5"
              >
                <div class="flex min-w-0 flex-col gap-3 @xl/detail:flex-row @xl/detail:items-center">
                  <div class="flex min-w-0 flex-1 items-center gap-3">
                    <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-accent-foreground">
                      <Icon :name="model.type === 'chat' ? 'chat' : model.type === 'embedding' ? 'database' : 'cube'" class="size-[18px]" />
                    </span>
                    <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5">
                      <h3 class="min-w-0 truncate text-sm font-semibold" :title="modelTitle(model) + ' · ' + model.id">{{ modelTitle(model) }}</h3>
                      <Badge class="rounded-full py-1">{{ typeLabels[model.type] ?? model.type }}</Badge>
                      <span
                        v-if="model.model && model.model.trim() !== modelTitle(model)"
                        class="min-w-0 truncate font-mono text-xs text-muted-foreground"
                        :title="model.model"
                      >{{ model.model }}</span>
                      <Badge v-if="modelChanged(model)" variant="warning" class="rounded-full py-1">未保存</Badge>
                      <Badge
                        v-if="testResults[model.uiKey]?.ok && editingModelKey !== model.uiKey"
                        variant="success"
                        class="rounded-full py-1 tabular-nums"
                        role="status"
                        :title="testResults[model.uiKey].message"
                      >
                        连通<span v-if="testResults[model.uiKey].latency_ms != null">· {{ testResults[model.uiKey].latency_ms }}ms</span>
                        <span v-if="testResults[model.uiKey].dimensions != null">· {{ testResults[model.uiKey].dimensions }} 维</span>
                      </Badge>
                    </div>
                  </div>
                  <div class="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">
                    <Button
                      v-if="editingModelKey !== model.uiKey"
                      variant="ghost"
                      size="sm"
                      class="mr-1 gap-1 px-2 text-accent-foreground"
                      :title="isModelSavedUnchanged(model) ? '测试连接' : '测试草稿'"
                      :disabled="saving || testingId !== '' || compatRunning !== ''"
                      @click="runTest(model, isModelSavedUnchanged(model))"
                    >
                      <Icon name="bolt" />{{ testingId === model.uiKey ? "测试中…" : "测试" }}
                    </Button>
                    <label :for="'model-enabled-' + model.uiKey" class="mr-1 text-xs text-muted-foreground">
                      {{ model.enabled ? "已启用" : "已停用" }}
                    </label>
                    <Switch
                      :id="'model-enabled-' + model.uiKey"
                      :model-value="model.enabled"
                      :disabled="saving"
                      @update:model-value="setModelEnabled(model, $event)"
                    />
                    <template v-if="editingModelKey !== model.uiKey">
                      <Button variant="outline" size="sm" class="ml-3" :disabled="saving" @click="startModelEdit(model)">编辑</Button>
                      <Button variant="ghost" size="sm" class="text-destructive hover:text-destructive" :disabled="saving" @click="requestDeleteModel(model)">删除</Button>
                    </template>
                  </div>
                </div>

                <template v-if="editingModelKey === model.uiKey">
                  <div class="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
                    <Field label="名称" required :for="'model-name-' + model.uiKey">
                      <Input
                        :id="'model-name-' + model.uiKey"
                        :model-value="model.name"
                        placeholder="例如：DeepSeek 对话"
                        :disabled="saving"
                        @update:model-value="setModelName(model, $event)"
                      />
                    </Field>
                    <Field
                      label="模型 ID"
                      required
                      :for="'model-id-' + model.uiKey"
                      :hint="
                        model.saved
                          ? '已保存模型的 ID 不可修改。'
                          : '1–80 个字母、数字、点、短横线或下划线，且以字母或数字开头。'
                      "
                    >
                      <Input
                        :id="'model-id-' + model.uiKey"
                        :model-value="model.id"
                        :disabled="saving || model.saved"
                        placeholder="例如：deepseek-chat"
                        @update:model-value="setModelId(model, $event)"
                      />
                    </Field>
                    <Field
                      label="所属连接"
                      required
                      :for="'model-provider-' + model.uiKey"
                      :hint="providers.length ? '请选择已启用的服务商连接。' : '请先添加服务商连接。'"
                    >
                      <Select
                        :id="'model-provider-' + model.uiKey"
                        :model-value="model.provider"
                        :disabled="saving || !providers.length"
                        @update:model-value="setModelProvider(model, $event)"
                        :options="modelProviderOptions(model)"
                      />
                    </Field>
                    <Field
                      label="用途"
                      required
                      :for="'model-type-' + model.uiKey"
                      hint="向量模型可填写预期维度，对话模型可填写上下文窗口。"
                    >
                      <Select
                        :id="'model-type-' + model.uiKey"
                        :model-value="model.type"
                        :disabled="saving"
                        @update:model-value="setModelType(model, $event)"
                        :options="modelTypeOptions(model.type)"
                      />
                    </Field>
                    <div class="md:col-span-2">
                      <Field
                        label="模型标识"
                        required
                        :for="'model-identifier-' + model.uiKey"
                        hint="可点击「获取模型列表」从当前连接拉取，或手动填写服务支持的模型标识。"
                      >
                        <div class="flex min-w-0 items-center gap-2">
                          <Input
                            :id="'model-identifier-' + model.uiKey"
                            :model-value="model.model"
                            placeholder="例如：deepseek-chat"
                            class="flex-1"
                            :disabled="saving"
                            @update:model-value="setModelIdentifier(model, $event)"
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            class="shrink-0"
                            :disabled="saving || loading || modelListLoading !== ''"
                            @click="fetchModelList(model)"
                          >
                            <Icon name="refresh" />
                            {{ modelListLoading === model.uiKey ? "获取中…" : "获取模型列表" }}
                          </Button>
                        </div>
                        <Alert v-if="modelListError" tone="danger" role="alert" class="mt-2 break-all">
                          {{ modelListError }}
                        </Alert>
                        <div
                          v-if="modelList && modelList.uiKey === model.uiKey"
                          class="mt-2 rounded-lg border border-border bg-muted/40 p-2"
                        >
                          <p class="text-[11px] leading-normal text-muted-foreground">
                            点击模型可填入模型标识{{ model.type === "chat" ? "，并带出上下文窗口" : "" }}：
                          </p>
                          <p
                            v-if="!modelList.details.length"
                            class="mt-1 text-xs text-muted-foreground"
                          >服务未返回任何模型，可手动填写模型标识。</p>
                          <ul v-else class="scroll-compact mt-1 max-h-56 divide-y divide-border overflow-y-auto">
                            <li v-for="item in modelList.details" :key="item.id">
                              <button
                                type="button"
                                :disabled="saving || loading"
                                class="flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                                @click="applyModelListItem(model, item)"
                              >
                                <span class="min-w-0 break-all font-mono text-[11px]">{{ item.id }}</span>
                                <span
                                  v-if="typeof item.context_window === 'number'"
                                  class="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                                >{{ item.context_window }} tokens</span>
                              </button>
                            </li>
                          </ul>
                        </div>
                      </Field>
                    </div>
                    <Field
                      v-if="model.type === 'embedding'"
                      label="预期向量维度"
                      :for="'model-dimensions-' + model.uiKey"
                      hint="可选；1–65536 的整数，留空表示不校验。"
                    >
                      <Input
                        :id="'model-dimensions-' + model.uiKey"
                        type="number"
                        :model-value="modelDimensionsText"
                        placeholder="例如：1536"
                        :disabled="saving"
                        @update:model-value="onDimensionsInput(model, $event)"
                      />
                      <p
                        v-if="modelDimensionsError"
                        role="alert"
                        class="text-[11px] leading-normal text-destructive break-all"
                      >{{ modelDimensionsError }}</p>
                    </Field>
                    <Field
                      v-if="model.type === 'chat'"
                      label="上下文窗口（token）"
                      :for="'model-context-' + model.uiKey"
                      hint="可选；1–10000000 的整数，留空表示未知。"
                    >
                      <Input
                        :id="'model-context-' + model.uiKey"
                        type="number"
                        :model-value="modelContextText"
                        placeholder="例如：128000"
                        :disabled="saving"
                        @update:model-value="onContextInput(model, $event)"
                      />
                      <p
                        v-if="modelContextError"
                        role="alert"
                        class="text-[11px] leading-normal text-destructive break-all"
                      >{{ modelContextError }}</p>
                    </Field>
                    <Field
                      v-if="model.type === 'chat'"
                      label="思考语言"
                      :for="'model-reasoning-lang-' + model.uiKey"
                      hint="选择「优先中文」后会在提示中建议模型用中文思考，最终回复仍按人格与用户要求生成；留空不设（跟随模型）。"
                    >
                      <Select
                        :id="'model-reasoning-lang-' + model.uiKey"
                        :model-value="modelReasoningLanguageValue(model)"
                        :disabled="saving || providerForModel(model)?.protocol !== 'openai-compatible'"
                        @update:model-value="setModelReasoningLanguage(model, $event)"
                        :options="languageOptions(model)"
                      />
                    </Field>
                    <Field
                      v-if="model.type === 'chat'"
                      label="思考强度 / 等级"
                      :for="'model-reasoning-effort-' + model.uiKey"
                      :hint="reasoningEffortNote(model)"
                    >
                      <Select
                        :id="'model-reasoning-effort-' + model.uiKey"
                        :model-value="reasoningEffortValue(model)"
                        :disabled="saving || !!modelParamsError || providerForModel(model)?.protocol !== 'openai-compatible'"
                        @update:model-value="setModelReasoningEffort(model, $event)"
                        :options="effortOptions(model)"
                      />
                    </Field>
                    <div
                      v-if="canProbeCompatibility(model)"
                      class="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 md:col-span-2"
                    >
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="min-w-0">
                          <p class="text-[13px] font-medium">思考字段兼容性（草稿）</p>
                          <p class="mt-0.5 break-all font-mono text-[11px] leading-normal text-muted-foreground">
                            {{ reasoningCompatibilitySummary(model.reasoning_compatibility) }}
                          </p>
                        </div>
                        <Button
                          v-if="normalizeReasoningCompatibility(model.reasoning_compatibility)"
                          variant="ghost"
                          size="sm"
                          class="text-destructive hover:text-destructive"
                          :disabled="saving"
                          @click="clearModelCompatibility(model)"
                        >清除已保存兼容性</Button>
                      </div>
                      <p class="text-[11px] leading-relaxed text-muted-foreground">
                        兼容性探测最多调用模型 4 次，会产生用量，只使用合成测试，不写入聊天；探测中可随时取消。验证通过后自动填入草稿，保存配置后生效。
                      </p>
                      <div class="flex items-center justify-between gap-4 border-t border-border/70 pt-2">
                        <div class="min-w-0">
                          <label
                            :for="'model-compat-fill-' + model.uiKey"
                            class="text-xs font-medium"
                          >缺失思考字段补空（实验性）</label>
                          <p class="text-[11px] leading-normal text-muted-foreground">
                            仅在接口未返回思考内容且工具续轮报错时考虑开启；保存配置后生效。
                          </p>
                        </div>
                        <Checkbox
                          :id="'model-compat-fill-' + model.uiKey"
                          :model-value="normalizeReasoningCompatibility(model.reasoning_compatibility)?.fill_missing === true"
                          :disabled="saving"
                          @update:model-value="setModelCompatFillMissing(model, $event)"
                        />
                      </div>
                    </div>
                    <div class="md:col-span-2">
                      <Field
                        label="模型参数（JSON）"
                        :for="'model-params-' + model.uiKey"
                        hint="可选；需为 JSON 对象，例如 {&quot;temperature&quot;: 0.7}。不能覆盖模型、消息、工具、认证或上下文窗口字段。"
                      >
                        <Textarea
                          :id="'model-params-' + model.uiKey"
                          :model-value="modelParamsText"
                          :rows="4"
                          :disabled="saving"
                          placeholder="{}"
                          class="font-mono text-xs"
                          @update:model-value="onParamsInput(model, $event)"
                        />
                        <Alert
                          v-if="modelParamsError"
                          tone="danger"
                          role="alert"
                          class="mt-2 break-all"
                        >{{ modelParamsError }}</Alert>
                      </Field>
                    </div>
                  </div>
                </template>
                <Alert v-if="purposeWarning(model)" tone="warning">
                  {{ purposeWarning(model) }}
                </Alert>
                <Alert v-else-if="model.type === 'chat' && willClearReasoning(model)" tone="warning">
                  当前连接协议不支持思考语言和兼容设置，保存配置时将清除这两项。
                </Alert>
                <Alert
                  v-if="modelFormErrors[model.uiKey]"
                  tone="danger"
                  role="alert"
                  class="break-all"
                >{{ modelFormErrors[model.uiKey] }}</Alert>
                <Alert
                  v-if="model.configuration_error"
                  tone="danger"
                  role="alert"
                  class="break-all"
                >{{ model.configuration_error }}</Alert>
                <Alert
                  v-if="testResults[model.uiKey] && (!testResults[model.uiKey].ok || editingModelKey === model.uiKey)"
                  :tone="testResults[model.uiKey].ok ? 'success' : 'danger'"
                  :role="testResults[model.uiKey].ok ? 'status' : 'alert'"
                  class="break-all"
                >
                  <span class="font-medium">{{ testResults[model.uiKey].message }}</span>
                  <span
                    v-if="typeof testResults[model.uiKey].latency_ms === 'number'"
                    class="ml-2 tabular-nums"
                  >耗时 {{ testResults[model.uiKey].latency_ms }} ms</span>
                  <span
                    v-if="typeof testResults[model.uiKey].dimensions === 'number'"
                    class="ml-2 tabular-nums"
                  >维度 {{ testResults[model.uiKey].dimensions }}</span>
                </Alert>
                <Alert v-if="compatRunning === model.uiKey" tone="info" role="status">
                  <span class="flex flex-wrap items-center justify-between gap-2">
                    <span>正在运行兼容性探测（最多调用模型 4 次，最多约 180 秒），期间请勿重复操作。</span>
                    <Button variant="outline" size="sm" class="shrink-0" @click="cancelCompatibility">
                      <Icon name="alert" />取消检测
                    </Button>
                  </span>
                </Alert>
                <Alert
                  v-if="compatResults[model.uiKey]"
                  :tone="compatResults[model.uiKey].verified ? 'success' : 'danger'"
                  :role="compatResults[model.uiKey].verified ? 'status' : 'alert'"
                  class="break-all"
                >
                  <span class="font-medium">{{ compatResults[model.uiKey].message }}</span>
                  <span
                    v-if="typeof compatResults[model.uiKey].requests === 'number'"
                    class="ml-2 tabular-nums"
                  >请求 {{ compatResults[model.uiKey].requests }} 次</span>
                  <span
                    v-if="typeof compatResults[model.uiKey].input_tokens === 'number' || typeof compatResults[model.uiKey].output_tokens === 'number'"
                    class="ml-2 tabular-nums"
                  >
                    输入 {{ compatResults[model.uiKey].input_tokens ?? "—" }} / 输出
                    {{ compatResults[model.uiKey].output_tokens ?? "—" }} tokens
                  </span>
                  <span
                    v-if="!compatResults[model.uiKey].verified && compatResults[model.uiKey].stage"
                    class="ml-2"
                  >失败阶段：{{ stageLabel(compatResults[model.uiKey].stage) }}</span>
                  <span
                    v-if="compatResults[model.uiKey].response_field || compatResults[model.uiKey].request_field"
                    class="mt-1 block font-mono text-[11px]"
                  >
                    读取 {{ compatResults[model.uiKey].response_field || "—" }} → 回传
                    {{ compatResults[model.uiKey].request_field || "—" }}
                  </span>
                  <div
                    v-if="compatResults[model.uiKey].verified && compatResults[model.uiKey].compatibility"
                    class="mt-2 flex flex-wrap items-center gap-2"
                  >
                    <Badge v-if="compatResults[model.uiKey].applied" variant="success">
                      已写入当前草稿（待保存）
                    </Badge>
                    <Button
                      v-else
                      variant="outline"
                      size="sm"
                      :disabled="saving"
                      @click="applyCompatResult(model, compatResults[model.uiKey])"
                    >应用探测结果</Button>
                    <Button
                      v-if="normalizeReasoningCompatibility(model.reasoning_compatibility)"
                      variant="ghost"
                      size="sm"
                      :disabled="saving"
                      @click="clearModelCompatibility(model)"
                    >清除已保存兼容性</Button>
                  </div>
                </Alert>
                <ConfirmBar
                  v-if="deleteModelKey === model.uiKey"
                  :message="model.saved
                    ? '确认删除模型「' + (model.name || model.id) + '」？用途绑定与人格覆盖中的引用会一并清空，保存配置后生效。'
                    : '确认删除未保存的模型草稿「' + (model.name || model.id) + '」？已有模型的绑定不会改变。'"
                  confirm-label="确认删除"
                  :busy="saving"
                  @confirm="confirmDeleteModel(model)"
                  @cancel="deleteModelKey = ''"
                />
                <div v-if="editingModelKey === model.uiKey" class="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                  <div class="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      :disabled="saving || testingId !== '' || compatRunning !== ''"
                      @click="runTest(model)"
                    >
                      <Icon name="spark" />{{ testingId === model.uiKey ? "测试中…" : "测试草稿" }}
                    </Button>
                    <Button
                      v-if="canProbeCompatibility(model)"
                      variant="outline"
                      size="sm"
                      :disabled="saving || compatRunning !== '' || testingId !== ''"
                      title="可能需要较长时间（最多约 180 秒）"
                      @click="probeCompatibility(model)"
                    >
                      <Icon name="sliders" />{{
                        compatRunning === model.uiKey ? "探测中…" : "兼容性探测"
                      }}
                    </Button>
                  </div>
                  <div class="ml-auto flex items-center gap-2">
                    <Button variant="ghost" size="sm" :disabled="saving" @click="cancelModelEdit(model)">取消</Button>
                    <Button size="sm" :disabled="saving" @click="finishModelEdit(model)"><Icon name="check" />完成</Button>
                  </div>
                </div>
              </article>
            </div>

            <div v-else class="flex flex-col items-center gap-3 border-t border-border px-4 py-7 text-center">
              <span class="grid size-10 place-items-center rounded-xl bg-primary-soft text-accent-foreground">
                <Icon name="cube" class="size-5" />
              </span>
              <p class="text-sm font-medium">{{ currentModels.length ? "没有符合筛选条件的模型" : "当前服务商下还没有模型" }}</p>
              <Button v-if="currentModels.length" variant="outline" size="sm" @click="purposeFilter = ''">查看全部模型</Button>
              <Button v-else class="dark:text-background" size="sm" :disabled="saving" @click="addModel"><Icon name="plus" />新增模型</Button>
            </div>
          </section>
        </div>
      </div>
    </div>

    <div
      v-if="dirty"
      class="sticky bottom-0 z-10 mt-6 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-card/95 px-4 py-3 backdrop-blur"
    >
      <Alert v-if="hiddenSettingChanges" tone="warning" class="w-full break-all">
        保存时将清除 {{ hiddenSettingChanges }} 个未显示模型的不兼容设置，请切换服务商或清除筛选后核对。
      </Alert>
      <div class="mr-auto flex min-w-0 flex-wrap items-center gap-2">
        <Badge variant="warning">有未保存改动</Badge>
        <span v-if="clearingKeys" class="text-xs text-warning">保存后将清除 {{ clearingKeys }} 个服务商的密钥。</span>
        <span v-else class="hidden text-xs leading-normal text-muted-foreground sm:inline">
          保存后新配置将用于下一次请求。
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        :disabled="saving || loading || !dirty"
        @click="discard"
      >放弃改动</Button>
      <Button size="sm" class="dark:text-background" :disabled="saving || loading || !dirty" @click="save">
        <Icon name="check" />{{ saving ? "保存中…" : "保存配置" }}
      </Button>
    </div>
  </template>
</template>
