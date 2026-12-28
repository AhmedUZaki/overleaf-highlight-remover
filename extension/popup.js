const $ = id => document.getElementById(id)
const HINT = { deleted: 'struck-out text: the text itself is deleted', box: 'coloured box or frame' }

// Runs inside the Overleaf page, next to core.js. Must not use anything from this file.
async function inPage(names) {
  const store = window.overleaf?.unstable?.store
  const read = key => { try { return store.get(key) } catch { return null } }
  if (!store || !read('editor.view')) return { error: 'Open a .tex file in an Overleaf project first.' }
  const core = globalThis.HighlightRemover

  // Definitions usually sit in another file, so read them all once per page load.
  const known = (window.highlightRemoverKnown ??= { complete: false, docs: {} })
  if (!known.complete) {
    try {
      // Overleaf has no address that lists the documents, so take the list from the
      // file tree's React state; the tree's own HTML leaves out closed folders.
      const item = document.querySelector('[data-file-id]')
      let node = item[Object.keys(item).find(key => key.startsWith('__reactFiber'))]
      while (!Array.isArray(node.memoizedProps?.value?.docs)) node = node.return
      const ids = node.memoizedProps.value.docs.map(({ doc }) => doc.id)
      const project = location.pathname.match(/^\/project\/\w+/)[0]
      const worker = async () => {
        for (let id; (id = ids.pop());) {
          const response = await fetch(`${project}/doc/${id}/download`)
          if (!response.ok) throw new Error(`${response.status} for document ${id}`)
          known.docs[id] = core.learn(await response.text())
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
      known.complete = true
    } catch (error) {
      console.warn('Highlight Remover could not read the project files:', error)
    }
  }

  const view = read('editor.view')
  const file = read('editor.open_doc_name') ?? 'this file'
  const text = view.state.doc.toString()
  known.docs[read('editor.open_doc_id') ?? file] = core.learn(text)
  const commands = Object.assign({}, ...Object.values(known.docs))

  let removed = 0
  if (names) {
    if (view.state.readOnly) return { error: 'This file is read-only for you.' }
    const { edits, counts } = core.remove(text, names, commands)
    // One transaction, so one undo brings everything back.
    if (edits.length) view.dispatch({ changes: edits })
    removed = names.reduce((sum, name) => sum + (counts[name] ?? 0), 0)
  }
  return {
    file,
    removed,
    found: core.scan(view.state.doc.toString(), commands),
    complete: known.complete,
    canUndo: Boolean(window.highlightRemoverJobs?.length),
  }
}

async function run(func, arg) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const target = { tabId: tab.id }
  await chrome.scripting.executeScript({ target, world: 'MAIN', files: ['core.js'] })
  const [{ result }] = await chrome.scripting.executeScript({ target, world: 'MAIN', func, args: [arg] })
  return result
}

function row({ name, kind, color, count, paths }) {
  const label = document.createElement('label')
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', value: name, checked: kind === 'highlight' })
  const swatch = Object.assign(document.createElement('span'), { className: 'swatch' })
  swatch.style.backgroundColor = color ?? 'transparent'
  const text = Object.assign(document.createElement('span'), { className: 'name', textContent: '\\' + name })
  if (HINT[kind]) text.append(Object.assign(document.createElement('small'), { textContent: HINT[kind] }))
  if (paths) text.append(Object.assign(document.createElement('small'), { textContent: `in ${paths.join(', ')}` }))
  label.append(box, swatch, text, String(count))
  const item = document.createElement('li')
  item.append(label)
  return item
}

function show(result) {
  if (!result || result.error) {
    $('status').textContent = result?.error ?? 'Could not read this page.'
    return
  }
  $('file').textContent = result.file
  $('list').replaceChildren(...result.found.map(row))
  $('remove').hidden = !result.found.length
  $('undo').hidden = !result.canUndo
  $('status').textContent = result.removed ? `Removed ${result.removed}. Undo in the editor brings them back.`
    : result.found.length ? '' : 'No highlights found.'
  $('note').textContent = result.complete ? ''
    : 'Could not read the other project files, so some commands may be missing. Open the file that defines them and click here once.'
}

const attempt = (names = null) => run(inPage, names).then(show).catch(() => show({ error: 'Open an Overleaf project tab first.' }))
$('remove').addEventListener('click', () =>
  attempt([...document.querySelectorAll('#list input:checked')].map(box => box.value)))

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
let found = []
async function project(job, text) {
  document.body.inert = true
  $('report').textContent = text
  const result = await run(wholeProject, job).catch(() => null) ?? { error: 'Open an Overleaf project tab first.' }
  const lines = [result.error, ...result.problems ?? []]
  if (result.found) {
    found = result.found
    $('all').replaceChildren(...found.map(row))
    if (job.names) lines.unshift(`Removed ${result.removed} in ${plural(result.changed, 'file')}.`)
    else lines.unshift(`Checked ${plural(result.files, 'file')}.${found.length ? '' : ' No highlights found.'}`)
  } else if (result.restored !== undefined) {
    found = [] // the list is out of date now
    $('all').replaceChildren()
    lines.unshift(`Restored ${plural(result.restored, 'file')}.`)
  }
  $('some').hidden = !found.length
  $('every').hidden = !found.some(({ kind }) => kind === 'highlight')
  await attempt() // the open file may have changed too
  $('report').textContent = lines.filter(Boolean).join('\n')
  document.body.inert = false
}
const WAIT = 'Removing… Leave the Overleaf tab as it is.'
$('check').addEventListener('click', () => project({}, 'Reading the project…'))
$('some').addEventListener('click', () => {
  const names = [...document.querySelectorAll('#all input:checked')].map(box => box.value)
  if (names.length) project({ names }, WAIT)
  else $('report').textContent = 'Tick at least one highlight.'
})
// Struck-out text and boxes are not in this: removing the first deletes text, so both need a tick.
$('every').addEventListener('click', () =>
  project({ names: found.filter(({ kind }) => kind === 'highlight').map(({ name }) => name) }, WAIT))
$('undo').addEventListener('click', () => project({ undo: true }, 'Undoing…'))
attempt()
