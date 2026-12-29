/** Host-side model, storage schema, and the agent/pre-step waterfall handler. */

import { randomUUID } from 'node:crypto'
import {
  DEFAULT_POPOVER_HEIGHT,
  DEFAULT_POPOVER_WIDTH,
  DEFAULT_BADGE_STYLE,
  DEFAULT_DISPLAY_MODE,
  DEFAULT_EDITOR_HEIGHT,
  BADGE_STYLES,
  DISPLAY_MODES,
  SCOPES,
  defaultSelectedPresetIds,
  effectiveSelectedPresets,
  injectIntoUserMessage,
  isValidGlobalRecord,
  isValidPopoverHeight,
  isValidPopoverWidth,
  isValidPresetRecord,
  isValidSelectionRecord,
  normalizeEditorHeight,
  normalizePopoverHeight,
  normalizePopoverWidth,
  presetsForScope,
  sortPresets,
  validatePresetFields,
} from './core.js'

export const DOMAIN_NAME = 'content_prefix'
export const DOMAIN_VERSION = 1

export class ContentPrefixError extends Error {
  /** @param {string} code @param {string} message @param {Record<string, unknown>} [details] */
  constructor(code, message, details) {
    super(message)
    this.name = 'ContentPrefixError'
    this.code = code
    this.details = details
  }
}

function parseWith(validate, name) {
  return {
    /** @param {unknown} value */
    parse(value) {
      if (!validate(value)) {
        throw new ContentPrefixError('invalid-record', `Invalid ${name} record.`)
      }
      return value
    },
    /** @param {unknown} value */
    safeParse(value) {
      if (validate(value)) return { success: true, data: value }
      return { success: false }
    },
  }
}

const presetSchema = parseWith(isValidPresetRecord, 'preset')
const selectionSchema = parseWith(isValidSelectionRecord, 'selection')
const globalSchema = parseWith(isValidGlobalRecord, 'settings')

/**
 * Storage-domain declaration. The Host provides the Zod-compatible parse surface
 * directly so this plain-JS package has no extra runtime dependency.
 */
export const contentPrefixDomainSpec = {
  name: DOMAIN_NAME,
  version: DOMAIN_VERSION,
  tables: {
    presets: { valueSchema: presetSchema },
    sessions: { valueSchema: selectionSchema },
  },
  global: {
    schema: globalSchema,
    initial: {
      displayMode: DEFAULT_DISPLAY_MODE,
      badgeStyle: DEFAULT_BADGE_STYLE,
      popoverHeight: DEFAULT_POPOVER_HEIGHT,
      popoverWidth: DEFAULT_POPOVER_WIDTH,
    },
  },
}

function invalid(message, details) {
  return new ContentPrefixError('invalid-request', message, details)
}

function ensureString(value, name) {
  if (typeof value !== 'string' || value === '') throw invalid(`${name} 不能为空。`, { field: name })
  return value
}

function ensureScopeAndWorkspace(scope, workspaceId) {
  if (!SCOPES.includes(scope)) throw invalid('作用域无效。', { field: 'scope' })
  if (scope === 'project') return ensureString(workspaceId, 'workspaceId')
  return null
}

/**
 * Build the Host data model. All writes are serialized, so a reorder or delete
 * cannot interleave with a field edit or a session-selection update.
 * @param {{ domain: any, getWorkspaceRegistry?: () => any, createId?: () => string }} options
 */
