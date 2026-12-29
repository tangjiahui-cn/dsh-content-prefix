import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import React from 'react'
import TestRenderer from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { act } = TestRenderer

const clientSource = await readFile(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')
const OPEN = '<dsh-content-prefix-v1>'
const CLOSE = '</dsh-content-prefix-v1>'

function createRemote() {
  const state = {
    presets: [
      { id: 'g1', label: '全局一', value: '全局内容一', scope: 'global', workspaceId: null, enabled: true, defaultSelected: true, order: 0, editorHeight: 76 },
      { id: 'g2', label: '全局二', value: '全局内容二', scope: 'global', workspaceId: null, enabled: true, order: 1, editorHeight: 76 },
      { id: 'p1', label: '项目一', value: '项目内容一', scope: 'project', workspaceId: 'w1', enabled: true, order: 0, editorHeight: 76 },
      { id: 'p2', label: '别项目', value: '别项目内容', scope: 'project', workspaceId: 'w2', enabled: true, order: 0, editorHeight: 76 },
      { id: 'off', label: '已停用', value: '停用内容', scope: 'global', workspaceId: null, enabled: false, order: 2, editorHeight: 76 },
    ],
    displayMode: 'original',
    badgeStyle: 'solid',
    popoverHeight: 500,
    popoverWidth: 338,
    selection: ['g1'],
  }
  const managerRows = [{
    store: { create() { return { actions: { openSection(id) { state.openedSection = id } } } } },
  }]
  let nextId = 0
  return {
    state,
    managerRows,
    async fetch(url, init = {}) {
      if (String(url).includes('/state')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { ...structuredClone(state), selectedIds: [...state.selection] } }) }
      }
      const body = JSON.parse(init.body)
      let createdId
      if (body.type === 'setSelected') {
        state.selection = state.selection.filter(id => id !== body.presetId)
        if (body.selected) state.selection.push(body.presetId)
      }
      if (body.type === 'setAllSelected') {
        const usable = state.presets.filter(item => item.enabled
          && typeof item.label === 'string' && item.label.trim() !== ''
          && (item.scope === 'global'
            || (item.scope === 'project' && item.workspaceId === 'w1')))
          .map(item => item.id)
        state.selection = body.selected
          ? [...new Set([...state.selection, ...usable])]
          : state.selection.filter(id => !usable.includes(id))
      }
      if (body.type === 'setDisplayMode') state.displayMode = body.mode
      if (body.type === 'setBadgeStyle') state.badgeStyle = body.style
      if (body.type === 'setPopoverHeight') state.popoverHeight = body.height
      if (body.type === 'setPopoverWidth') state.popoverWidth = body.width
      if (body.type === 'setPopoverSize') {
        state.popoverWidth = body.width
        state.popoverHeight = body.height
      }
      if (body.type === 'updatePreset') {
        const preset = state.presets.find(item => item.id === body.id)
        Object.assign(preset, body.changes)
      }
      if (body.type === 'addPreset') {
        const scope = body.scope
        const workspaceId = scope === 'project' ? body.workspaceId : null
        const scoped = state.presets.filter(item => item.scope === scope
          && (scope === 'global' || item.workspaceId === workspaceId))
        const id = `new-${++nextId}`
        createdId = id
        state.presets.push({
          id,
          label: body.label,
          value: body.value,
          scope,
          workspaceId,
          enabled: true,
          defaultSelected: body.defaultSelected === true,
          order: scoped.reduce((highest, item) => Math.max(highest, item.order), -1) + 1,
          editorHeight: body.editorHeight ?? 76,
        })
      }
      if (body.type === 'deletePreset') {
        state.presets = state.presets.filter(item => item.id !== body.id)
        state.selection = state.selection.filter(id => id !== body.id)
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          value: {
            ...structuredClone(state),
            ...(createdId === undefined ? {} : { createdId }),
            selectedIds: [...state.selection],
          },
        }),
      }
    },
  }
}

function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node.props && node.props.children !== undefined) return textOf(node.props.children)
  if (Array.isArray(node.children)) return node.children.map(textOf).join('')
  return ''
}

function buttonByText(root, text) {
  const buttons = root.findAllByType('button')
  const found = buttons.find(button => textOf(button.props.children) === text)
  assert.ok(found, `button ${JSON.stringify(text)} not found; buttons: ${buttons.map(button => textOf(button.props.children)).join(' | ')}`)
  return found
}

function createHarness(remote, registrations) {
  return {
    input: registrations.get('conversation.input.left').component,
    overlay: registrations.get('conversation.input.overlay').component,
    settings: registrations.get('settings.section').component,
    bundle: registrations.get('plugins.bundle.config').component,
    node: registrations.get('conversation.user.text.node').component,
    inputInject: registrations.get('conversation.input.left').options.inject(),
    overlayInject: registrations.get('conversation.input.overlay').options.inject(),
    settingsInject: registrations.get('settings.section').options.inject(),
    bundleInject: registrations.get('plugins.bundle.config').options.inject(),
    nodeInject: registrations.get('conversation.user.text.node').options.inject(),
  }
}

