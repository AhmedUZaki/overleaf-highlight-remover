// Finds and removes LaTeX highlight commands. No browser APIs here, so node can test it.
(() => {
  // args: how many {groups} the command takes; the highlighted text is the last one.
  const BUILTIN = {
    hl: { kind: 'highlight', args: 1, color: 'yellow' },
    colorbox: { kind: 'box', args: 2 },
    fcolorbox: { kind: 'box', args: 3 },
    st: { kind: 'deleted', args: 1 },
    sout: { kind: 'deleted', args: 1 },
  }
  const DEFINER = /^(?:re|provide)?newcommand$|^providecommand$|^renewcommand$|^DeclareRobustCommand$|^(?:New|Renew|Provide|Declare)DocumentCommand$|^[egx]?def$/
  const VERBATIM = /^\\begin\{(verbatim\*?|lstlisting|minted|comment)\}/
  // Font and colour switches that would leak out if the braces around them went away.
  const SWITCH = /\\(?:color|em|bf|it|tt|sc|sf|rm|sl|(?:bf|md|it|sl|sc|up|rm|sf|tt)(?:series|shape|family)|normalfont|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|let|def|setlength|sethlcolor)(?![A-Za-z@])/
  const ENDS_IN_COMMAND = /(?:^|[^\\])(?:\\\\)*\\[A-Za-z@]+$/

  const commandAt = (s, i) => /^\\([A-Za-z@]+)/.exec(s.slice(i, i + 80))?.[1]

  function skipComment(s, i) {
    const end = s.indexOf('\n', i)
    return end < 0 ? s.length : end + 1
  }

  // Spaces, one line break and comments may stand between a command and its {group}.
  function skipSpace(s, i) {
    for (;;) {
      if (s[i] === '%') i = skipComment(s, i)
      else if (/\s/.test(s[i] ?? '')) i++
      else return i
    }
  }

  // s[i] opens a group; returns the index just after its partner, or -1.
  function groupEnd(s, i, open = '{', close = '}') {
    let depth = 0
    while (i < s.length) {
      const c = s[i]
      if (c === '\\') { i += 2; continue }
      if (c === '%') { i = skipComment(s, i); continue }
      if (c === open) depth++
      else if (c === close && --depth === 0) return i + 1
      i++
    }
    return -1
  }

  // Reads optional [..] and then n {..} groups; returns [start, end] pairs or null.
  function readGroups(s, i, n) {
    const groups = []
    while (groups.length < n) {
      i = skipSpace(s, i)
      const optional = s[i] === '['
      if (!optional && s[i] !== '{') return null
      const end = optional ? groupEnd(s, i, '[', ']') : groupEnd(s, i)
      if (end < 0) return null
      if (!optional) groups.push([i, end])
      i = end
    }
    return groups
  }

  // Parses \newcommand{\x}[1]{..} and friends; i is just after the definer's own name.
  function readDefinition(s, definer, i) {
    if (s[i] === '*') i++
    i = skipSpace(s, i)
    let name
    if (s[i] === '{') {
      const end = groupEnd(s, i)
      if (end < 0) return null
      name = commandAt(s, skipSpace(s, i + 1))
      i = end
    } else {
      name = commandAt(s, i)
      i += (name?.length ?? 0) + 1
    }
    if (!name) return null
    let args = 0
    if (definer.endsWith('def')) {
      const open = s.indexOf('{', i)
      if (open < 0) return null
      args = s.slice(i, open).trim() === '#1' ? 1 : 0
      i = open
    } else if (definer.endsWith('DocumentCommand')) {
      const spec = readGroups(s, i, 1)
      if (!spec) return null
      args = /^\{\s*\+?m\s*\}$/.test(s.slice(...spec[0])) ? 1 : 0
      i = spec[0][1]
    } else {
      // A second [..] is a default value, which makes the only argument optional.
      const count = /^\s*\[(\d)\]\s*(\[)?/.exec(s.slice(i))
      args = count && !count[2] ? Number(count[1]) : 0
    }
    const body = readGroups(s, i, 1)
    return body && { name, args, body: s.slice(body[0][0] + 1, body[0][1] - 1), end: body[0][1] }
  }

  // Calls visit(name, afterName, at) for each live command. visit returns where to go on.
  function walk(s, from, to, onCommand, onText = () => {}) {
    let i = from
    while (i < to) {
      let next = i + 1
      if (s[i] === '%') next = Math.min(skipComment(s, i), to)
      else if (s[i] === '\\') {
        const name = commandAt(s, i)
        const verbatim = name === 'begin' && VERBATIM.exec(s.slice(i, i + 40))
        if (verbatim) {
          const end = s.indexOf(`\\end{${verbatim[1]}}`, i)
          next = end < 0 ? to : end
        } else if (name === 'verb' || name === 'lstinline') {
          const start = i + name.length + 1 + (s[i + name.length + 1] === '*' ? 1 : 0)
          const end = s[start] === '{' ? groupEnd(s, start) - 1 : s.indexOf(s[start], start + 1)
          next = end < 0 ? start : end + 1
        } else if (name) {
          const after = i + name.length + 1
          const jumped = onCommand(name, after, i)
          if (jumped !== undefined) { i = jumped; continue }
          next = after
        } else next = Math.min(i + 2, to)
      }
      onText(s.slice(i, next))
      i = next
    }
  }

  // "cyan!20" and names from \definecolor become CSS colours for the popup.
  function cssColor(name, defined) {
    if (defined[name]) return defined[name]
    const [base, percent] = name.split('!')
    return percent ? `color-mix(in srgb, ${defined[base] ?? base} ${percent}%, white)` : base
  }

  // Learns which of the document's own commands are highlights, from their definitions.
  function learn(s) {
    const colors = {}
    for (const m of s.matchAll(/\\definecolor\{([^}]+)\}\{HTML\}\{([0-9A-Fa-f]{6})\}/g)) colors[m[1]] = '#' + m[2]
    const definitions = []
    let defaultColor = 'yellow'
    walk(s, 0, s.length, (name, after) => {
      if (name === 'sethlcolor') defaultColor = /^\{([^}]*)\}/.exec(s.slice(after, after + 80))?.[1] ?? defaultColor
      if (!DEFINER.test(name)) return
      const definition = readDefinition(s, name, after)
      if (!definition) return
      definitions.push(definition)
      return definition.end
    })
    const found = {}
    for (const { name, args, body } of definitions) {
      if (args !== 1 || !body.includes('#1') || BUILTIN[name]) continue
      const uses = re => re.test(body)
      const kind = uses(/\\(?:st|sout)(?![A-Za-z@])/) ? 'deleted'
        : uses(/\\hl(?![A-Za-z@])/) ? 'highlight'
        : uses(/\\f?colorbox(?![A-Za-z@])/) ? 'box' : null
      if (!kind) continue
      const color = /\\sethlcolor\{([^}]*)\}/.exec(body)?.[1] ?? /\\f?colorbox\{([^}]*)\}/.exec(body)?.[1] ??
        (kind === 'highlight' ? defaultColor : null)
      found[name] = { kind, args: 1, ...(color && { color: cssColor(color, colors) }) }
    }
    return found
  }

  // Runs through the document once. Collects edits for `names`; counts every known command.
  function run(s, commands, names) {
    const all = { ...commands, ...BUILTIN }
    const counts = {}
    const edits = []
    let out = '' // the result so far: spacing decisions depend on what is already there
    const add = text => { out += text }
    const edit = (from, to, insert) => { edits.push({ from, to, insert }); out += insert }
    const gap = next => (ENDS_IN_COMMAND.test(out.slice(-80)) && /[A-Za-z@]/.test(next ?? '') ? ' ' : '')
    const lineIsBlank = () => /(?:^|\n)[ \t]*$/.test(out)

    const process = (from, to) => walk(s, from, to, (name, after, at) => {
      if (DEFINER.test(name)) {
        const definition = readDefinition(s, name, after)
        if (!definition) return
        add(s.slice(at, definition.end))
        return definition.end
      }
      if (!Object.hasOwn(all, name)) return
      const { kind, args } = all[name]
      const group = readGroups(s, after, args)?.at(-1)
      if (!group) return
      let start = group[0] + 1
      let stop = group[1] - 1
      const end = group[1]
      const content = s.slice(start, stop)
      if (/(^|[^\\])#/.test(content)) return // the inside of some definition, not text
      counts[name] = (counts[name] ?? 0) + 1
      if (!names.has(name)) return

      const restOfLine = /^[ \t]*(?:\n|$)/.exec(s.slice(end))
      if (kind === 'deleted') {
        // An emptied line would read as a paragraph break, so the whole line goes.
        const wholeLine = restOfLine && lineIsBlank()
        const next = wholeLine ? end + restOfLine[0].length : end
        edit(at, next, wholeLine ? '' : gap(s[end]))
        return next
      }
      // The same paragraph-break trap when the braces sit on lines of their own.
      const lead = lineIsBlank() && /^[ \t]*\n/.exec(content)
      if (lead) start += lead[0].length
      const tail = restOfLine && start < stop && /\n[ \t]*$/.exec(s.slice(start, stop))
      const inner = tail ? stop - tail[0].length : stop
      // "\item {[a]}" must not turn into an optional argument, nor a switch leak out.
      const braces = /^\s*[[*]/.test(content) || SWITCH.test(content)
      edit(at, start, braces ? '{' : gap(s[start]))
      process(start, inner)
      const swallowsSpace = !braces && ENDS_IN_COMMAND.test(out.slice(-80)) && /[A-Za-z@ \t\n]/.test(s[end] ?? '')
      edit(inner, end, braces ? '}' : swallowsSpace ? '{}' : '')
      return end
    }, add)

    process(0, s.length)
    return { text: out, edits, counts }
  }

  const api = {
    learn,
    // [{ name, kind, color, count }] for every highlight command used in the text
    scan(s, commands = {}) {
      const known = { ...commands, ...learn(s) }
      return Object.entries(run(s, known, new Set()).counts)
        .map(([name, count]) => ({ name, count, kind: 'highlight', ...known[name], ...BUILTIN[name] }))
        .sort((a, b) => b.count - a.count)
    },
    remove(s, names, commands = {}) {
      return run(s, { ...commands, ...learn(s) }, new Set(names))
    },
  }
  globalThis.HighlightRemover = api
})()
