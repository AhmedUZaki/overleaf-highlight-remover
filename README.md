# Highlight Remover for Overleaf

A browser extension that finds the highlight commands in the LaTeX file you have open in Overleaf and removes them, keeping the text: `\hl{some text}` becomes `some text`.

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

1. Open a section in Overleaf and click the extension. It reads the command definitions from all the project's files, then lists each highlight command used in the open file with its colour and count.
2. Choose what to remove and click "Remove selected". One undo in the editor brings everything back.

The definitions are read once per page load. If you change them in a file you are not viewing now, reload the page.

Commands that delete text (`\st`, `\sout`) and coloured boxes are listed but not selected at first.

## Limits

- It changes the open file only, one file at a time.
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