async function boot(remote, windowOptions = {}) {
  let definition
  const registrations = new Map()
  const sandbox = {
    window: { __ModuleLoader__: { load(loaded) { definition = loaded } }, ...windowOptions },
    console,
    fetch: remote.fetch,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' })
  const plugin = definition.factory(name => {
    if (name === 'react') return React
    throw new Error(`unexpected require ${name}`)
  })
  const ctx = {
    slots: {
      inject(_name, install) { install() },
      register(options, component) {
        registrations.set(options.name, { options, component })
        return () => registrations.delete(options.name)
      },
      entries(name) { return name === 'sidebar.settings' ? remote.managerRows : [] },
    },
    uiConversation: { userText: { register() { return () => {} } } },
    effect(callback) { return callback() },
  }
  await act(async () => {
    plugin.apply(ctx)
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  return createHarness(remote, registrations)
}

const workspaces = { items: [{ workspaceId: 'w1', title: 'Project A', sessionIds: ['s1'] }] }
function propsFor(h, sessionId = 's1', workspaceList = workspaces) {
  return {
    ...h.inputInject,
    ...h.overlayInject,
    sessionId,
    useWorkspaces: selector => selector(workspaceList),
  }
}

test('使用页：入口打开浮层，显示有效选中数，支持切 tab 和勾选', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  const entry = root.findByProps({ 'aria-haspopup': 'dialog' })
  assert.equal(entry.props['data-dcp-tip'], '对话前缀')
  assert.equal(entry.props.title, undefined)
  assert.equal(entry.props['aria-label'], '选择对话前缀（已启用 1 条）')
  assert.equal(entry.findAllByType('svg').length, 1)
  await act(async () => { entry.props.onClick() })
  const dialog = root.findByProps({ role: 'dialog' })
  assert.ok(textOf(dialog.props.children).includes('对话前缀'))
  assert.ok(textOf(dialog.props.children).includes('全局一'))
  const manageButton = dialog.findByProps({ 'aria-label': '管理预置' })
  assert.equal(manageButton.type, 'button')
  assert.equal(manageButton.findByType('svg').props['aria-hidden'], true)
  assert.ok(!textOf(dialog.props.children).includes('管理预置'))
  assert.equal(dialog.findAll(node => node.type === 'input' && node.props.type === 'checkbox').length, 3)
  assert.equal(dialog.findAll(node => node.props && node.props.className === 'dcp-item-scope').length, 0)
  assert.equal(
    dialog.findAllByType('label').find(label => textOf(label.props.children).includes('全局一')).props['data-checked'],
    'true',
  )
  const count = buttonByText(dialog, '选中1条')
  assert.equal(count.props.disabled, false)

  await act(async () => { buttonByText(dialog, '项目').props.onClick() })
  const projectDialog = root.findByProps({ role: 'dialog' })
  assert.ok(textOf(projectDialog.props.children).includes('项目一'))
  assert.ok(!textOf(projectDialog.props.children).includes('别项目'))

  const projectCheckbox = projectDialog.findAll(node =>
    node.type === 'input' && node.props.type === 'checkbox')[0]
  await act(async () => { projectCheckbox.props.onChange({ target: { checked: true } }) })
  assert.ok(remote.state.selection.includes('p1'))
  assert.equal(buttonByText(root.findByProps({ role: 'dialog' }), '选中2条').props.disabled, false)
  await act(async () => { renderer.unmount() })
})

test('使用页：角标支持实心白字、空心黑字和无', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.input, props))
  })
  const badge = () => renderer.root.findByProps({ className: 'dcp-left-badge' })
  assert.equal(badge().props['data-style'], 'solid')
  assert.equal(textOf(badge().props.children), '1')
  await act(async () => {
    await h.inputInject.store.mutate({ type: 'setBadgeStyle', style: 'outline' }, 's1')
  })
  assert.equal(badge().props['data-style'], 'outline')
  await act(async () => {
    await h.inputInject.store.mutate({ type: 'setBadgeStyle', style: 'none' }, 's1')
  })
  assert.equal(renderer.root.findAllByProps({ className: 'dcp-left-badge' }).length, 0)
  const outlineStart = clientSource.indexOf('.dcp-left-badge[data-style="outline"] {')
  const outlineRule = clientSource.slice(outlineStart, clientSource.indexOf('}', outlineStart) + 1)
  assert.ok(outlineRule.includes('min-width: 20px;'))
  assert.ok(outlineRule.includes('background: var(--dsw-alias-bg-layer-1);'))
  assert.ok(outlineRule.includes('color: var(--dsw-alias-label-primary);'))
  assert.ok(outlineRule.includes('box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent), 0 2px 4px color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent);'))
  assert.ok(!outlineRule.includes('inset'))
  await act(async () => { renderer.unmount() })
})

test('使用页：角标在选中 999 时显示 999，超过 999 显示 999+', async () => {
  const renderText = async count => {
    const remote = createRemote()
    remote.state.presets = Array.from({ length: count }, (_, index) => ({
      id: `g-${index}`,
      label: `全局${index}`,
      value: '内容',
      scope: 'global',
      workspaceId: null,
      enabled: true,
      order: index,
      editorHeight: 76,
    }))
    remote.state.selection = remote.state.presets.map(preset => preset.id)
    const h = await boot(remote)
    let renderer
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(h.input, propsFor(h)))
    })
    const value = textOf(renderer.root.findByProps({ className: 'dcp-left-badge' }).props.children)
    await act(async () => { renderer.unmount() })
    return value
  }
  assert.equal(await renderText(999), '999')
  assert.equal(await renderText(1000), '999+')
})

