<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import ConfirmBar from '@/components/ui/ConfirmBar.vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Alert from '@/components/ui/Alert.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardFooter from '@/components/ui/CardFooter.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import { modelSelectOptions, namedOptions } from '@/lib/select-options'
import Textarea from '@/components/ui/Textarea.vue'
import PersonaAvatar from '@/components/PersonaAvatar.vue'
import { AVATAR_HEIGHT, AVATAR_WIDTH, DEFAULT_PERSONA_AVATAR, avatarDataUrl, imageFileToAvatarPng } from '@/lib/persona-avatar'
import { api, post } from '@/lib/api'
import { navigate } from '@/lib/router'
import { resumeDraft } from '@/lib/persona-edit-cache'
import { canIdentifyReload, draftStorageFailed } from '@/lib/persona-edit-session'
import {
  applyPersonaMutation,
  createPersonaSaveOutcome,
  createFailureAction,
  draftConfigRevisionFor,
  draftPromptRevisionFor,
  matchesPendingCreate,
  mergePersonaSavedFields,
  notePersonaConfigRead,
  notePersonaTargetApplied,
  pendingForSubmit,
  personaConfigReadSeq,
  personaListMeta,
  personaOutcomeOutdated,
  personaSavedBaseline,
  personaSaveKeptLatestList,
  personaSaveNeedsVerify,
  personaTargetSuperseded,
  personaVerifyBlocked,
  personaVerifyExhausted,
  sameCreateSubmission,
  startPersonaMutation,
  sharedPersonaApplyInFlight,
  sharedPersonaCreateAvatar,
  sharedPersonaCreateDraft,
  sharedPersonaCreateOutcome,
  sharedPersonaDelete,
  sharedPersonaDrafts,
  sharedPersonaNotice,
  sharedPersonaSaveOutcomes,
  planPersonaSave,
  sharedPersonaSelection,
  type PersonaSaveSubmission,
  type PersonaCreatePending,
  type PersonaFormFields,
  type PersonaSaveOutcomeState,
} from '@/lib/persona-drafts'
import {
  availableTransferDirections,
  checkPersonaEditing,
  checkPersonaExportable,
  decodeTransferDownload,
  encodeTransferFile,
  markPersonaEditing,
  onlyPersonaAdded,
  personaTransferTab,
  pluginsForDirection,
  triggerDownload,
  validateImportDraft,
  type TransferPlugin,
  type TransferRecord,
} from '@/lib/persona-transfer'

const emit = defineEmits<{ (event: 'refresh'): void }>()

const config = ref<any>(null)
let configRequestSeq = 0
// 列表读取期间到达的保存回执：等这次读取落地后再按人格逐个应用。
const waitingSaveOutcomes = new Set<string>()


/** 应用较新的配置快照并使更早的读取响应失效，避免迟到响应覆盖刚创建后的列表与版本。 */
function applyConfigSnapshot(data: any) {
  configRequestSeq += 1
  config.value = data
  notePersonaConfigRead()
  // 快照已就绪：即使更早发出的列表请求随后返回（或失败），列表也不应停留在「正在读取」。
  loading.value = false
}

const selectedId = ref('')
const editName = ref('')
const editModel = ref('')
const prompt = ref('')
const promptRevision = ref('')
const configRevision = ref('')
const originalName = ref('')
const originalModel = ref('')
const originalPrompt = ref('')
const originalAvatar = ref('')
// 当前表单属于哪个人格：只有它与选中的 id 一致且读取成功时才允许保存。
const loadedPersonaId = ref('')

// 头像草稿：undefined 未改，null 移除，base64 替换；令牌保证并发选图以最后一次为准。
const avatarPngBase64 = ref<string | null | undefined>(undefined)
const avatarProcessing = ref(false)
const avatarError = ref('')
const editorAvatarFailed = ref(false)
let avatarTokenSeq = 0

const loading = ref(true)
const loadingPrompt = ref(false)
const saving = ref(false)
const testingSession = ref(false)
const deleteConfirm = ref(false)
const deleting = ref(false)
// 删除的进行中与最终结果放模块级共享：请求在切页后完成时，重新挂载的页面仍能锁住目标人格并接收成功或失败结果。
const deleteOutcome = reactive(sharedPersonaDelete)
const deletingTarget = computed(() => (deleteOutcome.status === 'pending' ? deleteOutcome.id : ''))
const targetDeleting = computed(() => deleting.value || (!!selectedId.value && deletingTarget.value === selectedId.value))
const error = ref('')
const notice = ref('')

// 模块级草稿只在整页加载后恢复一次。离开人格页后，异步回执仍要同步清理本标签页的备份。
const CREATE_DRAFT_STORAGE_KEY = 'whalelife.personaCreateDraft'
const createDraft = reactive(sharedPersonaCreateDraft)
const createAvatar = reactive(sharedPersonaCreateAvatar)
const createAvatarSrc = computed(() =>
  createAvatar.avatarPngBase64 === null
    ? DEFAULT_PERSONA_AVATAR
    : typeof createAvatar.avatarPngBase64 === 'string'
      ? avatarDataUrl(createAvatar.avatarPngBase64)
      : DEFAULT_PERSONA_AVATAR,
)
const createHasAvatar = computed(() => typeof createAvatar.avatarPngBase64 === 'string')
const createAvatarIsDefault = computed(() => createAvatarSrc.value === DEFAULT_PERSONA_AVATAR)
function resetCreateAvatar() {
  createAvatar.avatarToken += 1
  createAvatar.avatarPngBase64 = undefined
  createAvatar.avatarProcessing = false
  createAvatar.error = ''
}
function restoreCreateDraft() {
  if (createDraft.restored) return
  createDraft.restored = true
  try {
    const raw = window.sessionStorage.getItem(CREATE_DRAFT_STORAGE_KEY)
    if (!raw) return
    const data = JSON.parse(raw)
    const { name, model, prompt, pending } = data
    if (typeof name !== 'string' || typeof model !== 'string' || typeof prompt !== 'string') return
    if (pending) {
      // 只有完整的提交前版本和 ID 列表才能用于核对；缓存不具备写入授权。
      if (typeof pending.revision !== 'string' || !pending.revision ||
          !Array.isArray(pending.knownIds) || !pending.knownIds.every((id: unknown) => typeof id === 'string') ||
          typeof pending.name !== 'string' || typeof pending.prompt !== 'string' ||
          (pending.model !== null && typeof pending.model !== 'string')) return
      createDraft.pending = pending
    }
    Object.assign(createDraft, { name, model, prompt })
  } catch {
    // 存储不可用时仍可使用内存草稿。
  }
}
function storeCreateDraft() {
  const { name, model, prompt, pending } = createDraft
  try {
    if (name.trim() || model || prompt.trim() || pending) {
      window.sessionStorage.setItem(CREATE_DRAFT_STORAGE_KEY, JSON.stringify({ name, model, prompt, pending }))
    } else {
      window.sessionStorage.removeItem(CREATE_DRAFT_STORAGE_KEY)
    }
  } catch {
    // 不保留一份缺少待核对状态、下次会被误当作新建的旧备份。
    try { window.sessionStorage.removeItem(CREATE_DRAFT_STORAGE_KEY) } catch { /* 仅保留内存草稿 */ }
  }
}
restoreCreateDraft()
watch(() => [createDraft.name, createDraft.model, createDraft.prompt, createDraft.pending], storeCreateDraft)
// 创建成功的结果也放模块级共享：请求在切页后完成时，当前重新挂载的页面仍能同步列表、配置版本与选中项。
const createOutcome = reactive(sharedPersonaCreateOutcome)
let appliedOutcomeVersion = createOutcome.version
// 提示也放模块级共享：创建结果在切页后才到达时，返回本页仍能看到「上次创建已完成」等说明。
const sharedNotice = sharedPersonaNotice
function setNotice(text: string) {
  notice.value = text
  sharedNotice.text = text
}

// 只广播一次完成结果。切页后由当前挂载的实例更新列表，旧实例不能再次应用提交时的快照。
function publishCreateOutcome(id: string, message: string, selectionVersion: number) {
  createOutcome.selectionVersion = selectionVersion
  createOutcome.personaId = id
  createOutcome.notice = message
  if (id && selectionVersion === createDraft.selectionVersion) sharedPersonaSelection.id = id
  sharedNotice.text = message
  createOutcome.version += 1
}

async function applyCreateOutcome() {
  const { version, selectionVersion, personaId: id, notice: message } = createOutcome
  // 200 只确认新 ID。即使一直留在本页，等待回执时名称、模型和当前人格也可能已被别窗修改。
  const editing = selectedId.value
  const requested = configRequestSeq + 1
  await loadConfig()
  if (!applyAlive || createOutcome.version !== version) return
  if (!id && editing && selected.value && !personas.value.some(item => item.id === editing)) {
    setCreateError('配置已变化，本次未创建。已保留新建草稿。原编辑对象已不在列表中，编辑区已切换到「' +
      (selected.value.name || selectedId.value) + '」（' + selectedId.value + '），请核对后再保存。')
  }
  const listed = requested === configRequestSeq && !error.value && personas.value.some((item: any) => item.id === id)
  if (id && listed && selectionVersion === createDraft.selectionVersion) {
    if (selectedId.value !== id) selectPersona(id)
    else if (!dirty.value && configRevision.value !== config.value?.revision) void loadPrompt(id)
  }
  setNotice(id && !listed ? '创建请求已完成，但未能核对最新人格信息，请重新读取。' : message)
  emit('refresh')
}

watch(
  () => createOutcome.version,
  () => {
    if (createOutcome.version === appliedOutcomeVersion) return
    appliedOutcomeVersion = createOutcome.version
    void applyCreateOutcome()
  },
  { flush: 'sync' },
)

const personas = computed<any[]>(() => (Array.isArray(config.value?.personas) ? config.value.personas : []))
const providers = computed<any[]>(() => (Array.isArray(config.value?.providers) ? config.value.providers : []))
const models = computed<any[]>(() => (Array.isArray(config.value?.models) ? config.value.models : []))
const activePersona = computed(() => config.value?.activePersona ?? '')
const selected = computed(() => personas.value.find((persona) => persona.id === selectedId.value) ?? null)
const avatarSrc = computed(() => {
  if (avatarPngBase64.value === null) return DEFAULT_PERSONA_AVATAR
  if (typeof avatarPngBase64.value === 'string') return avatarDataUrl(avatarPngBase64.value)
  return selected.value?.avatar || DEFAULT_PERSONA_AVATAR
})
const avatarIsDefault = computed(() => avatarSrc.value === DEFAULT_PERSONA_AVATAR)
const editorAvatarSrc = computed(() => editorAvatarFailed.value ? DEFAULT_PERSONA_AVATAR : avatarSrc.value)
const editorAvatarIsDefault = computed(() => editorAvatarFailed.value || avatarIsDefault.value)
const hasAvatar = computed(() => avatarPngBase64.value === null ? false : Boolean(avatarPngBase64.value || selected.value?.avatar))
watch(avatarSrc, () => { editorAvatarFailed.value = false })

const providerMap = computed(() => {
  const map = new Map<string, any>()
  for (const p of providers.value) map.set(p.id, p)
  return map
})

function isEligibleChatModel(model: any) {
  if (!model || model.type !== 'chat' || model.enabled !== true) return false
  if (model.configuration_error) return false
  const provider = providerMap.value.get(model.provider)
  if (!provider || provider.enabled !== true) return false
  return (provider.protocol ?? 'openai-compatible') === 'openai-compatible'
}

const eligibleChatModels = computed(() => models.value.filter(isEligibleChatModel))

function selectableChatModels(currentId: string) {
  const list = eligibleChatModels.value
  if (currentId && !list.some((m) => m.id === currentId)) {
    const existing = models.value.find((m) => m.id === currentId)
    if (existing) return [...list, existing]
  }
  return list
}

const createModelOptions = computed(() =>
  modelSelectOptions(eligibleChatModels.value, isEligibleChatModel, '跟随默认对话模型'),
)
const editModelOptions = computed(() =>
  modelSelectOptions(selectableChatModels(editModel.value), isEligibleChatModel, '跟随默认对话模型'),
)

const dirty = computed(
  () =>
    editName.value.trim() !== originalName.value.trim() ||
    editModel.value !== originalModel.value ||
    prompt.value !== originalPrompt.value ||
    avatarPngBase64.value !== undefined ||
    avatarProcessing.value,
)

// 目标人格的正文还没读到（切换中/读取失败）时不允许保存，避免把当前表单写到别的人格。
const promptReady = computed(
  () => !!selected.value && loadedPersonaId.value === selectedId.value && !loadingPrompt.value,
)

// 列表已被其他窗口刷新、而当前表单仍是旧快照时提前提示差异；保存会命中 409 而不会覆盖别人。
const formOutdated = computed(() => {
  if (!selected.value || !promptReady.value) return false
  const listName = String(selected.value.name ?? '')
  const listModel = typeof selected.value.model === 'string' ? selected.value.model : ''
  return listName !== originalName.value || listModel !== originalModel.value
})

// 按人格保留未保存草稿：草稿表为模块级共享，站内切换页面后仍保留；切换编辑对象不丢输入，另一窗口仍能收到未保存提醒。
const personaDrafts = sharedPersonaDrafts
const draftIds = ref<Set<string>>(new Set())

function hasDraft(id: string) {
  return draftIds.value.has(id)
}

function refreshDraftIds() {
  draftIds.value = new Set(personaDrafts.keys())
}

