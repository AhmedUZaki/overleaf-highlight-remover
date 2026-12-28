// Runs inside the Overleaf page, next to core.js. Must not use anything from outside itself.
// {} lists the highlights of all .tex files, { names } removes those, { undo: true } brings the last removal back.
async function wholeProject({ names, undo }) {
  const core = globalThis.HighlightRemover
  const store = window.overleaf?.unstable?.store
  const read = key => { try { return store.get(key) } catch { return null } }
  const project = /^\/project\/\w+/.exec(location.pathname)?.[0]
  if (!project || !read('editor.view')) return { error: 'Open a .tex file in an Overleaf project first.' }
  // The popup can be closed and opened again while the page is still working.
  if (window.highlightRemoverBusy) return { error: 'Still working on the last request. Try again in a moment.' }
  window.highlightRemoverBusy = true

  // Overleaf has no address that lists or opens the files, so both come from the page's React state.
  // Looked up again each time: an older copy of the opener would leave the wrong file.
  const fromReact = pick => {
    const host = [...document.querySelectorAll('*')].find(el => Object.keys(el).some(key => key.startsWith('__reactFiber')))
    let node = host[Object.keys(host).find(key => key.startsWith('__reactFiber'))]
    while (node.return) node = node.return
    const queue = [node.stateNode.current]
    for (let i = 0; i < queue.length; i++) {
      const found = pick(queue[i].memoizedProps?.value)
      if (found) return found
      for (let child = queue[i].child; child; child = child.sibling) queue.push(child)
    }
    throw new Error('Could not read the list of files. Overleaf may have changed.')
  }
  const openId = () => read('editor.open_doc_id')
  const open = async id => {
    if (openId() === id) return
    const old = read('editor.view')?.state.doc
    let failed = false
    // Overleaf saves the file it leaves before it opens the next one.
    fromReact(value => typeof value?.openDocWithId === 'function' && value.openDocWithId)(id).catch(() => { failed = true })
    for (const end = Date.now() + 15000; Date.now() < end && !failed;) {
      if (openId() === id && read('editor.view') && read('editor.view').state.doc !== old) return
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    throw new Error('Overleaf did not open it.')
  }

  // files: [{ id, path, before, edits }]. A file is changed only while its text is still `before`.
  const write = async files => {
    const first = openId()
    const problems = []
    const done = []
    // The open file goes first, so nothing is left half done if switching fails.
    for (const file of [...files].sort((a, b) => (b.id === first) - (a.id === first))) {
      try {
        await open(file.id)
        const view = read('editor.view')
        if (view.state.readOnly) throw new Error('It is read-only for you.')
        if (view.state.doc.toString() !== file.before) throw new Error('Its text changed meanwhile.')
        view.dispatch({ changes: file.edits })
        done.push(file)
      } catch (error) {
        problems.push(`${file.path}: ${error.message}`)
      }
    }
    try { await open(first) } catch { /* the edits are in; only the view stayed on another file */ }
    return { done, problems }
  }

  try {
    const jobs = (window.highlightRemoverJobs ??= []) // what each removal needs to be undone, the last one at the end
    if (undo) {
      const files = jobs.pop() ?? []
      const { done, problems } = await write(files)
      const left = files.filter(file => !done.includes(file))
      if (left.length) jobs.push(left)
      return { restored: done.length, problems, canUndo: jobs.length > 0 }
    }

    const left = [...fromReact(value => Array.isArray(value?.docs) && value.docs[0]?.doc?.id && value.docs)]
    const docs = []
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let item; (item = left.pop());) {
        const { doc: { id }, path } = item
        if (id === openId()) { docs.push({ id, path, text: read('editor.view').state.doc.toString() }); continue }
        const response = await fetch(`${project}/doc/${id}/download`)
        if (!response.ok) throw new Error(`Could not read ${path} (${response.status}).`)
        docs.push({ id, path, text: await response.text() })
      }
    }))
    docs.sort((a, b) => (a.path < b.path ? -1 : 1))
    const learned = Object.fromEntries(docs.map(({ id, text }) => [id, core.learn(text)]))
    window.highlightRemoverKnown = { complete: true, docs: learned } // the open-file list uses the fresh definitions too
    const commands = Object.assign({}, ...Object.values(learned))
    const tex = docs.filter(({ path }) => /\.tex$/i.test(path))

    let removed = 0
    let result = { done: [], problems: [] }
    if (names) {
      const files = tex.flatMap(doc => {
        const { edits, counts, text } = core.remove(doc.text, names, commands)
        if (!edits.length) return []
        const back = [] // the edits that undo these
        let length = 0
        let at = 0
        for (const { from, to, insert } of edits) {
          length += from - at
          back.push({ from: length, to: length + insert.length, insert: doc.text.slice(from, to) })
          length += insert.length
          at = to
        }
        const uses = names.reduce((sum, name) => sum + (counts[name] ?? 0), 0)
        return [{ id: doc.id, path: doc.path, before: doc.text, after: text, edits, back, uses }]
      })
      result = await write(files)
      for (const file of result.done) {
        removed += file.uses
        tex.find(({ id }) => id === file.id).text = file.after
      }
      if (result.done.length) jobs.push(result.done.map(({ id, path, after, back }) => ({ id, path, before: after, edits: back })))
    }

    const found = new Map()
    for (const { path, text } of tex) {
      for (const use of core.scan(text, commands)) {
        const all = found.get(use.name) ?? { ...use, count: 0, paths: [] }
        all.count += use.count
        all.paths.push(path)
        found.set(use.name, all)
      }
    }
    return { files: tex.length, found: [...found.values()].sort((a, b) => b.count - a.count),
      removed, changed: result.done.length, problems: result.problems, canUndo: jobs.length > 0 }
  } catch (error) {
    return { error: error.message }
  } finally {
    window.highlightRemoverBusy = false
  }
}
