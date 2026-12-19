# Third-party notices

Avala OS is built with the open-source packages below. Each is the work of its authors and is used under its own licence.

<!-- Written by scripts/third-party-notices.ts from package-lock.json. Do not edit by hand: run
     `node scripts/third-party-notices.ts` after a package changes. domain/site/thirdParty.test.ts fails while
     this file is not what the lock file gives, and names any licence not on the list allowed. -->

**What is listed:** every package the site's build can reach from `package.json`'s dependencies, as `package-lock.json` resolves them. The tools used only to build and test the site are not listed, as none of their code is sent to a browser.

**The server functions** use no outside package: they are built from this repository's own files only, and the test above fails on the first outside import.

**117 packages**, by licence: MIT 105, Apache-2.0 6, OFL-1.1 2, 0BSD 1, bpmn.io License 1, BSD-2-Clause 1, ISC 1.

| Package | Version | Licence | Comes with | Note |
| --- | --- | --- | --- | --- |
| @bpmn-io/diagram-js-ui | 0.2.4 | MIT | bpmn-js |  |
| @floating-ui/core | 1.8.0 | MIT | @tiptap/react |  |
| @floating-ui/dom | 1.8.0 | MIT | @tiptap/react |  |
| @floating-ui/utils | 0.2.12 | MIT | @tiptap/react |  |
| @fontsource-variable/inter | 5.3.0 | OFL-1.1 | itself |  |
| @fontsource-variable/outfit | 5.3.0 | OFL-1.1 | itself |  |
| @napi-rs/canvas | 1.1.0 | MIT | pdfjs-dist |  |
| @napi-rs/canvas-android-arm64 | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-darwin-arm64 | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-darwin-x64 | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-linux-arm-gnueabihf | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-linux-arm64-gnu | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-linux-arm64-musl | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-linux-riscv64-gnu | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-linux-x64-gnu | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-linux-x64-musl | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-win32-arm64-msvc | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @napi-rs/canvas-win32-x64-msvc | 1.1.0 | MIT | pdfjs-dist | A native build for one kind of machine, used by pdf.js under Node only; never part of a web page. |
| @sentry/browser | 10.78.0 | MIT | @sentry/react |  |
| @sentry/browser-utils | 10.78.0 | MIT | @sentry/react |  |
| @sentry/conventions | 0.16.0 | MIT | @sentry/react |  |
| @sentry/core | 10.78.0 | MIT | @sentry/react |  |
| @sentry/feedback | 10.78.0 | MIT | @sentry/react |  |
| @sentry/react | 10.78.0 | MIT | itself |  |
| @sentry/replay | 10.78.0 | MIT | @sentry/react |  |
| @sentry/replay-canvas | 10.78.0 | MIT | @sentry/react |  |
| @supabase/auth-js | 2.105.0 | MIT | @supabase/supabase-js |  |
| @supabase/functions-js | 2.105.0 | MIT | @supabase/supabase-js |  |
| @supabase/phoenix | 0.4.0 | MIT | @supabase/supabase-js |  |
| @supabase/postgrest-js | 2.105.0 | MIT | @supabase/supabase-js |  |
| @supabase/realtime-js | 2.105.0 | MIT | @supabase/supabase-js |  |
| @supabase/storage-js | 2.105.0 | MIT | @supabase/supabase-js |  |
| @supabase/supabase-js | 2.105.0 | MIT | itself |  |
| @tesseract.js-data/eng | 1.0.0 | MIT | itself | The English data in it (eng.traineddata, read for scanned pages) is the Tesseract project's, from tesseract-ocr/tessdata_best in its integer version, under Apache-2.0, not MIT; it is served unchanged. The licence text: [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt). |
| @tiptap/core | 3.35.0 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/react |  |
| @tiptap/extension-bold | 3.35.0 | MIT | itself |  |
| @tiptap/extension-bubble-menu | 3.35.0 | MIT | @tiptap/react |  |
| @tiptap/extension-document | 3.35.0 | MIT | itself |  |
| @tiptap/extension-floating-menu | 3.35.0 | MIT | @tiptap/react |  |
| @tiptap/extension-hard-break | 3.35.0 | MIT | itself |  |
| @tiptap/extension-heading | 3.35.0 | MIT | itself |  |
| @tiptap/extension-italic | 3.35.0 | MIT | itself |  |
| @tiptap/extension-list | 3.35.0 | MIT | itself |  |
| @tiptap/extension-paragraph | 3.35.0 | MIT | itself |  |
| @tiptap/extension-text | 3.35.0 | MIT | itself |  |
| @tiptap/extensions | 3.35.0 | MIT | itself |  |
| @tiptap/pm | 3.35.0 | MIT | itself |  |
| @tiptap/react | 3.35.0 | MIT | itself |  |
| @types/node | 22.19.7 | MIT | @supabase/supabase-js | Type descriptions only: no code, never part of a web page. |
| @types/node | 26.6.6 | MIT | docx | Type descriptions only: no code, never part of a web page. |
| @types/react | 19.3.0 | MIT | @tiptap/react | Type descriptions only: no code, never part of a web page. |
| @types/react-dom | 19.3.0 | MIT | @tiptap/react | Type descriptions only: no code, never part of a web page. |
| @types/use-sync-external-store | 0.0.6 | MIT | @tiptap/react | Type descriptions only: no code, never part of a web page. |
| @types/ws | 8.18.1 | MIT | @supabase/supabase-js | Type descriptions only: no code, never part of a web page. |
| bmp-js | 0.1.0 | MIT | tesseract.js |  |
| bpmn-js | 18.31.1 | bpmn.io License | itself | MIT terms, and the bpmn.io logo the map editor draws on each map stays fully visible, unchanged and not covered by anything (tests/e2e/bpmn-logo.spec.ts). |
| bpmn-moddle | 10.3.1 | MIT | bpmn-js |  |
| clsx | 2.1.1 | MIT | bpmn-js |  |
| csstype | 3.2.4 | MIT | @tiptap/react |  |
| diagram-js | 15.29.0 | MIT | bpmn-js |  |
| diagram-js-direct-editing | 3.6.0 | MIT | bpmn-js |  |
| didi | 12.0.0 | MIT | bpmn-js |  |
| docx | 9.15.3 | MIT | itself |  |
| domify | 3.0.0 | MIT | bpmn-js |  |
| fast-equals | 5.4.5 | MIT | @tiptap/react |  |
| fflate | 0.8.3 | MIT | docx |  |
| htm | 3.1.1 | Apache-2.0 | bpmn-js |  |
| iceberg-js | 0.8.1 | MIT | @supabase/supabase-js |  |
| idb-keyval | 6.3.0 | Apache-2.0 | tesseract.js |  |
| ids | 3.0.2 | MIT | bpmn-js |  |
| inherits-browser | 0.1.0 | ISC | bpmn-js |  |
| is-url | 1.2.4 | MIT | tesseract.js |  |
| min-dash | 5.1.0 | MIT | bpmn-js |  |
| min-dom | 5.3.0 | MIT | bpmn-js |  |
| moddle | 8.2.1 | MIT | bpmn-js |  |
| moddle-xml | 12.3.2 | MIT | bpmn-js |  |
| nanoid | 6.0.2 | MIT | docx |  |
| node-fetch | 2.7.0 | MIT | tesseract.js |  |
| object-refs | 0.4.0 | MIT | bpmn-js |  |
| opencollective-postinstall | 2.0.3 | MIT | tesseract.js |  |
| orderedmap | 2.1.1 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| path-intersection | 4.2.1 | MIT | bpmn-js |  |
| pdfjs-dist | 6.2.108 | Apache-2.0 | itself |  |
| preact | 10.29.8 | MIT | bpmn-js |  |
| prosemirror-changeset | 2.4.6 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-commands | 1.7.2 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-dropcursor | 1.8.4 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-gapcursor | 1.4.1 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-history | 1.5.2 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-inputrules | 1.5.1 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-keymap | 1.2.3 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-model | 1.25.13 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-schema-list | 1.6.0 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-state | 1.4.4 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-tables | 1.8.5 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-transform | 1.12.5 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| prosemirror-view | 1.42.9 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| react | 19.2.3 | MIT | itself |  |
| react-dom | 19.2.3 | MIT | itself |  |
| regenerator-runtime | 0.13.11 | MIT | tesseract.js |  |
| rope-sequence | 1.3.4 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| saxen | 11.2.0 | MIT | bpmn-js |  |
| scheduler | 0.27.0 | MIT | @tiptap/react, react-dom |  |
| tesseract.js | 7.0.0 | Apache-2.0 | itself |  |
| tesseract.js-core | 7.0.0 | Apache-2.0 | tesseract.js |  |
| tiny-svg | 4.1.4 | MIT | bpmn-js |  |
| tr46 | 0.0.3 | MIT | tesseract.js |  |
| tslib | 2.8.1 | 0BSD | @supabase/supabase-js |  |
| undici-types | 6.21.0 | MIT | @supabase/supabase-js | Type descriptions only: no code, never part of a web page. |
| undici-types | 8.9.0 | MIT | docx | Type descriptions only: no code, never part of a web page. |
| use-sync-external-store | 1.7.0 | MIT | @tiptap/react |  |
| w3c-keyname | 2.2.8 | MIT | @tiptap/extension-bold, @tiptap/extension-document, @tiptap/extension-hard-break, @tiptap/extension-heading, @tiptap/extension-italic, @tiptap/extension-list, @tiptap/extension-paragraph, @tiptap/extension-text, @tiptap/extensions, @tiptap/pm, @tiptap/react |  |
| wasm-feature-detect | 1.10.1 | Apache-2.0 | tesseract.js |  |
| webidl-conversions | 3.0.1 | BSD-2-Clause | tesseract.js |  |
| whatwg-url | 5.0.0 | MIT | tesseract.js |  |
| ws | 8.23.0 | MIT | @supabase/supabase-js |  |
| zlibjs | 0.3.1 | MIT | tesseract.js |  |