export function createContentHost(options) {
  const {
    domain,
    getWorkspaceRegistry = () => undefined,
    createId = () => `preset-${randomUUID()}`,
  } = options
  if (!domain || typeof domain.table !== 'function' || !domain.global) {
    throw new TypeError('createContentHost requires an opened content_prefix domain')
  }
  const presetsTable = domain.table('presets')
  const sessionsTable = domain.table('sessions')
  const pendingBlankSessions = new Set()
  let writeTail = Promise.resolve()

  /** @template T @param {() => Promise<T> | T} task @returns {Promise<T>} */
  function serialized(task) {
    const next = writeTail.then(task, task)
    writeTail = next.then(() => undefined, () => undefined)
    return next
  }

  function listPresets() {
    return [...presetsTable.entries()].map(([, preset]) => preset)
  }

  /** @param {string} sessionId */
  function selectionOf(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return []
    if (pendingBlankSessions.has(sessionId)) return defaultSelectedPresetIds(listPresets())
    return sessionsTable.get(sessionId)?.selectedIds ?? []
  }

  /** @param {string} sessionId */
  function trackBlankSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return false
    if (sessionsTable.get(sessionId) || pendingBlankSessions.has(sessionId)) return false
    pendingBlankSessions.add(sessionId)
    return true
  }

  /** @param {string} sessionId */
  function finalizeBlankSession(sessionId) {
    return serialized(async () => {
      if (!pendingBlankSessions.has(sessionId)) return
      const selectedIds = selectionOf(sessionId)
      if (sessionsTable.get(sessionId)) {
        await sessionsTable.update(sessionId, () => ({ selectedIds }))
      } else {
        await sessionsTable.put(sessionId, { selectedIds })
      }
      pendingBlankSessions.delete(sessionId)
    })
  }

  /** @param {string | undefined} sessionId */
  function snapshot(sessionId) {
    const sorted = sortPresets(listPresets())
    const ordered = [
      ...sorted.filter(preset => preset.scope === 'global'),
      ...sorted.filter(preset => preset.scope === 'project'),
    ]
    const global = domain.global.get()
    return {
      presets: ordered,
      displayMode: global.displayMode,
      badgeStyle: BADGE_STYLES.includes(global.badgeStyle) ? global.badgeStyle : DEFAULT_BADGE_STYLE,
      popoverHeight: normalizePopoverHeight(global.popoverHeight),
      popoverWidth: normalizePopoverWidth(global.popoverWidth),
      selectedIds: selectionOf(sessionId ?? ''),
    }
  }

  /** @param {string} sessionId */
  function resolveWorkspaceId(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return null
    let registry
    try {
      registry = getWorkspaceRegistry()
      if (!registry || typeof registry.list !== 'function') return null
      const matches = registry.list().filter(workspace =>
        Array.isArray(workspace?.sessionIds) && workspace.sessionIds.includes(sessionId))
      if (matches.length !== 1) return null
      const workspace = matches[0]
      const workspaceId = typeof workspace?.id === 'string' && workspace.id !== ''
        ? workspace.id
        : workspace?.workspaceId
      return typeof workspaceId === 'string' && workspaceId !== '' ? workspaceId : null
    } catch {
      return null
    }
  }

  /** @param {string} sessionId */
  function effectiveSelected(sessionId) {
    return effectiveSelectedPresets(
      listPresets(),
      selectionOf(sessionId),
      resolveWorkspaceId(sessionId),
    )
  }

  /** @param {string} sessionId */
  function usablePresetIds(sessionId) {
    const presets = listPresets()
    const workspaceId = resolveWorkspaceId(sessionId)
    return [
      ...presetsForScope(presets, 'global', workspaceId),
      ...presetsForScope(presets, 'project', workspaceId),
    ].map(preset => preset.id)
  }

  /** @param {string} scope @param {string | null} workspaceId */
  function nextOrder(scope, workspaceId) {
    const ordered = presetsForScope(listPresets(), scope, workspaceId, { includeDisabled: true })
    return ordered.reduce((highest, preset) => Math.max(highest, preset.order), -1) + 1
  }

  /** @param {any} action */
  function addPreset(action) {
    return serialized(async () => {
      const scope = action.scope
      const workspaceId = ensureScopeAndWorkspace(scope, action.workspaceId)
      const checks = validatePresetFields(action)
      if (!checks.ok) throw new ContentPrefixError(checks.code, checks.message, { field: checks.field })
      const id = createId()
      if (action.defaultSelected !== undefined && typeof action.defaultSelected !== 'boolean') {
        throw invalid('默认勾选状态无效。', { field: 'defaultSelected' })
      }
      const preset = {
        id,
        label: action.label,
        value: action.value,
        scope,
        workspaceId,
        enabled: action.enabled !== false,
        defaultSelected: action.defaultSelected === true,
        order: nextOrder(scope, workspaceId),
        editorHeight: normalizeEditorHeight(action.editorHeight ?? DEFAULT_EDITOR_HEIGHT),
      }
      if (!isValidPresetRecord(preset)) throw invalid('预置数据无效。')
      await presetsTable.put(id, preset)
      return { ...snapshot(action.sessionId), createdId: id }
    })
  }

  /** @param {any} action */
  function updatePreset(action) {
    return serialized(async () => {
      const id = ensureString(action.id, 'id')
      const current = presetsTable.get(id)
      if (!current) throw new ContentPrefixError('preset-not-found', '预置不存在。')
      const changes = action.changes
      if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
        throw invalid('修改内容无效。')
      }
      const allowed = new Set(['label', 'value', 'enabled', 'defaultSelected', 'editorHeight'])
      if (Object.keys(changes).some(key => !allowed.has(key))) {
        throw invalid('包含不支持的预置字段。')
      }
      const next = { ...current }
      if ('label' in changes) next.label = changes.label
      if ('value' in changes) next.value = changes.value
      if ('enabled' in changes) {
        if (typeof changes.enabled !== 'boolean') throw invalid('启用状态无效。', { field: 'enabled' })
        next.enabled = changes.enabled
      }
      if ('defaultSelected' in changes) {
        if (typeof changes.defaultSelected !== 'boolean') {
          throw invalid('默认勾选状态无效。', { field: 'defaultSelected' })
        }
        next.defaultSelected = changes.defaultSelected
      }
      if ('editorHeight' in changes) {
        if (typeof changes.editorHeight !== 'number' || !Number.isFinite(changes.editorHeight)) {
          throw invalid('输入框高度无效。', { field: 'editorHeight' })
        }
        next.editorHeight = normalizeEditorHeight(changes.editorHeight)
      }
      const checks = validatePresetFields(next)
      if (!checks.ok) throw new ContentPrefixError(checks.code, checks.message, { field: checks.field })
      if (!isValidPresetRecord(next)) throw invalid('预置数据无效。')
      await presetsTable.put(id, next)
      return snapshot(action.sessionId)
    })
  }

  /** @param {string} id */
  function deletePreset(id) {
    return serialized(async () => {
      const presetId = ensureString(id, 'id')
      await presetsTable.delete(presetId)
      for (const [sessionId, record] of sessionsTable.entries()) {
        if (!record.selectedIds.includes(presetId)) continue
        await sessionsTable.update(sessionId, current => ({
          selectedIds: current.selectedIds.filter(selectedId => selectedId !== presetId),
        }))
      }
      return { presets: sortPresets(listPresets()) }
    })
  }

  /** @param {any} action */
  function reorderPresets(action) {
    return serialized(async () => {
      const scope = action.scope
      const workspaceId = ensureScopeAndWorkspace(scope, action.workspaceId)
      const ids = action.ids
      if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) {
        throw invalid('排序列表无效。', { field: 'ids' })
      }
      const current = presetsForScope(listPresets(), scope, workspaceId, { includeDisabled: true })
      const expected = new Set(current.map(preset => preset.id))
      const given = new Set(ids)
      if (ids.length !== expected.size || given.size !== expected.size || [...given].some(id => !expected.has(id))) {
        throw invalid('排序列表与当前作用域的预置不一致。', { field: 'ids' })
      }
      for (let index = 0; index < ids.length; index += 1) {
        const id = ids[index]
        await presetsTable.update(id, preset => ({ ...preset, order: index }))
      }
      return snapshot(action.sessionId)
    })
  }

  /** @param {any} action */
  function setSelected(action) {
    return serialized(async () => {
      const sessionId = ensureString(action.sessionId, 'sessionId')
      const presetId = ensureString(action.presetId, 'presetId')
      if (typeof action.selected !== 'boolean') throw invalid('选中状态无效。', { field: 'selected' })
      if (action.selected && !presetsTable.get(presetId)) {
        throw new ContentPrefixError('preset-not-found', '预置不存在。')
      }
      const current = selectionOf(sessionId)
      const next = action.selected
        ? [...new Set([...current, presetId])]
        : current.filter(id => id !== presetId)
      next.sort()
      if (sessionsTable.get(sessionId)) {
        await sessionsTable.update(sessionId, () => ({ selectedIds: next }))
      } else {
        await sessionsTable.put(sessionId, { selectedIds: next })
      }
      pendingBlankSessions.delete(sessionId)
      return snapshot(sessionId)
    })
  }

  /** @param {any} action */
  function setAllSelected(action) {
    return serialized(async () => {
      const sessionId = ensureString(action.sessionId, 'sessionId')
      if (typeof action.selected !== 'boolean') throw invalid('选中状态无效。', { field: 'selected' })
      const usableIds = usablePresetIds(sessionId)
      const current = selectionOf(sessionId)
      const next = action.selected
        ? [...new Set([...current, ...usableIds])]
        : current.filter(id => !usableIds.includes(id))
      next.sort()
      if (sessionsTable.get(sessionId)) {
        await sessionsTable.update(sessionId, () => ({ selectedIds: next }))
      } else {
        await sessionsTable.put(sessionId, { selectedIds: next })
      }
      pendingBlankSessions.delete(sessionId)
      return snapshot(sessionId)
    })
  }

  /** @param {string} mode */
  function setDisplayMode(mode) {
    return serialized(async () => {
      if (!DISPLAY_MODES.includes(mode)) throw invalid('显示模式无效。', { field: 'mode' })
      await domain.global.set({ ...domain.global.get(), displayMode: mode })
      return { displayMode: mode }
    })
  }

  /** @param {string} style */
  function setBadgeStyle(style) {
    return serialized(async () => {
      if (!BADGE_STYLES.includes(style)) throw invalid('角标样式无效。', { field: 'style' })
      await domain.global.set({ ...domain.global.get(), badgeStyle: style })
      return { badgeStyle: style }
    })
  }

  /** @param {number} height */
  function setPopoverHeight(height) {
    return serialized(async () => {
      if (!isValidPopoverHeight(height)) throw invalid('弹窗高度无效。', { field: 'height' })
      await domain.global.set({ ...domain.global.get(), popoverHeight: height })
      return { popoverHeight: height }
    })
  }

  /** @param {number} width */
  function setPopoverWidth(width) {
    return serialized(async () => {
      if (!isValidPopoverWidth(width)) throw invalid('弹窗宽度无效。', { field: 'width' })
      await domain.global.set({ ...domain.global.get(), popoverWidth: width })
      return { popoverWidth: width }
    })
  }

  /** @param {number} width @param {number} height */
  function setPopoverSize(width, height) {
    return serialized(async () => {
      if (!isValidPopoverWidth(width)) throw invalid('弹窗宽度无效。', { field: 'width' })
      if (!isValidPopoverHeight(height)) throw invalid('弹窗高度无效。', { field: 'height' })
      await domain.global.set({ ...domain.global.get(), popoverWidth: width, popoverHeight: height })
      return { popoverWidth: width, popoverHeight: height }
    })
  }

  /** @param {any} operation */
  async function applyOperation(operation) {
    if (!operation || typeof operation !== 'object') throw invalid('请求无效。')
    switch (operation.type) {
      case 'addPreset':
        return addPreset(operation)
      case 'updatePreset':
        return updatePreset(operation)
      case 'deletePreset':
        await deletePreset(operation.id)
        return snapshot(operation.sessionId)
      case 'reorderPresets':
        return reorderPresets(operation)
      case 'setSelected':
        return setSelected(operation)
      case 'setAllSelected':
        return setAllSelected(operation)
      case 'setDisplayMode':
        await setDisplayMode(operation.mode)
        return snapshot(operation.sessionId)
      case 'setBadgeStyle':
        await setBadgeStyle(operation.style)
        return snapshot(operation.sessionId)
      case 'setPopoverHeight':
        await setPopoverHeight(operation.height)
        return snapshot(operation.sessionId)
      case 'setPopoverWidth':
        await setPopoverWidth(operation.width)
        return snapshot(operation.sessionId)
      case 'setPopoverSize':
        await setPopoverSize(operation.width, operation.height)
        return snapshot(operation.sessionId)
      default:
        throw invalid('未知操作。')
    }
  }

  return {
    domain,
    snapshot,
    listPresets,
    selectionOf,
    trackBlankSession,
    finalizeBlankSession,
    resolveWorkspaceId,
    effectiveSelected,
    applyOperation,
    idle: () => writeTail,
  }
}