test('使用页：底部全选框展示半选状态并支持全选与取消全选', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  await act(async () => { root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick() })
  const master = () => root.findByProps({ className: 'dcp-select-all' })
  let node = {}
  master().props.ref(node)
  assert.equal(master().props.checked, false)
  assert.equal(node.indeterminate, true)
  assert.equal(master().props.disabled, false)
  assert.equal(master().props['aria-label'], '全选对话前缀')
  assert.ok(buttonByText(root.findByProps({ role: 'dialog' }), '选中1条'))

  await act(async () => {
    master().props.onChange({ target: { checked: true } })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.deepEqual([...remote.state.selection].sort(), ['g1', 'g2', 'p1'])
  node = {}
  master().props.ref(node)
  assert.equal(master().props.checked, true)
  assert.equal(node.indeterminate, false)
  assert.equal(master().props['aria-label'], '取消全选对话前缀')
  assert.ok(textOf(renderer.toJSON()).includes('选中3条'))

  await act(async () => {
    master().props.onChange({ target: { checked: false } })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  node = {}
  master().props.ref(node)
  assert.equal(master().props.checked, false)
  assert.equal(node.indeterminate, false)
  assert.deepEqual(remote.state.selection, [])
  assert.ok(textOf(renderer.toJSON()).includes('选中0条'))
  await act(async () => { renderer.unmount() })
})

test('使用页：入口图标只保留对话气泡', () => {
  const prefixGlyph = clientSource.slice(
    clientSource.indexOf('function PrefixGlyph'),
    clientSource.indexOf('function Chevron'),
  )
  assert.ok(prefixGlyph.includes('M22 17a2 2 0 0 1-2 2H6.828'))
  assert.ok(prefixGlyph.includes("d: 'M7 7h8M7 11h10M7 15h6'"))
  assert.ok(!clientSource.includes('dcp-left-chevron'))
  assert.ok(!prefixGlyph.includes('M8 5H5v14h3M11 8h8M11 12h8M11 16h5'))
})

test('使用页：搜索框高度固定为 31px', () => {
  assert.match(clientSource, /\.dcp-search \{[^}]*flex: none;[^}]*height: 31px; min-height: 31px;/)
  assert.match(clientSource, /\.dcp-search-input \{[^}]*height: 20px;/)
})

test('使用页：入口 tooltip 使用 DSH 风格的深色浮层', () => {
  assert.match(clientSource, /\.dcp-left-button::after \{[^}]*content: attr\(data-dcp-tip\);[^}]*bottom: calc\(100% \+ 8px\);[^}]*background: var\(--dsw-alias-tooltip-bg, #2b303b\);[^}]*color: var\(--dsw-alias-tooltip-label, #fff\);[^}]*font-size: 13px; font-weight: 400; line-height: 20px;/)
  assert.match(clientSource, /\.dcp-left-button:hover::after, \.dcp-left-button:focus-visible::after \{ opacity: 1; visibility: visible;/)
})

test('设置页：默认勾选提示使用深色浮层且悬停立即显示', () => {
  assert.match(clientSource, /\.dcp-default-toggle::before \{[^}]*content: "";[^}]*border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 5px solid var\(--dsw-alias-tooltip-bg, #2b303b\);/)
  assert.match(clientSource, /\.dcp-default-toggle:hover::before, \.dcp-default-toggle:has\(\.dcp-default-checkbox:focus-visible\)::before \{[^}]*opacity: 1; visibility: visible;/)
  assert.match(clientSource, /\.dcp-default-toggle::after \{[^}]*content: attr\(data-dcp-tip\);[^}]*background: var\(--dsw-alias-tooltip-bg, #2b303b\);[^}]*color: var\(--dsw-alias-tooltip-label, #fff\);/)
  assert.match(clientSource, /\.dcp-default-toggle::after \{[^}]*opacity: 0; visibility: hidden;/)
  assert.match(clientSource, /\.dcp-default-toggle:hover::after, \.dcp-default-toggle:has\(\.dcp-default-checkbox:focus-visible\)::after \{[^}]*transition: opacity \.08s ease, visibility 0s;/)
  assert.doesNotMatch(clientSource, /\.dcp-default-toggle:focus-within/)
  assert.doesNotMatch(clientSource, /\.dcp-default-toggle:hover::after[^{]*\{[^}]*\.45s/)
})

test('使用页：没有唯一项目时隐藏项目入口，关闭后重置筛选', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const props = propsFor(h, 's1', { items: [] })
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  await act(async () => { root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick() })
  const dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.findAllByType('button').filter(button => textOf(button.props.children) === '项目').length, 0)
  await act(async () => { h.overlayInject.ui.snapshotSelection(['g1']) })
  assert.deepEqual(JSON.parse(JSON.stringify(h.overlayInject.ui.getSnapshot().viewIds)), ['g1'])
  await act(async () => { h.overlayInject.ui.close() })
  assert.equal(h.overlayInject.ui.getSnapshot().viewIds, null)
  await act(async () => { renderer.unmount() })
})

test('使用页：浮层以入口图标为锚点向上定位，并夹在视口内', async () => {
  const remote = createRemote()
  let nextFrame = 0
  const frames = new Map()
  const h = await boot(remote, {
    innerWidth: 400,
    innerHeight: 800,
    requestAnimationFrame(callback) {
      nextFrame += 1
      frames.set(nextFrame, callback)
      return nextFrame
    },
    cancelAnimationFrame(id) { frames.delete(id) },
  })
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  const anchor = { getBoundingClientRect: () => ({ left: 120, top: 600, width: 32, height: 32 }) }
  await act(async () => {
    root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick({ currentTarget: anchor })
  })
  const dialog = root.findByProps({ role: 'dialog' })
  assert.deepEqual(JSON.parse(JSON.stringify(dialog.props.style)), {
    position: 'fixed',
    left: '50px',
    bottom: '208px',
    width: '338px',
    height: '500px',
    maxHeight: '500px',
  })
  assert.equal(h.overlayInject.ui.getSnapshot().anchor, anchor)

  await act(async () => { h.overlayInject.ui.close() })
  assert.equal(h.overlayInject.ui.getSnapshot().anchor, null)
  assert.equal(frames.size, 0)
  await act(async () => { renderer.unmount() })
})

test('使用页：浮层左缘对齐入口图标，并按上方可用空间限制高度', async () => {
  const remote = createRemote()
  const h = await boot(remote, {
    innerWidth: 1000,
    innerHeight: 800,
    requestAnimationFrame() { return 1 },
    cancelAnimationFrame() {},
  })
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  const anchor = { getBoundingClientRect: () => ({ left: 320, top: 300, width: 32, height: 32 }) }
  await act(async () => {
    root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick({ currentTarget: anchor })
  })
  const dialog = root.findByProps({ role: 'dialog' })
  assert.deepEqual(JSON.parse(JSON.stringify(dialog.props.style)), {
    position: 'fixed',
    left: '320px',
    bottom: '508px',
    width: '338px',
    height: '280px',
    maxHeight: '280px',
  })
  await act(async () => { renderer.unmount() })
})

test('使用页：弹窗宽高在打开时快照，设置变化仅下次打开生效', async () => {
  const remote = createRemote()
  const h = await boot(remote, {
    innerWidth: 1000,
    innerHeight: 800,
    requestAnimationFrame() { return 1 },
    cancelAnimationFrame() {},
  })
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  const anchor = { getBoundingClientRect: () => ({ left: 320, top: 600, width: 32, height: 32 }) }
  await act(async () => {
    root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick({ currentTarget: anchor })
  })
  let dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.height, '500px')
  assert.equal(dialog.props.style.width, '338px')

  await act(async () => {
    await h.overlayInject.store.mutate({ type: 'setPopoverHeight', height: 420 }, 's1')
    await h.overlayInject.store.mutate({ type: 'setPopoverWidth', width: 460 }, 's1')
  })
  assert.equal(h.overlayInject.store.getSnapshot().popoverHeight, 420)
  assert.equal(h.overlayInject.store.getSnapshot().popoverWidth, 460)
  assert.equal(h.overlayInject.ui.getSnapshot().popoverHeight, 500)
  assert.equal(h.overlayInject.ui.getSnapshot().popoverWidth, 338)
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.height, '500px')
  assert.equal(dialog.props.style.width, '338px')

  await act(async () => { buttonByText(dialog, '项目').props.onClick() })
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.height, '500px')
  assert.equal(dialog.props.style.width, '338px')

  await act(async () => { h.overlayInject.ui.close() })
  await act(async () => {
    root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick({ currentTarget: anchor })
  })
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.height, '420px')
  assert.equal(dialog.props.style.maxHeight, '420px')
  assert.equal(dialog.props.style.width, '460px')
  await act(async () => { renderer.unmount() })
})