function formIsDirty() {
  return (
    editName.value.trim() !== originalName.value.trim() ||
    editModel.value !== originalModel.value ||
    prompt.value !== originalPrompt.value ||
    avatarPngBase64.value !== undefined ||
    avatarProcessing.value
  )
}

// 把当前表单（属于 loadedPersonaId）同步进草稿表：有修改就记下并持有编辑锁，改回原样就释放。
function syncLoadedDraft() {
  const id = loadedPersonaId.value
  if (!id) return
  const pending = saveOutcomes[id]?.inflightSubmit
  // 等待期间即使改回了旧基线，也属于相对点击快照的新输入。
  if (formIsDirty() || (pending && !sameCreateSubmission(pending, {
    name: editName.value, model: editModel.value || null, prompt: prompt.value,
  }))) {
    const existing = personaDrafts.get(id)
    personaDrafts.set(id, {
      name: editName.value,
      model: editModel.value,
      prompt: prompt.value,
      originalName: originalName.value,
      originalModel: originalModel.value,
      originalPrompt: originalPrompt.value,
      // 基线版本只取首次形成草稿时的值，不随后续列表刷新或新建人格自动前移。
      promptRevision: draftPromptRevisionFor(existing, promptRevision.value),
      configRevision: draftConfigRevisionFor(existing, configRevision.value),
      dirty: true,
      ...(avatarPngBase64.value !== undefined ? { avatarPngBase64: avatarPngBase64.value, avatarOriginal: originalAvatar.value } : {}),
      ...(avatarProcessing.value ? { avatarProcessing: true } : {}),
      ...(existing?.avatarToken !== undefined ? { avatarToken: existing.avatarToken } : {}),
    })
    markPersonaEditing(id, true)
  } else if (personaDrafts.delete(id)) {
    markPersonaEditing(id, false)
  }
  refreshDraftIds()
}

function restoreDraft(id: string): boolean {
  const draft = personaDrafts.get(id)
  if (!draft) return false
  if (draft.follow) {
    const meta = personas.value.find((item: any) => item.id === id)
    if (!meta || !config.value?.revision) return false
    resumeDraft(draft, { name: meta.name, model: meta.model ?? '' }, config.value.revision)
  }
  // 在途提交未回执时保留用户草稿自身名称/模型（否则「写入前暂扣」切回会把刚提交的新名称覆盖成服务端旧名）；
  // 防覆盖由在途期间锁住保存按钮 + 回执到达后的最新列表核对合并共同保证。
  editName.value = draft.name
  editModel.value = draft.model
  prompt.value = draft.prompt
  originalName.value = draft.originalName
  originalModel.value = draft.originalModel
  originalPrompt.value = draft.originalPrompt
  originalAvatar.value = draft.avatarOriginal ?? String(personas.value.find((item) => item.id === id)?.avatar ?? '')
  promptRevision.value = draft.promptRevision
  configRevision.value = draft.configRevision
  avatarPngBase64.value = draft.avatarPngBase64
  avatarProcessing.value = draft.avatarProcessing === true
  avatarError.value = ''
  editorAvatarFailed.value = false
  loadedPersonaId.value = id
  loadingPrompt.value = false
  return true
}

function discardDraft(id: string) {
  if (personaDrafts.delete(id)) {
    markPersonaEditing(id, false)
    refreshDraftIds()
  }
}

function clearPromptForm() {
  editName.value = ''
  editModel.value = ''
  prompt.value = ''
  originalName.value = ''
  originalModel.value = ''
  originalPrompt.value = ''
  originalAvatar.value = ''
  promptRevision.value = ''
  avatarPngBase64.value = undefined
  avatarProcessing.value = false
  avatarError.value = ''
  editorAvatarFailed.value = false
  loadedPersonaId.value = ''
}

async function loadConfig() {
  const seq = ++configRequestSeq
  loading.value = true
  error.value = ''
  try {
    const data = await api<any>('/api/model-config')
    if (seq !== configRequestSeq) return
    config.value = data
    notePersonaConfigRead()
    const list = Array.isArray(data?.personas) ? data.personas : []
    if (!selectedId.value || !list.some((item: any) => item.id === selectedId.value)) {
      // 待核对时，不能因原编辑对象被删或当前聊天人格变化，自动进入未选择的新候选。
      const known = createDraft.pending?.knownIds
      const fallback = data?.activePersona || list[0]?.id || ''
      selectedId.value = known && !known.includes(fallback)
        ? list.find((item: any) => known.includes(item.id))?.id ?? ''
        : fallback
    }
  } catch (caught: any) {
    if (seq !== configRequestSeq) return
    error.value = String(caught?.message ?? '无法读取人格列表')
  } finally {
    if (seq === configRequestSeq) {
      loading.value = false
      // 保存回执在列表读取期间到达时先等待：读取结束后再用最新列表按人格逐个应用，避免旧回执/旧列表抢跑表单。
      if (waitingSaveOutcomes.size) {
        const ids = [...waitingSaveOutcomes]
        waitingSaveOutcomes.clear()
        for (const id of ids) {
          const pending = saveOutcomes[id]
          if (pending && pending.version && pending.version !== pending.applied) void applySaveOutcomeFor(pending)
        }
      }
    }
  }
}

let promptSeq = 0
let promptLoadingTarget = ''
type ReviewedDetail = { id: string; prompt: string; revision: string }
// 只在主动打开候选时交接一次已核实的详情，避免再次读取失败或得到另一个版本。
let reviewedDetail: ReviewedDetail | null = null

async function loadPrompt(id: string) {
  if (!id) {
    promptSeq += 1
    clearPromptForm()
    loadingPrompt.value = false
    promptLoadingTarget = ''
    return
  }
  const verified = reviewedDetail?.id === id ? reviewedDetail : null
  if (verified) reviewedDetail = null
  if (!verified && loadingPrompt.value && promptLoadingTarget === id) return
  const target = id
  // 该人格有未保存草稿：直接恢复草稿，不重新请求覆盖用户输入。
  if (restoreDraft(target)) {
    promptSeq += 1
    error.value = ''
    loadingPrompt.value = false
    promptLoadingTarget = ''
    return
  }
  const seq = ++promptSeq
  // 名称、模型与配置版本都取自同一次 config 快照；等待正文期间列表被刷新时，
  // 仍用同一快照保存，使后续保存以旧版本提交并由主干返回 409 冲突，绝不覆盖别人已保存的改名/模型。
  const snapshot = config.value
  const snapshotRevision = String(snapshot?.revision ?? '')
  const snapshotMeta = (Array.isArray(snapshot?.personas) ? snapshot.personas : []).find((item: any) => item.id === target)
  // 切换人格立即清空旧表单；读取完成前保存不可用。
  clearPromptForm()
  loadingPrompt.value = true
  promptLoadingTarget = target
  error.value = ''
  try {
    const data = verified ?? await api<any>('/api/persona?id=' + encodeURIComponent(target))
    if (seq !== promptSeq || selectedId.value !== target) return
    if (typeof data?.id === 'string' && data.id !== target) return
    // 晚到结果不覆盖用户已开始编辑的表单（例如首次进入时重复发起的读取）。
    if (loadedPersonaId.value === target && formIsDirty()) return
    const nextName = String(snapshotMeta?.name ?? data?.name ?? target)
    const nextModel = typeof snapshotMeta?.model === 'string' ? snapshotMeta.model : ''
    const nextPrompt = String(data?.prompt ?? '')
    editName.value = nextName
    editModel.value = nextModel
    prompt.value = nextPrompt
    originalName.value = nextName
    originalModel.value = nextModel
    originalPrompt.value = nextPrompt
    originalAvatar.value = String(snapshotMeta?.avatar ?? '')
    promptRevision.value = String(data?.revision ?? '')
    configRevision.value = snapshotRevision
    loadedPersonaId.value = target
  } catch (caught: any) {
    if (seq !== promptSeq || selectedId.value !== target) return
    // 读取失败时保持空表单，不能拿上一个人格的正文去保存。
    clearPromptForm()
    error.value = String(caught?.message ?? '无法读取人格正文')
  } finally {
    if (seq === promptSeq) {
      loadingPrompt.value = false
      if (promptLoadingTarget === target) promptLoadingTarget = ''
    }
  }
}

function selectPersona(id: string, userSelected = false) {
  if (userSelected) createDraft.selectionVersion += 1
  // 切换编辑对象时清掉上一条提示；创建结果随后会用 setNotice 重新写上。
  notice.value = ''
  sharedNotice.text = ''
  selectedId.value = id
  sharedPersonaSelection.id = id
}

watch(selectedId, (id, previousId) => {
  // 先把上一个人格的未保存修改收进草稿表（同时保持编辑锁），再切换。
  if (previousId && previousId !== id) syncLoadedDraft()
  if (id) sharedPersonaSelection.id = id
  reloadConfirm.value = false
  deleteConfirm.value = false
  void loadPrompt(id)
})

watch([editName, editModel, prompt, loadedPersonaId, avatarPngBase64, avatarProcessing], () => {
  syncLoadedDraft()
})

async function reloadSelected() {
  if (dirty.value || personaDrafts.has(selectedId.value)) {
    reloadConfirm.value = true
    return
  }
  await performReload()
}

const reloadConfirm = ref(false)

async function performReload() {
  reloadConfirm.value = false
  const current = saveOutcomes[selectedId.value]
  if (current?.inflightSubmit) return
  if (current) {
    // 用户明确放弃旧稿后，以接下来读到的正文和版本为准。迟到的核对不得再把版本退回旧回执。
    clearVerifyRetry(current.id)
    waitingSaveOutcomes.delete(current.id)
    current.applied = current.version
    current.verifying = 0
    current.exhausted = false
    current.retryBase = null
    current.verifyError = ''
    current.failure = ''
    current.interrupted = null
    current.reviewFields = false
  }
  setNotice('')
  discardDraft(selectedId.value)
  // 明确放弃后立刻清空旧表单：若先切页、后收到列表响应，卸载时的 syncLoadedDraft 不能把已放弃的输入写回草稿表。
  clearPromptForm()
  await loadConfig()
  await loadPrompt(selectedId.value)
  // 其他人格仍可继续核对，当前人格的旧回执已结束。
  for (const outcome of Object.values(saveOutcomes)) {
    if (outcome.version && outcome.version !== outcome.applied) await applySaveOutcomeFor(outcome, true)
  }
}

// 保存回执按人格分开：保存甲只更新甲的回执，乙尚未完成的核对、锁与回执保持不动（P9/P10）。
const saveOutcomes = reactive(sharedPersonaSaveOutcomes)
const saveSubmitInFlightLocked = computed(() => !!saveOutcomes[selectedId.value]?.inflightSubmit)
const saveFailure = computed(() => saveOutcomes[selectedId.value]?.failure ?? '')
const needsFieldReview = computed(() => !!saveOutcomes[selectedId.value]?.reviewFields)

function keepUnconfirmedFields() {
  const outcome = saveOutcomes[selectedId.value]
  if (!outcome?.reviewFields || outcome.inflightSubmit) return
  outcome.reviewFields = false
  outcome.failure = ''
  setNotice('已保留表单输入，尚未提交。请点击「保存」提交修改。')
}

function saveOutcomeFor(id: string): PersonaSaveOutcomeState {
  if (!saveOutcomes[id]) saveOutcomes[id] = { ...createPersonaSaveOutcome(), id }
  return saveOutcomes[id]
}
// 保存回执正在向服务端核对最新配置：该人格暂时不能保存，避免拿写入前的名称/模型覆盖别处的修改。
const saveVerifyPending = computed(() => personaVerifyBlocked(saveOutcomes[selectedId.value]))
// 自动核对重试已耗尽：保存按钮恢复可点，但保存前会先重试核对，保留草稿。
const saveVerifyExhausted = computed(() => personaVerifyExhausted(saveOutcomes[selectedId.value]))

// 界面和跨页草稿只按本次点击清账。名称、模型随已核对的列表，正文版本只取实际写入的回执。
function reconcileSavedBaseline(outcome: PersonaSaveOutcomeState) {
  const { id, submitted, persona } = outcome
  if (!submitted || !persona) return
  const saved = { name: persona.name, model: persona.model ?? '', prompt: persona.prompt }
  const meta = personas.value.find((item: any) => item.id === id)
  const latest = { ...personaListMeta(meta, saved), prompt: saved.prompt }
  const merge = (fields: PersonaFormFields) => mergePersonaSavedFields(fields, submitted, saved, latest, true)
  const baselineFor = (next: PersonaFormFields) => ({
    ...personaSavedBaseline(next, saved, latest, outcome.retryBase),
    promptRevision: String(persona.revision),
    configRevision: String((meta ? config.value : outcome.config).revision),
  })
  const draft = personaDrafts.get(id)
  if (draft) {
    const next = merge(draft)
    if (next.name.trim() === latest.name && next.model === latest.model && next.prompt === saved.prompt &&
        draft.avatarPngBase64 === undefined && draft.avatarProcessing !== true) {
      discardDraft(id)
    } else {
      Object.assign(draft, next, baselineFor(next))
      refreshDraftIds()
    }
  }
  if (selectedId.value !== id || loadedPersonaId.value !== id) return
  const next = merge({ name: editName.value, model: editModel.value, prompt: prompt.value })
  const baseline = baselineFor(next)
  editName.value = next.name
  editModel.value = next.model
  prompt.value = next.prompt
  originalName.value = baseline.originalName
  originalModel.value = baseline.originalModel
  originalPrompt.value = baseline.originalPrompt
  originalAvatar.value = String(meta?.avatar ?? '')
  promptRevision.value = baseline.promptRevision
  configRevision.value = baseline.configRevision
  syncLoadedDraft()
}

