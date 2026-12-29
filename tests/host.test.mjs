import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import {
  contentPrefixDomainSpec,
  createContentHost,
  createPreStepHandler,
  isBlankOrdinarySession,
} from '../lib/host.js'
import { createApiHandler, MUTATE_PATH, STATE_PATH } from '../lib/api.js'
import {
  PREFIX_CLOSE,
  PREFIX_OPEN,
  PREFIX_SEPARATOR,
} from '../lib/core.js'

function createFakeDomain() {
  let globalValue = structuredClone(contentPrefixDomainSpec.global.initial)
  function table(name) {
    const values = new Map()
    const schema = contentPrefixDomainSpec.tables[name].valueSchema
    return {
      get(key) { return values.get(key) },
      entries() { return values.entries() },
      keys() { return values.keys() },
      get size() { return values.size },
      async put(key, value) {
        schema.parse(value)
        values.set(key, structuredClone(value))
      },
      async delete(key) { return values.delete(key) },
      async deleteMany(keys) {
        let count = 0
        for (const key of keys) if (values.delete(key)) count += 1
        return count
      },
      async update(key, change) {
        if (!values.has(key)) throw new Error('missing-key')
        const next = change(structuredClone(values.get(key)))
        schema.parse(next)
        values.set(key, structuredClone(next))
        return structuredClone(next)
      },
    }
  }
  const tables = { presets: table('presets'), sessions: table('sessions') }
  return {
    global: {
      get: () => globalValue,
      async set(value) {
        contentPrefixDomainSpec.global.schema.parse(value)
        globalValue = structuredClone(value)
      },
    },
    table(name) {
      if (!tables[name]) throw new Error(`unknown table ${name}`)
      return tables[name]
    },
    async close() {},
  }
}

function createRegistry(membership = {}, workspaceIdField = 'id') {
  return {
    list() {
      return Object.entries(membership).map(([workspaceId, sessionIds]) => ({
        [workspaceIdField]: workspaceId,
        title: `Project ${workspaceId}`,
        sessionIds,
      }))
    },
  }
}

function createHost(options = {}) {
  const domain = createFakeDomain()
  let nextId = 1
  const host = createContentHost({
    domain,
    createId: () => `preset-${nextId++}`,
    getWorkspaceRegistry: () => options.registry ?? createRegistry({
      w1: ['s1'],
      w2: ['s2'],
      wboth: ['s-multi'],
    }),
  })
  return { domain, host }
}

async function add(host, overrides = {}) {
  const snap = await host.applyOperation({
    type: 'addPreset',
    scope: 'global',
    workspaceId: null,
    label: '规则',
    value: '内容',
    ...overrides,
  })
  return snap
}

test('host starts with an empty library and stores display and popover settings in the global slot', async () => {
  const { host } = createHost()
  assert.deepEqual(host.snapshot('s1'), {
    presets: [], displayMode: 'collapsed', badgeStyle: 'solid', popoverHeight: 500, popoverWidth: 338, selectedIds: [],
  })
  await host.applyOperation({ type: 'setDisplayMode', mode: 'original' })
  assert.equal(host.snapshot().displayMode, 'original')
  await assert.rejects(host.applyOperation({ type: 'setDisplayMode', mode: 'other' }), { code: 'invalid-request' })
  await host.applyOperation({ type: 'setBadgeStyle', style: 'outline' })
  assert.equal(host.snapshot().badgeStyle, 'outline')
  await host.applyOperation({ type: 'setBadgeStyle', style: 'none' })
  assert.equal(host.snapshot().badgeStyle, 'none')
  await assert.rejects(host.applyOperation({ type: 'setBadgeStyle', style: 'other' }), { code: 'invalid-request' })
  await host.applyOperation({ type: 'setPopoverHeight', height: 420 })
  assert.equal(host.snapshot().popoverHeight, 420)
  await host.applyOperation({ type: 'setDisplayMode', mode: 'collapsed' })
  assert.equal(host.snapshot().popoverHeight, 420)
  await host.applyOperation({ type: 'setDisplayMode', mode: 'original' })
  await assert.rejects(host.applyOperation({ type: 'setPopoverHeight', height: 199 }), { code: 'invalid-request' })
  await assert.rejects(host.applyOperation({ type: 'setPopoverHeight', height: 801 }), { code: 'invalid-request' })
  await assert.rejects(host.applyOperation({ type: 'setPopoverHeight', height: '420' }), { code: 'invalid-request' })
  assert.equal(host.snapshot().popoverHeight, 420)
  await host.applyOperation({ type: 'setPopoverWidth', width: 480 })
  assert.equal(host.snapshot().popoverWidth, 480)
  await host.applyOperation({ type: 'setPopoverHeight', height: 420 })
  assert.equal(host.snapshot().popoverWidth, 480)
  await host.applyOperation({ type: 'setPopoverSize', width: 460, height: 360 })
  assert.equal(host.snapshot().popoverWidth, 460)
  assert.equal(host.snapshot().popoverHeight, 360)
  await assert.rejects(host.applyOperation({ type: 'setPopoverWidth', width: 259 }), { code: 'invalid-request' })
  await assert.rejects(host.applyOperation({ type: 'setPopoverWidth', width: 801 }), { code: 'invalid-request' })
  await assert.rejects(
    host.applyOperation({ type: 'setPopoverSize', width: 460, height: 199 }),
    { code: 'invalid-request' },
  )
  assert.equal(host.snapshot().popoverWidth, 460)
  assert.equal(host.snapshot().popoverHeight, 360)
})