test('使用页：拖拽右上角可同时调整宽高并在抬起时保存', async () => {
  const remote = createRemote()
  const h = await boot(remote, {
    innerWidth: 1000,
    innerHeight: 800,
    requestAnimationFrame() { return 1 },
    cancelAnimationFrame() {},
  })
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  const anchor = { getBoundingClientRect: () => ({ left: 320, top: 600, width: 32, height: 32 }) }
  await act(async () => {
    root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick({ currentTarget: anchor })
  })
  let dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.width, '338px')
  assert.equal(dialog.props.style.height, '500px')
  const capture = { set: 0, released: 0 }
  const currentTarget = {
    setPointerCapture() { capture.set += 1 },
    hasPointerCapture() { return true },
    releasePointerCapture() { capture.released += 1 },
  }
  const handle = () => root.findByProps({ className: 'dcp-resize-handle' })
  await act(async () => {
    handle().props.onPointerDown({
      pointerId: 7, clientX: 600, clientY: 400, currentTarget,
      preventDefault() {}, stopPropagation() {},
    })
  })
  await act(async () => {
    handle().props.onPointerMove({ pointerId: 7, clientX: 650, clientY: 350, preventDefault() {} })
  })
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.width, '388px')
  assert.equal(dialog.props.style.height, '550px')
  assert.equal(h.overlayInject.ui.getSnapshot().popoverWidth, 388)
  assert.equal(h.overlayInject.ui.getSnapshot().popoverHeight, 550)
  assert.equal(remote.state.popoverWidth, 338)

  await act(async () => {
    handle().props.onPointerUp({ pointerId: 7, clientX: 650, clientY: 350, currentTarget })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.popoverWidth, 388)
  assert.equal(remote.state.popoverHeight, 550)
  assert.equal(capture.set, 1)
  assert.equal(capture.released, 1)

  await act(async () => { h.overlayInject.ui.close() })
  await act(async () => {
    root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick({ currentTarget: anchor })
  })
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.width, '388px')
  assert.equal(dialog.props.style.height, '550px')
  await act(async () => { renderer.unmount() })
})

test('使用页：拖拽顶部只改高度，拖拽右侧只改宽度', async () => {
  const remote = createRemote()
  const h = await boot(remote, {
    innerWidth: 1000,
    innerHeight: 800,
    requestAnimationFrame() { return 1 },
    cancelAnimationFrame() {},
  })
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  const anchor = { getBoundingClientRect: () => ({ left: 320, top: 600, width: 32, height: 32 }) }
  await act(async () => {
    root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick({ currentTarget: anchor })
  })
  const currentTarget = {
    setPointerCapture() {},
    hasPointerCapture() { return true },
    releasePointerCapture() {},
  }
  const topHandle = () => root.findByProps({ className: 'dcp-resize-edge dcp-resize-top' })
  const rightHandle = () => root.findByProps({ className: 'dcp-resize-edge dcp-resize-right' })

  await act(async () => {
    topHandle().props.onPointerDown({
      pointerId: 11, clientX: 500, clientY: 300, currentTarget,
      preventDefault() {}, stopPropagation() {},
    })
  })
  await act(async () => {
    topHandle().props.onPointerMove({ pointerId: 11, clientX: 560, clientY: 260, preventDefault() {} })
  })
  let dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.width, '338px')
  assert.equal(dialog.props.style.height, '540px')
  await act(async () => {
    topHandle().props.onPointerUp({ pointerId: 11, clientX: 560, clientY: 260, currentTarget })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.popoverWidth, 338)
  assert.equal(remote.state.popoverHeight, 540)

  await act(async () => {
    rightHandle().props.onPointerDown({
      pointerId: 12, clientX: 600, clientY: 300, currentTarget,
      preventDefault() {}, stopPropagation() {},
    })
  })
  await act(async () => {
    rightHandle().props.onPointerMove({ pointerId: 12, clientX: 630, clientY: 200, preventDefault() {} })
  })
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.props.style.width, '368px')
  assert.equal(dialog.props.style.height, '540px')
  await act(async () => {
    rightHandle().props.onPointerUp({ pointerId: 12, clientX: 630, clientY: 200, currentTarget })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.popoverWidth, 368)
  assert.equal(remote.state.popoverHeight, 540)
  await act(async () => { renderer.unmount() })
})