/** 保存/启用成功后按「当前真正的聊天人格」给出提示：别处已切换时不能还说已启用本次提交的人格。 */
function setSaveNotice(outcome: PersonaSaveOutcomeState, savedName: string) {
  const activeId = String(config.value?.activePersona ?? '')
  const confirmed = personas.value.find((item: any) => item.id === activeId)
  const confirmedName = String(confirmed?.name ?? '')
  if (outcome.activate && activeId && activeId === outcome.id && confirmedName) {
    setNotice('已保存并启用「' + (confirmedName || savedName) + '」，继续使用当前会话。')
    return
  }
  if (confirmedName) setNotice('人格已保存，当前聊天人格为「' + confirmedName + '」')
  else setNotice(outcome.notice || '人格已保存。')
}

let applyAlive = true
const verifyRetries = new Map<string, { timer: ReturnType<typeof setTimeout> | null; count: number }>()

function clearVerifyRetry(id = '') {
  if (id) {
    const entry = verifyRetries.get(id)
    if (entry?.timer) clearTimeout(entry.timer)
    verifyRetries.delete(id)
    return
  }
  for (const entry of verifyRetries.values()) if (entry.timer) clearTimeout(entry.timer)
  verifyRetries.clear()
}

function scheduleVerifyRetry(outcome: PersonaSaveOutcomeState, version: number) {
  if (!applyAlive) return
  const id = outcome.id
  const entry = verifyRetries.get(id) ?? { timer: null, count: 0 }
  if (entry.timer) clearTimeout(entry.timer)
  entry.count += 1
  if (entry.count > 6) {
    entry.timer = null
    verifyRetries.set(id, entry)
    // 自动重试耗尽：解除保存锁定但保留草稿；核对仍需完成（保存前会先重试，或手动点「重试核对」）。
    if (!outcome.retryBase) {
      outcome.retryBase = {}
      // 此后才主动修改的字段可沿用眼前的列表值，前提是保存时核对仍一致。
      // 已在等待回执期间修改的字段继续对照自己的写入，不能借切页重读消除冲突。
      const sent = outcome.submitted
      if (sent && selectedId.value === id && promptReady.value && !formOutdated.value &&
          personaConfigReadSeq() !== outcome.configReadAtSubmit) {
        if (editName.value.trim() === sent.name) outcome.retryBase.name = originalName.value
        if ((editModel.value || null) === sent.model) outcome.retryBase.model = originalModel.value
      }
    }
    outcome.exhausted = true
    outcome.verifying = 0
    setNotice('上一笔已写入，但未能核对最新配置。请点击「重试核对」或直接「保存」先核对再提交。')
    return
  }
  entry.timer = setTimeout(() => {
    entry.timer = null
    if (!applyAlive || outcome.version !== version || outcome.applied === version) return
    void applySaveOutcomeFor(outcome, true)
  }, 300 * entry.count)
  verifyRetries.set(id, entry)
}

/**
 * 应用该人格的一份保存回执：先判断是否已被更晚的操作/结果取代（只需最新列表即可定案）；
 * 若提交后重读过列表而版本与回执不同，先向服务端核对最新配置（核对期间若本页又读到更新的配置则重新核对，
 * 避免把较新的配置改回旧值），确认后才更新列表、表单、草稿基线与提示。
 * 核对期间该人格的保存被锁住；核对失败时不套用旧快照，保持锁定并稍后重试，重试耗尽后允许保存但先重试核对。
 */
async function runSaveOutcomeApply(outcome: PersonaSaveOutcomeState, version: number, skipConfig: boolean): Promise<void> {
  const id = outcome.id
  const submitted = outcome.submitted
  const saved = outcome.persona
  // 已有更晚发起的操作结果先被应用（配置版本可能因内容回到原值而相同）：旧回执不得覆盖较新的列表与当前标记。
  if (!applyPersonaMutation(outcome.seq)) {
    if (!personaTargetSuperseded(id, outcome.seq)) reconcileSavedBaseline(outcome)
    outcome.applied = version
    outcome.verifying = 0
    outcome.exhausted = false
    return
  }
  // 结果晚于后续成功操作才到达（如启用回执之后又保存/启用/删除了别人格）：旧回执不再覆盖较新的列表与当前标记，
  // 只按最新列表推进该人格的名称/模型基线（把真正补写的正文与最新名称、模型合并）。
  if (
    (skipConfig || personaConfigReadSeq() !== outcome.configReadAtSubmit) &&
    personaOutcomeOutdated(
      outcome.configRevisionBefore,
      String(outcome.config?.revision ?? ''),
      String(config.value?.revision ?? ''),
    )
  ) {
    if (!personaTargetSuperseded(id, outcome.seq)) reconcileSavedBaseline(outcome)
    outcome.applied = version
    outcome.verifying = 0
    outcome.exhausted = false
    return
  }
  const nextConfigRevision = String(outcome.config?.revision ?? '')
  // 保存等待期间（含切页重建后）重新读取过配置：模块级读取代号避免重建后局部计数复位。
  const keptList = personaSaveKeptLatestList({
    skipConfig,
    reading: loading.value,
    readAtSubmit: outcome.configReadAtSubmit,
    readNow: personaConfigReadSeq(),
  })
  const needsVerify = personaSaveNeedsVerify({
    keptList,
    hasOutcomeConfig: !!outcome.config,
    currentRevision: String(config.value?.revision ?? ''),
    outcomeRevision: nextConfigRevision,
  })
  if (needsVerify) {
    // 核对完成前表单/草稿可能还带着写入前的名称与模型：先锁住该人格的保存，再读取最新配置。
    outcome.verifying = version
    outcome.exhausted = false
    let latest: any = null
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const readsBefore = personaConfigReadSeq()
      try {
        latest = await api<any>('/api/model-config')
      } catch (caught: any) {
        if (!applyAlive || outcome.version !== version || outcome.applied === version) return
        outcome.verifyError = String(caught?.message ?? '无法读取最新配置')
        setNotice('上一笔已写入，正在重试核对最新配置…')
        scheduleVerifyRetry(outcome, version)
        return
      }
      if (!applyAlive || outcome.version !== version || outcome.applied === version) return
      if (!latest?.revision || !Array.isArray(latest.personas)) {
        outcome.verifyError = '无法读取最新配置'
        setNotice('上一笔已写入，正在重试核对最新配置…')
        scheduleVerifyRetry(outcome, version)
        return
      }
      // 核对期间别的保存/读取已更新了本页配置：这份读取可能更早，重新核对一次，避免把较新的配置改回旧值。
      if (personaConfigReadSeq() === readsBefore) break
      latest = null
    }
    if (!latest) {
      outcome.verifyError = '配置在核对期间多次更新'
      setNotice('上一笔已写入，正在重试核对最新配置…')
      scheduleVerifyRetry(outcome, version)
      return
    }
    clearVerifyRetry(id)
    outcome.verifyError = ''
    outcome.verifying = 0
    outcome.exhausted = false
    if (String(latest?.revision ?? '') !== String(config.value?.revision ?? '')) applyConfigSnapshot(latest)
  } else {
    outcome.verifying = 0
    outcome.exhausted = false
    if (!keptList) {
      if (outcome.config) applyConfigSnapshot(outcome.config)
      else void loadConfig()
    } else if (!config.value) {
      void loadConfig()
    }
  }
  notePersonaTargetApplied(id, outcome.seq)
  reconcileSavedBaseline(outcome)
  if (personaDrafts.has(id)) {
    setNotice('已核对上一笔保存，后续修改尚未保存。请点击「保存」提交草稿。')
  } else if (keptList) {
    setSaveNotice(outcome, String(saved?.name ?? submitted?.name ?? ''))
  } else if (outcome.notice) {
    setNotice(outcome.notice)
  }
  outcome.applied = version
  outcome.verifying = 0
  outcome.exhausted = false
  emit('refresh')
}

async function applySaveOutcomeFor(outcome: PersonaSaveOutcomeState, skipConfig = false) {
  if (!applyAlive) return
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const version = outcome.version
    if (!version || version === outcome.applied || outcome.inflightSubmit) return
    // 列表正在重新读取：等这次读取落地后再应用，避免把旧回执或旧列表写进表单/草稿。
    if (!skipConfig && loading.value) {
      waitingSaveOutcomes.add(outcome.id)
      return
    }
    waitingSaveOutcomes.delete(outcome.id)
    const inflight = sharedPersonaApplyInFlight.get(outcome.id)
    if (inflight && inflight.version === version) {
      // 上一次应用（可能来自已卸载的页面实例）还在核对：等它结束后由本实例接着核对。
      await inflight.promise
      if (!applyAlive) return
      skipConfig = true
      continue
    }
    let run: Promise<void>
    run = runSaveOutcomeApply(outcome, version, skipConfig).finally(() => {
      if (sharedPersonaApplyInFlight.get(outcome.id)?.promise === run) sharedPersonaApplyInFlight.delete(outcome.id)
    })
    sharedPersonaApplyInFlight.set(outcome.id, { version, promise: run })
    try {
      await run
    } catch {
      // 状态未落定：保持待核对，稍后由重试或重新挂载继续。
    }
    return
  }
}

/** 重试核对已保存但尚未核对完的回执：保留草稿与表单输入，不要求放弃修改。 */
function retryVerifySave() {
  const outcome = saveOutcomes[selectedId.value]
  if (!outcome || saving.value) return
  if (!outcome.version || outcome.version === outcome.applied) return
  if (outcome.inflightSubmit) return
  outcome.failure = ''
  clearVerifyRetry(outcome.id)
  outcome.exhausted = false
  outcome.verifyError = ''
  outcome.verifying = outcome.version
  setNotice('正在核对最新人格配置…')
  void applySaveOutcomeFor(outcome)
}


// 任一页面实例写入新回执（可能来自已卸载的旧实例）时，当前挂载的实例接手应用；按人格各自处理。
watch(
  () => Object.values(saveOutcomes).map((outcome) => outcome.version).join(','),
  () => {
    if (!applyAlive) return
    for (const outcome of Object.values(saveOutcomes)) {
      if (!outcome.version || outcome.version === outcome.applied) continue
      void applySaveOutcomeFor(outcome)
    }
  },
)

// 仅当写入在途且用户离开本页时，读取一次实际列表。它可能在网络断开前已包含这笔修改，
// 后来又被其他窗口改回原值。只记录曾经读到的字段，不更新表单、配置版本或启用标记。
const pendingMetadata = new Set<(data: any) => void>()

// ---- 头像：浏览器内裁剪转 PNG；并发选图/移除以最后一次操作为准，失败保留选图前状态 ----
function onEditorAvatarError() {
  editorAvatarFailed.value = true
}

async function onAvatarPicked(event: Event) {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (input) input.value = ''
  if (!file || !loadedPersonaId.value || loadedPersonaId.value !== selectedId.value) return
  const target = loadedPersonaId.value
  editorAvatarFailed.value = false
  avatarError.value = ''
  const token = ++avatarTokenSeq
  avatarProcessing.value = true
  syncLoadedDraft()
  const draft = personaDrafts.get(target)
  if (draft) draft.avatarToken = token
  try {
    const converted = await imageFileToAvatarPng(file)
    const current = personaDrafts.get(target)
    if (!current || current.avatarToken !== token) return
    current.avatarPngBase64 = converted.base64
    current.avatarProcessing = false
    current.dirty = true
    if (loadedPersonaId.value === target && selectedId.value === target) {
      avatarPngBase64.value = converted.base64
      avatarProcessing.value = false
      syncLoadedDraft()
    } else {
      refreshDraftIds()
    }
  } catch (caught: any) {
    const current = personaDrafts.get(target)
    if (!current || current.avatarToken !== token) return
    current.avatarProcessing = false
    if (loadedPersonaId.value === target && selectedId.value === target) {
      avatarProcessing.value = false
      avatarError.value = String(caught?.message ?? '读取图片失败')
      syncLoadedDraft()
    } else if (
      current.name.trim() === current.originalName.trim() && current.model === current.originalModel &&
      current.prompt === current.originalPrompt && current.avatarPngBase64 === undefined
    ) {
      discardDraft(target)
    } else {
      current.dirty = true
      refreshDraftIds()
    }
  }
}

function removeAvatar() {
  if (!loadedPersonaId.value || loadedPersonaId.value !== selectedId.value) return
  const target = loadedPersonaId.value
  const token = ++avatarTokenSeq
  avatarProcessing.value = false
  avatarError.value = ''
  editorAvatarFailed.value = false
  avatarPngBase64.value = null
  syncLoadedDraft()
  const draft = personaDrafts.get(target)
  if (draft) draft.avatarToken = token
}

function onCreateAvatarError() {
  createAvatar.error = '无法读取这张图片，请换成 JPG / PNG / WebP / GIF 等常见格式'
}

async function onCreateAvatarPicked(event: Event) {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (input) input.value = ''
  if (!file) return
  const token = ++createAvatar.avatarToken
  createAvatar.avatarProcessing = true
  createAvatar.error = ''
  try {
    const converted = await imageFileToAvatarPng(file)
    if (createAvatar.avatarToken !== token) return
    createAvatar.avatarPngBase64 = converted.base64
    createAvatar.avatarProcessing = false
  } catch (caught: any) {
    if (createAvatar.avatarToken !== token) return
    createAvatar.avatarProcessing = false
    createAvatar.error = String(caught?.message ?? '读取图片失败')
  }
}

function removeCreateAvatar() {
  createAvatar.avatarToken += 1
  createAvatar.avatarProcessing = false
  createAvatar.error = ''
  createAvatar.avatarPngBase64 = null
}