test('host adds, edits, reorders and validates presets', async () => {
  const { host } = createHost()
  await add(host, { label: 'A', value: '甲' })
  await add(host, { label: 'B', value: '乙' })
  await add(host, { label: 'P2', value: '项二', scope: 'project', workspaceId: 'w1' })
  await add(host, { label: 'P1', value: '项一', scope: 'project', workspaceId: 'w1' })
  assert.deepEqual(host.snapshot('s1').presets.map(preset => preset.label), ['A', 'B', 'P2', 'P1'])
  assert.equal(host.snapshot().presets[0].defaultSelected, false)
  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { defaultSelected: true } })
  assert.equal(host.snapshot().presets.find(preset => preset.id === 'preset-1').defaultSelected, true)
  await assert.rejects(
    host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { defaultSelected: 'yes' } }),
    { code: 'invalid-request' },
  )
  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { defaultSelected: false } })

  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { label: ' ' } })
  assert.equal(host.snapshot().presets.find(preset => preset.id === 'preset-1').label, ' ')
  await assert.rejects(
    host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { value: PREFIX_OPEN } }),
    { code: 'reserved-marker' },
  )
  assert.equal(host.snapshot().presets.find(preset => preset.id === 'preset-1').label, ' ')

  await host.applyOperation({
    type: 'updatePreset', id: 'preset-1', changes: { label: 'A2', value: '甲二' },
  })
  assert.deepEqual(host.snapshot().presets.find(preset => preset.id === 'preset-1'), {
    ...host.snapshot().presets.find(preset => preset.id === 'preset-1'),
    label: 'A2',
    value: '甲二',
  })

  const ids = host.snapshot().presets
    .filter(preset => preset.scope === 'global')
    .map(preset => preset.id)
    .reverse()
  await host.applyOperation({ type: 'reorderPresets', scope: 'global', workspaceId: null, ids })
  assert.deepEqual(host.snapshot().presets.filter(preset => preset.scope === 'global').map(preset => preset.id), ids)
  await assert.rejects(
    host.applyOperation({ type: 'reorderPresets', scope: 'global', workspaceId: null, ids: ids.slice(1) }),
    { code: 'invalid-request' },
  )
})

test('invalid fields and unknown presets do not corrupt the library', async () => {
  const { host } = createHost()
  await add(host)
  const before = host.snapshot()
  await assert.rejects(add(host, { label: 42 }), { code: 'label-type' })
  await assert.rejects(add(host, { value: `x${PREFIX_CLOSE}` }), { code: 'reserved-marker' })
  await assert.rejects(
    host.applyOperation({ type: 'updatePreset', id: 'missing', changes: { label: 'x' } }),
    { code: 'preset-not-found' },
  )
  await assert.rejects(host.applyOperation({ type: 'unknown' }), { code: 'invalid-request' })
  assert.deepEqual(host.snapshot(), before)
})

test('blank rows append in order; a title alone becomes effective but injects no empty block', async () => {
  const { host } = createHost()
  const first = await add(host, { label: '', value: '' })
  assert.deepEqual(first.presets.map(preset => [preset.id, preset.label, preset.value]), [['preset-1', '', '']])
  const second = await add(host, { label: '', value: '' })
  assert.deepEqual(second.presets.map(preset => preset.id), ['preset-1', 'preset-2'])
  assert.deepEqual(host.effectiveSelected('s1'), [])
  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-1', selected: true })
  assert.deepEqual(host.effectiveSelected('s1'), [])
  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { label: 'A' } })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1'])
  const message = {
    id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '原文' }],
  }
  const decision = { kind: 'enter', messages: [message] }
  const unchanged = await createPreStepHandler(host)(
    { agent: { id: 's1' }, messages: [message] },
    async () => decision,
  )
  assert.equal(unchanged, decision)
  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { value: '甲' } })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1'])
})

