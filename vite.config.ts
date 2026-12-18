import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { CSP_HEADER, cspHeadersFile, cspPolicy } from './domain/site/csp.ts';
import { CSP_REPORT_PATH } from './tests/e2e/cspReports.ts';
import { pageWeightReport, type BuiltAsset, type BuiltChunk } from './domain/site/pageWeight.ts';

// The site's content security policy (domain/site/csp.ts), built from the build's own settings: written into
// the built site as Netlify's `_headers` file, so the live site and every preview are sent it.
function policyHeaders(policy: string): Plugin {
  return {
    name: 'avala-csp-headers',
    apply: 'build',
    generateBundle() { this.emitFile({ type: 'asset', fileName: '_headers', source: cspHeadersFile(policy) }); },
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
    plugins: [react(), policyHeaders(policy), policyReports(), editorReport(), pageWeight()],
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