function base64Bytes(base64: string): Uint8Array {
  const binary = atob(base64.replace(/\s+/g, ''))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** 网络中断后核对服务端实际头像是否与本次提交一致，避免把未写入的头像草稿当成已保存清掉。 */
async function verifyAvatarSaved(meta: any, avatarToSend: string | null): Promise<boolean> {
  const latestAvatar = typeof meta?.avatar === 'string' ? meta.avatar : ''
  if (avatarToSend === null) return !latestAvatar
  if (!latestAvatar) return false
  try {
    const response = await fetch(latestAvatar, { credentials: 'same-origin', cache: 'no-store' })
    if (!response.ok) return false
    const actual = new Uint8Array(await response.arrayBuffer())
    const expected = base64Bytes(avatarToSend)
    if (actual.length !== expected.length) return false
    for (let i = 0; i < actual.length; i += 1) if (actual[i] !== expected[i]) return false
    return true
  } catch {
    return false
  }
}

// 保存与恢复保存共用同一条路径。先固定目标、三个字段和版本，再做任何异步读取。
async function saveSelected(activate: boolean) {
  if (!selected.value || !config.value || saving.value || !promptReady.value || targetDeleting.value) return
  if (avatarProcessing.value) {
    error.value = '头像正在处理中，请稍候再保存。'
    return
  }
  const id = selectedId.value
  const avatarToSend = avatarPngBase64.value
  const avatarBaseline = originalAvatar.value
  const outcome = saveOutcomeFor(id)
  if (outcome.inflightSubmit || outcome.reviewFields || personaVerifyBlocked(outcome)) return
  const clicked: PersonaSaveSubmission = {
    name: editName.value.trim(),
    model: editModel.value || null,
    prompt: prompt.value,
  }
  if (!clicked.name) {
    error.value = '请填写人格名称。'
    return
  }
  const recovering = personaVerifyExhausted(outcome)
  const original = recovering ? {
    name: outcome.retryBase?.name ?? outcome.persona.name,
    model: (outcome.retryBase?.model ?? outcome.persona.model) || null,
  } : { name: originalName.value.trim(), model: originalModel.value || null }
  const interrupted = outcome.interrupted
  const previous = recovering ? outcome.submitted : interrupted
  const outdatedAtClick = formOutdated.value
  const revision = recovering ? String(outcome.persona?.revision ?? '') : promptRevision.value
  const initialConfigRevision = configRevision.value
  const seq = startPersonaMutation()
  const readAtSubmit = personaConfigReadSeq()
  outcome.inflightSubmit = clicked
  outcome.failure = ''
  error.value = ''
  setNotice('')
  clearVerifyRetry(id)

  // 配置版本可能仅因其他人格的修改而变化。只有目标字段核对通过，才能改用较新配置版本。
  // 正文版本独立校验，绝不将最新详情的版本配给旧草稿，即使配置版本没变。
  const conflict = () => Object.assign(new Error('人格已变化'), { status: 409 })
  let sent: PersonaSaveSubmission | null = null
  let observed: PersonaSaveSubmission | null = null
  const rememberMetadata = (data: any) => {
    const item = data?.personas?.find((p: any) => p.id === id)
    if (sent && data?.revision && item?.name === sent.name && (item.model ?? null) === sent.model) {
      observed = sent
    }
  }
  let cfgRevision = initialConfigRevision
  async function send(retry: boolean) {
    let latest: any
    try {
      latest = await api<any>('/api/model-config')
    } catch (reason) {
      if (recovering || previous || retry || outdatedAtClick) throw reason
      // 普通保存仍可让主干按原来的两个版本校验。
    }
    let fields = clicked
    if (latest?.revision) {
      const meta = latest.personas?.find((item: any) => item.id === id)
      if (!meta) throw conflict()
      const latestAvatar = typeof meta.avatar === 'string' ? meta.avatar : ''
      // 另一窗口改过该人格头像时，不能用较新的配置版本悄悄覆盖它；文字保存可沿用新头像。
      if (avatarToSend !== undefined && latestAvatar !== avatarBaseline) throw conflict()
      const plan = planPersonaSave(clicked, original, previous, {
        name: String(meta.name ?? ''), model: meta.model || null,
      })
      if (plan) {
        fields = plan
        cfgRevision = String(latest.revision)
      } else if (previous || retry || outdatedAtClick || latest.revision === initialConfigRevision) {
        throw conflict()
      }
      // 普通编辑仍按原配置和正文版本交由主干拒绝过期写入，不能用最新版本掩盖冲突。
    } else if (recovering || previous || retry || outdatedAtClick) {
      throw new Error('暂时无法核对最新配置')
    }
    if (!revision || !cfgRevision) throw conflict()
    sent = fields
    pendingMetadata.add(rememberMetadata)
    return post<any>('/api/persona/config', {
      id, ...fields, revision, configRevision: cfgRevision, activate,
      ...(avatarToSend !== undefined ? { avatarPngBase64: avatarToSend } : {}),
    })
  }

  function recordResult(result: any, verified = false) {
    const saved = result?.persona
    if (!sent || saved?.id !== id || !saved.revision || !result?.config?.revision ||
        saved.name !== sent.name || (saved.model ?? null) !== sent.model || saved.prompt !== sent.prompt ||
        (activate && result.config.activePersona !== id)) {
      throw new Error('回执与提交内容不一致，请核对最新配置')
    }
    const resultMeta = result.config?.personas?.find((item: any) => item.id === id)
    if (resultMeta) originalAvatar.value = String(resultMeta.avatar ?? '')
    outcome.seq = seq
    outcome.config = result.config
    outcome.persona = saved
    // 头像已随本次提交落盘：仅当本地仍是同一份头像时清除草稿，避免覆盖保存期间的新选择。
    if (avatarToSend !== undefined && avatarPngBase64.value === avatarToSend) {
      avatarPngBase64.value = undefined
      avatarProcessing.value = false
      avatarError.value = ''
      const draft = personaDrafts.get(id)
      if (draft) {
        if (draft.avatarPngBase64 === avatarToSend) {
          delete draft.avatarPngBase64
          delete draft.avatarProcessing
          delete draft.avatarToken
        }
        if (draft.name.trim() === draft.originalName.trim() && draft.model === draft.originalModel &&
            draft.prompt === draft.originalPrompt && draft.avatarPngBase64 === undefined) {
          discardDraft(id)
        } else {
          draft.dirty = true
          refreshDraftIds()
        }
      }
      if (applyAlive && loadedPersonaId.value === id && selectedId.value === id) syncLoadedDraft()
    }
    // 比对等待期间的补写要用点击时的表单，不能用合并过服务端字段的请求。
    outcome.submitted = clicked
    outcome.retryBase = null
    outcome.configRevisionBefore = cfgRevision
    outcome.configReadAtSubmit = readAtSubmit
    outcome.activate = activate
    outcome.notice = verified ? '已核对，服务端内容与本次提交一致。'
      : activate ? '已保存并启用「' + saved.name + '」，继续使用当前会话。' : '人格配置已保存。'
    outcome.verifyError = ''
    outcome.exhausted = false
    outcome.verifying = 0
    outcome.interrupted = null
    outcome.inflightSubmit = null
    outcome.version += 1
    void applySaveOutcomeFor(outcome)
  }

  try {
    let result: any
    try {
      result = await send(false)
    } catch (first: any) {
      if (first?.status !== 409 || !sent) throw first
      // 仅在正文仍与编辑时相同的情况下重试配置冲突，使用相同的正文版本和点击快照。
      const detail = await api<any>('/api/persona?id=' + encodeURIComponent(id))
      if (detail?.id !== id || detail.revision !== revision) throw first
      result = await send(true)
    }
    recordResult(result)
  } catch (caught: any) {
    let avatarUnverified = false
    if (sent && (!caught?.status || caught.status >= 500)) {
      // 请求可能已写入。仅在名称/模型/正文、头像及启用状态都确认后推进基线，核对不重发请求。
      try {
        const latest = await api<any>('/api/model-config')
        const meta = latest.personas?.find((item: any) => item.id === id)
        if (meta) {
          if (avatarToSend !== undefined && !(await verifyAvatarSaved(meta, avatarToSend))) {
            avatarUnverified = true
          } else {
            const detail = await api<any>('/api/persona?id=' + encodeURIComponent(id))
            recordResult({ config: latest, persona: { ...detail, name: meta.name, model: meta.model } }, true)
            return
          }
        }
      } catch {
        // 无法确认时仍保留原草稿、基线和重试能力。
      }
      if (!caught?.status) {
        // 未送达与写入后被改回的最终快照可能完全相同。未见过落盘值时不能省略表单字段。
        outcome.interrupted = observed
        if (!observed && (clicked.name !== original.name || clicked.model !== original.model)) {
          outcome.reviewFields = true
          outcome.failure = '连接中断，无法确认名称和模型是否写入。已保留全部输入，请核对后再保存。'
          return
        }
      }
    }
    if (avatarUnverified) {
      outcome.failure = '连接中断，无法确认头像是否写入。已保留头像草稿，请稍后核对或重新读取。'
      return
    }
    outcome.failure = caught?.status === 409
      ? '人格或配置已变化，当前输入尚未丢弃。请先保留需要的修改，再点「重新读取」核对最新内容。'
      : '本次修改尚未提交成功或未能确认。已保留输入，请核对后重试。' + String(caught?.message ?? '')
  } finally {
    pendingMetadata.delete(rememberMetadata)
    outcome.inflightSubmit = null
  }
}

function canDeleteSelected(ignoreDeleting = false) {
  return (
    !!selected.value &&
    selected.value.id !== activePersona.value &&
    personas.value.length > 1 &&
    !dirty.value &&
    !saveSubmitInFlightLocked.value &&
    !saving.value &&
    (ignoreDeleting || !deleting.value) &&
    promptReady.value
  )
}

function requestDeleteSelected() {
  if (deleteOutcome.status === 'pending') {
    error.value = '正在删除人格，请等待结果返回。'
    return
  }
  if (!canDeleteSelected()) {
    if (selected.value?.id === activePersona.value) error.value = '请先启用其他人格，再删除当前聊天人格。'
    else if (personas.value.length <= 1) error.value = '至少保留一个人格，请先新建并启用其他人格。'
    else if (dirty.value) error.value = '请先保存或放弃该人格的修改，再删除。'
    return
  }
  error.value = ''
  deleteConfirm.value = true
}

/**
 * 应用删除结果：失败时保留原因并解锁；成功时更新列表、推进基于删除前版本的草稿基线并提示。
 * skipConfig：结果在页面卸载期间到达、挂载时已重新读取列表时为 true，只用结果推进草稿基线，不覆盖较新的列表。
 */
function applyDeleteOutcome(skipConfig = false) {
  if (deleteOutcome.version === deleteOutcome.applied) return
  deleteOutcome.applied = deleteOutcome.version
  if (deleteOutcome.status === 'failed') {
    error.value = deleteOutcome.error || '删除人格失败'
    return
  }
  if (deleteOutcome.status !== 'done') return
  // 已有更晚发起的操作结果先被应用：旧删除回执不得改回旧列表或旧当前标记。
  if (!applyPersonaMutation(deleteOutcome.seq)) return
  notePersonaTargetApplied(deleteOutcome.id, deleteOutcome.seq)
  // 删除回执晚于切页后的保存/启用等其他成功操作才到达：当前配置已前进，旧快照不得改回旧列表或旧当前标记。
  if (
    personaOutcomeOutdated(
      deleteOutcome.configRevisionBefore,
      deleteOutcome.revisionAfter,
      String(config.value?.revision ?? ''),
    )
  )
    return
  const id = deleteOutcome.id
  const before = deleteOutcome.configRevisionBefore
  const after = deleteOutcome.revisionAfter
  discardDraft(id)
  // 只推进基于本次删除前配置版本形成的草稿：其他窗口冲突或更旧版本的草稿继续保持 409 保护。
  if (after) {
    for (const draft of personaDrafts.values()) {
      if (draft.configRevision === before) draft.configRevision = after
    }
    // 当前页正在编辑的草稿（已恢复进表单）也要同步前进，切页后首次保存不能仍用旧版本。
    if (loadedPersonaId.value && loadedPersonaId.value !== id && configRevision.value === before) {
      configRevision.value = after
    }
  }
  if (!skipConfig) {
    if (deleteOutcome.config) applyConfigSnapshot(deleteOutcome.config)
    else void loadConfig()
  }
  // 当前编辑对象被删除或列表尚未选出对象时，自动选中仍存在的当前聊天人格（或列表第一项）。
  const fallbackConfig = deleteOutcome.config ?? config.value
  const fallbackList = Array.isArray(fallbackConfig?.personas) ? fallbackConfig.personas : personas.value
  if (!selectedId.value || !fallbackList.some((item: any) => item.id === selectedId.value)) {
    const fallback = String(fallbackConfig?.activePersona || fallbackList[0]?.id || '')
    if (fallback) selectPersona(fallback)
  }
  if (deleteOutcome.notice) setNotice(deleteOutcome.notice)
  emit('refresh')
}

watch(
  () => deleteOutcome.version,
  () => applyDeleteOutcome(),
)

async function performDelete() {
  const target = selected.value
  if (!target || deleting.value || deleteOutcome.status === 'pending' || !canDeleteSelected()) return
  const seq = startPersonaMutation()
  deleting.value = true
  error.value = ''
  const configRevisionBefore = String(config.value?.revision ?? '')
  deleteOutcome.status = 'pending'
  deleteOutcome.id = target.id
  deleteOutcome.name = target.name || target.id
  deleteOutcome.configRevisionBefore = configRevisionBefore
  deleteOutcome.config = null
  deleteOutcome.revisionAfter = ''
  deleteOutcome.error = ''
  deleteOutcome.notice = ''
  try {
    // 确认时再核对其他标签页是否正有未保存编辑（与导出共用同一编辑锁）。
    await checkPersonaEditing(target.id)
    if (selectedId.value !== target.id || !canDeleteSelected(true)) throw new Error('当前人格或页面已变化，请重新确认。')
    const nextConfig = await post<any>('/api/persona/delete', {
      id: target.id,
      revision: promptRevision.value,
      configRevision: configRevisionBefore,
      confirmed: true,
    })
    deleteConfirm.value = false
    deleteOutcome.seq = seq
    deleteOutcome.status = 'done'
    deleteOutcome.config = nextConfig ?? null
    deleteOutcome.revisionAfter = String(nextConfig?.revision ?? '')
    deleteOutcome.notice = '已删除人格「' + (target.name || target.id) + '」，聊天记录和记忆已保留。'
    // 由当前挂载中的页面通过 watch 统一应用，避免卸载页面的处理器把结果标记成已应用而新页面收不到。
    deleteOutcome.version += 1
  } catch (caught: any) {
    deleteConfirm.value = false
    deleteOutcome.status = 'failed'
    deleteOutcome.error = String(caught?.message ?? '删除人格失败')
    deleteOutcome.version += 1
  } finally {
    deleting.value = false
  }
}

async function startTestSession() {
  if (dirty.value) {
    error.value = '请先保存修改，再开启新会话测试。'
    return
  }
  if (testingSession.value) return
  testingSession.value = true
  error.value = ''
  try {
    await post('/api/session/current', { create: true })
    emit('refresh')
    navigate('chat')
  } catch (caught: any) {
    error.value = String(caught?.message ?? '开启新会话失败')
  } finally {
    testingSession.value = false
  }
}

function draftMatchesPending(pending: PersonaCreatePending) {
  return sameCreateSubmission(
    { name: createDraft.name, model: createDraft.model || null, prompt: createDraft.prompt },
    pending,
  )
}

async function readReviewDetail(id: string): Promise<ReviewedDetail> {
  const detail = await api<ReviewedDetail>('/api/persona?id=' + encodeURIComponent(id))
  if (detail?.id !== id || typeof detail.prompt !== 'string' || typeof detail.revision !== 'string' || !detail.revision) {
    throw new Error('无法核对人格正文。')
  }
  return detail
}

function applyReviewList(data: any) {
  applyConfigSnapshot(data)
  if (selectedId.value && !selected.value) selectPersona('')
}

// 没有明确的成功回执时，新增 ID 与内容匹配只能作为核对线索，不能代用户进入可写表单。
async function verifyPendingCreate(pending: PersonaCreatePending) {
  const readAtVerify = personaConfigReadSeq()
  let latest: any
  try {
    latest = await api<any>('/api/model-config')
  } catch {
    return 'unavailable'
  }
  if (createDraft.pending !== pending || !latest?.revision || !Array.isArray(latest.personas)) return 'unavailable'
  const revision = String(latest.revision)
  // 同一提交仍沿用原配置版本。核对后恰有其他窗口先写入时，主干会返回 409。
  if (revision === pending.revision) return 'not-created'
  const known = new Set(pending.knownIds)
  const candidates: NonNullable<typeof createDraft.review>['candidates'] = []
  for (const item of latest.personas) {
    if (!item?.id || known.has(item.id)) continue
    const name = String(item.name ?? '').trim()
    let matches = false
    let promptRevision: string | null = null
    if (name === pending.name.trim() && (item.model ?? null) === pending.model) {
      try {
        const detail = await readReviewDetail(item.id)
        promptRevision = detail.revision
        matches = matchesPendingCreate(item, detail.prompt, pending)
      } catch {
        return 'unavailable'
      }
    }
    candidates.push({ id: item.id, name, matches, promptRevision })
  }
  if (createDraft.pending !== pending) return 'unavailable'
  if (applyAlive && !loading.value && readAtVerify === personaConfigReadSeq()) applyReviewList(latest)
  if (!candidates.length) {
    createDraft.pending = null
    return 'changed'
  }
  // 即便没有完全相同的记录，上次创建的条目也可能已改名或改过正文。
  createDraft.review = { revision, candidates }
  createDraft.open = true
  return 'review'
}

async function runPendingVerification() {
  const pending = createDraft.pending
  if (!pending || createDraft.submitting || createDraft.verifying) return
  createDraft.verifying = true
  createDraft.review = null
  try {
    const verified = await verifyPendingCreate(pending)
    if (verified === 'not-created') setCreateError('上次创建未写入，已保留输入，可重新创建。')
    else if (verified === 'changed') setCreateError('配置已变化，未找到新增人格。已保留输入，请核对后再次创建。')
    else if (verified === 'review') setCreateError('上次创建没有收到成功回执，无法确认新增人格是否属于这次提交。已保留草稿，请核对下方 ID。')
    else setCreateError('暂时无法核实上次创建是否成功，已保留当前输入，请稍后再试。')
    return verified
  } finally {
    storeCreateDraft()
    createDraft.verifying = false
  }
}

function resolveCreateDraft(pending: PersonaCreatePending, matches = true) {
  if (matches && draftMatchesPending(pending)) {
    createDraft.open = false
    createDraft.name = ''
    createDraft.model = ''
    createDraft.prompt = ''
    resetCreateAvatar()
  }
  createDraft.review = null
  createDraft.pending = null
  createDraft.error = ''
  storeCreateDraft()
}

async function openReviewedPersona(id: string) {
  const { pending, review, selectionVersion } = createDraft
  const candidate = review?.candidates.find(item => item.id === id)
  if (!pending || !review || !candidate || createDraft.submitting || createDraft.verifying || saving.value || loading.value) return
  const configAtClick = configRequestSeq
  const current = () => applyAlive && pending === createDraft.pending && review === createDraft.review &&
    selectionVersion === createDraft.selectionVersion
  const invalidate = (reason: string) => {
    createDraft.review = null
    createDraft.open = true
    setCreateError(reason + '已保留草稿，请重新核对。')
  }
  // 只读核对不调用 loadConfig，避免其在原对象消失时自动改选另一个人格。
  const checkList = (data: any) => {
    if (!current()) return false
    const valid = Array.isArray(data?.personas) && !!data.revision
    if (configAtClick !== configRequestSeq || saving.value || !valid || data.revision !== review.revision ||
        !data.personas.some((item: any) => item.id === id)) {
      if (valid && configAtClick === configRequestSeq && !saving.value) applyReviewList(data)
      invalidate('人格列表已变化或暂时无法读取。')
      return false
    }
    return true
  }
  createDraft.verifying = true
  setNotice('')
  try {
    if (!checkList(await api('/api/model-config'))) return
    const detail = await readReviewDetail(id)
    if (!current()) return
    if (candidate.promptRevision !== null && detail.revision !== candidate.promptRevision) {
      invalidate('人格正文已变化。')
      return
    }
    // 等待详情期间列表也可能改变。用同一份详情填入表单并保留其版本，后续保存仍受版本冲突保护。
    const latest = await api<any>('/api/model-config')
    if (!checkList(latest)) return
    const meta = latest.personas.find((item: any) => item.id === id)
    const matches = matchesPendingCreate(meta, detail.prompt, pending)
    if (matches !== candidate.matches) {
      invalidate('人格内容已变化。')
      return
    }
    applyReviewList(latest)
    const sameSelection = selectedId.value === id
    reviewedDetail = detail
    selectPersona(id, true)
    if (sameSelection) {
      syncLoadedDraft()
      await loadPrompt(id)
    }
    await nextTick()
    if (!applyAlive || createDraft.pending !== pending || createDraft.selectionVersion !== selectionVersion + 1) return
    if (selectedId.value !== id || !promptReady.value) {
      invalidate('未能打开所选人格。')
      return
    }
    resolveCreateDraft(pending, matches)
    setNotice('已按你的选择打开现有人格，没有创建或修改文件。')
  } catch {
    if (current()) invalidate('暂时无法核对列表或人格正文。')
  } finally {
    reviewedDetail = null
    createDraft.verifying = false
  }
}

watch(
  () => createDraft.submitting,
  (submitting) => {
    if (!submitting && createDraft.pending) void runPendingVerification()
  },
)

// 新建失败独立展示，其他人格的详情加载不能抹掉这条提示。
function setCreateError(text: string) {
  createDraft.error = text
}

async function createPersona(separate = false) {
  if (!config.value || !createDraft.name.trim() || saving.value || createDraft.submitting || createDraft.verifying) return
  if (createAvatar.avatarProcessing) {
    setCreateError('头像正在处理中，请稍候再创建。')
    return
  }
  const avatarToSend = createAvatar.avatarPngBase64
  const previous = createDraft.pending
  const review = createDraft.review
  const selectionVersion = createDraft.selectionVersion
  const submitted = {
    name: createDraft.name.trim(),
    model: createDraft.model || null,
    prompt: createDraft.prompt,
  }
  if (separate) {
    // 明确另建也只能按用户看到的列表版本提交，不能借后续刷新跳过版本冲突。
    if (!previous || !review) return
    if (review.revision !== config.value.revision) {
      await runPendingVerification()
      return
    }
  } else if (previous) {
    const verified = await runPendingVerification()
    if (!applyAlive || verified !== 'not-created' || previous !== createDraft.pending) return
    if (!sameCreateSubmission(submitted, { name: createDraft.name, model: createDraft.model || null, prompt: createDraft.prompt })) return
  }
  saving.value = true
  createDraft.submitting = true
  createDraft.review = null
  setCreateError('')
  setNotice('')
  // 更改内容后重试也保持已经核对过的配置版本。
  createDraft.pending = pendingForSubmit(separate ? null : previous, {
    revision: separate ? review!.revision : previous?.revision ?? String(config.value.revision ?? ''),
    ...submitted,
    knownIds: personas.value.map((item: any) => String(item.id)),
  })
  const pending = createDraft.pending
  storeCreateDraft()
  try {
    const result = await post<any>('/api/persona/config', {
      ...submitted,
      configRevision: pending.revision,
      activate: false,
      ...(avatarToSend !== undefined ? { avatarPngBase64: avatarToSend } : {}),
    })
    const id = String(result?.persona?.id ?? '')
    if (!id) throw new Error('创建回执缺少人格 ID')
    resolveCreateDraft(pending)
    createDraft.submitting = false
    publishCreateOutcome(id, '新人格已创建。', selectionVersion)
  } catch (caught: any) {
    const status = typeof caught?.status === 'number' ? caught.status : 0
    const action = createFailureAction(status)
    // 首次明确拒绝时清掉本笔临时记录。重试发生冲突时，上次未收到回执的请求仍需用户核对。
    if (action === 'verify' && !previous) {
      createDraft.pending = null
      storeCreateDraft()
      createDraft.submitting = false
      setCreateError('配置已变化，本次未创建。已保留新建草稿，请核对人格列表后再创建。')
      publishCreateOutcome('', '', selectionVersion)
      return
    }
    if (action === 'clear') createDraft.pending = null
    else if (action === 'verify' && previous) createDraft.pending = previous
    storeCreateDraft()
    createDraft.submitting = false
    if (action === 'verify') {
      await runPendingVerification()
    } else if (action === 'keep') {
      setCreateError('创建请求未收到有效回执，结果未知。已保留输入，重试或返回本页时会先核对。')
    } else {
      setCreateError(String(caught?.message ?? '创建失败'))
    }
  } finally {
    saving.value = false
  }
}

// ---- 人格导入 / 导出：由主干 /api/persona/transfer 按次授权，每次确认都重新请求用户点击「仅允许本次」 ----
const transferOpen = ref(false)
const transferLoading = ref(false)
const transferBusy = ref(false)
const transferConfirming = ref(false)
const transferStep = ref<'choose' | 'edit' | 'review'>('choose')
const transferDirection = ref<'import' | 'export'>('import')
const transferPlugins = ref<TransferPlugin[]>([])
const transferRecords = ref<TransferRecord[]>([])
const transferPluginId = ref('')
const transferPersonaId = ref('')
const transferExportName = ref(true)
const transferExportPrompt = ref(false)
const transferFileName = ref('')
const transferImportName = ref('')
const transferImportPrompt = ref('')
const transferReviewName = ref('')
const transferReviewPrompt = ref('')
const transferReviewExporting = ref(false)
const transferExportSelection = ref<{ id: string; fields: string[] } | null>(null)
const transferError = ref('')

let transferTicket = ''
let transferDeadline = 0
let transferTimer: ReturnType<typeof setTimeout> | undefined
let transferFile: File | null = null
let transferGeneration = 0
let transferBaseConfigRevision = ''

const transferDirections = computed(() => availableTransferDirections(transferPlugins.value))
const transferPluginsForView = computed(() => pluginsForDirection(transferPlugins.value, transferDirection.value))
const transferSelectedPlugin = computed(
  () => transferPluginsForView.value.find((plugin) => plugin.id === transferPluginId.value) ?? null,
)
const transferHeading = computed(() => {
  if (transferStep.value === 'edit') return '预览并编辑'
  if (transferStep.value === 'review') return transferReviewExporting.value ? '确认导出' : '确认创建新人格'
  return '人格导入与导出'
})
const transferNextLabel = computed(() => {
  if (transferStep.value === 'edit') return '核对内容'
  if (transferStep.value === 'review') return transferReviewExporting.value ? '仅允许本次' : '确认创建'
  return transferDirection.value === 'export' ? '预览导出' : '解析文件'
})
const transferReviewShowsName = computed(
  () => !transferReviewExporting.value || (transferExportSelection.value?.fields.includes('name') ?? true),
)
const transferReviewNameMode = computed(() => (transferReviewShowsName.value ? '人格名称' : '来源人格（名称不导出）'))
const transferReviewShowPrompt = computed(() =>
  transferReviewExporting.value ? (transferExportSelection.value?.fields.includes('prompt') ?? false) : true,
)
const transferReviewNote = computed(() =>
  transferReviewExporting.value
    ? '插件仅获得本次选中的资料，可能保存副本。交付后无法收回。'
    : '只创建一个新人格，使用默认权限。不会覆盖或切换人格，也不会导入模型、记忆和聊天记录。',
)

function clearTransferTimer() {
  if (transferTimer !== undefined) clearTimeout(transferTimer)
  transferTimer = undefined
}

function cancelTransferTicket() {
  const id = transferTicket
  transferTicket = ''
  clearTransferTimer()
  if (id) {
    void post('/api/persona/transfer', { tab: personaTransferTab, action: 'cancel', ticket: id }).catch(() => {})
  }
}

// 不再 abort 在途请求：关闭对话框后迟到的响应仍会到达，由 acceptTransfer 按代次丢弃并立即 cancel 其票据，
// 这样主干记录为「已取消」而非等待两分钟记为「已超时」。
async function transferRequest(action: string, params: Record<string, unknown> = {}, generation = transferGeneration): Promise<any> {
  void generation
  return await post<any>('/api/persona/transfer', { tab: personaTransferTab, action, ...params })
}

function syncTransferSelection() {
  const list = transferPluginsForView.value
  if (!list.some((plugin) => plugin.id === transferPluginId.value)) transferPluginId.value = list[0]?.id ?? ''
  if (!personas.value.some((persona) => persona.id === transferPersonaId.value)) {
    transferPersonaId.value = selectedId.value || personas.value[0]?.id || ''
  }
}

function dismissTransfer() {
  if (transferConfirming.value) return
  transferGeneration += 1
  cancelTransferTicket()
  // 先让浏览器恢复触发按钮的焦点，再卸载弹窗。
  transferDialog?.close()
  transferOpen.value = false
  transferStep.value = 'choose'
  transferError.value = ''
  transferFile = null
  transferFileName.value = ''
  transferExportSelection.value = null
  window.removeEventListener('hashchange', dismissTransfer)
  window.removeEventListener('pagehide', dismissTransfer)
}

// 浏览器后退再前进会挂载新的页面，旧实例只能控制自己的弹窗。
let transferDialog: HTMLDialogElement | null = null
function setTransferDialog(value: unknown) {
  transferDialog = value instanceof HTMLDialogElement ? value : null
}

// showModal 让背景不可交互。切到核对页时焦点落在取消，避免继续回车直接授权。
watch([transferOpen, transferStep, transferBusy, transferConfirming], ([open, step], [, previousStep]) => {
  const dialog = transferDialog
  if (!open || !dialog) return
  if (!dialog.open) dialog.showModal()
  if (step === previousStep && dialog.contains(document.activeElement) && !document.activeElement?.matches(':disabled')) return
  const target = step === 'review' && !transferConfirming.value ? '#transfer-cancel' : '#transfer-title'
  dialog.querySelector<HTMLElement>(target)?.focus()
}, { flush: 'post' })

function onTransferKeydown(event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return
  const dialog = transferDialog
  if (!dialog) return
  const controls = dialog.querySelectorAll<HTMLElement>('button:enabled, input:enabled, select:enabled, textarea:enabled')
  const first = controls[0]
  const last = controls[controls.length - 1]
  if (first && document.activeElement !== (event.shiftKey ? first : last) && document.activeElement?.id !== 'transfer-title') return
  event.preventDefault()
  if (first) (event.shiftKey ? last : first).focus()
}

function failTransfer(message: string) {
  cancelTransferTicket()
  transferError.value = message
  transferStep.value = 'choose'
  transferExportSelection.value = null
}

function acceptTransfer(response: any, generation = transferGeneration): boolean {
  if (generation !== transferGeneration || !transferOpen.value) {
    if (response?.ticket) {
      void post('/api/persona/transfer', { tab: personaTransferTab, action: 'cancel', ticket: response.ticket }).catch(() => {})
    }
    return false
  }
  transferTicket = String(response?.ticket ?? '')
  clearTransferTimer()
  const remaining = transferDeadline - Date.now()
  if (remaining <= 0) {
    failTransfer('本次操作已过期，请重新选择。')
    return false
  }
  transferTimer = setTimeout(() => {
    if (transferOpen.value) failTransfer('本次操作已过期，请重新选择。')
  }, remaining)
  return true
}

async function openPersonaTransfer() {
  if (transferOpen.value) return
  if (!personaTransferTab) {
    error.value = '请刷新主干控制台后再试。'
    return
  }
  error.value = ''
  const generation = ++transferGeneration
  transferBaseConfigRevision = String(config.value?.revision ?? '')
  transferOpen.value = true
  transferStep.value = 'choose'
  transferError.value = ''
  transferBusy.value = false
  transferConfirming.value = false
  transferExportSelection.value = null
  transferPlugins.value = []
  transferRecords.value = []
  transferExportName.value = true
  transferExportPrompt.value = false
  transferPersonaId.value = selectedId.value || ''
  transferLoading.value = true
  cancelTransferTicket()
  window.addEventListener('hashchange', dismissTransfer)
  window.addEventListener('pagehide', dismissTransfer)
  try {
    const data = await transferRequest('list', {}, generation)
    if (generation !== transferGeneration || !transferOpen.value) return
    transferPlugins.value = Array.isArray(data?.plugins) ? data.plugins : []
    transferRecords.value = Array.isArray(data?.records) ? data.records : []
    const dirs = transferDirections.value
    transferDirection.value = dirs[0] ?? 'import'
    syncTransferSelection()
  } catch (caught: any) {
    if (generation === transferGeneration && transferOpen.value) {
      transferError.value = String(caught?.message ?? '无法读取可用插件')
    }
  } finally {
    if (generation === transferGeneration) transferLoading.value = false
  }
}

function setTransferDirection(direction: 'import' | 'export') {
  if (transferBusy.value || transferConfirming.value || direction === transferDirection.value) return
  transferDirection.value = direction
  transferStep.value = 'choose'
  transferError.value = ''
  transferPluginId.value = ''
  transferFile = null
  transferFileName.value = ''
  transferExportName.value = true
  transferExportPrompt.value = false
  syncTransferSelection()
}

function backToTransferChoose() {
  if (transferBusy.value || transferConfirming.value) return
  cancelTransferTicket()
  transferStep.value = 'choose'
  transferError.value = ''
  transferExportSelection.value = null
  transferFile = null
  transferFileName.value = ''
  transferExportName.value = true
  transferExportPrompt.value = false
  syncTransferSelection()
}

function onTransferFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  transferFile = input.files?.[0] ?? null
  transferFileName.value = transferFile?.name ?? ''
  transferError.value = ''
}

