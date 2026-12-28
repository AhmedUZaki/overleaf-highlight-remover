# Highlight Remover for Overleaf

A browser extension that finds the highlight commands in the LaTeX file you have open in Overleaf, or in the whole project, and removes them, keeping the text: `\hl{some text}` becomes `some text`.

It also finds the document's own commands. If the preamble has `\newcommand{\revised}[1]{\hl{#1}}`, then `\revised{...}` is listed too.

## Install

**Chrome, Edge, Brave, Opera** (version 111 or newer)

1. Open `chrome://extensions` (or `edge://extensions`) and turn on Developer mode.
2. Click "Load unpacked" and choose the `extension` folder.

**Firefox** (version 128 or newer, not tested yet)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click "Load Temporary Add-on" and choose `extension/manifest.json`. Firefox drops it on restart; a permanent install needs signing by Mozilla.

Safari needs a Mac with Xcode to package the extension. Chrome on phones does not run extensions.

## Use

### The open file

1. Open a section in Overleaf and click the extension. It reads the command definitions from all the project's files, then lists each highlight command used in the open file with its colour and count.
2. Choose what to remove and click "Remove selected". One undo in the editor brings everything back.

The definitions are read once per page load. If you change them in a file you are not viewing now, click "Check all .tex files" or reload the page.

Commands that delete text (`\st`, `\sout`) and coloured boxes are listed but not selected at first.

### The whole project

1. Click "Check all .tex files". It lists each highlight command with its total count and the files it is in.
2. Click "Remove all highlights from all files", or tick only some commands and click "Remove selected from all files". The others stay.

It opens each file, removes the highlights, and comes back to the file you had open. Leave the Overleaf tab alone meanwhile.

"Undo the last removal in all files" restores the files, one removal at a time, until the page is reloaded. A file that somebody edited since then is left as it is and named. After that, use Overleaf's History.

"Remove all highlights" leaves struck-out text and coloured boxes alone. Tick those yourself if you want them removed.

## Limits

- "All files" means every `.tex` file in the project, also old copies in other folders.
- It recognises commands with exactly one argument, whose definition uses `\hl`, `\st`, `\sout`, `\colorbox` or `\fcolorbox` directly.
- Definitions, comments and verbatim text are never changed.
- With Overleaf's track changes on, the removals appear as tracked changes.
- It uses `window.overleaf.unstable.store`, which Overleaf provides for extensions, the page's internal file list, and the site's document download address. Overleaf may change any of them; if the file list cannot be read, the popup says so.

## Privacy

It runs only when you click it. It reads your project's files from Overleaf itself, with your own sign-in, and sends nothing anywhere else. Nothing is stored.

## Tests

```
npm test
```

Needs Node 20 or newer and no packages.

## License

[MIT](LICENSE)
