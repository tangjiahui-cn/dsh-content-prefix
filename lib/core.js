/** Pure rules shared by the content-prefix Host and tests. */

export const MARKER_TAG = 'dsh-content-prefix-v1'
export const PREFIX_OPEN = `<${MARKER_TAG}>`
export const PREFIX_CLOSE = `</${MARKER_TAG}>`
export const PREFIX_SEPARATOR = '\n\n'

export const DISPLAY_MODES = Object.freeze(['collapsed', 'original'])
export const DEFAULT_DISPLAY_MODE = 'collapsed'
export const BADGE_STYLES = Object.freeze(['solid', 'outline', 'none'])
export const DEFAULT_BADGE_STYLE = 'solid'

export const DEFAULT_EDITOR_HEIGHT = 76
export const MIN_EDITOR_HEIGHT = 52
export const MAX_EDITOR_HEIGHT = 720

export const DEFAULT_POPOVER_HEIGHT = 500
export const MIN_POPOVER_HEIGHT = 200
export const MAX_POPOVER_HEIGHT = 800

export const DEFAULT_POPOVER_WIDTH = 338
export const MIN_POPOVER_WIDTH = 260
export const MAX_POPOVER_WIDTH = 800

export const SCOPES = Object.freeze(['global', 'project'])

/** @param {unknown} value */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** @param {unknown} value */
export function isNonEmptyText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * Validate the editable field types and the reserved-marker boundary.
 * Empty strings remain valid while a newly inserted row is being edited.
 * @param {{ label?: unknown, value?: unknown }} input
 * @returns {{ ok: true } | { ok: false, field: string, code: string, message: string }}
 */
export function validatePresetFields(input) {
  const label = input?.label
  const value = input?.value
  if (typeof label !== 'string') {
    return { ok: false, field: 'label', code: 'label-type', message: '名称必须是文本。' }
  }
  if (typeof value !== 'string') {
    return { ok: false, field: 'value', code: 'value-type', message: '内容必须是文本。' }
  }
  if (value.includes(PREFIX_OPEN) || value.includes(PREFIX_CLOSE)) {
    return {
      ok: false,
      field: 'value',
      code: 'reserved-marker',
      message: `内容不能包含保留标记 ${PREFIX_OPEN} 或 ${PREFIX_CLOSE}。`,
    }
  }
  return { ok: true }
}

/**
 * A row may be saved before both fields are filled. A non-empty title is enough
 * to make the row visible in the usage page.
 * @param {unknown} preset
 */
export function hasPresetTitle(preset) {
  return isRecord(preset) && validatePresetFields(preset).ok && isNonEmptyText(preset.label)
}

/**
 * A complete row has both fields; only complete rows contribute text.
 * @param {unknown} preset
 */
export function isCompletePreset(preset) {
  if (!isRecord(preset) || !validatePresetFields(preset).ok) return false
  return isNonEmptyText(preset.label) && isNonEmptyText(preset.value)
}

/** @param {unknown} value */
export function normalizeEditorHeight(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_EDITOR_HEIGHT
  return Math.max(MIN_EDITOR_HEIGHT, Math.min(MAX_EDITOR_HEIGHT, Math.round(value)))
}

/** @param {unknown} value */
export function isValidPopoverHeight(value) {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= MIN_POPOVER_HEIGHT
    && value <= MAX_POPOVER_HEIGHT
}

/** @param {unknown} value */
export function normalizePopoverHeight(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_POPOVER_HEIGHT
  return Math.max(MIN_POPOVER_HEIGHT, Math.min(MAX_POPOVER_HEIGHT, Math.round(value)))
}

/** @param {unknown} value */
export function isValidPopoverWidth(value) {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= MIN_POPOVER_WIDTH
    && value <= MAX_POPOVER_WIDTH
}

/** @param {unknown} value */
export function normalizePopoverWidth(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_POPOVER_WIDTH
  return Math.max(MIN_POPOVER_WIDTH, Math.min(MAX_POPOVER_WIDTH, Math.round(value)))
}

