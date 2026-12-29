import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PREFIX_CLOSE,
  PREFIX_OPEN,
  PREFIX_SEPARATOR,
  defaultSelectedPresetIds,
  effectiveSelectedPresets,
  injectIntoUserMessage,
  injectText,
  isCompletePreset,
  isValidGlobalRecord,
  isValidPopoverHeight,
  isValidPopoverWidth,
  isValidPresetRecord,
  moveId,
  normalizePopoverHeight,
  normalizePopoverWidth,
  parsePrefixedText,
  presetsForScope,
  reorderIds,
  resolveProjectFromWorkspaces,
  validatePresetFields,
} from '../lib/core.js'

const preset = (overrides) => ({
  id: 'preset-a',
  label: '规则 A',
  value: '不要使用浏览器测试',
  scope: 'global',
  workspaceId: null,
  enabled: true,
  order: 0,
  editorHeight: 76,
  ...overrides,
})

test('preset validation allows an empty draft and rejects wrong types or reserved markers', () => {
  assert.equal(validatePresetFields({ label: ' ', value: 'x' }).ok, true)
  assert.equal(validatePresetFields({ label: 'x', value: '\n\t' }).ok, true)
  assert.equal(validatePresetFields({ label: '', value: '' }).ok, true)
  assert.equal(validatePresetFields({ label: 42, value: 'x' }).code, 'label-type')
  assert.equal(validatePresetFields({ label: 'x', value: null }).code, 'value-type')
  assert.equal(validatePresetFields({ label: 'x', value: `x${PREFIX_OPEN}y` }).code, 'reserved-marker')
  assert.equal(validatePresetFields({ label: 'x', value: `x${PREFIX_CLOSE}y` }).code, 'reserved-marker')
  assert.equal(validatePresetFields({ label: 'x', value: '保留首尾空白 ' }).ok, true)
  assert.equal(isCompletePreset({ label: '', value: '' }), false)
  assert.equal(isCompletePreset({ label: ' ', value: '内容' }), false)
  assert.equal(isCompletePreset({ label: '名称', value: '\n\t' }), false)
  assert.equal(isCompletePreset({ label: '名称', value: '内容' }), true)
})

test('old preset records may omit defaultSelected and new records validate the flag', () => {
  const record = preset({ id: 'preset-a' })
  assert.equal(isValidPresetRecord(record), true)
  assert.equal(isValidPresetRecord({ ...record, defaultSelected: true }), true)
  assert.equal(isValidPresetRecord({ ...record, defaultSelected: false }), true)
  assert.equal(isValidPresetRecord({ ...record, defaultSelected: 'yes' }), false)
  assert.deepEqual(
    defaultSelectedPresetIds([
      record,
      preset({ id: 'preset-b', defaultSelected: true }),
      preset({ id: 'preset-c', defaultSelected: false }),
    ]),
    ['preset-b'],
  )
})

test('scope filtering orders global then project and excludes disabled or foreign projects', () => {
  const presets = [
    preset({ id: 'p2', scope: 'project', workspaceId: 'w1', order: 0, value: '项目二' }),
    preset({ id: 'g2', order: 2, value: '全局二' }),
    preset({ id: 'p1', scope: 'project', workspaceId: 'w1', order: 1, value: '项目一' }),
    preset({ id: 'g1', order: 1, value: '全局一' }),
    preset({ id: 'off', order: 0, enabled: false }),
    preset({ id: 'other', scope: 'project', workspaceId: 'w2', order: 0 }),
  ]
  assert.deepEqual(
    presetsForScope(presets, 'global', 'w1').map(item => item.id),
    ['g1', 'g2'],
  )
  assert.deepEqual(
    presetsForScope(presets, 'project', 'w1').map(item => item.id),
    ['p2', 'p1'],
  )
  assert.deepEqual(effectiveSelectedPresets(
    presets,
    ['p1', 'p2', 'g1', 'g2', 'off', 'other', 'missing'],
    'w1',
  ).map(item => item.id), ['g1', 'g2', 'p2', 'p1'])
})

test('a titled row is visible and selectable while an empty value contributes no text', () => {
  const titleOnly = preset({ id: 'title-only', label: '只有标题', value: '', order: 0 })
  const filled = preset({ id: 'filled', label: '完整', value: '正文', order: 1 })
  assert.equal(isCompletePreset(titleOnly), false)
  assert.deepEqual(presetsForScope([titleOnly, filled], 'global', null).map(item => item.id), ['title-only', 'filled'])
  assert.deepEqual(effectiveSelectedPresets([titleOnly, filled], ['title-only', 'filled'], null).map(item => item.id), ['title-only', 'filled'])
  assert.equal(injectText('原文', [titleOnly]), '原文')
  assert.equal(injectText('原文', [titleOnly, filled]), `${PREFIX_OPEN}正文${PREFIX_CLOSE}${PREFIX_SEPARATOR}原文`)
  assert.equal(injectText('原文', [filled]), injectText('原文', [titleOnly, filled]))
})

test('injection wraps all selected values in one marker pair with two-line separators', () => {
  const presets = [
    preset({ id: 'g', order: 0, value: 'global value' }),
    preset({ id: 'p', order: 0, scope: 'project', workspaceId: 'w1', value: 'project value' }),
  ]
  const expected = `${PREFIX_OPEN}global value${PREFIX_SEPARATOR}project value${PREFIX_CLOSE}${PREFIX_SEPARATOR}原文`
  assert.equal(injectText('原文', presets), expected)
  assert.equal(injectText('原文', []), '原文')
})

