import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { CSP_HEADER, cspHeadersFile, cspPolicy } from './domain/site/csp.ts';
import { CSP_REPORT_PATH } from './tests/e2e/cspReports.ts';
import { pageWeightReport, type BuiltAsset, type BuiltChunk } from './domain/site/pageWeight.ts';
import { assetsCacheBlock } from './domain/site/caching.ts';
import { capitalRedirectsFile } from './domain/site/appPaths.ts';

// The site's content security policy (domain/site/csp.ts), built from the build's own settings: written into
// the built site as Netlify's `_headers` file, so the live site and every preview are sent it.
function policyHeaders(policy: string): Plugin {
  return {
    name: 'avala-csp-headers',
    apply: 'build',
    // With it, the year's caching for the fingerprinted files under /assets/ (domain/site/caching.ts).
    generateBundle() { this.emitFile({ type: 'asset', fileName: '_headers', source: `${cspHeadersFile(policy)}\n${assetsCacheBlock}` }); },
  };
}

// A page's address typed with capitals goes to the page (domain/site/appPaths.ts): Netlify's `_redirects` file.
function capitalRedirects(): Plugin {
  return {
    name: 'avala-capital-redirects',
    apply: 'build',
    generateBundle() { this.emitFile({ type: 'asset', fileName: '_redirects', source: capitalRedirectsFile }); },
  };
}

// The browser tests run under the same policy: `vite preview` sends it too, and, only when the tests name a
// file for it (CSP_REPORTS_FILE, set in playwright.config.ts), asks the browser to report every breach to
// CSP_REPORT_PATH, which only this preview server answers. The tests then fail on any breach they did not
// cause on purpose. The built site's header has no reporting address.
const cspReports = process.env.CSP_REPORTS_FILE;
function policyReports(): Plugin {
  return {
    name: 'avala-csp-reports',
    configurePreviewServer(server) {
      server.middlewares.use(CSP_REPORT_PATH, (req, res) => {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          if (cspReports && body.trim()) fs.appendFileSync(cspReports, `${body.replace(/\s*\n\s*/g, ' ').trim()}\n`);
          res.statusCode = 204;
          res.end();
        });
      });
    },
  };
}

// What the section editor's script carries (the Tiptap upgrade, 24 November 2026): its size, and which
// packages are built into it or into any other script, among those Tiptap brings that the editor does not
// use (links, underline, the menus' positioning). Printed by the build, read in CI's log.
const WATCHED = ['@tiptap/starter-kit', '@tiptap/extension-link', 'linkifyjs', 'tippy.js', '@tiptap/extension-underline', '@floating-ui/dom', '@floating-ui/core', '@tiptap/extension-bubble-menu', '@tiptap/extension-floating-menu'];
function editorReport(): Plugin {
  return {
    name: 'avala-editor-report',
    apply: 'build',
    generateBundle(_options, bundle) {
      const pkg = (id: string) => id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1];
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        const packages = [...new Set(chunk.moduleIds.map(pkg).filter((p): p is string => Boolean(p)))].sort();
        const watched = packages.filter(p => WATCHED.includes(p));
        if (chunk.facadeModuleId?.endsWith('journey/process/SectionEditor.tsx')) {
          console.log(`Section editor's script ${chunk.fileName}: ${chunk.code.length} bytes, ${zlib.gzipSync(chunk.code).length} gzipped; packages: ${packages.join(', ')}`);
        }
        if (watched.length) console.log(`Unused editor packages built into ${chunk.fileName}: ${watched.join(', ')}`);
      }
    },
  };
}