test('selection keeps disabled ids, effective selection excludes them and re-enable restores them', async () => {
  const { host } = createHost()
  await add(host, { label: '全局', value: 'G' })
  await add(host, { label: '项目', value: 'P', scope: 'project', workspaceId: 'w1' })
  await add(host, { label: '别项目', value: 'X', scope: 'project', workspaceId: 'w2' })
  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-1', selected: true })
  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-2', selected: true })
  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-3', selected: true })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1', 'preset-2'])

  await host.applyOperation({ type: 'updatePreset', id: 'preset-2', changes: { enabled: false } })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1'])
  assert.ok(host.selectionOf('s1').includes('preset-2'))
  await host.applyOperation({ type: 'updatePreset', id: 'preset-2', changes: { enabled: true } })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1', 'preset-2'])
  await host.applyOperation({ type: 'setSelected', sessionId: 'ungrouped', presetId: 'preset-1', selected: true })
  await host.applyOperation({ type: 'setSelected', sessionId: 'ungrouped', presetId: 'preset-2', selected: true })
  assert.deepEqual(host.effectiveSelected('ungrouped').map(preset => preset.id), ['preset-1'])
})

test('setAllSelected adds or removes only usable presets for the session scope', async () => {
  const { host } = createHost()
  await add(host, { label: '全局一', value: 'G1' })
  await add(host, { label: '全局二', value: 'G2' })
  await add(host, { label: '项目一', value: 'P1', scope: 'project', workspaceId: 'w1' })
  await add(host, { label: '别项目', value: 'X', scope: 'project', workspaceId: 'w2' })
  await add(host, { label: '已停用', value: 'Off', enabled: false })
  await add(host, { label: '', value: '' })
  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-5', selected: true })

  await host.applyOperation({ type: 'setAllSelected', sessionId: 's1', selected: true })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1', 'preset-2', 'preset-3'])
  assert.ok(host.selectionOf('s1').includes('preset-5'))
  await host.applyOperation({ type: 'setAllSelected', sessionId: 's1', selected: false })
  assert.deepEqual(host.effectiveSelected('s1'), [])
  assert.ok(host.selectionOf('s1').includes('preset-5'))

  await host.applyOperation({ type: 'setAllSelected', sessionId: 'ungrouped', selected: true })
  assert.deepEqual(host.effectiveSelected('ungrouped').map(preset => preset.id), ['preset-1', 'preset-2'])
  await host.applyOperation({ type: 'setAllSelected', sessionId: 's2', selected: true })
  assert.deepEqual(host.effectiveSelected('s2').map(preset => preset.id), ['preset-1', 'preset-2', 'preset-4'])
  await assert.rejects(
    host.applyOperation({ type: 'setAllSelected', sessionId: 's1', selected: 'yes' }),
    { code: 'invalid-request' },
  )
})

test('blank new sessions follow current defaults by scope and can override them explicitly', async () => {
  const { host } = createHost()
  await add(host, { label: '全局默认', value: 'G', defaultSelected: true })
  await add(host, { label: '项目默认', value: 'P', scope: 'project', workspaceId: 'w1', defaultSelected: true })
  await add(host, { label: '别项目默认', value: 'X', scope: 'project', workspaceId: 'w2', defaultSelected: true })
  await add(host, { label: '普通预置', value: 'N' })
  assert.equal(host.trackBlankSession('s1'), true)
  assert.equal(host.trackBlankSession('s1'), false)
  assert.deepEqual(host.snapshot('s1').selectedIds, ['preset-1', 'preset-2', 'preset-3'])
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1', 'preset-2'])

  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { defaultSelected: false } })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-2'])
  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { defaultSelected: true } })

  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-2', selected: false })
  assert.equal(host.selectionOf('s1').includes('preset-2'), false)
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1'])
  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { defaultSelected: false } })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1'])

  assert.equal(host.trackBlankSession('s2'), true)
  assert.deepEqual(host.effectiveSelected('s2').map(preset => preset.id), ['preset-3'])
  await host.applyOperation({ type: 'updatePreset', id: 'preset-3', changes: { enabled: false } })
  assert.deepEqual(host.effectiveSelected('s2'), [])
  await host.applyOperation({ type: 'updatePreset', id: 'preset-3', changes: { enabled: true } })
  assert.deepEqual(host.effectiveSelected('s2').map(preset => preset.id), ['preset-3'])
})