function transferTime(at: string) {
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? at : date.toLocaleString('zh-CN', { hour12: false })
}

function transferRecordPersona(record: TransferRecord) {
  if (record.action !== 'export') return ''
  const found = personas.value.find((item) => item.id === record.persona)
  return ' · ' + (found?.name || record.persona || '')
}

async function checkExportReady(id: string) {
  const draft = personaDrafts.get(id)
  const currentDirty = loadedPersonaId.value === id && formIsDirty()
  const localDirty = !!draft?.dirty || currentDirty
  const draftConfigRevision = draft?.configRevision ?? (loadedPersonaId.value === id ? configRevision.value : '')
  await checkPersonaExportable(id, {
    dirty: localDirty,
    draftConfigRevision: draftConfigRevision || undefined,
    currentConfigRevision: String(config.value?.revision ?? ''),
  })
}

async function runTransfer(task: (generation: number) => Promise<void>) {
  if (transferBusy.value || transferConfirming.value) return
  const generation = transferGeneration
  transferBusy.value = true
  transferError.value = ''
  try {
    await task(generation)
  } catch (caught: any) {
    if (generation !== transferGeneration || !transferOpen.value) return
    const message = String(caught?.message ?? '操作失败')
    if (transferTicket || transferConfirming.value) failTransfer(message)
    else transferError.value = message
  } finally {
    if (generation === transferGeneration) {
      transferBusy.value = false
      transferConfirming.value = false
    }
  }
}