/**
 * A default-selected preset applies only to ordinary, unseeded blank sessions.
 * @param {any} session
 * @param {{ blank?: boolean } | undefined} metadata
 */
export function isBlankOrdinarySession(session, metadata) {
  const header = session?.header
  return typeof session?.id === 'string'
    && session.id !== ''
    && header !== null
    && typeof header === 'object'
    && header.origin === undefined
    && header.isSeeded !== true
    && metadata?.blank === true
}

/**
 * @param {ReturnType<typeof createContentHost>} host
 * @param {{ warn?: (message: string, error: unknown) => void }} [logger]
 */
export function createPreStepHandler(host, logger = {}) {
  return async function contentPrefixPreStep(payload, next) {
    const decision = await next()
    if (decision?.kind !== 'enter') return decision
    const sessionId = payload?.agent?.id
    const claimed = new Set((Array.isArray(payload?.messages) ? payload.messages : []).map(message => message.id))
    if (typeof sessionId !== 'string' || claimed.size === 0) return decision
    const hasClaimedUser = decision.messages.some(message =>
      claimed.has(message.id) && message.source?.kind === 'user')
    if (!hasClaimedUser) return decision
    try {
      await host.finalizeBlankSession(sessionId)
    } catch (error) {
      logger.warn?.('content-prefix: could not freeze the new-session defaults; continuing with the pending selection', error)
    }
    let selected
    try {
      selected = host.effectiveSelected(sessionId)
    } catch (error) {
      logger.warn?.('content-prefix: could not read the selection; leaving messages unchanged', error)
      return decision
    }
    if (selected.length === 0) return decision
    let changed = false
    const messages = decision.messages.map(message => {
      if (!claimed.has(message.id) || message.source?.kind !== 'user') return message
      const nextMessage = injectIntoUserMessage(message, selected)
      if (nextMessage !== message) changed = true
      return nextMessage
    })
    return changed ? { ...decision, messages } : decision
  }
}