test('first user message freezes a blank session selection so later default changes do not modify it', async () => {
  const { host } = createHost()
  await add(host, { label: '全局默认', value: 'G', defaultSelected: true })
  await add(host, { label: '项目默认', value: 'P', scope: 'project', workspaceId: 'w1', defaultSelected: true })
  host.trackBlankSession('s1')
  const message = {
    id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '原文' }],
  }
  const preStep = createPreStepHandler(host)
  const decision = await preStep(
    { agent: { id: 's1' }, messages: [message] },
    async () => ({ kind: 'enter', messages: [message] }),
  )
  assert.equal(decision.messages[0].content[0].text,
    `${PREFIX_OPEN}G${PREFIX_SEPARATOR}P${PREFIX_CLOSE}${PREFIX_SEPARATOR}原文`)
  await host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { defaultSelected: false } })
  await add(host, { label: '后来默认', value: 'H', defaultSelected: true })
  assert.deepEqual(host.effectiveSelected('s1').map(preset => preset.id), ['preset-1', 'preset-2'])
  const next = {
    id: 'u2', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '下一轮' }],
  }
  const result = await preStep(
    { agent: { id: 's1' }, messages: [next] },
    async () => ({ kind: 'enter', messages: [next] }),
  )
  assert.ok(result.messages[0].content[0].text.startsWith(PREFIX_OPEN))
  assert.ok(!result.messages[0].content[0].text.includes('H'))
})

test('default selection only tracks ordinary unseeded blank sessions', async () => {
  const blank = { id: 'blank', header: { origin: undefined, isSeeded: false } }
  assert.equal(isBlankOrdinarySession(blank, { blank: true }), true)
  assert.equal(isBlankOrdinarySession({ ...blank, header: { ...blank.header, origin: 'subagent' } }, { blank: true }), false)
  assert.equal(isBlankOrdinarySession({ ...blank, header: { ...blank.header, origin: 'side' } }, { blank: true }), false)
  assert.equal(isBlankOrdinarySession({ ...blank, header: { ...blank.header, isSeeded: true } }, { blank: true }), false)
  assert.equal(isBlankOrdinarySession(blank, { blank: false }), false)
  assert.equal(isBlankOrdinarySession({ id: '', header: {} }, { blank: true }), false)
})

test('deleting a preset removes it from every session selection', async () => {
  const { host } = createHost()
  await add(host)
  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-1', selected: true })
  await host.applyOperation({ type: 'setSelected', sessionId: 's2', presetId: 'preset-1', selected: true })
  await host.applyOperation({ type: 'deletePreset', id: 'preset-1' })
  assert.deepEqual(host.snapshot('s1').selectedIds, [])
  assert.deepEqual(host.snapshot('s2').selectedIds, [])
})

test('serialized writes keep both field edits under concurrent requests', async () => {
  const { host } = createHost()
  await add(host, { label: 'A', value: '旧' })
  await Promise.all([
    host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { label: 'B' } }),
    host.applyOperation({ type: 'updatePreset', id: 'preset-1', changes: { value: '新' } }),
    host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-1', selected: true }),
  ])
  assert.equal(host.snapshot('s1').presets[0].label, 'B')
  assert.equal(host.snapshot('s1').presets[0].value, '新')
  assert.deepEqual(host.snapshot('s1').selectedIds, ['preset-1'])
})

test('project resolution requires one workspace and unknown or multiple membership is no project', async () => {
  const { host } = createHost({
    registry: createRegistry({ w1: ['one'], wboth: ['both'], w2: ['both'] }),
  })
  assert.equal(host.resolveWorkspaceId('one'), 'w1')
  assert.equal(host.resolveWorkspaceId('both'), null)
  assert.equal(host.resolveWorkspaceId('none'), null)
  const noWorkspace = createContentHost({
    domain: createFakeDomain(),
    getWorkspaceRegistry: () => undefined,
  })
  assert.equal(noWorkspace.resolveWorkspaceId('one'), null)
})

test('project resolution accepts the real Workspace.id and the legacy workspaceId shape', async () => {
  const real = createHost({ registry: createRegistry({ w1: ['s1'] }) })
  assert.equal(real.host.resolveWorkspaceId('s1'), 'w1')

  const legacy = createHost({ registry: createRegistry({ w1: ['s1'] }, 'workspaceId') })
  assert.equal(legacy.host.resolveWorkspaceId('s1'), 'w1')
})