function chosenTransferPlugin(): TransferPlugin {
  const plugin = transferPluginsForView.value.find((item) => item.id === transferPluginId.value)
  if (!plugin) throw new Error('请重新选择插件。')
  return plugin
}

function nextTransfer() {
  return runTransfer(async (generation) => {
    if (transferStep.value === 'choose') {
      const plugin = chosenTransferPlugin()
      const configRevisionNow = String(config.value?.revision ?? '')
      transferDeadline = Date.now() + 120000
      if (transferDirection.value === 'export') {
        const id = transferPersonaId.value
        if (!id) throw new Error('请先保存一个人格。')
        const fields = ['name', 'prompt'].filter((field) =>
          field === 'name' ? transferExportName.value : transferExportPrompt.value,
        )
        if (!fields.length) throw new Error('请至少选择一项导出内容。')
        await checkExportReady(id)
        if (generation !== transferGeneration || !transferOpen.value) return
        const revision = loadedPersonaId.value === id ? promptRevision.value : ''
        const response = await transferRequest('previewExport', {
          plugin: plugin.id,
          instance: plugin.instance,
          configRevision: configRevisionNow,
          id,
          fields,
          ...(revision ? { revision } : {}),
        }, generation)
        if (!acceptTransfer(response, generation)) return
        transferExportSelection.value = { id, fields }
        transferReviewExporting.value = true
        transferReviewName.value = String(response?.name ?? '')
        transferReviewPrompt.value = fields.includes('prompt') ? String(response?.prompt ?? '') : ''
        transferStep.value = 'review'
        return
      }
      if (!transferFile) throw new Error('请选择人格文件。')
      const encoded = await encodeTransferFile(transferFile)
      if (generation !== transferGeneration || !transferOpen.value) return
      const response = await transferRequest('parse', {
        plugin: plugin.id,
        instance: plugin.instance,
        configRevision: configRevisionNow,
        filename: encoded.filename,
        data: encoded.data,
      }, generation)
      if (!acceptTransfer(response, generation)) return
      transferExportSelection.value = null
      transferReviewExporting.value = false
      transferImportName.value = String(response?.name ?? '')
      transferImportPrompt.value = String(response?.prompt ?? '')
      transferStep.value = 'edit'
      return
    }
    if (transferStep.value === 'edit') {
      const plugin = chosenTransferPlugin()
      const name = transferImportName.value.trim()
      const text = transferImportPrompt.value
      const invalid = validateImportDraft(name, text, personas.value.map((item) => String(item.name ?? '')))
      if (invalid) {
        // 本地校验失败：留在编辑页，保留用户输入与票据，直接修改后重试。
        transferError.value = invalid
        return
      }
      const response = await transferRequest('previewImport', {
        ticket: transferTicket,
        plugin: plugin.id,
        instance: plugin.instance,
        name,
        prompt: text,
      }, generation)
      if (!acceptTransfer(response, generation)) return
      transferReviewName.value = String(response?.name ?? name)
      transferReviewPrompt.value = text
      transferStep.value = 'review'
      return
    }
    const plugin = chosenTransferPlugin()
    if (Date.now() >= transferDeadline) throw new Error('本次操作已过期，请重新选择。')
    const selection = transferExportSelection.value
    if (selection) await checkExportReady(selection.id)
    if (generation !== transferGeneration || !transferTicket || !transferOpen.value) return
    clearTransferTimer()
    transferConfirming.value = true
    const direction = transferReviewExporting.value ? 'export' : 'import'
    const result = await transferRequest('confirm', {
      ticket: transferTicket,
      plugin: plugin.id,
      instance: plugin.instance,
      direction,
    }, generation)
    // 旧页已经确认的导出仍要完成下载，不能据此关闭新页正在编辑的窗口。
    const current = generation === transferGeneration && transferOpen.value
    if (current) {
      transferTicket = ''
      transferConfirming.value = false
      dismissTransfer()
    }
    if (direction === 'export') {
      try {
        const { filename, bytes } = decodeTransferDownload(result)
        triggerDownload(filename, bytes)
      } catch {
        if (current) error.value = '已交付资料，但未能下载文件。请检查浏览器设置。'
      }
      return
    }
    if (!current) return
    try {
      const latest = await api<any>('/api/model-config')
      const latestRevision = String(latest?.revision ?? '')
      const before = config.value
      applyConfigSnapshot(latest)
      // 仅当导入前后没有其他窗口的修改（只新增了一个人格）时，才把旧草稿的配置版本推进；
      // 否则保留旧版本，让后续保存触发 409 并提示冲突，绝不覆盖别人刚保存的改名。
      if (result?.configRevision && latestRevision === result.configRevision && onlyPersonaAdded(before, latest)) {
        if (configRevision.value === transferBaseConfigRevision) configRevision.value = latestRevision
        for (const draft of personaDrafts.values()) {
          if (draft.configRevision === transferBaseConfigRevision) draft.configRevision = latestRevision
        }
        setNotice('已创建新人格，当前聊天人格保持不变。')
      } else {
        setNotice('已创建新人格；期间配置有其他修改，未保存的草稿仍保留，保存时会提示冲突。')
      }
      emit('refresh')
    } catch {
      error.value = '已创建新人格。列表刷新失败，请重新读取，不要重复导入。'
    }
  })
}