test('injection changes only the first text block and creates text for attachment-only content', () => {
  const presets = [preset({ value: '前缀' })]
  const content = [
    { type: 'image', ref: 'a' },
    { type: 'text', text: '原文' },
  ]
  const injected = injectIntoUserMessage({
    id: 'u1', role: 'user', source: { kind: 'user' }, content,
  }, presets)
  assert.equal(injected.content[0], content[0])
  assert.equal(injected.content[1].text, `${PREFIX_OPEN}前缀${PREFIX_CLOSE}${PREFIX_SEPARATOR}原文`)
  assert.equal(content[1].text, '原文')
  const attachmentOnly = injectIntoUserMessage({
    id: 'u2', role: 'user', source: { kind: 'user' }, content: [{ type: 'image', ref: 'b' }],
  }, presets)
  assert.equal(attachmentOnly.content[0].type, 'text')
  assert.deepEqual(attachmentOnly.content[1], { type: 'image', ref: 'b' })
})

test('injection ignores non-user source messages and returns the same object when empty', () => {
  const message = { id: 'r1', role: 'user', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: '上下文' }] }
  assert.equal(injectIntoUserMessage(message, [preset()]), message)
  const user = { id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'x' }] }
  assert.equal(injectIntoUserMessage(user, []), user)
})

test('matcher is anchored at offset zero and consumes only the fixed separator', () => {
  const text = `${PREFIX_OPEN}A\n\nB${PREFIX_CLOSE}\n\n原文`
  assert.deepEqual(parsePrefixedText(text), {
    content: 'A\n\nB',
    separator: '\n\n',
    end: PREFIX_OPEN.length + 4 + PREFIX_CLOSE.length + 2,
  })
  assert.equal(parsePrefixedText(`前言${PREFIX_OPEN}A${PREFIX_CLOSE}`), null)
  assert.equal(parsePrefixedText(` ${PREFIX_OPEN}A${PREFIX_CLOSE}`), null)
  assert.equal(parsePrefixedText(`${PREFIX_OPEN}A`), null)
  assert.deepEqual(parsePrefixedText(`${PREFIX_OPEN}X${PREFIX_CLOSE}原文`), {
    content: 'X', separator: '', end: PREFIX_OPEN.length + 1 + PREFIX_CLOSE.length,
  })
})

test('project resolution requires exactly one workspace candidate', () => {
  const workspaces = [
    { workspaceId: 'w1', title: 'A', sessionIds: ['s1', 's2'] },
    { workspaceId: 'w2', title: 'B', sessionIds: ['s2'] },
  ]
  assert.deepEqual(resolveProjectFromWorkspaces(workspaces, 's1'), { workspaceId: 'w1', title: 'A' })
  assert.equal(resolveProjectFromWorkspaces(workspaces, 's2'), null)
  assert.equal(resolveProjectFromWorkspaces(workspaces, 'none'), null)
})

test('client ordering helpers do not mutate source arrays', () => {
  const ids = ['a', 'b', 'c']
  assert.deepEqual(moveId(ids, 'b', -1), ['b', 'a', 'c'])
  assert.deepEqual(reorderIds(ids, 'c', 'a'), ['c', 'a', 'b'])
  assert.deepEqual(ids, ['a', 'b', 'c'])
})

test('popover size defaults for old global records and validates its ranges', () => {
  assert.equal(normalizePopoverHeight(undefined), 500)
  assert.equal(normalizePopoverHeight(420), 420)
  assert.equal(normalizePopoverHeight(900), 800)
  assert.equal(normalizePopoverWidth(undefined), 338)
  assert.equal(normalizePopoverWidth(460), 460)
  assert.equal(normalizePopoverWidth(900), 800)
  assert.equal(isValidPopoverHeight(300), true)
  assert.equal(isValidPopoverHeight(199), false)
  assert.equal(isValidPopoverHeight(801), false)
  assert.equal(isValidPopoverWidth(260), true)
  assert.equal(isValidPopoverWidth(259), false)
  assert.equal(isValidPopoverWidth(801), false)
  assert.equal(isValidGlobalRecord({ displayMode: 'original' }), true)
  assert.equal(isValidGlobalRecord({ displayMode: 'original', popoverHeight: 300 }), true)
  assert.equal(isValidGlobalRecord({ displayMode: 'original', popoverHeight: 100 }), false)
  assert.equal(isValidGlobalRecord({ displayMode: 'original', popoverWidth: 460 }), true)
  assert.equal(isValidGlobalRecord({ displayMode: 'original', popoverWidth: 100 }), false)
  assert.equal(isValidGlobalRecord({ displayMode: 'collapsed' }), true)
  assert.equal(isValidGlobalRecord({ displayMode: 'collapsed', badgeStyle: 'solid' }), true)
  assert.equal(isValidGlobalRecord({ displayMode: 'collapsed', badgeStyle: 'outline' }), true)
  assert.equal(isValidGlobalRecord({ displayMode: 'collapsed', badgeStyle: 'none' }), true)
  assert.equal(isValidGlobalRecord({ displayMode: 'collapsed', badgeStyle: 'other' }), false)
})
