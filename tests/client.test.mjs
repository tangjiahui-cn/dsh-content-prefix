import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import {
  PREFIX_CLOSE,
  PREFIX_OPEN,
  PREFIX_SEPARATOR,
  injectText,
} from '../lib/core.js'

const clientSource = await readFile(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')
const fakeReact = {
  createElement() {},
  useCallback(value) { return value },
  useEffect() {},
  useLayoutEffect() {},
  useMemo(factory) { return factory() },
  useRef(value) { return { current: value } },
  useState(value) { return [value, () => {}] },
}

function createRemote(initial) {
  const state = structuredClone(initial)
  let openedSection
  const managerRows = [{
    store: {
      create() {
        return { actions: { openSection(id) { openedSection = id } } }
      },
    },
  }]
  return {
    state,
    get openedSection() { return openedSection },
    set openedSection(value) { openedSection = value },
    managerRows,
    fetch: async (url, init = {}) => {
      if (String(url).includes('/state')) {
        const parsed = new URL(String(url), 'http://local.test')
        const sessionId = parsed.searchParams.get('sessionId')
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, value: { ...structuredClone(state), selectedIds: sessionId ? state.selection : [] } }),
        }
      }
      const body = JSON.parse(init.body)
      if (body.type === 'setDisplayMode') state.displayMode = body.mode
      if (body.type === 'setSelected') {
        state.selection = state.selection.filter(id => id !== body.presetId)
        if (body.selected) state.selection.push(body.presetId)
      }
      if (body.type === 'updatePreset' && body.changes.value === PREFIX_CLOSE) {
        return {
          ok: false,
          status: 400,
          json: async () => ({ ok: false, error: { code: 'reserved-marker', message: '内容不能包含保留标记。' } }),
        }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, value: { ...structuredClone(state), selectedIds: state.selection } }),
      }
    },
  }
}

function boot(remote) {
  let loaded
  const registrations = new Map()
  const rules = []
  const cleanups = []
  const sandbox = {
    window: { __ModuleLoader__: { load(definition) { loaded = definition } } },
    console,
    fetch: remote.fetch,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' })
  const plugin = loaded.factory(name => {
    if (name === 'react') return fakeReact
    throw new Error(`unexpected require ${name}`)
  })
  const ctx = {
    slots: {
      inject(name, install) { install() },
      register(options, component) {
        registrations.set(options.name, { options, component })
        return () => registrations.delete(options.name)
      },
      entries(name) { return name === 'sidebar.settings' ? remote.managerRows : [] },
    },
    uiConversation: {
      userText: {
        register(rule) {
          rules.push(rule)
          return () => { rules.splice(rules.indexOf(rule), 1) }
        },
      },
    },
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return dispose
    },
  }
  plugin.apply(ctx)
  return { ctx, plugin, registrations, rules, cleanups }
}

const initial = {
  presets: [{
    id: 'preset-1', label: '全局', value: '内容', scope: 'global', workspaceId: null,
    enabled: true, order: 0, editorHeight: 76,
  }],
  displayMode: 'collapsed',
  selection: ['preset-1'],
}

test('client asset is a lazy module factory with explicit plugin services', () => {
  const remote = createRemote(initial)
  const { plugin, registrations } = boot(remote)
  assert.deepEqual(JSON.parse(JSON.stringify(plugin.inject)), ['slots', 'uiConversation'])
  assert.equal(typeof plugin.apply, 'function')
  assert.deepEqual([...registrations.keys()].sort(), [
    'conversation.input.left',
    'conversation.input.overlay',
    'conversation.user.text.node',
    'plugins.bundle.config',
    'settings.section',
    'settings.section.icon',
  ])
  assert.equal(registrations.get('plugins.bundle.config').options.key, 'dsh-content-prefix')
  assert.equal(registrations.get('plugins.bundle.config').component, registrations.get('settings.section').component)
  assert.equal(registrations.get('settings.section').options.id, 'content-prefix')
  assert.equal(registrations.get('settings.section').options.label, '对话前缀')
  assert.equal(registrations.get('settings.section.icon').options.id, 'content-prefix')
  assert.equal(registrations.get('conversation.user.text.node').options.key, 'content-prefix')
})