onUnmounted(() => {
  // 本实例不再接管保存回执的应用：未核对完的回执由重新挂载的页面接手（applied 未推进）。
  applyAlive = false
  if (pendingMetadata.size) {
    void api('/api/model-config').then(data => {
      for (const remember of pendingMetadata) remember(data)
    }).catch(() => { /* 无法读取时维持未确认状态，交由用户核对。 */ })
  }
  clearVerifyRetry()
  // 站内切页不丢草稿与编辑锁：保存当前表单到共享草稿表；锁保留到保存/明确放弃为止。
  syncLoadedDraft()
  // 列表还没加载出有效选择时保留上次记录的编辑对象，避免中途再切页把记忆清空。
  if (selectedId.value) sharedPersonaSelection.id = selectedId.value
  transferGeneration += 1
  cancelTransferTicket()
  window.removeEventListener('hashchange', dismissTransfer)
  window.removeEventListener('pagehide', dismissTransfer)
})

onMounted(async () => {
  draftIds.value = new Set(personaDrafts.keys())
  // 恢复离开前的失败原因：创建请求可能在本页卸载期间才返回。
  // 先记下离开前正在编辑的人格，避免 loadConfig 自动选回当前聊天人格并覆盖共享记忆。
  const remembered = sharedPersonaSelection.id
  const outcomeAtMount = appliedOutcomeVersion
  const deleteVersionAtMount = deleteOutcome.version
  await loadConfig()
  // 挂载时收到的创建回执由当前实例核对，不抢先切换到回执内的 ID。
  if (appliedOutcomeVersion === outcomeAtMount && remembered && remembered !== selectedId.value &&
      personas.value.some((item: any) => item.id === remembered)) {
    selectedId.value = remembered
  }
  // 离开前提交的创建若结果不明确，先核实是否已写入，避免同一次新建被原样重复提交；未写入则保留输入可正常重试。
  if (createDraft.pending && !createDraft.submitting) await runPendingVerification()
  await loadPrompt(selectedId.value)
  // 删除结果可能在卸载期间到达：列表已重新读取，只补应用提示与草稿基线，不用旧快照覆盖较新的列表。
  if (deleteOutcome.version === deleteVersionAtMount && deleteOutcome.version !== deleteOutcome.applied) {
    applyDeleteOutcome(true)
  }
  // 保存结果可能在卸载期间到达：挂载时刚读取的列表比旧回执更新，只按内容更新草稿基线与提示，不覆盖当前标记。
  // 每个尚未应用的人格各应用一次（保存甲不会顶掉乙待核对的回执）。
  for (const outcome of Object.values(saveOutcomes)) {
    if (outcome.version && outcome.version !== outcome.applied) await applySaveOutcomeFor(outcome, true)
  }
  // 重新读取到的配置已不同于上次保存结果（例如另一窗口之后又改过）：过时的保存提示不再显示。
  if (sharedNotice.text) {
    for (const outcome of Object.values(saveOutcomes)) {
      if (
        outcome.notice &&
        sharedNotice.text === outcome.notice &&
        String(config.value?.revision ?? '') !== String(outcome.config?.revision ?? '')
      ) {
        sharedNotice.text = ''
        break
      }
    }
  }
  // 提示最后恢复：创建结果可能在卸载期间到达，返回本页时仍要看得见。
  if (sharedNotice.text) notice.value = sharedNotice.text
})
</script>