test('使用页：编辑把 value 换成文本框，保存更新内容且不改变选中状态，取消丢弃修改', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  await act(async () => { root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick() })
  let dialog = root.findByProps({ role: 'dialog' })
  const before = [...remote.state.selection]
  const staticRow = dialog.findAllByType('label').find(row => textOf(row.props.children).includes('全局二'))
  const staticBody = staticRow.findByProps({ className: 'dcp-item-body' })
  assert.ok(textOf(staticBody.props.children).includes('全局内容二'))
  assert.equal(staticBody.findAllByType('button').length, 0)
  const editButton = dialog.findByProps({ 'aria-label': '编辑 全局二' })
  assert.equal(textOf(editButton.props.children), '编辑')
  const prevented = []
  await act(async () => {
    editButton.props.onClick({
      preventDefault() { prevented.push('preventDefault') },
      stopPropagation() { prevented.push('stopPropagation') },
    })
  })
  assert.deepEqual(prevented, ['preventDefault', 'stopPropagation'])

  dialog = root.findByProps({ role: 'dialog' })
  const editor = dialog.findByProps({ 'aria-label': '编辑内容' })
  assert.equal(editor.type, 'textarea')
  assert.equal(editor.props.value, '全局内容二')
  const editingRow = dialog.findAll(node => node.props
    && typeof node.props.className === 'string'
    && node.props.className.includes('dcp-item-editing'))[0]
  assert.equal(editingRow.type, 'div')
  const editingHead = editingRow.findByProps({ className: 'dcp-item-head' })
  assert.ok(textOf(editingHead.props.children).includes('全局二'))
  assert.equal(editingHead.findAllByType('textarea').length, 0)
  assert.ok(buttonByText(editingHead, '取消'))
  assert.ok(buttonByText(editingHead, '保存'))
  const editingBody = editingRow.findByProps({ className: 'dcp-item-body' })
  assert.equal(editingBody.findAllByType('textarea').length, 1)
  assert.equal(editingBody.findAllByType('button').length, 0)
  assert.ok(buttonByText(dialog, '取消'))
  assert.ok(buttonByText(dialog, '保存'))
  assert.equal(dialog.findAllByProps({ 'aria-label': '编辑 全局二' }).length, 0)
  assert.deepEqual(remote.state.selection, before)

  await act(async () => { editor.props.onChange({ target: { value: '修改后的内容' } }) })
  assert.deepEqual(remote.state.selection, before)
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.findByProps({ 'aria-label': '编辑内容' }).props.value, '修改后的内容')
  await act(async () => {
    buttonByText(dialog, '保存').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.presets.find(preset => preset.id === 'g2').value, '修改后的内容')
  assert.deepEqual(remote.state.selection, before)
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.findAllByProps({ 'aria-label': '编辑内容' }).length, 0)
  assert.ok(textOf(dialog.props.children).includes('修改后的内容'))

  await act(async () => { dialog.findByProps({ 'aria-label': '编辑 全局二' }).props.onClick() })
  dialog = root.findByProps({ role: 'dialog' })
  await act(async () => {
    dialog.findByProps({ 'aria-label': '编辑内容' }).props.onChange({ target: { value: '取消的内容' } })
  })
  await act(async () => { buttonByText(dialog, '取消').props.onClick() })
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(remote.state.presets.find(preset => preset.id === 'g2').value, '修改后的内容')
  assert.equal(dialog.findAllByProps({ 'aria-label': '编辑内容' }).length, 0)
  assert.ok(textOf(dialog.props.children).includes('修改后的内容'))
  assert.deepEqual(remote.state.selection, before)
  await act(async () => { renderer.unmount() })
})

test('使用页：编辑按钮默认隐藏，悬停或聚焦时显示；列表填充固定高度', () => {
  assert.match(clientSource, /\.dcp-item-edit \{ opacity: 0; pointer-events: none;/)
  assert.match(clientSource, /\.dcp-item:hover \.dcp-item-edit, \.dcp-item:focus-within \.dcp-item-edit \{ opacity: 1; pointer-events: auto; \}/)
  assert.match(clientSource, /\.dcp-list \{ flex: 1 1 auto; min-height: 0; margin-right: 8px; overflow: auto;/)
})

test('使用页：边缘拖拽条的悬停样式为极简细线', () => {
  assert.match(clientSource, /\.dcp-resize-top::after, \.dcp-resize-right::after \{[^}]*opacity: 0; transition: opacity/)
  assert.match(clientSource, /\.dcp-resize-top::after \{[^}]*width: 24px; height: 3px;/)
  assert.match(clientSource, /\.dcp-resize-right::after \{[^}]*width: 3px; height: 24px;/)
  assert.match(clientSource, /\.dcp-resize-top:hover::after, \.dcp-resize-right:hover::after \{ opacity: \.55; \}/)
  assert.doesNotMatch(clientSource, /\.dcp-resize-top:hover \{ background: linear-gradient/)
})

test('使用页：作用域切换按钮组采用紧凑尺寸', () => {
  assert.match(clientSource, /\.dcp-segmented button \{[^}]*padding: 1px 8px;[^}]*font-size: 11px; line-height: 16px;/)
})

test('使用页：只有标题、内容为空的预置仍然显示，选中后计入数量', async () => {
  const remote = createRemote()
  remote.state.presets.push({
    id: 'title-only', label: '只有标题', value: '', scope: 'global', workspaceId: null,
    enabled: true, order: 3, editorHeight: 76,
  })
  const h = await boot(remote)
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  await act(async () => { root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick() })
  let dialog = root.findByProps({ role: 'dialog' })
  assert.ok(textOf(dialog.props.children).includes('只有标题'))
  assert.equal(dialog.findAll(node => node.type === 'input' && node.props.type === 'checkbox').length, 4)
  const row = dialog.findAllByType('label').find(label => textOf(label.props.children).includes('只有标题'))
  await act(async () => { row.findByType('input').props.onChange({ target: { checked: true } }) })
  assert.ok(remote.state.selection.includes('title-only'))
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(buttonByText(dialog, '选中2条').props.disabled, false)
  await act(async () => { renderer.unmount() })
})

test('使用页：点击选中x条进入快照筛选并变为切换全部，点击切换全部退出', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const props = propsFor(h)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(h.input, props),
      React.createElement(h.overlay, props)))
  })
  const root = renderer.root
  await act(async () => { root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick() })
  let dialog = root.findByProps({ role: 'dialog' })
  const labelWith = text => dialog.findAllByType('label').find(label => textOf(label.props.children).includes(text))
  await act(async () => { labelWith('全局二').findByType('input').props.onChange({ target: { checked: true } }) })
  await act(async () => { buttonByText(dialog, '选中2条').props.onClick() })
  assert.deepEqual(JSON.parse(JSON.stringify(h.overlayInject.ui.getSnapshot().viewIds)), ['g1', 'g2'])
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(dialog.findAll(node => node.props && node.props.className === 'dcp-item-scope').length, 2)
  assert.equal(buttonByText(dialog, '切换全部').props.disabled, false)

  await act(async () => { labelWith('全局一').findByType('input').props.onChange({ target: { checked: false } }) })
  dialog = root.findByProps({ role: 'dialog' })
  assert.ok(textOf(dialog.props.children).includes('全局一'))
  assert.ok(textOf(dialog.props.children).includes('全局二'))
  assert.equal(buttonByText(dialog, '切换全部').props.disabled, false)
  assert.deepEqual(JSON.parse(JSON.stringify(h.overlayInject.ui.getSnapshot().viewIds)), ['g1', 'g2'])

  await act(async () => { buttonByText(dialog, '切换全部').props.onClick() })
  dialog = root.findByProps({ role: 'dialog' })
  assert.equal(h.overlayInject.ui.getSnapshot().viewIds, null)
  assert.ok(textOf(dialog.props.children).includes('全局一'))
  assert.ok(textOf(dialog.props.children).includes('全局二'))
  assert.equal(buttonByText(dialog, '选中1条').props.disabled, false)

  await act(async () => { buttonByText(dialog, '项目').props.onClick() })
  assert.equal(h.overlayInject.ui.getSnapshot().viewIds, null)
  dialog = root.findByProps({ role: 'dialog' })
  assert.ok(textOf(dialog.props.children).includes('项目一'))
  await act(async () => { renderer.unmount() })
})

