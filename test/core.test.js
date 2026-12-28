import test from 'node:test'
import assert from 'node:assert/strict'
import '../extension/core.js'

const { learn, scan, remove } = globalThis.HighlightRemover
const PREAMBLE = String.raw`
\sethlcolor{cyan!20}
\definecolor{mygreen}{HTML}{C8F7C5}
\DeclareRobustCommand{\session}[1]{\ifx \hl{#1}\else #1\fi}
\DeclareRobustCommand{\wording}[1]{\begingroup\sethlcolor{mygreen}%
  \hl{#1}\endgroup}
\newcommand{\gone}[1]{\ifx\st{#1}\fi}
\newcommand{\framed}[1]{\fcolorbox{yellow}{white}{#1}}
\newcommand{\blue}[1]{\textcolor{blue}{#1}}
\newcommand{\two}[2]{\hl{#1}#2}
\def\short#1{\hl{#1}}
\NewDocumentCommand{\modern}{+m}{\hl{#1}}
`
const commands = learn(PREAMBLE)
const names = [...Object.keys(commands), 'hl', 'st', 'sout', 'colorbox', 'fcolorbox']

// Every removal is also replayed from its edits, which is what the editor receives.
function clean(text, only = names) {
  const { text: result, edits } = remove(text, only, commands)
  let replay = '', at = 0
  for (const { from, to, insert } of edits) {
    assert.ok(from >= at, 'edits must be in order and not overlap')
    replay += text.slice(at, from) + insert
    at = to
  }
  assert.equal(replay + text.slice(at), result)
  return result
}

test('learns highlight commands and colours from definitions', () => {
  assert.deepEqual(commands, {
    session: { kind: 'highlight', args: 1, color: 'color-mix(in srgb, cyan 20%, white)' },
    wording: { kind: 'highlight', args: 1, color: '#C8F7C5' },
    gone: { kind: 'deleted', args: 1 },
    framed: { kind: 'box', args: 1, color: 'yellow' },
    short: { kind: 'highlight', args: 1, color: 'color-mix(in srgb, cyan 20%, white)' },
    modern: { kind: 'highlight', args: 1, color: 'color-mix(in srgb, cyan 20%, white)' },
  })
})

test('never edits definitions', () => {
  assert.equal(clean(PREAMBLE), PREAMBLE)
  assert.deepEqual(scan(PREAMBLE), [])
})

const cases = [
  ['plain', String.raw`a \wording{b} c`, 'a b c'],
  ['nested braces and commands', String.raw`\wording{x \cite{k} \session{y {z}}}`, String.raw`x \cite{k} y {z}`],
  ['escaped braces and percent', String.raw`\wording{5\% \{a\}} b`, String.raw`5\% \{a\} b`],
  ['brace inside a comment', '\\wording{a % }\nb} c', 'a % }\nb c'],
  ['space before the group', '\\wording {a}', 'a'],
  ['commented-out use', '% \\wording{a}\nb', '% \\wording{a}\nb'],
  ['verbatim', '\\begin{verbatim}\\hl{a}\\end{verbatim}\\verb|\\hl{b}|', '\\begin{verbatim}\\hl{a}\\end{verbatim}\\verb|\\hl{b}|'],
  ['longer command name', String.raw`\wordings{a} \hline`, String.raw`\wordings{a} \hline`],
  ['command before', String.raw`\item\wording{abc}`, String.raw`\item abc`],
  ['command at the end', String.raw`\wording{use \LaTeX} now`, String.raw`use \LaTeX{} now`],
  ['line break at the end', String.raw`\wording{a \\} b`, String.raw`a \\ b`],
  ['bracket at the start', String.raw`\item \wording{[a] b}`, String.raw`\item {[a] b}`],
  ['font switch stays grouped', String.raw`\wording{\bfseries a} b`, String.raw`{\bfseries a} b`],
  ['braces on their own lines', 'x\n\\wording{\na\n}\ny', 'x\na\ny'],
  ['deleted text goes', String.raw`a \gone{b}\st{c}d`, 'a d'],
  ['deleted line leaves no paragraph break', 'a\n\\gone{b}\\st{c}\nd', 'a\nd'],
  ['deleted text after a command', String.raw`\foo\gone{b}bar`, String.raw`\foo bar`],
  ['boxes', String.raw`\framed{a} \colorbox{red}{b} \fcolorbox[HTML]{000000}{FFFFFF}{c}`, 'a b c'],
  ['unclosed group is left alone', String.raw`\wording{a`, String.raw`\wording{a`],
  ['colour commands are not highlights', String.raw`\blue{a}`, String.raw`\blue{a}`],
]
for (const [name, input, expected] of cases) test(name, () => assert.equal(clean(input), expected))

test('removes only what was chosen, and counts nested uses', () => {
  const text = String.raw`\wording{a \session{b}} \wording{c}`
  assert.equal(clean(text, ['wording']), String.raw`a \session{b} c`)
  assert.equal(clean(text, ['session']), String.raw`\wording{a b} \wording{c}`)
  assert.deepEqual(scan(text, commands).map(c => [c.name, c.count]), [['wording', 2], ['session', 1]])
})