// Scanned pages are read on the person's device (journey/process/scanReader.ts; plan-scanned-pages-13-dec.md, choice B,
// kept open for the owner). Tesseract's worker, its engine (WebAssembly) and the English data are written into the built
// site under /ocr, so nothing is fetched from another site (the content security policy allows the site's own files
// only). Only the engine's LSTM builds are written, since the reader asks for the LSTM engine alone (OEM 1); the browser
// takes the one its processor suits. The build fails if a file is missing, and prints each file's size: what a browser
// downloads the first time it reads a scan.
function ocrFiles(): Plugin {
  const find = (...candidates: string[]) => candidates.map(c => path.resolve(__dirname, 'node_modules', c)).find(c => fs.existsSync(c));
  return {
    name: 'avala-ocr-files',
    apply: 'build',
    generateBundle() {
      const tess = find('tesseract.js');
      const core = find('tesseract.js-core', 'tesseract.js/node_modules/tesseract.js-core');
      const lang = find('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz');
      const worker = tess && path.join(tess, 'dist', 'worker.min.js');
      if (!worker || !fs.existsSync(worker) || !core || !lang) throw new Error(`The files for reading scans are missing: worker ${worker ?? 'not found'}, engine ${core ?? 'not found'}, English data ${lang ?? 'not found'}. Run npm ci.`);
      const files: [string, string][] = [['ocr/worker.min.js', worker], ['ocr/lang/eng.traineddata.gz', lang],
        ...fs.readdirSync(core).filter(f => /^tesseract-core.*-lstm\.(js|wasm|wasm\.js)$/.test(f)).map((f): [string, string] => [`ocr/core/${f}`, path.join(core, f)])];
      for (const [to, from] of files) {
        const source = fs.readFileSync(from);
        this.emitFile({ type: 'asset', fileName: to, source });
        console.log(`Scan reading file ${to}: ${source.length} bytes`);
      }
    },
  };
}

// What each page downloads (13 December 2026, domain/site/pageWeight.ts): the code and styles each page needs to
// open, whether the heavy readers stay out until used, and a soft budget. Printed by the build, read in CI's log;
// over the budget it says so as a warning and the build goes on.
function pageWeight(): Plugin {
  return {
    name: 'avala-page-weight',
    apply: 'build',
    enforce: 'post',
    // After the files are written, so every style sheet is in the bundle.
    writeBundle(_options, bundle) {
      const gz = (s: string | Uint8Array) => zlib.gzipSync(s).length;
      const chunks: BuiltChunk[] = [];
      const assets: BuiltAsset[] = [];
      for (const f of Object.values(bundle)) {
        if (f.type === 'chunk') {
          chunks.push({
            fileName: f.fileName, bytes: Buffer.byteLength(f.code), gzip: gz(f.code),
            facade: f.facadeModuleId ? path.relative(__dirname, f.facadeModuleId).split(path.sep).join('/') : null,
            isEntry: f.isEntry, imports: f.imports ?? [], dynamicImports: f.dynamicImports ?? [],
            css: [...((f as { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata?.importedCss ?? [])],
            modules: Object.fromEntries(Object.entries(f.modules ?? {}).map(([id, m]) => [id, m?.renderedLength ?? 0])),
          });
        } else if (f.fileName.endsWith('.css')) {
          const source = typeof f.source === 'string' ? f.source : Buffer.from(f.source);
          assets.push({ fileName: f.fileName, bytes: typeof source === 'string' ? Buffer.byteLength(source) : source.length, gzip: gz(source) });
        }
      }
      const { lines, warnings } = pageWeightReport(chunks, assets);
      for (const l of lines) console.log(l);
      for (const w of warnings) console.log(process.env.GITHUB_ACTIONS ? `::warning title=Page weight::${w}` : `Page weight: ${w}`);
    },
  };
}

// The site's one build: index.html is the entry; the journey, the homepage and the demo are reached from it.

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const policy = cspPolicy({ supabaseUrl: env.VITE_SUPABASE_URL, sentryDsn: env.VITE_SENTRY_DSN });
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    // The visit-counting browser test opens the local build under the site's own name (tests/e2e/visits.spec.ts);
    // this applies only to `vite preview` on a developer's or CI's machine, never to the built site.
    preview: {
      allowedHosts: ['avalaos.com'],
      headers: { [CSP_HEADER]: cspReports ? `${policy}; report-uri ${CSP_REPORT_PATH}` : policy },
    },
    plugins: [react(), policyHeaders(policy), capitalRedirects(), policyReports(), editorReport(), ocrFiles(), pageWeight()],
    // The build of Avala OS a kept version records beside its inputs (package 14): Netlify's commit, else "local".
    // Not a secret. It lets the Documents page say a release changed the text only when the inputs prove it.
    // The browser tests' stand-in for AI tasks (journey/store/standIns.ts) is built in only for the test build,
    // which sets VITE_JOURNEY_STORE=memory (playwright.config.ts); elsewhere the branch is false and left out.
    define: {
      __AVALA_BUILD__: JSON.stringify((process.env.COMMIT_REF ?? '').slice(0, 12) || 'local'),
      __AVALA_STAND_INS__: JSON.stringify(process.env.VITE_JOURNEY_STORE === 'memory'),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) return 'vendor-react';
            if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