test('历史节点：标签收起模式可展开，切换原文模式后只显示正文和分隔符', async () => {
  const remote = createRemote()
  remote.state.displayMode = 'collapsed'
  const h = await boot(remote)
  const node = {
    id: 'content-prefix', start: 0, end: 25,
    data: { content: 'PREFIX-BODY', separator: '\n\n' },
  }
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.node, { node, ...h.nodeInject }))
  })
  const root = renderer.root
  assert.ok(textOf(renderer.toJSON()).includes('已添加前缀'))
  assert.ok(!textOf(renderer.toJSON()).includes('PREFIX-BODY'))
  const toggle = root.findByProps({ 'aria-expanded': false })
  await act(async () => { toggle.props.onClick() })
  assert.ok(textOf(renderer.toJSON()).includes('PREFIX-BODY'))
  assert.equal(root.findByProps({ 'aria-expanded': true }).type, 'button')

  await act(async () => {
    await h.nodeInject.store.mutate({ type: 'setDisplayMode', mode: 'original' }, 's1')
  })
  assert.equal(root.findAllByType('button').length, 0)
  assert.ok(textOf(renderer.toJSON()).includes('PREFIX-BODY'))
  assert.ok(textOf(renderer.toJSON()).endsWith('\n\n'))
  await act(async () => { renderer.unmount() })
})

test('历史节点：展开正文使用更小、更淡且没有独立背景的普通文本', () => {
  assert.match(clientSource, /\.dcp-prefix-body \{[^}]*font-size: 11px; line-height: 17px; color: var\(--dsw-alias-label-secondary\);/)
  assert.match(clientSource, /\.dcp-prefix-body \{[^}]*background: transparent;/)
})

