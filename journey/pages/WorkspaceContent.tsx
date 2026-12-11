// Settings → Content, for an admin: "Download this workspace's content" (first chat, overnight plan of 10 December
// 2026, block 2). The reading is journey/pages/workspaceContent.ts, the file and its words
// domain/workspace/exportFile.ts. Read in the browser with the admin's own rights; no server function, no database
// change. One JSON file, not an archive.
import React from 'react';
import type { JourneyStore, Workspace } from '../store/types.ts';
import { CONTENT_WORDS, exportFileName, exportSummary, problemLine, type WorkspaceExport } from '../../domain/workspace/exportFile.ts';
import { readWorkspaceContent, type ReadProgress } from './workspaceContent.ts';
import { Button, CARD, cx, ErrorNote, Progress } from '../ui.tsx';

function download(file: WorkspaceExport, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json;charset=utf-8' }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function WorkspaceContent({ store, workspace }: { store: JourneyStore; workspace: Workspace }) {
  const [progress, setProgress] = React.useState<ReadProgress | null>(null);
  const [done, setDone] = React.useState<WorkspaceExport | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const busy = progress !== null;
  if (workspace.role !== 'admin') {
    return <div className={cx(CARD, 'p-6')} data-testid="workspace-content"><p className="text-sm text-slate-700">{CONTENT_WORDS.adminsOnly}</p></div>;
  }
  const start = async () => {
    setDone(null); setError(null); setProgress({ done: 0, total: 1, line: 'Starting…' });
    try {
      const file = await readWorkspaceContent(store, workspace, setProgress);
      download(file, exportFileName(workspace.name, new Date()));
      setDone(file);
    } catch {
      setError(CONTENT_WORDS.failed);
    } finally { setProgress(null); }
  };
  return (
    <div className={cx(CARD, 'p-6')} data-testid="workspace-content">
      <h2 className="font-display text-lg font-semibold text-slate-900">{CONTENT_WORDS.title}</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">{CONTENT_WORDS.why}</p>
      <p className="mt-2 text-sm leading-6 text-slate-600">{CONTENT_WORDS.leftOut}</p>
      <p className="mt-2 text-sm leading-6 text-slate-600">{CONTENT_WORDS.format}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => void start()} disabled={busy}>{done ? CONTENT_WORDS.again : CONTENT_WORDS.button}</Button>
      </div>
      {progress && (
        <div className="mt-4 max-w-md" role="status" data-testid="content-progress">
          <p className="text-sm text-slate-700">{progress.line}</p>
          <Progress done={progress.done} total={progress.total} className="mt-2" />
        </div>
      )}
      <ErrorNote message={error} />
      {done && (
        <div className="mt-4" role="status" data-testid="content-done">
          <p className="text-sm font-medium text-emerald-800">{CONTENT_WORDS.ready}</p>
          <p className="mt-1 text-sm text-slate-700">{exportSummary(done)}</p>
          {done.problems.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800" data-testid="content-problems">
              {done.problems.map((p, i) => <li key={i}>{problemLine(p)}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