test('client matcher accepts only a complete marker pair at the beginning', () => {
  const remote = createRemote(initial)
  const { rules } = boot(remote)
  assert.equal(rules.length, 1)
  const rule = rules[0]
  assert.equal(rule.id, 'content-prefix')
  assert.equal(rule.match(PREFIX_OPEN + 'A' + PREFIX_CLOSE, 0).end, PREFIX_OPEN.length + 1 + PREFIX_CLOSE.length)
  const withSeparator = PREFIX_OPEN + 'A' + PREFIX_CLOSE + PREFIX_SEPARATOR + '原文'
  assert.deepEqual(JSON.parse(JSON.stringify(rule.match(withSeparator, 0))), {
    id: 'content-prefix',
    start: 0,
    end: withSeparator.length - 2,
    data: { content: 'A', separator: PREFIX_SEPARATOR },
  })
  assert.equal(rule.match('前缀' + PREFIX_OPEN + 'A' + PREFIX_CLOSE, 0), undefined)
  assert.equal(rule.match(PREFIX_OPEN + 'A', 0), undefined)
  assert.equal(rule.match(withSeparator, 1), undefined)
})

test('client store reads Host state and sends mutations with the session id', async () => {
  const remote = createRemote(initial)
  const { registrations } = boot(remote)
  const injected = registrations.get('conversation.input.overlay').options.inject()
  await injected.store.ensure('s1')
  let state = injected.store.getSnapshot()
  assert.deepEqual(state.presets.map(preset => preset.id), ['preset-1'])
  assert.deepEqual(state.selections.s1, ['preset-1'])
  const result = await injected.store.mutate({ type: 'setDisplayMode', mode: 'original' }, 's1')
  assert.deepEqual(JSON.parse(JSON.stringify(result)).ok, true)
  state = injected.store.getSnapshot()
  assert.equal(state.displayMode, 'original')
})

test('client store reports rejected mutations without replacing the previous snapshot', async () => {
  const remote = createRemote(initial)
  const { registrations } = boot(remote)
  const injected = registrations.get('conversation.input.overlay').options.inject()
  await injected.store.ensure('s1')
  await injected.store.mutate({ type: 'updatePreset', id: 'preset-1', changes: { value: PREFIX_CLOSE } }, 's1')
  const state = injected.store.getSnapshot()
  assert.equal(state.presets[0].label, '全局')
  assert.equal(state.error, '内容不能包含保留标记。')
})

test('UI store resets the filter on tab changes and starts in global', () => {
  const remote = createRemote(initial)
  const { registrations } = boot(remote)
  const { ui } = registrations.get('conversation.input.overlay').options.inject()
  assert.deepEqual(JSON.parse(JSON.stringify(ui.getSnapshot())), {
    openSessionId: null, scope: 'global', query: '', viewIds: null, anchor: null,
    popoverHeight: 500, popoverWidth: 338,
  })
  const anchor = {}
  ui.open('s1', anchor)
  assert.equal(ui.getSnapshot().openSessionId, 's1')
  assert.equal(ui.getSnapshot().anchor, anchor)
  assert.equal(ui.getSnapshot().popoverHeight, 500)
  assert.equal(ui.getSnapshot().popoverWidth, 338)
  ui.setScope('project')
  ui.snapshotSelection(['preset-1'])
  assert.deepEqual(JSON.parse(JSON.stringify(ui.getSnapshot().viewIds)), ['preset-1'])
  ui.setScope('global')
  assert.equal(ui.getSnapshot().viewIds, null)
  ui.open('s1', anchor, { width: 460, height: 420 })
  assert.equal(ui.getSnapshot().popoverHeight, 420)
  assert.equal(ui.getSnapshot().popoverWidth, 460)
  ui.setPopoverSize(480, 440)
  assert.equal(ui.getSnapshot().popoverHeight, 440)
  assert.equal(ui.getSnapshot().popoverWidth, 480)
  ui.close()
  assert.equal(ui.getSnapshot().openSessionId, null)
  assert.equal(ui.getSnapshot().anchor, null)
  assert.equal(ui.getSnapshot().popoverHeight, 500)
  assert.equal(ui.getSnapshot().popoverWidth, 338)
})

test('manager opener follows the quick-phrases slot-store protocol and reports absence', () => {
  const remote = createRemote(initial)
  const { registrations } = boot(remote)
  const injected = registrations.get('conversation.input.overlay').options.inject()
  assert.equal(injected.openManager({ sessionId: 's1', workspaceId: 'w1' }), true)
  assert.equal(remote.openedSection, 'content-prefix')
  remote.managerRows.length = 0
  assert.equal(injected.openManager({ sessionId: 's1' }), false)
})

test('injection helper is byte-for-byte stable at the client boundary', () => {
  const values = [
    { id: 'g', value: 'G', scope: 'global', workspaceId: null, enabled: true, order: 0 },
    { id: 'p', value: 'P', scope: 'project', workspaceId: 'w1', enabled: true, order: 0 },
  ]
  assert.equal(
    injectText('原文', values),
    `${PREFIX_OPEN}G${PREFIX_SEPARATOR}P${PREFIX_CLOSE}${PREFIX_SEPARATOR}原文`,
  )
})