test('设置页：顶部标签、预置列表与显示交互分区正确渲染', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const token = {}
  h.settingsInject.contexts.register(token, { sessionId: 's1', workspaceId: 'w1', title: 'Project A' })
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.settings, h.settingsInject))
  })
  const root = renderer.root
  const allText = textOf(renderer.toJSON())
  assert.ok(allText.includes('对话前缀'))
  assert.ok(allText.includes('显示与交互'))
  assert.ok(allText.includes('管理全局与当前项目的对话前缀；预置左侧勾选表示新对话默认选中。发送消息时会自动把选中的内容拼到消息开头。'))
  assert.equal(root.findByProps({ className: 'dcp-settings-head' }).findByType('h2').props.children, '对话前缀')
  assert.match(clientSource, /\.dcp-settings-head-text \{[^}]*gap: 12px;/)
  assert.match(clientSource, /\.dcp-settings \{[^}]*padding: 10px clamp\(4px, 1\.5vw, 12px\) 16px;/)
  assert.match(clientSource, /\.dcp-settings-inner \{[^}]*max-width: 760px;/)
  const tabs = root.findByProps({ className: 'dcp-settings-tabs' })
  assert.equal(tabs.props.role, 'tablist')
  assert.equal(tabs.props['aria-label'], '对话前缀设置')
  assert.equal(tabs.props['data-tab'], 'prefixes')
  assert.equal(buttonByText(root, '对话前缀').props.role, 'tab')
  assert.equal(buttonByText(root, '对话前缀').props['aria-selected'], true)
  assert.equal(buttonByText(root, '显示与交互').props.role, 'tab')
  assert.equal(buttonByText(root, '显示与交互').props['aria-selected'], false)
  assert.equal(root.findAllByProps({ className: 'dcp-mode-card' }).length, 0)
  assert.ok(allText.includes('当前项目：Project A'))
  assert.equal(root.findAll(node => node.props && node.props['data-preset-id']).length, 3)
  const defaultCheckboxes = root.findAll(node => node.props && node.props['aria-label'] === '新对话默认选中')
  assert.equal(defaultCheckboxes.length, 3)
  assert.ok(defaultCheckboxes.every(node => node.type === 'input'
    && node.props.type === 'checkbox'
    && node.props.title === undefined))
  const defaultTooltips = root.findAll(node => node.props && node.props['data-dcp-tip'] === '新对话默认选中')
  assert.equal(defaultTooltips.length, 3)
  assert.ok(defaultTooltips.every(node => node.props.className === 'dcp-default-toggle'))
  assert.equal(defaultCheckboxes[0].props.checked, true)
  assert.equal(defaultCheckboxes[1].props.checked, false)
  assert.equal(root.findAll(node => node.props && node.props.className === 'dcp-drag').length, 3)
  assert.equal(root.findAll(node => node.props && node.props.className === 'dcp-row-actions').length, 3)
  assert.equal(root.findAll(node => node.props && node.props.className === 'dcp-actions-sep').length, 3)
  assert.equal(root.findAll(node => node.type === 'div' && node.props.className === 'dcp-scope-tabs').length, 1)
  assert.equal(root.findAll(node => node.props && node.props.className === 'dcp-section-head').length, 1)
  assert.equal(root.findAll(node => node.props && node.props.className === 'dcp-count-pill').length, 1)
  assert.ok(textOf(root.findByProps({ className: 'dcp-count-pill' }).props.children).includes('3 条'))
  assert.ok(allText.includes('改动会自动保存并立即生效，无需重启。'))
  assert.ok(allText.includes('觉得好用？点开下面的链接，在仓库右上角点 Star 支持一下：'))
  assert.ok(allText.includes('点个 star'))
  const starLink = root.findByType('a')
  assert.equal(starLink.props.href, 'https://github.com/tangjiahui-cn/dsh-content-prefix')
  assert.equal(starLink.props.target, '_blank')
  assert.equal(starLink.props.rel, 'noopener noreferrer')
  assert.ok(textOf(starLink.props.children).includes('★'))
  assert.ok(textOf(starLink.props.children).includes('点个 star'))
  await act(async () => { buttonByText(root, '显示与交互').props.onClick() })
  assert.equal(buttonByText(root, '显示与交互').props['aria-selected'], true)
  assert.equal(buttonByText(root, '对话前缀').props['aria-selected'], false)
  assert.equal(root.findByProps({ className: 'dcp-settings-tabs' }).props['data-tab'], 'appearance')
  assert.equal(root.findAll(node => node.props && node.props['data-preset-id']).length, 0)
  assert.ok(textOf(renderer.toJSON()).includes('改动会自动保存并立即生效，无需重启。'))
  assert.ok(textOf(renderer.toJSON()).includes('点个 star'))
  const modeCards = root.findAllByProps({ className: 'dcp-mode-card' })
  assert.equal(modeCards.length, 3)
  const modeCard = modeCards.find(card => textOf(card.props.children).includes('显示风格'))
  assert.ok(textOf(modeCard.props.children).includes('显示风格'))
  assert.ok(textOf(modeCard.props.children).includes('显示模式'))
  assert.ok(textOf(modeCard.props.children).includes('原文显示'))
  assert.ok(textOf(modeCard.props.children).includes('标签收起'))
  assert.equal(root.findAllByProps({ 'aria-label': '对话前缀' }).length, 0)
  const modeSelect = modeCard.findByType('select')
  assert.equal(modeSelect.props['aria-label'], '显示模式')
  assert.equal(modeSelect.props.value, 'original')
  assert.deepEqual(modeSelect.findAllByType('option').map(option => textOf(option.props.children)), ['原文显示', '标签收起'])
  await act(async () => { modeSelect.props.onChange({ target: { value: 'collapsed' } }) })
  assert.equal(remote.state.displayMode, 'collapsed')
  await act(async () => { modeSelect.props.onChange({ target: { value: 'original' } }) })
  assert.equal(remote.state.displayMode, 'original')

  const usageCard = modeCards.find(card => textOf(card.props.children).includes('使用风格'))
  assert.equal(usageCard.findAllByType('input').length, 2)
  assert.ok(textOf(usageCard.props.children).includes('弹窗高度设置'))
  assert.ok(textOf(usageCard.props.children).includes('弹窗宽度设置'))
  assert.ok(textOf(usageCard.props.children).includes('仅在下次打开选择弹窗时生效'))
  assert.ok(textOf(usageCard.props.children).includes('默认宽度 338px'))
  assert.ok(textOf(usageCard.props.children).includes('高度 500px'))
  assert.ok(textOf(usageCard.props.children).includes('可拖拽顶部调整高度'))
  assert.ok(textOf(usageCard.props.children).includes('右侧调整宽度'))
  const heightInput = usageCard.findByProps({ 'aria-label': '弹窗高度设置' })
  assert.equal(heightInput.props.type, 'number')
  assert.equal(heightInput.props['aria-label'], '弹窗高度设置')
  assert.equal(heightInput.props.value, '500')
  const widthInput = usageCard.findByProps({ 'aria-label': '弹窗宽度设置' })
  assert.equal(widthInput.props.type, 'number')
  assert.equal(widthInput.props.value, '338')
  await act(async () => { heightInput.props.onChange({ target: { value: '420' } }) })
  await act(async () => {
    heightInput.props.onBlur()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.popoverHeight, 420)
  await act(async () => { widthInput.props.onChange({ target: { value: '460' } }) })
  await act(async () => {
    widthInput.props.onBlur()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.popoverWidth, 460)
  const badgeCard = modeCards.find(card => textOf(card.props.children).includes('角标风格'))
  assert.ok(textOf(badgeCard.props.children).includes('角标样式'))
  const badgeSelect = badgeCard.findByType('select')
  assert.equal(badgeSelect.props['aria-label'], '角标样式')
  assert.equal(badgeSelect.props.value, 'solid')
  assert.deepEqual(badgeSelect.findAllByType('option').map(option => textOf(option.props.children)), ['实心白字', '空心黑字', '无'])
  await act(async () => { badgeSelect.props.onChange({ target: { value: 'outline' } }) })
  assert.equal(remote.state.badgeStyle, 'outline')
  await act(async () => { badgeSelect.props.onChange({ target: { value: 'none' } }) })
  assert.equal(remote.state.badgeStyle, 'none')
  await act(async () => { badgeSelect.props.onChange({ target: { value: 'solid' } }) })
  assert.equal(remote.state.badgeStyle, 'solid')
  await act(async () => { buttonByText(root, '对话前缀').props.onClick() })
  assert.equal(buttonByText(root, '对话前缀').props['aria-selected'], true)
  assert.equal(root.findAll(node => node.props && node.props['data-preset-id']).length, 3)
  assert.equal(root.findAllByProps({ className: 'dcp-mode-card' }).length, 0)
  await act(async () => { renderer.unmount() })
})

test('设置页：标签页支持方向键切换', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const token = {}
  h.settingsInject.contexts.register(token, { sessionId: 's1', workspaceId: 'w1', title: 'Project A' })
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.settings, h.settingsInject))
  })
  const root = renderer.root
  await act(async () => {
    buttonByText(root, '对话前缀').props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
  })
  assert.equal(buttonByText(root, '显示与交互').props['aria-selected'], true)
  assert.equal(root.findByProps({ className: 'dcp-settings-tabs' }).props['data-tab'], 'appearance')
  await act(async () => {
    buttonByText(root, '显示与交互').props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} })
  })
  assert.equal(buttonByText(root, '对话前缀').props['aria-selected'], true)
  await act(async () => { renderer.unmount() })
})