/**
 * Validate a complete stored preset record.
 * @param {unknown} input
 * @returns {boolean}
 */
export function isValidPresetRecord(input) {
  if (!isRecord(input)) return false
  if (typeof input.id !== 'string' || input.id === '') return false
  if (!validatePresetFields(input).ok) return false
  if (!SCOPES.includes(input.scope)) return false
  if (input.scope === 'global') {
    if (input.workspaceId !== null && input.workspaceId !== undefined) return false
  } else if (typeof input.workspaceId !== 'string' || input.workspaceId === '') {
    return false
  }
  if (typeof input.enabled !== 'boolean') return false
  if (input.defaultSelected !== undefined && typeof input.defaultSelected !== 'boolean') return false
  if (!Number.isFinite(input.order) || input.order < 0) return false
  if (
    typeof input.editorHeight !== 'number'
    || !Number.isFinite(input.editorHeight)
    || input.editorHeight < MIN_EDITOR_HEIGHT
    || input.editorHeight > MAX_EDITOR_HEIGHT
  ) return false
  return true
}

/** @param {unknown} value */
export function isValidSelectionRecord(value) {
  return isRecord(value)
    && Array.isArray(value.selectedIds)
    && value.selectedIds.every(id => typeof id === 'string' && id !== '')
}

/** @param {unknown} value */
export function isValidGlobalRecord(value) {
  return isRecord(value)
    && DISPLAY_MODES.includes(value.displayMode)
    && (value.badgeStyle === undefined || BADGE_STYLES.includes(value.badgeStyle))
    && (value.popoverHeight === undefined || isValidPopoverHeight(value.popoverHeight))
    && (value.popoverWidth === undefined || isValidPopoverWidth(value.popoverWidth))
}

/** @param {number} left @param {number} right */
function byOrderThenLabel(left, right) {
  if (left.order !== right.order) return left.order - right.order
  const byLabel = String(left.label).localeCompare(String(right.label))
  if (byLabel !== 0) return byLabel
  return String(left.id).localeCompare(String(right.id))
}

/** @param {Array<any>} presets */
export function sortPresets(presets) {
  return [...presets].sort(byOrderThenLabel)
}

/** @param {any} preset @param {'global' | 'project'} scope @param {string | null | undefined} workspaceId */
export function belongsToScope(preset, scope, workspaceId) {
  if (preset.scope !== scope) return false
  if (scope === 'global') return true
  return typeof workspaceId === 'string' && workspaceId !== '' && preset.workspaceId === workspaceId
}

/**
 * @param {Array<any>} presets
 * @param {'global' | 'project'} scope
 * @param {string | null | undefined} workspaceId
 * @param {{ includeDisabled?: boolean }} [options]
 */
export function presetsForScope(presets, scope, workspaceId, options = {}) {
  return sortPresets(presets.filter(preset =>
    belongsToScope(preset, scope, workspaceId)
    && (options.includeDisabled === true || (preset.enabled && hasPresetTitle(preset)))))
}

/** @param {Array<any>} presets */
export function defaultSelectedPresetIds(presets) {
  return presets.filter(preset => preset.defaultSelected === true).map(preset => preset.id)
}

/** @param {Array<any>} presets @param {Iterable<string>} selectedIds @param {string | null | undefined} workspaceId */
export function effectiveSelectedPresets(presets, selectedIds, workspaceId) {
  const selected = new Set(selectedIds)
  const usable = presets.filter(preset =>
    preset.enabled
    && hasPresetTitle(preset)
    && selected.has(preset.id)
    && (preset.scope === 'global' || (
      preset.scope === 'project'
      && typeof workspaceId === 'string'
      && workspaceId !== ''
      && preset.workspaceId === workspaceId
    )))
  return [
    ...sortPresets(usable.filter(preset => preset.scope === 'global')),
    ...sortPresets(usable.filter(preset => preset.scope === 'project')),
  ]
}

