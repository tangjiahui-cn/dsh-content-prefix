window.__ModuleLoader__.load({
  id: 'dsh-content-prefix',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const {
      useCallback,
      useEffect,
      useLayoutEffect,
      useMemo,
      useRef,
      useState,
    } = React

    const PREFIX_OPEN = '<dsh-content-prefix-v1>'
    const PREFIX_CLOSE = '</dsh-content-prefix-v1>'
    const EMPTY = []
    const STATE_PATH = '/plugins/dsh-content-prefix/state'
    const MUTATE_PATH = '/plugins/dsh-content-prefix/mutate'
    const DEFAULT_POPOVER_HEIGHT = 500
    const MIN_POPOVER_HEIGHT = 200
    const MAX_POPOVER_HEIGHT = 800
    const DEFAULT_POPOVER_WIDTH = 338
    const MIN_POPOVER_WIDTH = 260
    const MAX_POPOVER_WIDTH = 800
    const POPOVER_RENDER_MIN_HEIGHT = 96
    const POPOVER_VIEWPORT_MARGIN = 12
    const POPOVER_ANCHOR_GAP = 8
    const BADGE_STYLES = ['solid', 'outline', 'none']
    const DEFAULT_BADGE_STYLE = 'solid'

    function isNonEmptyText(value) {
      return typeof value === 'string' && value.trim() !== ''
    }

    function validatePresetFields(input) {
      if (typeof input?.label !== 'string') return { ok: false, message: '名称必须是文本。' }
      if (typeof input?.value !== 'string') return { ok: false, message: '内容必须是文本。' }
      if (input.value.includes(PREFIX_OPEN) || input.value.includes(PREFIX_CLOSE)) {
        return { ok: false, message: `内容不能包含保留标记 ${PREFIX_OPEN} 或 ${PREFIX_CLOSE}。` }
      }
      return { ok: true }
    }

    function hasPresetTitle(preset) {
      return preset !== null && typeof preset === 'object'
        && validatePresetFields(preset).ok
        && isNonEmptyText(preset.label)
    }

    function comparePresets(left, right) {
      if (left.order !== right.order) return left.order - right.order
      const byLabel = String(left.label).localeCompare(String(right.label))
      if (byLabel !== 0) return byLabel
      return String(left.id).localeCompare(String(right.id))
    }

    function sortPresets(presets) {
      return [...presets].sort(comparePresets)
    }

    function belongsToScope(preset, scope, workspaceId) {
      if (preset.scope !== scope) return false
      if (scope === 'global') return true
      return typeof workspaceId === 'string' && workspaceId !== '' && preset.workspaceId === workspaceId
    }

    function presetsForScope(presets, scope, workspaceId, includeDisabled) {
      return sortPresets(presets.filter(preset =>
        belongsToScope(preset, scope, workspaceId)
        && (includeDisabled === true || (preset.enabled && hasPresetTitle(preset)))))
    }

    function effectiveSelected(presets, selectedIds, workspaceId) {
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

    function parsePrefixedText(text) {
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
      return { content: text.slice(PREFIX_OPEN.length, closeIndex), separator, end }
    }

    function resolveProjectFromWorkspaces(workspaces, sessionId) {
      if (!Array.isArray(workspaces) || typeof sessionId !== 'string' || sessionId === '') return null
      const matches = workspaces.filter(workspace =>
        Array.isArray(workspace?.sessionIds) && workspace.sessionIds.includes(sessionId))
      if (matches.length !== 1) return null
      const workspace = matches[0]
      return {
        workspaceId: workspace.workspaceId,
        title: typeof workspace.title === 'string' && workspace.title !== '' ? workspace.title : workspace.path,
      }
    }

    function moveId(ids, id, direction) {
      const index = ids.indexOf(id)
      const target = index + direction
      if (index === -1 || target < 0 || target >= ids.length) return [...ids]
      const next = [...ids]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    }

    function reorderIds(ids, sourceId, targetId) {
      if (sourceId === targetId) return [...ids]
      const sourceIndex = ids.indexOf(sourceId)
      const targetIndex = ids.indexOf(targetId)
      if (sourceIndex === -1 || targetIndex === -1) return [...ids]
      const next = ids.filter(id => id !== sourceId)
      next.splice(targetIndex, 0, sourceId)
      return next
    }

    function countChars(value) {
      return Array.from(value).length
    }

    function errorText(error) {
      if (error && typeof error.message === 'string' && error.message !== '') return error.message
      return '对话前缀操作失败。'
    }

    function normalizePopoverHeight(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_POPOVER_HEIGHT
      return Math.max(MIN_POPOVER_HEIGHT, Math.min(MAX_POPOVER_HEIGHT, Math.round(value)))
    }

    function normalizePopoverWidth(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_POPOVER_WIDTH
      return Math.max(MIN_POPOVER_WIDTH, Math.min(MAX_POPOVER_WIDTH, Math.round(value)))
    }

    function storageKey(sessionId) {
      return sessionId || '__global__'
    }

    function createContentStore() {
      let state = {
        presets: EMPTY,
        displayMode: 'collapsed',
        badgeStyle: DEFAULT_BADGE_STYLE,
        popoverHeight: DEFAULT_POPOVER_HEIGHT,
        popoverWidth: DEFAULT_POPOVER_WIDTH,
        selections: {},
        error: null,
        ready: false,
      }
      const listeners = new Set()
      const loadedSessions = new Set()
      const inflight = new Map()
      let globalLoaded = false
      let disposed = false
      let mutationTail = Promise.resolve()

      function publish(next) {
        if (disposed) return
        state = { ...state, ...next }
        for (const listener of [...listeners]) {
          try { listener() } catch (error) { console.warn('[content-prefix] listener failed', error) }
        }
      }

      function urlFor(path, sessionId) {
        return sessionId ? `${path}?sessionId=${encodeURIComponent(sessionId)}` : path
      }

      function adopt(value, sessionId) {
        const nextSelections = sessionId
          ? { ...state.selections, [sessionId]: Array.isArray(value?.selectedIds) ? value.selectedIds : [] }
          : state.selections
        if (sessionId) loadedSessions.add(sessionId)
        globalLoaded = true
        publish({
          presets: Array.isArray(value?.presets) ? value.presets : state.presets,
          displayMode: value?.displayMode === 'original' ? 'original' : 'collapsed',
          badgeStyle: BADGE_STYLES.includes(value?.badgeStyle) ? value.badgeStyle : DEFAULT_BADGE_STYLE,
          popoverHeight: normalizePopoverHeight(value?.popoverHeight),
          popoverWidth: normalizePopoverWidth(value?.popoverWidth),
          selections: nextSelections,
          error: null,
          ready: true,
        })
      }

      function ensure(sessionId, options = {}) {
        if (disposed) return Promise.resolve()
        const key = storageKey(sessionId)
        const alreadyLoaded = sessionId ? loadedSessions.has(sessionId) : globalLoaded
        if (!options.force && alreadyLoaded) return Promise.resolve()
        if (inflight.has(key)) return inflight.get(key)
        const request = (async () => {
          try {
            const response = await globalThis.fetch(urlFor(STATE_PATH, sessionId), {
              method: 'GET',
              credentials: 'same-origin',
              cache: 'no-store',
            })
            const body = await response.json()
            if (!response.ok || !body?.ok) throw new Error(body?.error?.message || '无法读取对话前缀。')
            adopt(body.value, sessionId)
          } catch (error) {
            publish({ error: errorText(error) })
          } finally {
            inflight.delete(key)
          }
        })()
        inflight.set(key, request)
        return request
      }

      function mutate(operation, sessionId) {
        const task = async () => {
          try {
            const response = await globalThis.fetch(urlFor(MUTATE_PATH, sessionId), {
              method: 'POST',
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(operation),
            })
            const body = await response.json()
            if (!response.ok || !body?.ok) throw new Error(body?.error?.message || '对话前缀操作失败。')
            adopt(body.value, sessionId)
            return { ok: true, value: body.value }
          } catch (error) {
            const message = errorText(error)
            publish({ error: message })
            return { ok: false, error: message }
          }
        }
        const next = mutationTail.then(task, task)
        mutationTail = next.then(() => undefined, () => undefined)
        return next
      }

      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        ensure,
        mutate,
        dispose() {
          disposed = true
          listeners.clear()
        },
      }
    }

    function createUiStore() {
      let state = {
        openSessionId: null,
        scope: 'global',
        query: '',
        viewIds: null,
        anchor: null,
        popoverHeight: DEFAULT_POPOVER_HEIGHT,
        popoverWidth: DEFAULT_POPOVER_WIDTH,
      }
      const listeners = new Set()
      function set(patch) {
        state = { ...state, ...patch }
        for (const listener of [...listeners]) {
          try { listener() } catch (error) { console.warn('[content-prefix] UI listener failed', error) }
        }
      }
      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        open(sessionId, anchor = null, popoverSize = {}) {
          set({
            openSessionId: sessionId,
            scope: 'global',
            query: '',
            viewIds: null,
            anchor,
            popoverHeight: normalizePopoverHeight(popoverSize.height),
            popoverWidth: normalizePopoverWidth(popoverSize.width),
          })
        },
        close() {
          set({
            openSessionId: null,
            viewIds: null,
            anchor: null,
            popoverHeight: DEFAULT_POPOVER_HEIGHT,
            popoverWidth: DEFAULT_POPOVER_WIDTH,
          })
        },
        setPopoverSize(width, height) {
          set({
            popoverHeight: normalizePopoverHeight(height),
            popoverWidth: normalizePopoverWidth(width),
          })
        },
        setScope(scope) {
          set({ scope, viewIds: null })
        },
        setQuery(query) {
          set({ query })
        },
        snapshotSelection(ids) {
          set({ viewIds: [...ids] })
        },
        clearFilter() {
          set({ viewIds: null })
        },
      }
    }

    function createContextStore() {
      const entries = new Map()
      let preferredSessionId = null
      let snapshot = null
      const listeners = new Set()

      function recompute() {
        let next = null
        if (preferredSessionId !== null) {
          for (const context of entries.values()) {
            if (context.sessionId === preferredSessionId) {
              next = context
              break
            }
          }
          if (next === null) preferredSessionId = null
        }
        if (next === null && entries.size === 1) next = entries.values().next().value
        if (next === snapshot) return
        snapshot = next
        for (const listener of [...listeners]) {
          try { listener() } catch (error) { console.warn('[content-prefix] context listener failed', error) }
        }
      }

      return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        register(token, context) {
          entries.set(token, context)
          recompute()
        },
        unregister(token) {
          if (entries.delete(token)) recompute()
        },
        focus(sessionId) {
          preferredSessionId = sessionId || null
          recompute()
        },
      }
    }

    function useStoreValue(store) {
      const [, setRevision] = useState(0)
      useEffect(() => store.subscribe(() => setRevision(value => value + 1)), [store])
      return store.getSnapshot()
    }

    function measurePopoverPosition(anchor, viewportWidth, viewportHeight, preferredWidth, preferredHeight) {
      const rect = anchor.getBoundingClientRect()
      if (!(rect.width > 0) || !(viewportWidth > 0) || !(viewportHeight > 0)) return null
      const width = Math.max(
        0,
        Math.min(preferredWidth, viewportWidth - POPOVER_VIEWPORT_MARGIN * 2),
      )
      const left = Math.max(
        POPOVER_VIEWPORT_MARGIN,
        Math.min(rect.left, viewportWidth - POPOVER_VIEWPORT_MARGIN - width),
      )
      const availableAbove = rect.top - POPOVER_ANCHOR_GAP - POPOVER_VIEWPORT_MARGIN
      const height = Math.min(preferredHeight, Math.max(POPOVER_RENDER_MIN_HEIGHT, availableAbove))
      return {
        left: Math.round(left),
        bottom: Math.round(viewportHeight - rect.top + POPOVER_ANCHOR_GAP),
        width: Math.round(width),
        height: Math.round(height),
      }
    }

    /**
     * Keep the popover glued to its trigger while it is open. A frame loop is used
     * instead of resize listeners because the composer can change height without
     * resizing the window (multi-line input, attachments, banners).
     */
    function useAnchoredPopoverPosition(anchor, preferredWidth, preferredHeight) {
      const [position, setPosition] = useState(null)
      useLayoutEffect(() => {
        if (!anchor) {
          setPosition(null)
          return undefined
        }
        if (
          typeof window === 'undefined'
          || typeof window.requestAnimationFrame !== 'function'
          || typeof anchor.getBoundingClientRect !== 'function'
        ) return undefined
        let frame = 0
        let previous = null
        const update = () => {
          let next
          try {
            next = measurePopoverPosition(
              anchor,
              window.innerWidth,
              window.innerHeight,
              preferredWidth,
              preferredHeight,
            )
          } catch {
            next = null
          }
          if (!next) return
          if (previous && previous.left === next.left
            && previous.bottom === next.bottom && previous.width === next.width
            && previous.height === next.height) return
          previous = next
          setPosition(next)
        }
        update()
        const tick = () => {
          update()
          frame = window.requestAnimationFrame(tick)
        }
        frame = window.requestAnimationFrame(tick)
        return () => {
          if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame)
        }
      }, [anchor, preferredWidth, preferredHeight])
      return position
    }

    function useContent(store, sessionId) {
      const state = useStoreValue(store)
      useEffect(() => {
        void store.ensure(sessionId || undefined)
      }, [store, sessionId])
      return state
    }

    function selectWorkspaceItems(state) {
      return state && Array.isArray(state.items) ? state.items : EMPTY
    }

    function useResolvedProject(props, sessionId) {
      const workspaces = typeof props.useWorkspaces === 'function'
        ? props.useWorkspaces(selectWorkspaceItems)
        : EMPTY
      return useMemo(
        () => resolveProjectFromWorkspaces(workspaces, sessionId),
        [workspaces, sessionId],
      )
    }

    const CSS = `
.dcp-left-button { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dcp-left-button:hover, .dcp-left-button:focus-visible { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); outline: none; }
.dcp-left-button::after { content: attr(data-dcp-tip); position: absolute; left: 50%; bottom: calc(100% + 8px); z-index: 10; box-sizing: border-box; width: max-content; max-width: min(50vw, calc(100vw - 24px)); padding: 3px 7px; border-radius: var(--dsw-radius-sm, 8px); background: var(--dsw-alias-tooltip-bg, #2b303b); color: var(--dsw-alias-tooltip-label, #fff); font-size: 13px; font-weight: 400; line-height: 20px; letter-spacing: normal; white-space: nowrap; pointer-events: none; opacity: 0; visibility: hidden; transform: translateX(-50%); transition: opacity .12s ease, visibility 0s linear .12s; }
.dcp-left-button:hover::after, .dcp-left-button:focus-visible::after { opacity: 1; visibility: visible; transition: opacity .12s ease .45s, visibility 0s linear .45s; }
.dcp-left-badge { position: absolute; top: -3px; right: -4px; min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: 8px; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-size: 10px; line-height: 16px; text-align: center; font-variant-numeric: tabular-nums; }
.dcp-left-badge[data-style="outline"] { min-width: 20px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent), 0 2px 4px color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent); }
.dcp-backdrop { position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: flex-end; justify-content: center; padding: 24px 24px 170px; box-sizing: border-box; background: transparent; }
.dcp-popover { position: relative; width: min(${DEFAULT_POPOVER_WIDTH}px, calc(100vw - ${POPOVER_VIEWPORT_MARGIN * 2}px)); max-height: min(${MAX_POPOVER_HEIGHT}px, calc(100vh - 200px)); display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden; border: 1px solid var(--dsw-alias-border-l1); border-radius: 13px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); box-shadow: 0 14px 38px color-mix(in srgb, var(--dsw-alias-label-primary) 17%, transparent); }
.dcp-resize-edge { position: absolute; z-index: 1; touch-action: none; user-select: none; }
.dcp-resize-top { top: 0; left: 22px; right: 22px; height: 8px; cursor: ns-resize; }
.dcp-resize-right { top: 22px; right: 0; bottom: 22px; width: 8px; cursor: ew-resize; }
.dcp-resize-top::after, .dcp-resize-right::after { content: ""; position: absolute; border-radius: 2px; background: var(--dsw-alias-label-secondary); opacity: 0; transition: opacity .12s ease; pointer-events: none; }
.dcp-resize-top::after { top: 1px; left: 50%; width: 24px; height: 3px; transform: translateX(-50%); }
.dcp-resize-right::after { top: 50%; right: 1px; width: 3px; height: 24px; transform: translateY(-50%); }
.dcp-resize-top:hover::after, .dcp-resize-right:hover::after { opacity: .55; }
.dcp-resize-top:active::after, .dcp-resize-right:active::after { opacity: .8; }
.dcp-resize-handle { position: absolute; top: 0; right: 0; z-index: 1; width: 22px; height: 22px; cursor: nesw-resize; touch-action: none; user-select: none; }
.dcp-resize-handle::after { content: ""; position: absolute; top: 5px; right: 5px; width: 7px; height: 7px; border-top: 1.5px solid var(--dsw-alias-label-secondary); border-right: 1.5px solid var(--dsw-alias-label-secondary); border-top-right-radius: 2px; opacity: .55; }
.dcp-resize-handle:hover::after { opacity: 1; }
.dcp-popover-head { display: flex; align-items: center; gap: 8px; padding: 13px 26px 8px 14px; }
.dcp-popover-title { flex: 1; font-size: 14px; line-height: 22px; font-weight: 650; }
.dcp-segmented { display: inline-flex; align-items: center; padding: 2px; gap: 2px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
.dcp-segmented button { border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); padding: 1px 8px; font: inherit; font-size: 11px; line-height: 16px; cursor: pointer; }
.dcp-segmented button[aria-selected="true"], .dcp-segmented button[aria-pressed="true"] { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-overlay); box-shadow: 0 1px 3px color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent); }
.dcp-search { flex: none; display: flex; align-items: center; gap: 6px; margin: 0 14px 8px; height: 31px; min-height: 31px; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); box-sizing: border-box; }
.dcp-search:focus-within { border-color: var(--dsw-alias-border-l2); }
.dcp-search-icon { flex: none; width: 13px; height: 13px; color: var(--dsw-alias-label-secondary); opacity: .62; }
.dcp-search-input { flex: 1; box-sizing: border-box; min-width: 0; height: 20px; padding: 0; border: 0; outline: 0; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 20px; }
.dcp-search-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: .72; }
.dcp-list { flex: 1 1 auto; min-height: 0; margin-right: 8px; overflow: auto; padding: 0 6px 8px; }
.dcp-item { display: block; padding: 4px 8px; border-radius: 8px; cursor: pointer; }
.dcp-item-head { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.dcp-item-editing { cursor: default; }
.dcp-item:hover { background: var(--dsw-alias-bg-layer-2); }
.dcp-item[data-checked="true"] { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.dcp-item input[type="checkbox"] { flex: none; margin: 2px 0 0; width: 14px; height: 14px; accent-color: var(--dsw-alias-brand-primary); }
.dcp-item-body { min-width: 0; margin-left: 24px; }
.dcp-item-label { flex: 1 1 auto; min-width: 0; display: block; font-size: 12px; line-height: 18px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dcp-item-value { display: block; margin-top: 1px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dcp-item-side { flex: none; display: flex; align-items: flex-start; gap: 4px; }
.dcp-item-scope { flex: none; margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.dcp-item-actions { display: inline-flex; align-items: center; gap: 2px; }
.dcp-item-action { padding: 1px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 18px; white-space: nowrap; cursor: pointer; }
.dcp-item-action:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dcp-item-edit { opacity: 0; pointer-events: none; transition: opacity .12s ease; }
.dcp-item:hover .dcp-item-edit, .dcp-item:focus-within .dcp-item-edit { opacity: 1; pointer-events: auto; }
.dcp-item-save { color: var(--dsw-alias-brand-primary); font-weight: 600; }
.dcp-item-editor { box-sizing: border-box; display: block; width: 100%; min-height: 44px; margin: 2px 0 0; padding: 3px 7px; border: .5px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 11px; line-height: 16px; resize: vertical; outline: none; }
.dcp-item-editor:focus { border-color: var(--dsw-alias-brand-primary); }
.dcp-item-error { display: block; margin-top: 2px; color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 15px; }
.dcp-empty { padding: 24px 12px; color: var(--dsw-alias-label-secondary); font-size: 12px; text-align: center; }
.dcp-popover-error, .dcp-settings-error { margin: 0 14px 8px; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 18px; }
.dcp-popover-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 14px 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dcp-select-summary { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dcp-select-all { flex: none; width: 14px; height: 14px; margin: 0; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.dcp-select-all:disabled { opacity: .45; cursor: default; }
.dcp-link { padding: 2px 0; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 12px; line-height: 20px; text-decoration: none; cursor: pointer; }
.dcp-link:disabled { color: var(--dsw-alias-label-secondary); opacity: .68; cursor: default; }
.dcp-manage { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dcp-manage:hover, .dcp-manage:focus-visible { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); outline: none; }
.dcp-manage svg { display: block; width: 15px; height: 15px; }
.dcp-manage-hint { padding: 0 14px 11px; color: var(--dsw-alias-state-warn-primary); font-size: 12px; line-height: 18px; }
.dcp-settings { box-sizing: border-box; min-width: 0; min-height: 100%; display: flex; justify-content: center; padding: 10px clamp(4px, 1.5vw, 12px) 16px; color: var(--dsw-alias-label-primary); }
.dcp-settings-inner { width: 100%; max-width: 760px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
@media (max-width: 560px) { .dcp-settings { padding: 8px 0 14px; } }
.dcp-settings-head { position: relative; display: flex; align-items: flex-start; gap: 10px; padding: 0 0 0 10px; }
.dcp-settings-head::before { content: ""; position: absolute; left: 0; top: 3px; bottom: 3px; width: 2px; border-radius: 2px; background: var(--dsw-alias-brand-primary); }
.dcp-settings-head-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.dcp-settings-title { margin: 0; font-size: 16px; line-height: 22px; font-weight: 650; letter-spacing: .01em; }
.dcp-settings-desc { margin: 0; max-width: 88ch; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 15px; }
.dcp-settings-tabs { position: relative; box-sizing: border-box; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px; padding: 3px; border-radius: 10px; background: var(--dsw-alias-bg-module-platform, rgba(255, 255, 255, .04)); }
.dcp-settings-tab-thumb { position: absolute; top: 3px; left: 3px; bottom: 3px; width: calc((100% - 8px) / 2); border: .5px solid var(--dsw-alias-border-l3, #5a5a5a); border-radius: 8px; background: var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, .1)); transition: transform .18s ease; pointer-events: none; }
.dcp-settings-tabs[data-tab="appearance"] .dcp-settings-tab-thumb { transform: translateX(calc(100% + 2px)); }
.dcp-settings-tab { position: relative; z-index: 1; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; height: 32px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary, #b9b9b9); font: inherit; font-size: 13px; line-height: 1; font-weight: 500; white-space: nowrap; min-width: 0; cursor: pointer; transition: color .14s ease; }
.dcp-settings-tab:hover:not([aria-selected="true"]) { color: var(--dsw-alias-label-primary, #eee); }
.dcp-settings-tab[aria-selected="true"] { color: var(--dsw-alias-label-primary, #eee); font-weight: 600; }
.dcp-settings-tab:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary, #4c6fff)); outline-offset: -2px; }
.dcp-settings-panel { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dcp-count-pill { flex: 0 0 auto; display: inline-flex; align-items: center; height: 18px; padding: 0 7px; box-sizing: border-box; border: .5px solid var(--dsw-alias-border-l2); border-radius: 5px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dcp-mode-card { display: flex; flex-direction: column; min-width: 0; overflow: hidden; border: .5px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.dcp-mode-card-head { display: flex; align-items: center; gap: 6px; padding: 4px 10px; border-bottom: .5px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); }
.dcp-mode-card-glyph { display: inline-flex; flex: 0 0 auto; }
.dcp-mode-card-glyph svg { display: block; width: 17px; height: 17px; }
.dcp-mode-card-title { margin: 0; font-size: 11px; line-height: 16px; font-weight: 650; letter-spacing: .04em; }
.dcp-mode-field { display: flex; flex-direction: column; gap: 1px; min-width: 0; padding: 4px 10px 5px; }
.dcp-mode-field-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dcp-mode-field-row { margin-top: 4px; }
.dcp-mode-label { flex: 1 1 auto; min-width: 0; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 16px; font-weight: 600; letter-spacing: .01em; }
.dcp-mode-hint { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 13px; }
.dcp-select-wrap { position: relative; display: inline-flex; flex: 0 0 auto; }
.dcp-select-wrap::after { content: ""; position: absolute; right: 10px; top: 50%; width: 5px; height: 5px; margin-top: -4px; border-right: 1.4px solid var(--dsw-alias-label-secondary); border-bottom: 1.4px solid var(--dsw-alias-label-secondary); transform: rotate(45deg); pointer-events: none; }
.dcp-select { box-sizing: border-box; height: 26px; min-width: 120px; padding: 0 28px 0 10px; border: .5px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 1; appearance: none; -webkit-appearance: none; cursor: pointer; outline: none; }
.dcp-select:hover { background: var(--dsw-alias-bg-overlay); }
.dcp-select:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; border-color: var(--dsw-alias-brand-primary); }
.dcp-number-wrap { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.dcp-number-input { box-sizing: border-box; height: 26px; width: 88px; padding: 0 8px; border: .5px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 1; font-variant-numeric: tabular-nums; outline: none; }
.dcp-number-input:hover { background: var(--dsw-alias-bg-overlay); }
.dcp-number-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; border-color: var(--dsw-alias-brand-primary); }
.dcp-number-unit { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.dcp-settings-section { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.dcp-scope { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.dcp-scope-tabs { display: inline-flex; align-items: center; gap: 2px; padding: 2px; flex: 0 0 auto; border: .5px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
.dcp-scope-tabs button { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; height: 24px; padding: 0 12px; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 1; font-weight: 600; letter-spacing: .01em; white-space: nowrap; cursor: pointer; }
.dcp-scope-tabs button:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.dcp-scope-tabs button[aria-selected="true"] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); box-shadow: 0 0 0 .5px var(--dsw-alias-border-l2), 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent); }
.dcp-project-name { flex: 1 1 180px; min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; white-space: nowrap; }
.dcp-section-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-height: 26px; padding-bottom: 4px; border-bottom: .5px solid var(--dsw-alias-border-l2); }
.dcp-section-label { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 7px; }
.dcp-section-title { flex: 0 1 auto; margin: 0; font-size: 13px; line-height: 18px; font-weight: 650; letter-spacing: .02em; }
.dcp-add { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 26px; padding: 0 11px; border: 0; border-radius: 8px; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); font: inherit; font-size: 12px; line-height: 1; font-weight: 600; cursor: pointer; box-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent); }
.dcp-settings .dcp-settings-error { margin: 0; }
.dcp-settings-inner-error { color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 15px; }
.dcp-preset-list { display: flex; flex-direction: column; min-width: 0; overflow: visible; border: .5px solid var(--dsw-alias-border-l2); border-radius: 10px; background: transparent; }
.dcp-preset-row { display: flex; align-items: flex-start; gap: 6px; min-width: 0; padding: 6px 10px 6px 3px; border-top: .5px solid var(--dsw-alias-border-l1); border-radius: 0; transition: background-color .14s ease, box-shadow .14s ease, opacity .14s ease; }
.dcp-preset-row:first-child { border-top: 0; }
.dcp-preset-row:first-child { border-radius: 10px 10px 0 0; }
.dcp-preset-row:last-child { border-radius: 0 0 10px 10px; }
.dcp-preset-row:only-child { border-radius: 10px; }
.dcp-preset-row[data-disabled="true"] { opacity: .68; }
.dcp-preset-row:hover { background: var(--dsw-alias-bg-layer-2); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.dcp-preset-row:focus-within { box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.dcp-preset-row.dcp-drag-over { background: var(--dsw-alias-bg-layer-2); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
.dcp-grip, .dcp-drag { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 26px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; line-height: 1; letter-spacing: -1px; cursor: grab; user-select: none; opacity: .8; }
.dcp-drag:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dcp-drag:active { cursor: grabbing; }
.dcp-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.dcp-preset-head { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; min-width: 0; }
.dcp-default-toggle { position: relative; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; }
.dcp-default-toggle:hover, .dcp-default-toggle:has(.dcp-default-checkbox:focus-visible) { z-index: 20; }
.dcp-default-toggle::before { content: ""; position: absolute; left: 50%; bottom: calc(100% + 3px); z-index: 20; border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 5px solid var(--dsw-alias-tooltip-bg, #2b303b); pointer-events: none; opacity: 0; visibility: hidden; transform: translateX(-50%); transition: opacity .08s ease, visibility 0s linear .08s; }
.dcp-default-toggle::after { content: attr(data-dcp-tip); position: absolute; left: 50%; bottom: calc(100% + 8px); z-index: 20; box-sizing: border-box; width: max-content; max-width: min(50vw, calc(100vw - 24px)); padding: 3px 7px; border-radius: var(--dsw-radius-sm, 8px); background: var(--dsw-alias-tooltip-bg, #2b303b); color: var(--dsw-alias-tooltip-label, #fff); font-size: 13px; font-weight: 400; line-height: 20px; letter-spacing: normal; white-space: nowrap; pointer-events: none; opacity: 0; visibility: hidden; transform: translateX(-50%); transition: opacity .08s ease, visibility 0s linear .08s; }
.dcp-default-toggle:hover::before, .dcp-default-toggle:has(.dcp-default-checkbox:focus-visible)::before { opacity: 1; visibility: visible; transition: opacity .08s ease, visibility 0s; }
.dcp-default-toggle:hover::after, .dcp-default-toggle:has(.dcp-default-checkbox:focus-visible)::after { opacity: 1; visibility: visible; transition: opacity .08s ease, visibility 0s; }
.dcp-default-checkbox { flex: 0 0 auto; box-sizing: border-box; width: 18px; height: 18px; margin: 0; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.dcp-default-checkbox:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dcp-label-input { box-sizing: border-box; flex: 1 1 120px; min-width: 0; height: 26px; padding: 0 8px; border: .5px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; font-weight: 600; letter-spacing: .01em; line-height: 18px; outline: none; }
.dcp-label-input:hover { background: var(--dsw-alias-bg-layer-2); }
.dcp-label-input:focus { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
.dcp-label-input::placeholder, .dcp-value-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: .68; font-weight: 400; }
.dcp-row-actions { display: flex; align-items: center; gap: 1px; flex: 0 0 auto; margin-left: auto; }
.dcp-actions-sep { flex: 0 0 auto; width: .5px; height: 14px; margin: 0 2px; background: var(--dsw-alias-border-l2); }
.dcp-icon-button { flex: none; box-sizing: border-box; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
.dcp-icon-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dcp-icon-button:disabled { opacity: .35; cursor: default; }
.dcp-icon-button svg { display: block; width: 15px; height: 15px; margin: auto; }
.dcp-icon-button.dcp-icon-danger:hover:not(:disabled), .dcp-icon-button.dcp-icon-confirm { width: auto; min-width: 26px; padding: 0 8px; background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-bg-base); font-size: 11px; line-height: 26px; font-weight: 600; }
.dcp-enabled-toggle[aria-pressed="false"] { opacity: .55; }
.dcp-value-input { box-sizing: border-box; display: block; width: 100%; min-height: 36px; max-height: 70vh; margin: 0; padding: 4px 8px; border: .5px solid var(--dsw-alias-border-l2); border-radius: 8px; resize: vertical; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 17px; outline: none; }
.dcp-value-input:hover { border-color: var(--dsw-alias-border-l1); }
.dcp-value-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dcp-preset-foot { display: flex; align-items: center; justify-content: flex-end; gap: 6px; min-width: 0; min-height: 14px; margin: 0; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 14px; font-variant-numeric: tabular-nums; }
.dcp-count { color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 14px; }
.dcp-row-error { margin-right: auto; color: var(--dsw-alias-state-error-primary); font-size: 10px; line-height: 14px; }
.dcp-foot { margin: 0; padding-top: 6px; border-top: .5px solid var(--dsw-alias-border-l1, #3a3a3a); font-size: 10px; line-height: 14px; color: var(--dsw-alias-label-caption, #7d7d7d); }
.dcp-star { min-width: 0; margin: 0; font-size: 10px; line-height: 14px; color: var(--dsw-alias-label-caption, #7d7d7d); }
.dcp-star-link { display: inline-flex; align-items: center; gap: 4px; margin-left: 5px; padding: 3px 7px; min-height: 24px; border-radius: 5px; text-decoration: none; white-space: nowrap; color: var(--dsw-alias-brand-text, var(--dsw-alias-brand-primary, #4c6fff)); font: inherit; font-variant-numeric: tabular-nums; font-weight: 600; transition: background-color .14s ease, color .14s ease, box-shadow .14s ease; }
.dcp-star-link:hover { background: var(--dsw-alias-interactive-bg-hover-accent, rgba(76, 111, 255, .14)); color: var(--dsw-alias-brand-primary, #4c6fff); }
.dcp-star-link:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary, #4c6fff)); outline-offset: 2px; }
.dcp-star-glyph { font-size: 10px; line-height: 1; }
.dcp-prefix-node { display: block; margin: 0 0 2px; }
.dcp-prefix-original { white-space: pre-wrap; }
.dcp-prefix-toggle { display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 18px; opacity: .76; cursor: pointer; }
.dcp-prefix-toggle:hover { color: var(--dsw-alias-label-primary); }
.dcp-prefix-chevron { width: 11px; height: 11px; transition: transform 120ms ease; }
.dcp-prefix-toggle[aria-expanded="true"] .dcp-prefix-chevron { transform: rotate(180deg); }
.dcp-prefix-body { display: block; margin: 4px 0 3px; padding: 0; background: transparent; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11px; line-height: 17px; color: var(--dsw-alias-label-secondary); }
`

    function PrefixGlyph() {
      return h('svg', {
        width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true,
      },
      h('path', {
        d: 'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
      }),
      h('path', {
        d: 'M7 7h8M7 11h10M7 15h6',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
      }))
    }

    function Chevron() {
      return h('svg', {
        className: 'dcp-prefix-chevron', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
      }, h('path', {
        d: 'm4 6 4 4 4-4', stroke: 'currentColor', strokeWidth: 1.5,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    function SearchIcon() {
      return h('svg', {
        className: 'dcp-search-icon', viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true,
      },
      h('circle', { cx: 11, cy: 11, r: 6.5, stroke: 'currentColor', strokeWidth: 2 }),
      h('path', {
        d: 'm16 16 4.5 4.5', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round',
      }))
    }

    function EyeIcon({ off }) {
      return h('svg', {
        viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true,
      },
      h('path', {
        d: 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
      }),
      h('circle', { cx: 12, cy: 12, r: 2.8, stroke: 'currentColor', strokeWidth: 1.7 }),
      off ? h('path', {
        d: 'm4 4 16 16', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
      }) : null)
    }

    function SlidersIcon() {
      return h('svg', { viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
      h('path', {
        d: 'M4 7h8M16 7h4M4 12h3M11 12h9M4 17h4M12 17h8',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
      }),
      h('circle', { cx: 14, cy: 7, r: 2, stroke: 'currentColor', strokeWidth: 1.7 }),
      h('circle', { cx: 9, cy: 12, r: 2, stroke: 'currentColor', strokeWidth: 1.7 }),
      h('circle', { cx: 10, cy: 17, r: 2, stroke: 'currentColor', strokeWidth: 1.7 }))
    }

    function BadgeIcon() {
      return h('svg', { viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
      h('rect', {
        x: 4, y: 5, width: 16, height: 14, rx: 3,
        stroke: 'currentColor', strokeWidth: 1.7,
      }),
      h('circle', { cx: 16.5, cy: 7.5, r: 2.5, fill: 'currentColor' }))
    }

    function GearIcon() {
      return h('svg', { viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
      h('circle', { cx: 12, cy: 12, r: 3, stroke: 'currentColor', strokeWidth: 1.7 }),
      h('path', {
        d: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    function ScopeTabs({ scope, onScope, project, labelPrefix, className }) {
      const tab = (value, text) => h('button', {
        key: value,
        type: 'button',
        role: 'tab',
        'aria-selected': scope === value,
        onClick: () => onScope(value),
      }, text)
      return h('div', { className: className || 'dcp-segmented', role: 'tablist', 'aria-label': labelPrefix || '作用域' },
        tab('global', '全局'),
        project ? tab('project', '项目') : null)
    }

    function ProjectBadge({ project }) {
      if (!project) return null
      return h('span', { className: 'dcp-item-scope' }, '项目')
    }

    function useRegisteredProject(contexts, sessionId, project) {
      const tokenRef = useRef(null)
      if (tokenRef.current === null) tokenRef.current = {}
      const workspaceId = project ? project.workspaceId : ''
      const title = project ? project.title : ''
      useEffect(() => {
        const token = tokenRef.current
        if (!workspaceId) {
          contexts.unregister(token)
          return undefined
        }
        contexts.register(token, { sessionId, workspaceId, title })
        return () => contexts.unregister(token)
      }, [contexts, sessionId, workspaceId, title])
    }

    function InputLeft(props) {
      const { store, ui, contexts, sessionId } = props
      const state = useContent(store, sessionId)
      const uiState = useStoreValue(ui)
      const project = useResolvedProject(props, sessionId)
      useRegisteredProject(contexts, sessionId, project)
      const selected = state.selections[sessionId] || EMPTY
      const count = effectiveSelected(state.presets, selected, project ? project.workspaceId : null).length
      const open = uiState.openSessionId === sessionId
      const actionLabel = count > 0 ? `选择对话前缀（已启用 ${count} 条）` : '选择对话前缀'
      return h(React.Fragment, null,
        h('style', null, CSS),
        h('button', {
          type: 'button',
          className: 'dcp-left-button',
          'data-dcp-tip': '对话前缀',
          'aria-label': actionLabel,
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          onClick: event => {
            if (open) ui.close()
            else {
              void store.ensure(sessionId, { force: true })
              ui.open(sessionId, event?.currentTarget ?? null, {
                height: state.popoverHeight,
                width: state.popoverWidth,
              })
            }
          },
        }, h(PrefixGlyph),
        count > 0 && state.badgeStyle !== 'none'
          ? h('span', { className: 'dcp-left-badge', 'data-style': state.badgeStyle }, count > 999 ? '999+' : String(count))
          : null))
    }

    function UsageOverlay(props) {
      const { store, ui, sessionId, openManager } = props
      const state = useContent(store, sessionId)
      const uiState = useStoreValue(ui)
      const project = useResolvedProject(props, sessionId)
      const [manageError, setManageError] = useState('')
      const [edit, setEdit] = useState(null)
      const [editError, setEditError] = useState('')
      const resizeRef = useRef(null)
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null
      const isOpen = uiState.openSessionId === sessionId
      const popoverPosition = useAnchoredPopoverPosition(
        isOpen ? uiState.anchor : null,
        uiState.popoverWidth,
        uiState.popoverHeight,
      )
      const currentScope = project && uiState.scope === 'project' ? 'project' : 'global'
      const selectedIds = state.selections[sessionId] || EMPTY
      const workspaceId = project ? project.workspaceId : null
      const effective = effectiveSelected(state.presets, selectedIds, workspaceId)
      const count = effective.length
      const available = [
        ...presetsForScope(state.presets, 'global', workspaceId, false),
        ...presetsForScope(state.presets, 'project', workspaceId, false),
      ]
      const allSelected = available.length > 0 && count === available.length
      const someSelected = count > 0 && !allSelected
      const showScope = uiState.viewIds !== null

      useEffect(() => {
        if (!project && uiState.scope === 'project') ui.setScope('global')
      }, [project, uiState.scope, ui])

      useEffect(() => {
        setEdit(null)
        setEditError('')
      }, [isOpen, uiState.scope, uiState.viewIds])

      if (!isOpen) return null
      const query = uiState.query.trim().toLowerCase()
      let items
      if (uiState.viewIds !== null) {
        const byId = new Map(state.presets.map(preset => [preset.id, preset]))
        items = uiState.viewIds
          .map(id => byId.get(id))
          .filter(preset => preset && preset.enabled && hasPresetTitle(preset) && (
            preset.scope === 'global'
            || (preset.scope === 'project' && preset.workspaceId === workspaceId)))
        items = sortPresets(items)
      } else {
        items = presetsForScope(state.presets, currentScope, workspaceId, false)
      }
      if (query !== '') {
        items = items.filter(preset =>
          preset.label.toLowerCase().includes(query) || preset.value.toLowerCase().includes(query))
      }

      const close = () => ui.close()
      const selectScope = scope => ui.setScope(scope)
      const keepRowInteraction = event => {
        event?.preventDefault?.()
        event?.stopPropagation?.()
      }
      const changeEditValue = event => {
        const value = event.target.value
        setEdit(current => current === null ? null : { ...current, value })
      }
      const startEdit = preset => {
        setEditError('')
        setEdit({ id: preset.id, value: preset.value })
      }
      const stopEdit = () => {
        setEdit(null)
        setEditError('')
      }
      const saveEdit = async preset => {
        if (edit === null || edit.id !== preset.id) return
        const result = await store.mutate({
          type: 'updatePreset',
          id: preset.id,
          changes: { value: edit.value },
        }, sessionId)
        if (!result.ok) {
          setEditError(result.error || '保存失败。')
          return
        }
        setEdit(current => current !== null && current.id === preset.id ? null : current)
        setEditError('')
      }
      const resizeSizeFor = event => {
        const resize = resizeRef.current
        if (!resize || resize.pointerId !== event.pointerId) return null
        return {
          width: resize.mode === 'height'
            ? resize.startWidth
            : normalizePopoverWidth(resize.startWidth + event.clientX - resize.startX),
          height: resize.mode === 'width'
            ? resize.startHeight
            : normalizePopoverHeight(resize.startHeight + resize.startY - event.clientY),
        }
      }
      const beginResize = (mode, event) => {
        if (popoverPosition === null) return
        event.preventDefault()
        event.stopPropagation()
        resizeRef.current = {
          pointerId: event.pointerId,
          mode,
          startX: event.clientX,
          startY: event.clientY,
          startWidth: popoverPosition.width,
          startHeight: popoverPosition.height,
        }
        if (typeof event.currentTarget.setPointerCapture === 'function') {
          event.currentTarget.setPointerCapture(event.pointerId)
        }
      }
      const moveResize = event => {
        const size = resizeSizeFor(event)
        if (size === null) return
        event.preventDefault()
        ui.setPopoverSize(size.width, size.height)
      }
      const endResize = event => {
        const resize = resizeRef.current
        if (!resize || resize.pointerId !== event.pointerId) return
        const size = resizeSizeFor(event)
        resizeRef.current = null
        if (typeof event.currentTarget.releasePointerCapture === 'function'
          && typeof event.currentTarget.hasPointerCapture === 'function'
          && event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId)
        }
        if (size === null) return
        if (size.width === resize.startWidth && size.height === resize.startHeight) return
        ui.setPopoverSize(size.width, size.height)
        void store.mutate({
          type: 'setPopoverSize',
          width: size.width,
          height: size.height,
        }, sessionId)
      }
      const cancelResize = () => {
        const resize = resizeRef.current
        if (!resize) return
        resizeRef.current = null
        ui.setPopoverSize(resize.startWidth, resize.startHeight)
      }
      const resizeHandle = (className, title, mode) => h('span', {
        className,
        title,
        'aria-hidden': true,
        onPointerDown: event => beginResize(mode, event),
        onPointerMove: moveResize,
        onPointerUp: endResize,
        onPointerCancel: cancelResize,
      })
      const checkbox = preset => h('input', {
        type: 'checkbox',
        checked: selectedIds.includes(preset.id),
        onChange: event => {
          void store.mutate({
            type: 'setSelected',
            presetId: preset.id,
            selected: event.target.checked,
          }, sessionId)
        },
      })
      const row = preset => {
        const checked = selectedIds.includes(preset.id)
        const editing = edit !== null && edit.id === preset.id
        return h(editing ? 'div' : 'label', {
          className: 'dcp-item' + (editing ? ' dcp-item-editing' : ''),
          key: preset.id,
          'data-checked': checked ? 'true' : 'false',
        },
        h('div', { className: 'dcp-item-head' },
          checkbox(preset),
          h('span', { className: 'dcp-item-label' }, preset.label),
          h('span', { className: 'dcp-item-side' },
            showScope ? h('span', { className: 'dcp-item-scope' }, preset.scope === 'project' ? '项目' : '全局') : null,
            editing
              ? h('span', { className: 'dcp-item-actions' },
                h('button', {
                  type: 'button',
                  className: 'dcp-item-action',
                  onClick: event => { keepRowInteraction(event); stopEdit() },
                }, '取消'),
                h('button', {
                  type: 'button',
                  className: 'dcp-item-action dcp-item-save',
                  onClick: event => { keepRowInteraction(event); void saveEdit(preset) },
                }, '保存'))
              : h('button', {
                type: 'button',
                className: 'dcp-item-action dcp-item-edit',
                title: '编辑',
                'aria-label': `编辑 ${preset.label}`,
                onClick: event => { keepRowInteraction(event); startEdit(preset) },
              }, '编辑'))),
        h('div', { className: 'dcp-item-body' },
          editing
            ? h(React.Fragment, null,
              h('textarea', {
                className: 'dcp-item-editor',
                'aria-label': '编辑内容',
                value: edit.value,
                rows: 3,
                autoFocus: true,
                onClick: keepRowInteraction,
                onChange: changeEditValue,
              }),
              editError ? h('span', { className: 'dcp-item-error', role: 'alert' }, editError) : null)
            : h('span', { className: 'dcp-item-value' }, preset.value)))
      }

      const popoverStyle = popoverPosition === null ? undefined : {
        position: 'fixed',
        left: `${popoverPosition.left}px`,
        bottom: `${popoverPosition.bottom}px`,
        width: `${popoverPosition.width}px`,
        height: `${popoverPosition.height}px`,
        maxHeight: `${popoverPosition.height}px`,
      }

      const content = h('div', {
        className: 'dcp-backdrop',
        onMouseDown: event => { if (event.target === event.currentTarget) close() },
      },
      h('section', {
        className: 'dcp-popover',
        role: 'dialog',
        'aria-label': '对话前缀',
        'aria-modal': 'false',
        style: popoverStyle,
        onMouseDown: event => event.stopPropagation(),
      },
      h('style', null, CSS),
      h('div', { className: 'dcp-popover-head' },
        h('span', { className: 'dcp-popover-title' }, '对话前缀'),
        h(ScopeTabs, { scope: currentScope, onScope: selectScope, project, labelPrefix: '对话前缀作用域' })),
      h('div', { className: 'dcp-search' },
        h(SearchIcon),
        h('input', {
          className: 'dcp-search-input',
          type: 'search',
          placeholder: '搜索预置内容...',
          'aria-label': '搜索预置内容',
          value: uiState.query,
          onChange: event => ui.setQuery(event.target.value),
        })),
      state.error ? h('div', { className: 'dcp-popover-error', role: 'alert' }, state.error) : null,
      h('div', { className: 'dcp-list' },
        items.length > 0 ? items.map(row) : h('div', { className: 'dcp-empty' }, query ? '没有匹配的对话前缀。' : '当前没有可用的对话前缀。')),
      h('div', { className: 'dcp-popover-foot' },
        h('div', { className: 'dcp-select-summary' },
          h('input', {
            type: 'checkbox',
            className: 'dcp-select-all',
            checked: allSelected,
            disabled: available.length === 0,
            ref: node => { if (node) node.indeterminate = someSelected },
            'aria-label': allSelected ? '取消全选对话前缀' : '全选对话前缀',
            onChange: event => {
              void store.mutate({
                type: 'setAllSelected',
                selected: event.target.checked,
              }, sessionId)
            },
          }),
          h('button', {
            type: 'button',
            className: 'dcp-link',
            disabled: !showScope && count === 0,
            onClick: () => {
              if (showScope) ui.clearFilter()
              else if (count > 0) ui.snapshotSelection(effective.map(preset => preset.id))
            },
          }, showScope ? '切换全部' : `选中${count}条`)),
        h('button', {
          type: 'button',
          className: 'dcp-manage',
          'aria-label': '管理预置',
          title: '管理预置',
          onClick: () => {
            setManageError('')
            const opened = openManager({
              sessionId,
              workspaceId: project ? project.workspaceId : undefined,
              title: project ? project.title : '',
            })
            if (opened) close()
            else setManageError('请在『设置 — 对话前缀』中管理')
          },
        }, h(GearIcon))),
      manageError ? h('div', { className: 'dcp-manage-hint', role: 'status' }, manageError) : null,
      resizeHandle('dcp-resize-edge dcp-resize-top', '拖拽顶部调整高度', 'height'),
      resizeHandle('dcp-resize-edge dcp-resize-right', '拖拽右侧调整宽度', 'width'),
      resizeHandle('dcp-resize-handle', '拖拽右上角调整宽高', 'both')))

      if (Portal) {
        return h(Portal, {
          onKeyDown: event => { if (event.key === 'Escape') close() },
        }, content)
      }
      return content
    }

    function PresetEditor(props) {
      const { preset, index, total, context, store, scope, workspaceId } = props
      const [label, setLabel] = useState(preset.label)
      const [value, setValue] = useState(preset.value)
      const [error, setError] = useState('')
      const [dragOver, setDragOver] = useState(false)
      const [confirmingDelete, setConfirmingDelete] = useState(false)
      const valueRef = useRef(null)
      const labelRef = useRef(null)
      useEffect(() => {
        if (!confirmingDelete) return undefined
        const timer = setTimeout(() => setConfirmingDelete(false), 4000)
        return () => clearTimeout(timer)
      }, [confirmingDelete])
      useEffect(() => {
        if (!props.focusRequested) return
        const input = labelRef.current
        if (input) {
          if (typeof input.scrollIntoView === 'function') {
            input.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
          }
          if (typeof input.focus === 'function') input.focus()
        }
        props.onFocusHandled?.()
      }, [props.focusRequested, props.onFocusHandled])

      const sessionId = context ? context.sessionId : undefined
      async function update(changes) {
        const result = await store.mutate({ type: 'updatePreset', id: preset.id, changes }, sessionId)
        if (!result.ok) setError(result.error)
        else setError('')
        return result
      }
      async function changeLabel(next) {
        setLabel(next)
        const checks = validatePresetFields({ label: next, value })
        if (!checks.ok) {
          setError(checks.message)
          return
        }
        await update({ label: next })
      }
      async function changeValue(next) {
        setValue(next)
        const checks = validatePresetFields({ label, value: next })
        if (!checks.ok) {
          setError(checks.message)
          return
        }
        await update({ value: next })
      }
      async function saveHeight() {
        if (!valueRef.current) return
        const height = Math.round(valueRef.current.getBoundingClientRect().height)
        if (Number.isFinite(height) && height > 0 && Math.abs(height - preset.editorHeight) > 1) {
          await update({ editorHeight: height })
        }
      }
      function move(direction) {
        const ids = props.list.map(item => item.id)
        props.onReorder(moveId(ids, preset.id, direction))
      }
      function onDrop(event) {
        event.preventDefault()
        setDragOver(false)
        const source = props.dragId || event.dataTransfer.getData('text/plain')
        if (!source || source === preset.id) return
        const ids = props.list.map(item => item.id)
        props.onReorder(reorderIds(ids, source, preset.id))
        props.onDragEnd()
      }
      const toggleEnabled = () => { void update({ enabled: !preset.enabled }) }
      const remove = () => {
        if (!confirmingDelete) {
          setConfirmingDelete(true)
          return
        }
        setConfirmingDelete(false)
        void store.mutate({ type: 'deletePreset', id: preset.id }, sessionId)
      }
      return h('div', {
        className: 'dcp-preset-row' + (dragOver ? ' dcp-drag-over' : ''),
        'data-disabled': preset.enabled ? 'false' : 'true',
        'data-preset-id': preset.id,
        onDragOver: event => { event.preventDefault(); setDragOver(true) },
        onDragLeave: () => setDragOver(false),
        onDrop,
      },
      h('button', {
        type: 'button',
        className: 'dcp-drag',
        draggable: true,
        title: '拖动排序',
        'aria-label': '拖动排序',
        onDragStart: event => {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', preset.id)
          props.onDragStart(preset.id)
        },
        onDragEnd: props.onDragEnd,
      }, '⠿'),
      h('div', { className: 'dcp-body' },
        h('div', { className: 'dcp-preset-head' },
          h('span', {
            className: 'dcp-default-toggle',
            'data-dcp-tip': '新对话默认选中',
          }, h('input', {
            type: 'checkbox',
            className: 'dcp-default-checkbox',
            checked: preset.defaultSelected === true,
            'aria-label': '新对话默认选中',
            onChange: event => { void update({ defaultSelected: event.target.checked }) },
          })),
          h('input', {
            ref: labelRef,
            className: 'dcp-label-input',
            'aria-label': '名称',
            placeholder: '名称',
            value: label,
            disabled: !preset.enabled,
            onChange: event => { void changeLabel(event.target.value) },
            onKeyDown: event => { if (event.key === 'Enter') event.currentTarget.blur() },
          }),
          h('div', { className: 'dcp-row-actions' },
            h('button', {
              type: 'button', className: 'dcp-icon-button dcp-enabled-toggle', title: preset.enabled ? '停用' : '启用',
              'aria-label': preset.enabled ? '停用' : '启用', 'aria-pressed': preset.enabled,
              onClick: toggleEnabled,
            }, h(EyeIcon, { off: !preset.enabled })),
            h('button', {
              type: 'button', className: 'dcp-icon-button', title: '上移', 'aria-label': '上移',
              disabled: index === 0, onClick: () => move(-1),
            }, '↑'),
            h('button', {
              type: 'button', className: 'dcp-icon-button', title: '下移', 'aria-label': '下移',
              disabled: index === total - 1, onClick: () => move(1),
            }, '↓'),
            h('span', { className: 'dcp-actions-sep', 'aria-hidden': true }),
            h('button', {
              type: 'button',
              className: 'dcp-icon-button dcp-icon-danger' + (confirmingDelete ? ' dcp-icon-confirm' : ''),
              title: confirmingDelete ? '再次点击确认删除' : '删除',
              'aria-label': confirmingDelete ? '确认删除' : '删除',
              onClick: remove,
            }, confirmingDelete ? '确认' : '×'))),
        h('textarea', {
          ref: valueRef,
          className: 'dcp-value-input',
          'aria-label': '内容',
          placeholder: '内容',
          value,
          disabled: !preset.enabled,
          onChange: event => { void changeValue(event.target.value) },
          onBlur: () => { void saveHeight() },
          onMouseUp: () => { void saveHeight() },
        }),
        h('div', { className: 'dcp-preset-foot' },
          error ? h('span', { className: 'dcp-row-error', role: 'alert' }, error) : null,
          h('span', { className: 'dcp-count' }, `${countChars(value)} 字`))))
    }

    function PopoverDimensionField({ label, value, min, max, onCommit }) {
      const [draft, setDraft] = useState(String(value))
      useEffect(() => { setDraft(String(value)) }, [value])
      const commit = async () => {
        if (draft.trim() === '') {
          setDraft(String(value))
          return
        }
        const parsed = Number(draft)
        if (!Number.isFinite(parsed)) {
          setDraft(String(value))
          return
        }
        const next = Math.max(min, Math.min(max, Math.round(parsed)))
        setDraft(String(next))
        if (next === value) return
        const result = await onCommit(next)
        if (result && result.ok === false) setDraft(String(value))
      }
      return h('div', { className: 'dcp-number-wrap' },
        h('input', {
          className: 'dcp-number-input',
          type: 'number',
          'aria-label': label,
          min,
          max,
          step: 10,
          value: draft,
          onChange: event => setDraft(event.target.value),
          onBlur: () => { void commit() },
          onKeyDown: event => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            void commit()
          },
        }),
        h('span', { className: 'dcp-number-unit', 'aria-hidden': true }, 'px'))
    }

    function SettingsSection(props) {
      const { store, contexts } = props
      const context = useStoreValue(contexts)
      const state = useContent(store, context ? context.sessionId : undefined)
      const [scope, setScope] = useState('global')
      const [dragId, setDragId] = useState(null)
      const [pendingFocusId, setPendingFocusId] = useState(null)
      const [settingsError, setSettingsError] = useState('')
      const [tab, setTab] = useState('prefixes')
      const contextAvailable = Boolean(context)
      const activeScope = scope === 'project' && contextAvailable ? 'project' : 'global'
      const workspaceId = contextAvailable ? context.workspaceId : null

      useEffect(() => {
        if (!contextAvailable && scope === 'project') {
          setScope('global')
        }
      }, [contextAvailable, scope])

      const list = presetsForScope(state.presets, activeScope, workspaceId, true)
      const sessionId = contextAvailable ? context.sessionId : undefined

      const changeScope = next => {
        setScope(next)
      }
      const switchTab = next => {
        if (next !== 'prefixes' && next !== 'appearance') return
        if (next === tab) return
        setTab(next)
      }
      const onTabKeyDown = (event, current) => {
        const order = ['prefixes', 'appearance']
        const index = order.indexOf(current)
        if (index === -1) return
        let nextIndex = index
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % order.length
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + order.length) % order.length
        else if (event.key === 'Home') nextIndex = 0
        else if (event.key === 'End') nextIndex = order.length - 1
        else return
        event.preventDefault?.()
        const next = order[nextIndex]
        if (next === tab) return
        switchTab(next)
        if (typeof document !== 'undefined') {
          const node = document.getElementById(`dcp-settings-tab-${next}`)
          if (node !== null && typeof node.focus === 'function') node.focus()
        }
      }
      const setMode = mode => { void store.mutate({ type: 'setDisplayMode', mode }, sessionId) }
      const setBadgeStyle = style => { void store.mutate({ type: 'setBadgeStyle', style }, sessionId) }
      const setPopoverHeight = height => store.mutate({ type: 'setPopoverHeight', height }, sessionId)
      const setPopoverWidth = width => store.mutate({ type: 'setPopoverWidth', width }, sessionId)
      const reorder = ids => {
        void store.mutate({ type: 'reorderPresets', scope: activeScope, workspaceId, ids }, sessionId)
      }
      const createBlank = async () => {
        const result = await store.mutate({
          type: 'addPreset',
          scope: activeScope,
          workspaceId: activeScope === 'project' ? workspaceId : null,
          label: '',
          value: '',
          editorHeight: 76,
        }, sessionId)
        if (!result.ok) {
          setSettingsError(result.error || '新增失败。')
          return
        }
        setSettingsError('')
        if (result.value && typeof result.value.createdId === 'string') {
          setPendingFocusId(result.value.createdId)
        }
      }
      const clearFocusRequest = useCallback(() => setPendingFocusId(null), [])

      return h('div', { className: 'dcp-settings' },
        h('style', null, CSS),
        h('div', { className: 'dcp-settings-inner' },
          h('div', { className: 'dcp-settings-head' },
            h('div', { className: 'dcp-settings-head-text' },
              h('h2', { className: 'dcp-settings-title' }, '对话前缀'),
              h('p', { className: 'dcp-settings-desc' }, '管理全局与当前项目的对话前缀；预置左侧勾选表示新对话默认选中。发送消息时会自动把选中的内容拼到消息开头。'))),
          h('div', {
            className: 'dcp-settings-tabs',
            role: 'tablist',
            'aria-label': '对话前缀设置',
            'data-tab': tab,
          },
          h('span', { className: 'dcp-settings-tab-thumb', 'aria-hidden': true }),
          h('button', {
            id: 'dcp-settings-tab-prefixes',
            type: 'button',
            role: 'tab',
            className: 'dcp-settings-tab',
            'aria-selected': tab === 'prefixes',
            'aria-controls': 'dcp-settings-panel-prefixes',
            tabIndex: tab === 'prefixes' ? 0 : -1,
            onClick: () => switchTab('prefixes'),
            onKeyDown: event => onTabKeyDown(event, 'prefixes'),
          }, '对话前缀'),
          h('button', {
            id: 'dcp-settings-tab-appearance',
            type: 'button',
            role: 'tab',
            className: 'dcp-settings-tab',
            'aria-selected': tab === 'appearance',
            'aria-controls': 'dcp-settings-panel-appearance',
            tabIndex: tab === 'appearance' ? 0 : -1,
            onClick: () => switchTab('appearance'),
            onKeyDown: event => onTabKeyDown(event, 'appearance'),
          }, '显示与交互')),
          state.error ? h('div', { className: 'dcp-settings-error', role: 'alert' }, state.error) : null,
          tab === 'prefixes'
            ? h('div', {
              className: 'dcp-settings-panel',
              id: 'dcp-settings-panel-prefixes',
              role: 'tabpanel',
              'aria-labelledby': 'dcp-settings-tab-prefixes',
            },
            h('section', { className: 'dcp-settings-section' },
              h('div', { className: 'dcp-scope' },
                h(ScopeTabs, {
                  scope: activeScope,
                  onScope: changeScope,
                  project: contextAvailable,
                  labelPrefix: '配置作用域',
                  className: 'dcp-scope-tabs',
                }),
                contextAvailable ? h('span', { className: 'dcp-project-name' }, `当前项目：${context.title}`) : null),
              h('div', { className: 'dcp-section-head' },
                h('div', { className: 'dcp-section-label' },
                  h('h3', { className: 'dcp-section-title' }, '预置'),
                  h('span', { className: 'dcp-count-pill' }, `${list.length} 条`)),
                h('button', {
                  type: 'button', className: 'dcp-add', onClick: () => { void createBlank() },
                }, '＋ 新增对话前缀')),
              h('div', { className: 'dcp-preset-list' },
                list.length === 0
                  ? h('div', { className: 'dcp-empty' }, '还没有对话前缀。')
                  : list.map((preset, index) => h(PresetEditor, {
                    key: preset.id,
                    preset,
                    index,
                    total: list.length,
                    list,
                    context,
                    store,
                    scope: activeScope,
                    workspaceId,
                    dragId,
                    focusRequested: pendingFocusId === preset.id,
                    onFocusHandled: clearFocusRequest,
                    onDragStart: setDragId,
                    onDragEnd: () => setDragId(null),
                    onReorder: reorder,
                  }))),
              ),
            settingsError ? h('div', { className: 'dcp-settings-inner-error', role: 'alert' }, settingsError) : null)
            : h('div', {
              className: 'dcp-settings-panel',
              id: 'dcp-settings-panel-appearance',
              role: 'tabpanel',
              'aria-labelledby': 'dcp-settings-tab-appearance',
            },
            h('section', { className: 'dcp-mode-card' },
              h('div', { className: 'dcp-mode-card-head' },
                h('span', { className: 'dcp-mode-card-glyph', 'aria-hidden': true }, h(EyeIcon, { off: false })),
                h('h3', { className: 'dcp-mode-card-title' }, '显示风格')),
              h('div', { className: 'dcp-mode-field' },
                h('div', { className: 'dcp-mode-field-head' },
                  h('span', { className: 'dcp-mode-label' }, '显示模式'),
                  h('div', { className: 'dcp-select-wrap' },
                    h('select', {
                      className: 'dcp-select',
                      'aria-label': '显示模式',
                      value: state.displayMode,
                      onChange: event => setMode(event.target.value),
                    },
                    h('option', { value: 'original' }, '原文显示'),
                    h('option', { value: 'collapsed' }, '标签收起')))),
                h('p', { className: 'dcp-mode-hint' },
                  '控制历史消息中前缀的呈现方式；只改变显示，不改变会话记录、模型输入和复制原文。'))),
            h('section', { className: 'dcp-mode-card' },
              h('div', { className: 'dcp-mode-card-head' },
                h('span', { className: 'dcp-mode-card-glyph', 'aria-hidden': true }, h(SlidersIcon)),
                h('h3', { className: 'dcp-mode-card-title' }, '使用风格')),
              h('div', { className: 'dcp-mode-field' },
                h('div', { className: 'dcp-mode-field-head' },
                  h('span', { className: 'dcp-mode-label' }, '弹窗高度设置'),
                  h(PopoverDimensionField, {
                    label: '弹窗高度设置',
                    value: state.popoverHeight,
                    min: MIN_POPOVER_HEIGHT,
                    max: MAX_POPOVER_HEIGHT,
                    onCommit: setPopoverHeight,
                  })),
                h('div', { className: 'dcp-mode-field-head dcp-mode-field-row' },
                  h('span', { className: 'dcp-mode-label' }, '弹窗宽度设置'),
                  h(PopoverDimensionField, {
                    label: '弹窗宽度设置',
                    value: state.popoverWidth,
                    min: MIN_POPOVER_WIDTH,
                    max: MAX_POPOVER_WIDTH,
                    onCommit: setPopoverWidth,
                  })),
                h('p', { className: 'dcp-mode-hint' },
                  `仅在下次打开选择弹窗时生效；默认宽度 ${DEFAULT_POPOVER_WIDTH}px、高度 ${DEFAULT_POPOVER_HEIGHT}px。可拖拽顶部调整高度、右侧调整宽度，或拖拽右上角同时调整。`))),
            h('section', { className: 'dcp-mode-card' },
              h('div', { className: 'dcp-mode-card-head' },
                h('span', { className: 'dcp-mode-card-glyph', 'aria-hidden': true }, h(BadgeIcon)),
                h('h3', { className: 'dcp-mode-card-title' }, '角标风格')),
              h('div', { className: 'dcp-mode-field' },
                h('div', { className: 'dcp-mode-field-head' },
                  h('span', { className: 'dcp-mode-label' }, '角标样式'),
                  h('div', { className: 'dcp-select-wrap' },
                    h('select', {
                      className: 'dcp-select',
                      'aria-label': '角标样式',
                      value: state.badgeStyle,
                      onChange: event => setBadgeStyle(event.target.value),
                    },
                    h('option', { value: 'solid' }, '实心白字'),
                    h('option', { value: 'outline' }, '空心黑字'),
                    h('option', { value: 'none' }, '无'))))))),
          h('p', { className: 'dcp-foot' }, '改动会自动保存并立即生效，无需重启。'),
          h('p', { className: 'dcp-star' },
            '觉得好用？点开下面的链接，在仓库右上角点 Star 支持一下：',
            h('a', {
              className: 'dcp-star-link',
              href: 'https://github.com/tangjiahui-cn/dsh-content-prefix',
              target: '_blank',
              rel: 'noopener noreferrer',
            },
            h('span', { className: 'dcp-star-glyph', 'aria-hidden': true }, '\u2605'),
            '点个 star'))))
    }

    function SettingsIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 18
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true,
      },
      h('path', {
        d: 'M8 5H5v14h3M11 8h8M11 12h8M11 16h5',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    const PREFIX_RULE = {
      id: 'content-prefix',
      order: 1000,
      match(text, from) {
        if (from !== 0) return undefined
        const parsed = parsePrefixedText(text)
        if (!parsed) return undefined
        return {
          id: 'content-prefix',
          start: 0,
          end: parsed.end,
          data: { content: parsed.content, separator: parsed.separator },
        }
      },
    }

    function PrefixNode(props) {
      const { node, store } = props
      const state = useStoreValue(store)
      useEffect(() => { void store.ensure() }, [store])
      const [expanded, setExpanded] = useState(false)
      if (state.displayMode === 'original') {
        return h('span', { className: 'dcp-prefix-original' }, node.data.content, node.data.separator)
      }
      return h('span', { className: 'dcp-prefix-node' },
        h('button', {
          type: 'button',
          className: 'dcp-prefix-toggle',
          'aria-expanded': expanded,
          onClick: () => setExpanded(value => !value),
        }, h('span', null, '已添加前缀'), h(Chevron)),
        expanded ? h('span', { className: 'dcp-prefix-body' }, node.data.content) : null)
    }

    function apply(ctx) {
      const store = createContentStore()
      const ui = createUiStore()
      const contexts = createContextStore()
      void store.ensure()
      ctx.effect(() => () => store.dispose(), 'content-prefix: client state')

      function openManager(context) {
        if (context && context.sessionId) contexts.focus(context.sessionId)
        try {
          const rows = typeof ctx.slots.entries === 'function' ? ctx.slots.entries('sidebar.settings') : []
          for (const row of rows) {
            if (!row || !row.store || typeof row.store.create !== 'function') continue
            const handle = row.store.create()
            if (handle && handle.actions && typeof handle.actions.openSection === 'function') {
              handle.actions.openSection('content-prefix')
              return true
            }
          }
        } catch (error) {
          console.warn('[content-prefix] could not open settings', error)
        }
        return false
      }

      ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
        name: 'conversation.input.left',
        id: 'content-prefix',
        order: 5,
        label: '对话前缀',
        inject: () => ({ store, ui, contexts }),
      }, InputLeft))

      ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
        name: 'conversation.input.overlay',
        id: 'content-prefix',
        order: 20,
        inject: () => ({ store, ui, openManager }),
      }, UsageOverlay))

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'content-prefix',
        order: 27,
        label: '对话前缀',
        inject: () => ({ store, contexts }),
      }, SettingsSection))

      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: 'dsh-content-prefix',
        inject: () => ({ store, contexts }),
      }, SettingsSection))

      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'content-prefix',
      }, SettingsIcon))

      ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({
        name: 'conversation.user.text.node',
        key: 'content-prefix',
        inject: () => ({ store }),
      }, PrefixNode))

      ctx.effect(() => ctx.uiConversation.userText.register(PREFIX_RULE), 'content-prefix: user-text matcher')
    }

    return {
      inject: ['slots', 'uiConversation'],
      apply,
    }
  },
})