<template>
  <PageHeader
    eyebrow="工作空间"
    title="人格配置"
    description="编辑人格名称、专属对话模型与系统提示词；保存后会立即用于下一次对话。"
  >
    <template #actions>
      <Badge variant="secondary" class="tabular-nums">{{ personas.length }} 个人格</Badge>
      <Button variant="outline" size="sm" @click="openPersonaTransfer">
        <Icon name="sliders" />导入 / 导出
      </Button>
      <Button variant="outline" size="sm" :disabled="saving || createDraft.submitting" @click="createDraft.open = !createDraft.open">
        <Icon :name="createDraft.open ? 'chevron-down' : 'plus'" />{{ createDraft.open ? '取消新建' : '新建人格' }}
      </Button>
    </template>
  </PageHeader>

  <Alert v-if="error" tone="danger" role="alert" class="mb-4">{{ error }}</Alert>
  <Alert v-if="createDraft.error" tone="danger" role="alert" class="mb-4">
    {{ createDraft.error }}
    <Button
      v-if="createDraft.pending && !createDraft.review && !createDraft.submitting"
      size="sm" variant="outline" :disabled="saving || createDraft.verifying" @click="runPendingVerification()"
    >重新核对</Button>
  </Alert>
  <Card v-if="createDraft.review" class="mb-4">
    <CardHeader>
      <CardTitle>核对新增人格</CardTitle>
      <CardDescription>
        同名或内容相同的人格可能来自其他窗口。打开现有人格不会写入文件。仅当它与上次提交和当前草稿都一致时，才会清除草稿。
      </CardDescription>
    </CardHeader>
    <CardContent class="flex flex-col gap-3">
      <div
        v-for="item in createDraft.review.candidates" :key="item.id"
        class="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
      >
        <div class="min-w-0 flex-1 basis-48 break-all text-xs">
          <p class="font-medium">{{ item.name || item.id }} · {{ item.matches ? '内容相同' : '内容不同' }}</p>
          <p class="font-mono text-muted-foreground">{{ item.id }}</p>
        </div>
        <Button variant="outline" size="sm" :disabled="saving || createDraft.verifying" @click="openReviewedPersona(item.id)">
          打开此人格
        </Button>
      </div>
      <p class="text-xs text-muted-foreground">如需保留以上人格并用下方草稿再创建一份，请确认另建。</p>
      <div class="flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" :disabled="saving || createDraft.verifying" @click="runPendingVerification()">重新核对</Button>
        <Button size="sm" :disabled="saving || createDraft.verifying || !createDraft.open || !createDraft.name.trim()" @click="createPersona(true)">确认另建</Button>
      </div>
    </CardContent>
  </Card>
  <Alert v-if="saveFailure" tone="danger" role="alert" class="mb-4">{{ saveFailure }}</Alert>
  <Alert v-else-if="notice" tone="success" role="status" class="mb-4">{{ notice }}</Alert>

  <Card v-if="createDraft.open" class="mb-6">
    <CardHeader>
      <CardTitle>新建人格</CardTitle>
      <CardDescription>填写名称、可选专属对话模型与人格提示词正文。</CardDescription>
    </CardHeader>
    <CardContent class="grid gap-4">
      <div class="flex flex-wrap items-center gap-4">
        <label class="block shrink-0 cursor-pointer" title="点击选择头像">
          <img
            :src="createAvatarSrc"
            alt="新人格头像"
            class="size-[76px] rounded-full border border-border object-cover shadow-sm"
            :class="createAvatarIsDefault ? 'bg-[#957f8f] object-contain' : ''"
            @error="onCreateAvatarError"
          />
          <input
            type="file"
            accept="image/*"
            class="sr-only"
            aria-label="选择新人格头像"
            :disabled="saving || createDraft.submitting"
            @change="onCreateAvatarPicked"
          />
        </label>
        <div class="grid min-w-0 flex-1 gap-1">
          <span class="text-[13px] font-medium">头像（可选）</span>
          <p class="text-xs leading-relaxed text-muted-foreground">
            支持 JPG / PNG / WebP / GIF，自动裁剪为 {{ AVATAR_WIDTH }}×{{ AVATAR_HEIGHT }} PNG；未设置时使用默认头像。
          </p>
          <p v-if="createAvatar.avatarProcessing" role="status" class="text-xs text-muted-foreground">头像处理中，请稍候…</p>
          <p v-if="createAvatar.error" role="alert" class="text-xs text-destructive">{{ createAvatar.error }}</p>
          <Button
            v-if="createHasAvatar"
            type="button"
            variant="ghost"
            size="sm"
            class="w-fit px-0 text-destructive"
            :disabled="saving || createDraft.submitting"
            @click="removeCreateAvatar"
          >
            移除头像
          </Button>
        </div>
      </div>
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div class="grid gap-1.5">
          <label for="new-persona-name" class="text-[13px] font-medium">名称</label>
          <Input id="new-persona-name" v-model="createDraft.name" maxlength="100" :disabled="saving || createDraft.submitting" placeholder="例如：写作助手" />
        </div>
        <div class="grid gap-1.5">
          <label for="new-persona-model" class="text-[13px] font-medium">专属对话模型（可选）</label>
          <Select id="new-persona-model" v-model="createDraft.model" :disabled="saving || createDraft.submitting" :options="createModelOptions" />
        </div>
      </div>
      <div class="grid gap-1.5">
        <label for="new-persona-prompt" class="text-[13px] font-medium">人格正文</label>
        <Textarea id="new-persona-prompt" v-model="createDraft.prompt" :rows="5" :disabled="saving || createDraft.submitting" placeholder="描述语气、边界、偏好与回答方式…" />
      </div>
    </CardContent>
    <CardFooter class="justify-end">
      <Button variant="ghost" size="sm" :disabled="saving || createDraft.submitting" @click="createDraft.open = false">取消</Button>
      <Button v-if="!createDraft.review" size="sm" :disabled="saving || createDraft.submitting || createDraft.verifying || createAvatar.avatarProcessing || !createDraft.name.trim()" @click="createPersona()">
        <Icon name="check" />{{ createDraft.submitting ? '创建中…' : '创建' }}
      </Button>
    </CardFooter>
  </Card>

  <div class="@container">
    <section class="grid grid-cols-1 gap-6 @3xl:grid-cols-[minmax(260px,30%)_minmax(0,1fr)]" aria-label="人格列表与编辑">
      <Card class="self-start">
        <CardHeader>
          <CardTitle>全部人格</CardTitle>
          <CardDescription>点击切换编辑对象。</CardDescription>
        </CardHeader>
        <CardContent>
          <p v-if="loading" class="text-xs text-muted-foreground">正在读取…</p>
          <p v-else-if="!personas.length" class="text-xs text-muted-foreground">尚未配置人格。</p>
          <ul v-else class="grid grid-cols-1 gap-1">
            <li v-for="persona in personas" :key="persona.id" class="min-w-0">
              <button
                type="button"
                :class="[
                  'flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors',
                  persona.id === selectedId
                    ? 'bg-primary-soft font-semibold text-accent-foreground'
                    : 'text-foreground hover:bg-accent',
                ]"
                @click="selectPersona(persona.id, true)"
              >
                <span class="flex min-w-0 items-center gap-2">
                  <PersonaAvatar
                    :personas="personas"
                    :persona-id="persona.id"
                    :persona-name="persona.name || persona.id"
                    :status-persona="activePersona"
                    size="md"
                  />
                  <span class="min-w-0 truncate" :title="persona.name || persona.id">{{ persona.name || persona.id }}</span>
                </span>
                <span class="flex shrink-0 items-center gap-1">
                  <Badge v-if="hasDraft(persona.id)" variant="warning">有草稿</Badge>
                  <Badge v-if="persona.id === activePersona" variant="success">当前</Badge>
                </span>
              </button>
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <CardTitle class="min-w-0 [overflow-wrap:anywhere]">{{ selected ? (selected.name || selected.id) : '选择人格' }}</CardTitle>
            <div class="flex items-center gap-2">
              <Badge v-if="selected && selected.id === activePersona" variant="success">当前聊天人格</Badge>
              <Button v-if="selected" variant="ghost" size="sm" :disabled="saving || loadingPrompt || saveSubmitInFlightLocked" @click="reloadSelected">
                <Icon name="refresh" />重新读取
              </Button>
            </div>
          </div>
          <CardDescription v-if="selected" class="font-mono text-xs break-all">{{ selected.id }}</CardDescription>
        </CardHeader>
        <CardContent class="grid gap-4">
          <ConfirmBar
            v-if="reloadConfirm"
            tone="warning"
            message="放弃当前未保存的修改并重新读取已保存的人格配置？"
            confirm-label="放弃修改"
            cancel-label="取消"
            @confirm="performReload"
            @cancel="reloadConfirm = false"
          />
          <ConfirmBar
            v-if="deleteConfirm"
            tone="danger"
            :busy="targetDeleting"
            :message="
              '删除人格「' + (selected?.name || selected?.id || '') + '」？删除后无法在控制台撤销，已有聊天记录、记忆和人格原文文件都会保留。'
            "
            confirm-label="确认删除"
            cancel-label="取消"
            @confirm="performDelete"
            @cancel="deleteConfirm = false"
          />
          <div
            v-if="saveVerifyExhausted"
            class="flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning"
          >
            <span role="status" class="min-w-0 flex-1">上一笔已写入，但暂时无法核对最新配置。可先点击「重试核对」。</span>
            <Button id="persona-verify-retry" variant="outline" size="sm" :disabled="saving || saveSubmitInFlightLocked" @click="retryVerifySave">重试核对</Button>
          </div>
          <p v-if="hasDraft(selectedId)" role="status" class="text-xs leading-relaxed" :class="!canIdentifyReload || draftStorageFailed ? 'text-warning' : 'text-muted-foreground'">
            <template v-if="!canIdentifyReload">此浏览器无法识别刷新，请在离开或刷新前保存修改。</template>
            <template v-else-if="draftStorageFailed">浏览器临时存储不可用，整页刷新会丢失未保存的修改。</template>
            <template v-else>刷新后可在本标签页恢复草稿。关闭标签页前请先保存。</template>
          </p>
          <p v-if="targetDeleting && !deleteConfirm" class="text-xs text-muted-foreground">正在删除人格「{{ selected?.name || selected?.id || '' }}」…</p>
          <p v-if="loadingPrompt" class="text-xs text-muted-foreground">正在读取人格正文…</p>
          <p v-else-if="selected && !promptReady" class="text-xs text-muted-foreground">尚未读取到所选人格的正文，保存暂不可用；请点击「重新读取」。</p>
          <template v-else-if="selected">
            <Alert v-if="needsFieldReview" tone="warning" class="mb-1">
              <p class="break-all">列表中的名称为「{{ selected.name }}」，模型为「{{ selected.model || '跟随默认对话模型' }}」。请核对下方输入，或点「重新读取」放弃草稿。</p>
              <Button class="mt-2" variant="outline" size="sm" @click="keepUnconfirmedFields">保留表单继续编辑</Button>
            </Alert>
            <Alert v-if="formOutdated" tone="warning" class="mb-1">
              列表中的人格名称或模型已更新，与当前表单不一致；保存时会提示冲突，请点击「重新读取」载入最新配置。
            </Alert>
            <div class="flex flex-wrap items-center gap-4">
              <label class="block shrink-0 cursor-pointer" title="点击更换头像">
                <img
                  :src="editorAvatarSrc"
                  alt="人设头像"
                  class="size-[76px] rounded-full border border-border object-cover shadow-sm"
                  :class="editorAvatarIsDefault ? 'bg-[#957f8f] object-contain' : ''"
                  @error="onEditorAvatarError"
                />
                <input
                  type="file"
                  accept="image/*"
                  class="sr-only"
                  aria-label="更换人格头像"
                  :disabled="saving || targetDeleting"
                  @change="onAvatarPicked"
                />
              </label>
              <div class="grid min-w-0 flex-1 gap-1">
                <span class="text-[13px] font-medium">头像</span>
                <p class="text-xs leading-relaxed text-muted-foreground">
                  支持 JPG / PNG / WebP / GIF，自动裁剪为 {{ AVATAR_WIDTH }}×{{ AVATAR_HEIGHT }} PNG；未设置时显示默认头像。
                </p>
                <p v-if="avatarProcessing" role="status" class="text-xs text-muted-foreground">头像处理中，请稍候…</p>
                <p v-if="avatarError" role="alert" class="text-xs text-destructive">{{ avatarError }}</p>
                <Button
                  v-if="hasAvatar"
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="w-fit px-0 text-destructive"
                  :disabled="saving || targetDeleting"
                  @click="removeAvatar"
                >
                  移除头像
                </Button>
              </div>
            </div>
            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div class="grid gap-1.5">
                <label for="edit-persona-name" class="text-[13px] font-medium">人格名称</label>
                <Input id="edit-persona-name" v-model="editName" maxlength="100" :disabled="saving || targetDeleting" placeholder="例如：写作助手" />
              </div>
              <div class="grid gap-1.5">
                <label for="edit-persona-model" class="text-[13px] font-medium">专属对话模型</label>
                <Select id="edit-persona-model" v-model="editModel" :disabled="saving || targetDeleting" :options="editModelOptions" />
              </div>
            </div>
            <div class="grid gap-1.5">
              <label for="edit-persona-prompt" class="text-[13px] font-medium">人格内容（系统提示词）</label>
              <Textarea
                id="edit-persona-prompt"
                v-model="prompt"
                :rows="14"
                :disabled="saving || targetDeleting"
                placeholder="填写人格系统提示词…"
                class="font-mono text-xs leading-relaxed"
              />
            </div>
          </template>
          <p v-else class="text-xs text-muted-foreground">从左侧选择一个人格开始编辑。</p>
        </CardContent>
        <CardFooter v-if="selected" class="flex-wrap justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[11px] text-muted-foreground">
              {{ avatarProcessing ? '头像处理中…' : dirty ? '有未保存的修改' : selected.id === activePersona ? '已保存 · 当前聊天正在使用' : '已保存 · 尚未指定为聊天人格' }}
            </span>
            <Button
              v-if="selected.id === activePersona"
              variant="outline"
              size="sm"
              :disabled="saving || testingSession || dirty"
              @click="startTestSession"
            >
              <Icon name="chat" />{{ testingSession ? '开启中…' : '新会话测试' }}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              class="text-destructive hover:text-destructive dark:text-rose-300 dark:hover:text-rose-200 dark:disabled:opacity-75"
              :disabled="saving || targetDeleting || dirty || !promptReady || selected.id === activePersona || personas.length <= 1"
              @click="requestDeleteSelected"
            >
              <Icon name="trash" />{{ targetDeleting ? '删除中…' : '删除人格' }}
            </Button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" :disabled="saving || targetDeleting || avatarProcessing || !dirty || !promptReady || needsFieldReview || saveVerifyPending || saveSubmitInFlightLocked" @click="saveSelected(false)">
              <Icon name="check" />{{ saving ? '保存中…' : '保存' }}
            </Button>
            <Button
              size="sm"
              :disabled="saving || targetDeleting || avatarProcessing || !promptReady || needsFieldReview || saveVerifyPending || saveSubmitInFlightLocked || (!dirty && selected.id === activePersona)"
              @click="saveSelected(true)"
            >
              <Icon name="spark" />{{ selected.id === activePersona ? '保存并保持启用' : '保存并启用' }}
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  </div>

  <!-- 人格导入 / 导出对话框：每次确认都由主干按次授权，不复用上次授权 -->
  <dialog
    v-if="transferOpen"
    :ref="setTransferDialog"
    id="persona-transfer-dialog"
    class="fixed inset-0 m-0 h-full max-h-none w-full max-w-none items-center justify-center overflow-y-auto bg-foreground/30 p-4 text-foreground backdrop-blur-[2px] open:flex backdrop:bg-transparent"
    aria-modal="true"
    aria-labelledby="transfer-title"
    @cancel.prevent="dismissTransfer"
    @keydown="onTransferKeydown"
    @click.self="dismissTransfer"
  >
    <div
      class="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-lg"
    >
      <div class="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <h2 id="transfer-title" tabindex="-1" class="text-base font-semibold">{{ transferHeading }}</h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="关闭对话框"
          :disabled="transferConfirming"
          @click="dismissTransfer"
        >
          <Icon name="plus" class="rotate-45" />
        </Button>
      </div>
      <div class="scroll-compact flex-1 overflow-y-auto px-5 py-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
        <Alert v-if="transferError" tone="danger" role="alert" class="mb-3">{{ transferError }}</Alert>
        <p v-if="transferLoading" class="text-xs text-muted-foreground">正在读取可用插件…</p>
        <template v-else-if="transferStep === 'choose'">
          <template v-if="transferDirections.length === 0">
            <p class="text-xs text-muted-foreground">暂无可用插件。请先安装并启用支持人格导入或导出的插件。</p>
          </template>
          <div v-else class="flex flex-col gap-3">
            <div v-if="transferDirections.length > 1" class="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                :variant="transferDirection === 'import' ? 'default' : 'outline'"
                :aria-pressed="transferDirection === 'import'"
                :disabled="transferBusy || transferConfirming"
                @click="setTransferDirection('import')"
              >导入</Button>
              <Button
                type="button"
                size="sm"
                :variant="transferDirection === 'export' ? 'default' : 'outline'"
                :aria-pressed="transferDirection === 'export'"
                :disabled="transferBusy || transferConfirming"
                @click="setTransferDirection('export')"
              >导出</Button>
            </div>
            <div class="grid gap-1.5">
              <label for="transfer-plugin" class="text-[13px] font-medium">
                {{ transferDirection === 'export' ? '接收插件' : '解析插件' }}
              </label>
              <Select id="transfer-plugin" v-model="transferPluginId" :disabled="transferBusy || transferConfirming" :options="namedOptions(transferPluginsForView)" />
            </div>
            <template v-if="transferDirection === 'export'">
              <div class="grid gap-1.5">
                <label for="transfer-persona" class="text-[13px] font-medium">已保存的人格</label>
                <Select id="transfer-persona" v-model="transferPersonaId" :disabled="transferBusy || transferConfirming" :options="namedOptions(personas)" />
              </div>
              <fieldset class="flex flex-col gap-1.5">
                <legend class="text-[13px] font-medium">本次导出的内容</legend>
                <label class="flex items-center gap-2 text-xs">
                  <input
                    v-model="transferExportName"
                    type="checkbox"
                    class="size-4 accent-[var(--color-primary)]"
                    :disabled="transferBusy || transferConfirming"
                  />
                  人格名称
                </label>
                <label class="flex items-center gap-2 text-xs">
                  <input
                    v-model="transferExportPrompt"
                    type="checkbox"
                    class="size-4 accent-[var(--color-primary)]"
                    :disabled="transferBusy || transferConfirming"
                  />
                  完整人格提示词
                </label>
                <p class="text-[11px] leading-normal text-muted-foreground">
                  默认只导出已保存的人格名称。勾选完整人格提示词后，插件也会收到已保存的完整原文。
                </p>
              </fieldset>
            </template>
            <template v-else>
              <div class="grid gap-1.5">
                <label for="transfer-file" class="text-[13px] font-medium">人格文件</label>
                <input
                  id="transfer-file"
                  type="file"
                  class="block w-full text-xs text-muted-foreground file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-input file:bg-card file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
                  :disabled="transferBusy || transferConfirming"
                  @change="onTransferFileChange"
                />
                <p class="text-[11px] leading-normal text-muted-foreground">
                  文件不超过 4 MiB。点击「解析文件」后，所选插件会收到整个文件。请仅使用你信任的插件。
                </p>
                <p v-if="transferFileName" class="text-[11px] leading-normal text-muted-foreground">已选择：{{ transferFileName }}</p>
              </div>
            </template>
          </div>
          <details class="mt-4 text-xs text-muted-foreground">
            <summary class="cursor-pointer select-none font-medium text-foreground">最近的授权记录</summary>
            <ul v-if="transferRecords.length" class="mt-2 flex flex-col gap-1.5">
              <li v-for="(record, index) in transferRecords" :key="record.at + '-' + index">
                <span class="font-medium text-foreground">
                  {{ record.action === 'import' ? '导入' : '导出' }}{{ transferRecordPersona(record) }} · {{ record.result }}
                </span>
                <span class="block text-[11px] text-muted-foreground">{{ record.plugin }} · {{ transferTime(record.at) }}</span>
              </li>
            </ul>
            <p v-else class="mt-2 text-[11px]">暂无记录</p>
          </details>
        </template>
        <template v-else-if="transferStep === 'edit'">
          <div class="flex flex-col gap-3">
            <p class="text-xs text-muted-foreground">
              来源插件
              <strong class="text-foreground">{{ transferSelectedPlugin?.name || transferSelectedPlugin?.id }}<span v-if="transferSelectedPlugin?.name && transferSelectedPlugin.name !== transferSelectedPlugin.id"> · {{ transferSelectedPlugin.id }}</span></strong>
            </p>
            <div class="grid gap-1.5">
              <label for="transfer-import-name" class="text-[13px] font-medium">人格名称</label>
              <Input
                id="transfer-import-name"
                v-model="transferImportName"
                maxlength="100"
                :disabled="transferBusy || transferConfirming"
              />
            </div>
            <div class="grid gap-1.5">
              <label for="transfer-import-prompt" class="text-[13px] font-medium">完整人格提示词</label>
              <Textarea
                id="transfer-import-prompt"
                v-model="transferImportPrompt"
                :rows="8"
                class="font-mono text-xs leading-relaxed"
                :disabled="transferBusy || transferConfirming"
              />
            </div>
            <p class="text-[11px] leading-normal text-muted-foreground">
              请检查文件里的指令。修改不会发回插件，请在开始解析后的两分钟内完成确认。
            </p>
          </div>
        </template>
        <template v-else>
          <div class="flex flex-col gap-3">
            <p class="text-xs text-muted-foreground">
              {{ transferReviewExporting ? '接收插件' : '来源插件' }}
              <strong class="text-foreground">{{ transferSelectedPlugin?.name || transferSelectedPlugin?.id }}<span v-if="transferSelectedPlugin?.name && transferSelectedPlugin.name !== transferSelectedPlugin.id"> · {{ transferSelectedPlugin.id }}</span></strong>
            </p>
            <p v-if="transferReviewExporting" class="text-xs leading-relaxed text-muted-foreground">
              仅导出已勾选字段的已保存版本，不含未保存的修改。如果其他窗口正在刷新，请先取消并核对。
            </p>
            <div class="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs">
              <span class="text-muted-foreground">{{ transferReviewNameMode }}</span>
              <strong class="break-all">{{ transferReviewName }}</strong>
            </div>
            <div
              v-if="transferReviewShowPrompt"
              class="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs"
            >
              <span class="text-muted-foreground">完整人格提示词</span>
              <pre class="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">{{ transferReviewPrompt }}</pre>
            </div>
            <p class="text-[11px] leading-normal text-muted-foreground">{{ transferReviewNote }}</p>
          </div>
        </template>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
        <Button
          v-if="transferStep !== 'choose'"
          type="button"
          variant="ghost"
          size="sm"
          :disabled="transferBusy || transferConfirming"
          @click="backToTransferChoose"
        >重新选择</Button>
        <Button
          id="transfer-cancel"
          type="button"
          variant="outline"
          size="sm"
          :disabled="transferConfirming"
          @click="dismissTransfer"
        >取消</Button>
        <Button
          v-if="!transferLoading && transferDirections.length > 0"
          type="button"
          size="sm"
          :disabled="transferBusy || transferConfirming"
          @click="nextTransfer"
        >{{ transferNextLabel }}</Button>
      </div>
    </div>
  </dialog>
</template>