## The licences allowed

A proposal for the owner. The check names any package whose licence is not one of these.

| Licence | What it asks |
| --- | --- |
| MIT | Keep the copyright and licence notice. |
| ISC | Keep the copyright and licence notice. |
| 0BSD | Nothing asked. |
| BSD-2-Clause | Keep the copyright and licence notice. |
| BSD-3-Clause | Keep the copyright and licence notice; do not use the authors' names to promote the product. |
| Apache-2.0 | Keep the licence and any NOTICE file; say if a file was changed. The whole text: [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt). |
| OFL-1.1 | Fonts only: keep the licence with the fonts; the fonts are not sold on their own. |
| bpmn.io License (bpmn-js only) | MIT terms, and the bpmn.io logo the map editor draws on each map stays fully visible, unchanged and not covered by anything (tests/e2e/bpmn-logo.spec.ts). |

## The packages under the Apache License 2.0

Each is used under the Apache License, Version 2.0. Its whole text: [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt). None has a NOTICE file. No file of theirs is changed: the build only bundles and minifies them as published.

| Package | Version | Copyright |
| --- | --- | --- |
| htm | 3.1.1 | Copyright 2018 Google Inc. (its LICENSE file) |
| idb-keyval | 6.3.0 | Copyright 2016, Jake Archibald (its LICENCE file) |
| pdfjs-dist | 6.2.108 | Copyright 2024 Mozilla Foundation (the header of its files) |
| tesseract.js | 7.0.0 | None stated: its LICENSE leaves the appendix's "Copyright {yyyy} {name of copyright owner}" unfilled |
| tesseract.js-core | 7.0.0 | None stated: its LICENSE leaves the appendix's "Copyright {yyyy} {name of copyright owner}" unfilled; its package names antimatter15 as author |
| wasm-feature-detect | 1.10.1 | Copyright 2017 Google Inc. (its LICENSE file) |
