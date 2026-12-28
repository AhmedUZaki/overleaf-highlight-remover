import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import '../extension/core.js'

const wholeProject = new Function(readFileSync(new URL('../extension/page.js', import.meta.url), 'utf8') + '\nreturn wholeProject')()

// A stand-in for the Overleaf page: `server` holds the saved texts, and only the open file has an editor.
function page(server, first, readOnly = []) {
  const store = { 'editor.open_doc_id': first }
  const show = id => {
    const state = text => ({ readOnly: readOnly.includes(id), doc: { toString: () => text } })
    const view = { state: state(server[id]), dispatch({ changes }) {
      const text = view.state.doc.toString()
      view.state = state(changes.reduceRight((s, { from, to, insert }) => s.slice(0, from) + insert + s.slice(to), text))
      server[id] = view.state.doc.toString()
    } }
    Object.assign(store, { 'editor.open_doc_id': id, 'editor.view': view })
  }
  show(first)
  const value = { docs: Object.keys(server).map(id => ({ doc: { id }, path: id })), openDocWithId: async id => show(id) }
  const root = { stateNode: {}, memoizedProps: { value } }
  root.stateNode.current = root
  globalThis.window = { overleaf: { unstable: { store: { get: key => store[key] } } } }
  globalThis.location = { pathname: '/project/abc' }
  globalThis.document = { querySelectorAll: () => [{ __reactFiber$x: root }] }
  globalThis.fetch = async url => ({ ok: true, text: async () => server[decodeURIComponent(/doc\/(.+)\/download/.exec(url)[1])] })
  return store
}
const files = () => ({
  'main.tex': '\\newcommand{\\rev}[1]{\\hl{#1}}\n\\newcommand{\\new}[1]{\\colorbox{red}{#1}}\n\\rev{m}',
  'one.tex': 'a \\rev{b \\hl{c}} \\st{gone} \\new{d}',
  'two.tex': '\\hl{x}\\hl{y} z',
  'ref.bib': '@misc{k, title={\\hl{t}}}',
})

test('checks all .tex files and tells where each highlight is', async () => {
  page(files(), 'one.tex')
  const { files: count, found, canUndo } = await wholeProject({})
  assert.deepEqual([count, canUndo], [3, false])
  assert.deepEqual(found.map(f => [f.name, f.kind, f.count, f.paths]), [
    ['hl', 'highlight', 3, ['one.tex', 'two.tex']], ['rev', 'highlight', 2, ['main.tex', 'one.tex']],
    ['st', 'deleted', 1, ['one.tex']], ['new', 'box', 1, ['one.tex']]])
})
test('removes one kind and keeps the others, then undoes one removal at a time', async () => {
  const server = files()
  const store = page(server, 'one.tex')
  const first = await wholeProject({ names: ['rev'] })
  assert.deepEqual([first.removed, first.changed, first.found.map(f => f.name)], [2, 2, ['hl', 'st', 'new']])
  assert.equal(server['one.tex'], 'a b \\hl{c} \\st{gone} \\new{d}')
  assert.equal(server['main.tex'], files()['main.tex'].replace('\\rev{m}', 'm'))
  const middle = { ...server }
  await wholeProject({ names: ['hl'] })
  assert.equal(server['two.tex'], 'xy z')
  assert.equal(store['editor.open_doc_id'], 'one.tex')
  assert.equal((await wholeProject({ undo: true })).canUndo, true)
  assert.deepEqual(server, middle)
  assert.equal((await wholeProject({ undo: true })).canUndo, false)
  assert.deepEqual(server, files())
})
test('leaves a read-only file and a file edited since then alone, and names them', async () => {
  const server = files()
  page(server, 'one.tex', ['two.tex'])
  const { changed, problems } = await wholeProject({ names: ['hl'] })
  assert.deepEqual([changed, problems], [1, ['two.tex: It is read-only for you.']])
  page(server, 'main.tex')
  await wholeProject({ names: ['hl', 'rev'] })
  server['two.tex'] += ' typed'
  const undone = await wholeProject({ undo: true })
  assert.deepEqual([undone.restored, undone.problems, undone.canUndo], [2, ['two.tex: Its text changed meanwhile.'], true])
  assert.equal(server['two.tex'], 'xy z typed')
})
test('refuses a second request while the first is running, and pages that are not a project', async () => {
  page(files(), 'one.tex')
  const running = wholeProject({})
  assert.match((await wholeProject({})).error, /Still working/)
  assert.equal((await running).error, undefined)
  location.pathname = '/login'
  assert.match((await wholeProject({})).error, /Open a \.tex file/)
})