test('插件详情页：设置标签复用对话前缀设置页', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const token = {}
  h.bundleInject.contexts.register(token, { sessionId: 's1', workspaceId: 'w1', title: 'Project A' })
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.bundle, { ...h.bundleInject, view: 'page' }))
  })
  const root = renderer.root
  assert.equal(h.bundle, h.settings)
  assert.equal(root.findByProps({ className: 'dcp-settings-head' }).findByType('h2').props.children, '对话前缀')
  assert.equal(root.findByProps({ className: 'dcp-settings-tabs' }).props['data-tab'], 'prefixes')
  assert.equal(root.findAll(node => node.props && node.props['data-preset-id']).length, 3)
  assert.ok(textOf(renderer.toJSON()).includes('改动会自动保存并立即生效'))
  await act(async () => { renderer.unmount() })
})

test('设置页：左侧 checkbox 只提交新对话默认勾选，不改变当前会话选择', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const token = {}
  h.settingsInject.contexts.register(token, { sessionId: 's1', workspaceId: 'w1', title: 'Project A' })
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.settings, h.settingsInject))
  })
  const root = renderer.root
  const row = () => root.findAll(node => node.props && node.props['data-preset-id'] === 'g2')[0]
  const checkbox = row().findByProps({ 'aria-label': '新对话默认选中' })
  assert.equal(checkbox.type, 'input')
  assert.equal(checkbox.props.type, 'checkbox')
  assert.equal(checkbox.props.title, undefined)
  assert.equal(checkbox.props.checked, false)
  await act(async () => {
    checkbox.props.onChange({ target: { checked: true } })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.presets.find(preset => preset.id === 'g2').defaultSelected, true)
  assert.deepEqual(remote.state.selection, ['g1'])
  assert.equal(row().findByProps({ 'aria-label': '新对话默认选中' }).props.checked, true)
  await act(async () => {
    row().findByProps({ 'aria-label': '新对话默认选中' }).props.onChange({ target: { checked: false } })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.presets.find(preset => preset.id === 'g2').defaultSelected, false)
  assert.deepEqual(remote.state.selection, ['g1'])
  await act(async () => { renderer.unmount() })
})

test('设置页：上下文缺失时没有项目 tab，只有全局', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.settings, h.settingsInject))
  })
  const root = renderer.root
  assert.equal(buttonByText(root, '全局').props.role, 'tab')
  assert.equal(root.findAllByType('button').filter(button => textOf(button.props.children) === '项目').length, 0)
  assert.ok(buttonByText(root, '＋ 新增对话前缀'))
  await act(async () => { renderer.unmount() })
})

test('设置页：新建直接向末尾追加空行，点几次就建几条且没有创建/取消按钮', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const token = {}
  h.settingsInject.contexts.register(token, { sessionId: 's1', workspaceId: 'w1', title: 'Project A' })
  const focusCalls = []
  const scrollCalls = []
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.settings, h.settingsInject), {
      createNodeMock(element) {
        if (element.type !== 'input') return null
        return {
          focus() { focusCalls.push(element.props.value) },
          scrollIntoView(options) { scrollCalls.push(options) },
        }
      },
    })
  })
  const root = renderer.root
  const before = remote.state.presets.filter(preset => preset.scope === 'global').map(preset => preset.id)
  await act(async () => {
    buttonByText(root, '＋ 新增对话前缀').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  await act(async () => {
    buttonByText(root, '＋ 新增对话前缀').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  const after = remote.state.presets.filter(preset => preset.scope === 'global')
  assert.equal(after.length, before.length + 2)
  assert.deepEqual(after.slice(-2).map(preset => [preset.label, preset.value]), [['', ''], ['', '']])
  assert.equal(root.findAllByType('button').some(button => ['创建', '取消'].includes(textOf(button.props.children))), false)
  assert.ok(textOf(renderer.toJSON()).includes('5 条'))
  assert.equal(focusCalls.length, 2)
  assert.equal(focusCalls.at(-1), '')
  assert.equal(scrollCalls.length, 2)
  await act(async () => { renderer.unmount() })
})

test('设置页：字段修改即时提交，不需要失焦或保存按钮', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const token = {}
  h.settingsInject.contexts.register(token, { sessionId: 's1', workspaceId: 'w1', title: 'Project A' })
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.settings, h.settingsInject))
  })
  const root = renderer.root
  const row = () => root.findAll(node => node.props && node.props['data-preset-id'] === 'g1')[0]
  await act(async () => {
    row().findByProps({ 'aria-label': '名称' }).props.onChange({ target: { value: '即时改名' } })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.presets.find(preset => preset.id === 'g1').label, '即时改名')
  await act(async () => {
    row().findByProps({ 'aria-label': '内容' }).props.onChange({ target: { value: '即时内容' } })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(remote.state.presets.find(preset => preset.id === 'g1').value, '即时内容')
  await act(async () => { renderer.unmount() })
})

test('设置页：删除先进入红色确认态，第二次点击才删除', async () => {
  const remote = createRemote()
  const h = await boot(remote)
  const token = {}
  h.settingsInject.contexts.register(token, { sessionId: 's1', workspaceId: 'w1', title: 'Project A' })
  let renderer
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(h.settings, h.settingsInject))
  })
  const root = renderer.root
  const row = () => root.findAll(node => node.props && node.props['data-preset-id'] === 'g1')[0]
  await act(async () => { row().findByProps({ 'aria-label': '删除' }).props.onClick() })
  assert.ok(remote.state.presets.some(preset => preset.id === 'g1'))
  const confirm = row().findByProps({ 'aria-label': '确认删除' })
  assert.equal(textOf(confirm.props.children), '确认')
  assert.ok(confirm.props.className.includes('dcp-icon-confirm'))
  await act(async () => { confirm.props.onClick() })
  assert.ok(!remote.state.presets.some(preset => preset.id === 'g1'))
  await act(async () => { renderer.unmount() })
})