/** @param {Array<any>} presets */
export function buildPrefixBlock(presets) {
  const usable = presets.filter(preset => isNonEmptyText(preset.value))
  if (usable.length === 0) return ''
  return `${PREFIX_OPEN}${usable.map(preset => preset.value).join(PREFIX_SEPARATOR)}${PREFIX_CLOSE}`
}

/** @param {string} original @param {Array<any>} presets */
export function injectText(original, presets) {
  const block = buildPrefixBlock(presets)
  if (block === '') return original
  return `${block}${PREFIX_SEPARATOR}${original}`
}

/**
 * Put the marker immediately before the first textual block without touching attachments.
 * @param {readonly any[]} content
 * @param {Array<any>} presets
 * @returns {readonly any[]}
 */
export function injectContent(content, presets) {
  if (presets.length === 0 || !Array.isArray(content)) return content
  const block = buildPrefixBlock(presets)
  if (block === '') return content
  const textIndex = content.findIndex(block => block?.type === 'text' && typeof block.text === 'string')
  if (textIndex === -1) {
    return [{ type: 'text', text: block }, ...content]
  }
  return content.map((block, index) => index === textIndex
    ? { ...block, text: injectText(block.text, presets) }
    : block)
}

/**
 * @param {any} message
 * @param {Array<any>} presets
 */
export function injectIntoUserMessage(message, presets) {
  if (message?.role !== 'user' || message?.source?.kind !== 'user') return message
  if (presets.length === 0) return message
  const content = injectContent(message.content, presets)
  if (content === message.content) return message
  return { ...message, content }
}

/**
 * Parse exactly one prefix pair at offset zero. The trailing two-line separator, when
 * present, belongs to the matched node so a renderer can preserve original spacing.
 * @param {string} text
 * @returns {{ content: string, separator: string, end: number } | null}
 */
export function parsePrefixedText(text) {
  if (typeof text !== 'string' || !text.startsWith(PREFIX_OPEN)) return null
  const closeIndex = text.indexOf(PREFIX_CLOSE, PREFIX_OPEN.length)
  if (closeIndex === -1) return null
  let end = closeIndex + PREFIX_CLOSE.length
  let separator = ''
  if (text.startsWith('\n\n', end)) {
    separator = '\n\n'
    end += 2
  } else if (text.startsWith('\r\n\r\n', end)) {
    separator = '\r\n\r\n'
    end += 4
  }
  return {
    content: text.slice(PREFIX_OPEN.length, closeIndex),
    separator,
    end,
  }
}

/**
 * Resolve one session to the single Workspace that accounts for it.
 * @param {readonly any[]} workspaces
 * @param {string} sessionId
 * @returns {{ workspaceId: string, title: string } | null}
 */
export function resolveProjectFromWorkspaces(workspaces, sessionId) {
  if (!Array.isArray(workspaces) || typeof sessionId !== 'string' || sessionId === '') return null
  const matches = workspaces.filter(workspace =>
    Array.isArray(workspace?.sessionIds) && workspace.sessionIds.includes(sessionId))
  if (matches.length !== 1) return null
  const workspace = matches[0]
  return {
    workspaceId: workspace.workspaceId,
    title: typeof workspace.title === 'string' && workspace.title !== ''
      ? workspace.title
      : workspace.path,
  }
}

/** @param {readonly string[]} ids @param {string} id @param {-1 | 1} direction */
export function moveId(ids, id, direction) {
  const index = ids.indexOf(id)
  const target = index + direction
  if (index === -1 || target < 0 || target >= ids.length) return [...ids]
  const next = [...ids]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

/** @param {readonly string[]} ids @param {string} sourceId @param {string} targetId */
export function reorderIds(ids, sourceId, targetId) {
  if (sourceId === targetId) return [...ids]
  const sourceIndex = ids.indexOf(sourceId)
  const targetIndex = ids.indexOf(targetId)
  if (sourceIndex === -1 || targetIndex === -1) return [...ids]
  const next = ids.filter(id => id !== sourceId)
  next.splice(targetIndex, 0, sourceId)
  return next
}
