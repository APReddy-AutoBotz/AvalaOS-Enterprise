// The code of the screen an address opens, asked for at once instead of one file after another: a process page's own
// file, then its stage's, each waited for the one before (the cold load measured on 22 December 2026). The files are
// the ones JourneyApp and ProcessWorkspace load as parts (lazyPart.ts); a browser fetches each only once.
// Small: index.tsx loads this on every page.
import type { JourneyRoute, StageId } from '../domain/workspace/route.ts';

// Sources and the Process stage are in the process page's own file.
const STAGE: Partial<Record<StageId, () => Promise<unknown>>> = {
  assessment: () => import('./process/AssessmentStage.tsx'),
  documents: () => import('./process/DocumentsStage.tsx'),
  flows: () => import('./process/FlowsStage.tsx'),
  'work-items': () => import('./process/WorkItemsStage.tsx'),
};

/** Asks for a screen's files. Settles once they have come; a failure is left for the screen itself to meet. */
export function openingFiles(route: JourneyRoute): Promise<void> {
  const files = route.page === 'process' ? [import('./pages/ProcessWorkspace.tsx'), STAGE[route.stage]?.()]
    : route.page === 'work' ? [import('./pages/MyWorkPage.tsx')]
    : route.page === 'processes' ? [import('./pages/ProcessesPage.tsx')]
    : route.page === 'board' ? [import('./pages/BoardPage.tsx')]
    : route.page === 'settings' ? [import('./pages/SettingsPage.tsx')]
    : [];
  return Promise.allSettled(files).then(() => {});
}