test('pre-step wraps only the current claimed user messages and preserves decision extras', async () => {
  const { host } = createHost()
  await add(host, { label: '全局', value: 'G' })
  await add(host, { label: '项目', value: 'P', scope: 'project', workspaceId: 'w1' })
  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-1', selected: true })
  await host.applyOperation({ type: 'setSelected', sessionId: 's1', presetId: 'preset-2', selected: true })
  const preStep = createPreStepHandler(host)
  const claimed = [{
    id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '原文' }],
  }]
  const runtime = {
    id: 'r1', role: 'user', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: '上下文' }],
  }
  const other = {
    id: 'u-other', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '其他' }],
  }
  const decision = { kind: 'enter', messages: [claimed[0], runtime, other], startsRequestSeries: true }
  const result = await preStep({ agent: { id: 's1' }, messages: claimed }, async () => decision)
  assert.equal(result.startsRequestSeries, true)
  assert.equal(result.messages[1], runtime)
  assert.equal(result.messages[2], other)
  assert.equal(result.messages[0].content[0].text,
    `${PREFIX_OPEN}G${PREFIX_SEPARATOR}P${PREFIX_CLOSE}${PREFIX_SEPARATOR}原文`)
  assert.equal(decision.messages[0].content[0].text, '原文')

  const nextUser = {
    id: 'u2', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '下一轮' }],
  }
  const next = await preStep({ agent: { id: 's1' }, messages: [nextUser] }, async () => ({
    kind: 'enter', messages: [nextUser],
  }))
  assert.ok(next.messages[0].content[0].text.startsWith(PREFIX_OPEN))

  const toolStep = await preStep({ agent: { id: 's1' }, messages: [] }, async () => ({ kind: 'enter', messages: [runtime] }))
  assert.equal(toolStep.messages[0], runtime)

  const emptyHost = createHost().host
  const emptyDecision = { kind: 'enter', messages: [nextUser] }
  const unchanged = await createPreStepHandler(emptyHost)(
    { agent: { id: 's1' }, messages: [nextUser] },
    async () => emptyDecision,
  )
  assert.equal(unchanged, emptyDecision)
})

test('pre-step leaves a rejected or separately selected child session unchanged', async () => {
  const { host } = createHost()
  await add(host, { label: '全局', value: 'G' })
  await host.applyOperation({ type: 'setSelected', sessionId: 'parent', presetId: 'preset-1', selected: true })
  const child = {
    id: 'child-message', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '子消息' }],
  }
  const childDecision = { kind: 'enter', messages: [child] }
  const unchanged = await createPreStepHandler(host)(
    { agent: { id: 'child' }, messages: [child] }, async () => childDecision,
  )
  assert.equal(unchanged, childDecision)
  const rejected = { kind: 'reject' }
  assert.equal(await createPreStepHandler(host)(
    { agent: { id: 'parent' }, messages: [child] }, async () => rejected,
  ), rejected)
})

test('state routes read and mutate the Host model', async t => {
  const { host } = createHost()
  const server = createServer(createApiHandler(host))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`

  let response = await fetch(`${base}${STATE_PATH}?sessionId=s1`)
  assert.equal(response.status, 200)
  let body = await response.json()
  assert.equal(body.ok, true)
  assert.deepEqual(body.value, {
    presets: [], displayMode: 'collapsed', badgeStyle: 'solid', popoverHeight: 500, popoverWidth: 338, selectedIds: [],
  })

  response = await fetch(`${base}${MUTATE_PATH}?sessionId=s1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'addPreset', scope: 'global', workspaceId: null, label: 'A', value: '内容' }),
  })
  assert.equal(response.status, 200)
  body = await response.json()
  assert.equal(body.value.presets[0].label, 'A')

  response = await fetch(`${base}${MUTATE_PATH}?sessionId=s1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'addPreset', scope: 'global', workspaceId: null, label: '', value: 'x' }),
  })
  assert.equal(response.status, 200)

  response = await fetch(`${base}${MUTATE_PATH}?sessionId=s1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'addPreset', scope: 'global', workspaceId: null, label: 'B', value: PREFIX_CLOSE }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'reserved-marker')

  response = await fetch(`${base}${STATE_PATH}`)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).value.presets.length, 2)

  response = await fetch(`${base}${MUTATE_PATH}`, { method: 'GET' })
  assert.equal(response.status, 405)
  response = await fetch(`${base}/not-a-route`)
  assert.equal(response.status, 404)
})
