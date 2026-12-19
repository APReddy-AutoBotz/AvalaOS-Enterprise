// The Delivery board: work in lanes by epic and columns by status. Items come from a process's work
// items, or a person adds them by hand (New item), so the board also works on its own, as in Jira. Epics head the lanes
// (as in Jira and Azure DevOps) and are not cards. Cards move between columns (drag, or the status
// in the item panel); every change is saved at once. The item panel shows what "done" means and the
// linked requirements, and warns when a requirement changed after the item was confirmed; the item
// itself is never changed for you.
import React from 'react';
import { StoreError, type JourneyStore, type Member, type RequirementCode, type Workspace } from '../store/types.ts';
import { CHANGED_MEANWHILE } from '../../domain/docs/readStamp.ts';
import { SaveConflict } from '../process/SaveConflict.tsx';
import type { Nav } from '../JourneyApp.tsx';
import type { Workspaces } from '../TopBar.tsx';
import { allowedParents, BoardError, boardLabels, criterionParts, deleteEffect, initials, joinStory, lanesOf, MANUAL_TYPES, needsParent, planningFacts, splitStory, upstreamChanges, validateEdit, validateNewItem, validateProjectName, type ManualType, type Project, type WorkItem, type WorkItemEdit } from '../../domain/workitems/board.ts';
import { columnsOf, inUse, isDone, kindOf, labelOf, type BoardColumn } from '../../domain/workitems/columns.ts';
import { BoardColumnsContext, ColumnsDialog, dotOf, StatusLabel, useBoardColumns } from './BoardColumns.tsx';
import { toAzureCsv, toJiraCsv } from '../../domain/workitems/export.ts';
import { withFull } from '../../domain/workitems/cards.ts';
import { Button, cx, EmptyState, ErrorNote, troubleOf, Progress, Spinner, Tag, TypeGlyph, when, WORK_TYPE, useModalFocus } from '../ui.tsx';
import { ItemActivity, LabelsField } from './ItemActivity.tsx';
import { CompleteSprintDialog, SprintBar, SprintsDialog } from './SprintsPanel.tsx';
import { SprintFlow } from './SprintFlow.tsx';
import { JiraImportDialog } from './JiraImport.tsx';
import { has, offMessage } from '../../domain/workspace/modules.ts';
import { defaultView, inView, sprintChoices, sprintOrder, type Sprint, type SprintView } from '../../domain/workitems/sprints.ts';
import { changedMeanwhile, changedMeanwhileLine, fieldLine, onlyChanged, refreshed, sameFieldChanged, type ItemNames } from '../../domain/workitems/meanwhile.ts';

// The columns drawn side by side: every column shown that is not held apart (on the eight, To do to Done); held work
// (Blocked, On hold) is listed above its lane as "Not moving". One colour per status and per type (BoardColumns.tsx).
const mainOf = (cols: readonly BoardColumn[]) => inUse(cols).filter(c => c.kind !== 'held');
const track = (n: number): React.CSSProperties => ({ display: 'grid', gridTemplateColumns: `repeat(${n}, minmax(13.5rem, 1fr))`, gap: '3px' });
const TYPE = WORK_TYPE;
const ChangedTag = () => <Tag tone="warn">Upstream changed</Tag>;
export function BoardPage({ store, nav, ws, projectId, itemId }: { store: JourneyStore; nav: Nav; ws: Workspaces; projectId?: string; itemId?: string }) {
  const [workspace, setWorkspace] = React.useState<Workspace | null>(null);
  const [projects, setProjects] = React.useState<Project[] | null>(null);
  const [items, setItems] = React.useState<WorkItem[] | null>(null);
  const [reqs, setReqs] = React.useState<Record<string, RequirementCode[]>>({});
  const [error, setError] = React.useState<string | null>(null);
  // Two people at once (review of the evening of 12 December, block 3): what someone else changed meanwhile, said.
  const [meanwhile, setMeanwhile] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [newName, setNewName] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<string | null>(null);
  const [closed, setClosed] = React.useState<Set<string>>(new Set());
  const [members, setMembers] = React.useState<Member[]>([]);
  const [exporting, setExporting] = React.useState(false);
  const [who, setWho] = React.useState<string>(''); // '' everyone, 'none' unassigned, else a member
  const [creating, setCreating] = React.useState(false);
  const [label, setLabel] = React.useState('');
  const [off, setOff] = React.useState<string | null>(null);
  const [sprints, setSprints] = React.useState<Sprint[]>([]);
  const [view, setView] = React.useState<SprintView>('all');
  const [sprintsOpen, setSprintsOpen] = React.useState(false);
  const [completing, setCompleting] = React.useState<Sprint | null>(null);
  const [importing, setImporting] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [columnsOpen, setColumnsOpen] = React.useState(false);
  const [me, setMe] = React.useState('');
  // The items read whole (block 3 of 12 to 13 December 2026): a board reads its cards without their long texts, and an
  // item's panel reads its own when it opens. An item saved here comes back whole too.
  const [whole, setWhole] = React.useState<Set<string>>(new Set());
  const [textError, setTextError] = React.useState<string | null>(null);
  React.useEffect(() => { store.currentUser().then(u => setMe(u?.id ?? '')).catch(() => {}); }, [store]);

  React.useEffect(() => {
    (async () => {
      // The board of the workspace the person is in (the top bar switches it; this page is shown anew
      // for each). A link to a project of another workspace moves the top bar to that workspace.
      const cur = ws.current;
      const mine = has(cur.modules, 'board') ? await store.listProjects(cur.id) : [];
      if (projectId && !mine.some(p => p.id === projectId)) {
        for (const other of ws.list.filter(x => x.id !== cur.id && has(x.modules, 'board'))) {
          if ((await store.listProjects(other.id)).some(p => p.id === projectId)) { ws.show(other.id); return; }
        }
      }
      if (!has(cur.modules, 'board')) { setOff(offMessage('board', cur.organizationName)); setProjects([]); return; }
      setWorkspace(cur);
      setProjects(mine);
      store.listMembers(cur.id).then(setMembers).catch(() => {});
    })().catch(e => setError(troubleOf(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the workspace is fixed for this page; the project only matters on arrival
  }, [store]);
  const project = projects?.find(p => p.id === projectId) ?? null;
  const shownId = project?.id ?? null;
  // The board's columns: its own, or the eight (the database keeps a board's own since migration board_columns).
  const cols = React.useMemo(() => columnsOf(project?.boardColumns ?? null), [project?.boardColumns]);
  React.useEffect(() => {
    if (projects && !projectId && projects[0]) nav.go({ page: 'board', projectId: projects[0].id }, { replace: true });
  }, [projects, projectId, nav]);
  React.useEffect(() => {
    if (!shownId) { setItems(null); return; }
    store.listSprints(shownId).then(list => { setSprints(list); setView(defaultView(list)); }).catch(() => { setSprints([]); setView('all'); });
    store.listBoardCards(shownId).then(async list => {
      setItems(list); setWhole(new Set());
      // What the cards show of requirements, for the whole workspace in one read (round 3 of 11 to 12 December 2026).
      if (list.some(i => i.processId)) setReqs(await store.listRequirementCodes(ws.current.id));
    }).catch(e => setError(troubleOf(e)));
  }, [store, shownId]); // eslint-disable-line react-hooks/exhaustive-deps -- the workspace is fixed for this page

  // The board is read again when its page comes back into view (review of the late evening of 12 December 2026), so
  // another person's moves show without a reload. The item open in its panel is not touched, nor is anything typed;
  // nothing is read while a card is being dragged; the sprints are not read while a sprint's dialog is open.
  const now = React.useRef({ items, whole, itemId, dragging, sprintsOpen, completing, importing });
  now.current = { items, whole, itemId, dragging, sprintsOpen, completing, importing };
  React.useEffect(() => {
    if (!shownId) return;
    const onShow = () => {
      if (document.visibilityState !== 'visible' || now.current.dragging || !now.current.items) return;
      store.listBoardCards(shownId).then(list => {
        const at = now.current;
        if (!at.items || at.dragging) return;
        const r = refreshed(at.items, list, at.whole, at.itemId ?? null);
        setItems(r.items); setWhole(r.whole);
      }).catch(() => { /* the board stays as it was; the next save says what it must */ });
      if (!now.current.sprintsOpen && !now.current.completing && !now.current.importing) store.listSprints(shownId).then(setSprints).catch(() => {});
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [store, shownId]);

  // An item's panel reads the item whole when it opens: the cards hold no description and no criteria.
  React.useEffect(() => {
    if (!itemId || !items || whole.has(itemId) || !items.some(i => i.id === itemId)) return;
    let live = true;
    setTextError(null);
    store.getWorkItem(itemId).then(full => {
      if (!live) return;
      if (full) { setItems(cur => withFull(cur ?? [], full)); setWhole(w => new Set([...w, full.id])); }
      else setTextError(ITEM_GONE);
    }).catch(x => { if (live) setTextError(troubleOf(x)); });
    return () => { live = false; };
  }, [store, itemId, items, whole]);

  // The same field changed by someone else first (review of the late evening of 12 December 2026): what it reads now,
  // what was mine, and the choice. The item's panel is drawn again on "Take theirs", so what was typed goes too.
  const [conflict, setConflict] = React.useState<{ id: string; edit: WorkItemEdit; fields: (keyof WorkItemEdit)[]; theirs: WorkItem } | null>(null);
  const [panelGen, setPanelGen] = React.useState(0);
  const names: ItemNames = { sprint: id => sprints.find(x => x.id === id)?.name, person: id => members.find(m => m.userId === id)?.name, item: id => items?.find(i => i.id === id)?.title, status: k => labelOf(cols, k) };
  const update = async (item: WorkItem, e: WorkItemEdit) => {
    setError(null); setMeanwhile(null); setConflict(null);
    try {
      const sent = validateEdit(item, e, items ?? [], cols);
      // The write names the stamp the page read: someone else's save first refuses it (both stores).
      let next: WorkItem;
      try { next = await store.updateWorkItem(item.id, sent, item.updatedAt ?? null); } catch (x) {
        if (!(x instanceof StoreError) || x.code !== CHANGED_MEANWHILE) throw x;
        const theirs = await store.getWorkItem(item.id);
        if (!theirs) throw new BoardError(ITEM_GONE);
        setItems(cur => withFull(cur ?? [], theirs));
        setWhole(w => new Set([...w, theirs.id]));
        // A field both changed: nothing is written; the person sees what it reads now and chooses.
        const both = sameFieldChanged(item, theirs, sent);
        if (both.length) { setConflict({ id: item.id, edit: sent, fields: both, theirs }); return; }
        // Different fields: mine goes on over the newer item, once, and what moved is said below.
        next = await store.updateWorkItem(item.id, sent, theirs.updatedAt ?? null);
      }
      setItems(cur => withFull(cur ?? [], next));
      setWhole(w => new Set([...w, next.id]));
      // What the save brought back that the person did not change and did not see: say so. A card read without its
      // long texts (a move on the board) does not count the description as changed.
      const moved = changedMeanwhile(item, next, sent).filter(k => k !== 'description' || whole.has(item.id));
      if (moved.length) setMeanwhile(changedMeanwhileLine(moved, item, next, id => sprints.find(x => x.id === id)?.name, k => labelOf(cols, k)));
    } catch (x) { setError(x instanceof BoardError ? x.message : troubleOf(x)); }
  };
  const conflictBox = (c: NonNullable<typeof conflict>) => (
    <SaveConflict theirsLabel="What it reads now:" mine={c.fields.map(k => <p key={k}>{fieldLine(k, c.edit[k], names)}</p>)}
      onSaveMine={() => void update(c.theirs, c.edit)} onTakeTheirs={() => { setConflict(null); setPanelGen(g => g + 1); }}>
      {c.fields.map(k => <p key={k}>{fieldLine(k, c.theirs[k as keyof WorkItem], names)}</p>)}
    </SaveConflict>
  );
  const addItem = async (n: Parameters<typeof validateNewItem>[0]) => {
    if (!project) return;
    const created = await store.createWorkItem(project.id, validateNewItem(n, items ?? [], cols));
    setItems(cur => [...(cur ?? []), created]);
    setWhole(w => new Set([...w, created.id]));
    setCreating(false);
  };
  const saveColumns = async (next: BoardColumn[]) => {
    if (!project) return;
    const saved = await store.saveBoardColumns(project.id, next);
    setProjects(cur => (cur ?? []).map(p => (p.id === project.id ? { ...p, boardColumns: saved } : p)));
    setColumnsOpen(false);
    setNotice(`The columns of ${project.name} are saved.`);
  };
  const remove = async (item: WorkItem) => {
    await store.deleteWorkItem(item.id);
    setItems(cur => (cur ?? []).filter(x => x.id !== item.id).map(x => (x.parentId === item.id ? { ...x, parentId: null } : x)));
    if (project) nav.go({ page: 'board', projectId: project.id });
  };
  const create = async () => {
    if (!workspace) return;
    setError(null);
    try {
      const p = await store.createProject(workspace.id, validateProjectName(newName));
      // Read again: the list says whether the database keeps a board's own columns (the Columns setting).
      const list = await store.listProjects(workspace.id).catch(() => null);
      setProjects(cur => (list?.some(x => x.id === p.id) ? list : [...(cur ?? []), p])); setNewName(''); setAdding(false);
      nav.go({ page: 'board', projectId: p.id });
    } catch (x) { setError(x instanceof BoardError ? x.message : troubleOf(x)); }
  };

  if (off) return <EmptyState title="Not switched on">{off}</EmptyState>;
  if (!projects) return error ? <ErrorNote message={error} /> : <Spinner />;
  const canEdit = workspace?.role !== 'viewer';
  const open = items?.find(i => i.id === itemId) ?? null;
  const openItem = (id: string) => { if (project) nav.go({ page: 'board', projectId: project.id, itemId: id }); };
  const changesOf = (i: WorkItem) => (i.processId ? upstreamChanges(i, (reqs[i.processId] ?? []).map(r => ({ code: r.code, statement: r.statement, state: r.state }))) : []);
  const q = query.trim().toLowerCase();
  const nameOf = (id: string | null) => (id ? members.find(m => m.userId === id)?.name ?? 'Someone no longer in this workspace' : null);
  const matches = (i: WorkItem) => inView(i, view) && (!who || (who === 'none' ? !i.ownerId : i.ownerId === who))
    && (!label || (i.labels ?? []).includes(label))
    && (!q || i.title.toLowerCase().includes(q) || i.requirements.some(c => c.toLowerCase().includes(q)) || TYPE[i.type].label.toLowerCase() === q || (nameOf(i.ownerId) ?? '').toLowerCase().includes(q) || (i.labels ?? []).some(l => l.toLowerCase() === q));
  const filtering = Boolean(q || who || label || view !== 'all');
  const shownSprint = sprints.find(x => x.id === view) ?? null;
  const reloadItems = async () => { if (project) { setItems(await store.listBoardCards(project.id)); setWhole(new Set()); } };
  const completeSprint = async (sp: Sprint, moveTo: string | null) => {
    setMeanwhile(null);
    try { await store.closeSprint(sp.id, moveTo); } catch (x) {
      // Completed a moment ago by someone else, or in another window: say so and show it, rather than the server's refusal.
      const now = project ? await store.listSprints(project.id).catch(() => null) : null;
      if (!now?.some(n => n.id === sp.id && n.state === 'closed')) throw x;
      setSprints(now); await reloadItems(); setCompleting(null); setView(sp.id);
      setMeanwhile(`${sp.name} was completed a moment ago, by someone else or in another window. The board shows it as it is now.`);
      return;
    }
    if (project) setSprints(await store.listSprints(project.id));
    await reloadItems();
    setCompleting(null);
    setView(moveTo ?? 'backlog');
  };
  const startSprint = async (sp: Sprint) => { const n = await store.updateSprint(sp.id, { state: 'active' }); setSprints(cur => cur.map(x => (x.id === n.id ? n : x))); };
  const labels = boardLabels(items ?? []);
  const lanes = lanesOf(items ?? [], cols);
  const MAIN = mainOf(cols);
  const held = (i: WorkItem) => kindOf(cols, i.status) === 'held';
  // Where the database cannot keep a board's own columns yet, the boards come without them and no setting is offered.
  const columnsKept = projects.some(p => p.boardColumns !== undefined);
  const work = (items ?? []).filter(i => i.type !== 'epic');
  // Lanes with work come first; an epic with nothing on the board yet is a single line below them.
  const shown = lanes.map(l => ({ ...l, cards: l.items.filter(matches) })).filter(l => !filtering || l.cards.length).sort((a, b) => Number(!a.items.length) - Number(!b.items.length));
  const field = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-[#002C4B] focus:outline-none focus:ring-2 focus:ring-[#002C4B]/20';

  return (
    <BoardColumnsContext.Provider value={cols}>
    <section className="space-y-5" data-testid="board">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="font-display text-2xl font-semibold text-slate-900">Delivery board</h1>
        {projects.length > 0 && (
          <select aria-label="Project" value={projectId ?? ''} onChange={e => nav.go({ page: 'board', projectId: e.target.value })} className={cx(field, 'max-w-[18rem] font-medium')}>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {project && items && (sprints.length > 0 || canEdit) && (
          <span className="flex items-center gap-2">
            {sprints.length > 0 && (
              <select aria-label="Sprint" value={view} onChange={e => setView(e.target.value)} className={field}>
                <option value="all">All work</option>
                {sprintOrder(sprints).map(x => <option key={x.id} value={x.id}>{x.name}{x.state === 'active' ? ' (active)' : x.state === 'closed' ? ' (completed)' : ''}</option>)}
                <option value="backlog">Backlog (no sprint)</option>
              </select>
            )}
            <Button variant="ghost" onClick={() => setSprintsOpen(true)}>Sprints</Button>
          </span>
        )}
        {view === 'all' && work.length > 0 && <Progress done={work.filter(i => isDone(cols, i.status)).length} total={work.length} />}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {work.length > 0 && members.length > 0 && (
            <select aria-label="Show work of" value={who} onChange={e => setWho(e.target.value)} className={field}>
              <option value="">Everyone's work</option>
              {members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
              <option value="none">Unassigned</option>
            </select>
          )}
          {labels.length > 0 && (
            <select aria-label="Label" value={label} onChange={e => setLabel(e.target.value)} className={field}>
              <option value="">Any label</option>
              {labels.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
          )}
          {work.length > 0 && <input type="search" aria-label="Find an item" placeholder="Find by title or FR code" value={query} onChange={e => setQuery(e.target.value)} className={cx(field, 'w-56')} />}
          {project && items && items.length > 0 && (
            <div className="relative">
              <Button variant="secondary" aria-expanded={exporting} aria-haspopup="dialog" onClick={() => setExporting(!exporting)}>Export</Button>
              {exporting && (
                <div role="dialog" aria-label="Export this board" className="absolute right-0 z-20 mt-2 w-[26rem] max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-[0_16px_40px_-12px_rgba(15,23,42,0.3)]" data-testid="export-panel">
                  <p className="font-semibold text-slate-900">Export this board</p>
                  <p className="mt-1 leading-6 text-slate-600">All {items.length} items of {project.name}, with their criteria and requirement codes, as a file the other tool imports.</p>
                  <div className="mt-3 space-y-3">
                    {([
                      ['Jira', 'jira', toJiraCsv, 'In Jira, import work items from a CSV file and map "Issue ID" to the work item ID and "Parent" to Parent. Work under a story arrives as a Sub-task; spikes and decisions as a Task with a label.'],
                      ['Azure DevOps', 'azure-devops', toAzureCsv, 'In Azure Boards, open Queries and choose Import work items (Agile process). An epic arrives as a Feature, a story as a User Story, its tasks as a Task. Azure creates every item as New, so the status is in the tags.'],
                    ] as const).map(([label, slug, build, how]) => (
                      <div key={slug} className="rounded-lg bg-slate-50 p-3">
                        {/* The file holds every item whole: the cards hold no descriptions or criteria, so it reads them first. */}
                        <Button variant="secondary" onClick={() => void store.listWorkItems(project.id).then(full => download(`${fileName(project.name)}-${slug}.csv`, build(full, id => members.find(m => m.userId === id)?.name ?? null, id => sprints.find(x => x.id === id)?.name ?? null, cols))).catch(x => setError(troubleOf(x)))}>Download for {label} (CSV)</Button>
                        <p className="mt-2 text-xs leading-5 text-slate-600">{how}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {canEdit && columnsKept && project && items && <Button variant="secondary" onClick={() => setColumnsOpen(true)}>Columns</Button>}
          {canEdit && project && items && <Button variant="secondary" onClick={() => setImporting(true)}>Import from Jira</Button>}
          {canEdit && project && items && <Button onClick={() => setCreating(true)}>New item</Button>}
          {canEdit && (adding
            ? <form className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); create(); }}>
                <input autoFocus aria-label="New project name" placeholder="Project name" value={newName} onChange={e => setNewName(e.target.value)} className={cx(field, 'w-48')} />
                <Button type="submit">Create project</Button>
                <Button type="button" variant="ghost" onClick={() => { setAdding(false); setNewName(''); }}>Cancel</Button>
              </form>
            : <Button variant="secondary" onClick={() => setAdding(true)}>New project</Button>)}
        </div>
      </div>
      {/* While an item's panel is open, its failed saves show inside the panel, where the person is looking. */}
      <ErrorNote message={open ? null : error} />
      {meanwhile && !open && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="board-meanwhile">{meanwhile}</p>}
      {conflict && !open && conflictBox(conflict)}
      {notice && <p role="status" className="flex items-center gap-3 rounded-lg bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 ring-1 ring-inset ring-emerald-200">{notice}<button type="button" onClick={() => setNotice(null)} className="ml-auto text-xs font-medium hover:underline">Dismiss</button></p>}
      {shownSprint && items && <React.Fragment key={shownSprint.id + shownSprint.state}><SprintBar sprint={shownSprint} sprints={sprints} items={items} canEdit={canEdit} onStart={() => startSprint(shownSprint)} onComplete={() => setCompleting(shownSprint)} />
        {shownSprint.state !== 'planned' && <SprintFlow store={store} sprint={shownSprint} items={items} />}</React.Fragment>}
      {!projects.length && <EmptyState title="No projects yet">Start a project with New project, then add epics, stories, tasks and bugs to it. Work items confirmed from a process also arrive on a project's board.</EmptyState>}
      {project && !items && <Spinner />}
      {project && items && !items.length && <EmptyState title="Nothing on this board yet">{canEdit ? `Add an item with New item, bring a board over with Import from Jira, or confirm work items from a process. New items arrive in ${inUse(cols)[0]!.label}.` : 'Items appear here when the team adds them.'}</EmptyState>}
      {project && items && items.length > 0 && (
        <div className="overflow-x-auto pb-2">
          <div style={{ minWidth: `${MAIN.length * 14}rem` }}>
            <div style={track(MAIN.length)} className="px-0 pb-2" aria-hidden data-testid="column-heads">
              {MAIN.map(({ key: status, label }) => (
                <div key={status} className="flex items-center gap-2 px-2.5 text-[13px] font-semibold text-slate-700">
                  <span className={cx('h-2 w-2 rounded-full', dotOf(cols, status))} />{label}
                  <span className="font-normal tabular-nums text-slate-500">{work.filter(i => i.status === status && inView(i, view)).length}</span>
                </div>
              ))}
            </div>
            <div className="space-y-4">
              {shown.map(lane => {
                const id = lane.epic?.id ?? 'none';
                const isClosed = closed.has(id) && !filtering;
                const parked = lane.cards.filter(held);
                return (
                  <section key={id} aria-label={lane.epic?.title ?? 'Work without an epic'}>
                    <div className="flex items-center gap-2.5 px-1 pb-1.5" data-testid={lane.epic ? 'epic-lane' : 'loose-lane'}>
                      <button type="button" disabled={!lane.items.length} aria-expanded={!isClosed} aria-label={`${isClosed ? 'Show' : 'Hide'} the items in this lane`} onClick={() => setClosed(cur => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; })} className="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-700 disabled:invisible">
                        <svg viewBox="0 0 12 12" className={cx('h-3 w-3 transition-transform', !isClosed && 'rotate-90')} aria-hidden><path d="m4.2 2.5 3.6 3.5-3.6 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      </button>
                      {lane.epic ? <>
                        <TypeGlyph type="epic" />
                        <button type="button" data-testid="epic-open" title={lane.epic.title} onClick={() => openItem(lane.epic!.id)} className="min-w-0 truncate text-left text-sm font-semibold text-slate-900 hover:text-[#002C4B] hover:underline">{lane.epic.title}</button>
                        <StatusLabel status={lane.epic.status} />
                        {changesOf(lane.epic).length > 0 && <ChangedTag />}
                      </> : <span className="text-sm font-semibold text-slate-600">Work without an epic</span>}
                      {lane.items.length > 0 ? <Progress done={lane.done} total={lane.items.length} className="ml-auto" /> : <span className="ml-auto whitespace-nowrap text-xs text-slate-500">No work on the board under this epic yet</span>}
                    </div>
                    {!isClosed && parked.length > 0 && (
                      <div className="mb-[3px] flex flex-wrap items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-900" data-testid="blocked">
                        <span className="font-semibold">Not moving</span>
                        {parked.map(i => <button key={i.id} type="button" onClick={() => openItem(i.id)} className="rounded-md bg-white px-2 py-1 text-left text-slate-800 ring-1 ring-inset ring-red-200 hover:ring-red-400">{i.title} <span className="text-red-800">({labelOf(cols, i.status)})</span></button>)}
                      </div>
                    )}
                    {!isClosed && lane.items.length > 0 && (
                      <div style={track(MAIN.length)} className="overflow-hidden rounded-xl" role="list" aria-label="Columns">
                        {MAIN.map(({ key: status, label: statusLabel }) => {
                          const col = lane.cards.filter(i => i.status === status);
                          const key = `${id}:${status}`;
                          return (
                            <div key={status} role="listitem" aria-label={statusLabel} data-testid={`column-${status}`}
                              onDragOver={e => { if (canEdit && dragging) { e.preventDefault(); if (over !== key) setOver(key); } }}
                              onDragLeave={() => setOver(cur => (cur === key ? null : cur))}
                              onDrop={e => { e.preventDefault(); const it = items.find(i => i.id === dragging); if (it && it.status !== status) update(it, { status }); setDragging(null); setOver(null); }}
                              className={cx('min-h-[4.5rem] p-1.5 transition-colors', over === key ? 'bg-[#D9E6F2]' : 'bg-[#EDF1F5]')}>
                              <ul className="space-y-1.5">
                                {col.map(i => {
                                  const facts = planningFacts(i);
                                  return (
                                    <li key={i.id} draggable={canEdit} onDragStart={() => setDragging(i.id)} onDragEnd={() => { setDragging(null); setOver(null); }} data-testid="board-card" className={cx(dragging === i.id && 'opacity-40')}>
                                      <button type="button" title={i.title} onClick={() => openItem(i.id)} className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left shadow-[0_1px_1px_rgba(15,23,42,0.04)] transition-shadow hover:border-slate-300 hover:shadow-[0_3px_10px_rgba(15,23,42,0.09)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#002C4B]">
                                        <span className="line-clamp-3 text-[13px] font-medium leading-[1.4] text-slate-900">{i.title}</span>
                                        {changesOf(i).length > 0 && <span className="mt-1.5 block"><ChangedTag /></span>}
                                        {(i.labels ?? []).length > 0 && <span className="mt-1.5 flex flex-wrap gap-1">{i.labels!.slice(0, 3).map(l => <span key={l} className="rounded bg-slate-100 px-1.5 py-px text-[10.5px] font-medium text-slate-600">{l}</span>)}{i.labels!.length > 3 && <span className="text-[10.5px] text-slate-500">+{i.labels!.length - 3}</span>}</span>}
                                        <span className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                                          <TypeGlyph type={i.type} />{TYPE[i.type].label}
                                          {i.priority === 'high' && <span className="font-semibold text-red-700">High</span>}
                                          <span className="ml-auto flex items-center gap-2 tabular-nums">
                                            {facts.date && <span>{facts.date}</span>}
                                            {facts.estimate && <span>{facts.estimate}</span>}
                                            {i.requirements[0] && <span className="font-medium text-slate-600">{i.requirements[0]}{i.requirements.length > 1 ? ` +${i.requirements.length - 1}` : ''}</span>}
                                            {i.ownerId && <OwnerMark name={nameOf(i.ownerId)!} />}
                                          </span>
                                        </span>
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
              {filtering && !shown.length && <p className="py-10 text-center text-sm text-slate-600">{shownSprint && !q && !who && !label
                ? (shownSprint.state === 'closed' ? 'No work stayed with this sprint.' : 'Nothing in this sprint yet. Put an item in it from the item\'s panel (Sprint).')
                : view === 'backlog' && !q && !who && !label ? 'Every item is in a sprint.' : `Nothing on this board matches${q ? ` "${query.trim()}"` : ' that choice'}.`}</p>}
            </div>
          </div>
        </div>
      )}
      {sprintsOpen && project && items && <SprintsDialog store={store} projectId={project.id} sprints={sprints} items={items} canEdit={canEdit}
        onChange={(next, itemsChanged) => { setSprints(next); if (!next.some(x => x.id === view) && view !== 'backlog') setView('all'); if (itemsChanged) reloadItems(); }}
        onComplete={sp => setCompleting(sp)} onShow={id => { setView(id); setSprintsOpen(false); }} onClose={() => setSprintsOpen(false)} />}
      {completing && items && <CompleteSprintDialog sprint={completing} sprints={sprints} items={items} onDone={to => completeSprint(completing, to)} onClose={() => setCompleting(null)} />}
      {importing && project && <JiraImportDialog store={store} projectId={project.id} projectName={project.name} members={members} onClose={() => setImporting(false)}
        onDone={async n => { setImporting(false); setView('all'); await reloadItems(); setNotice(`${n} ${n === 1 ? 'item' : 'items'} imported from Jira into ${project.name}.`); }} />}
      {creating && project && items && <NewItemDialog items={items} members={members} onAdd={addItem} onClose={() => setCreating(false)} />}
      {open && project && items && !whole.has(open.id) && <OpeningItem title={open.title} error={textError} onClose={() => nav.go({ page: 'board', projectId: project.id })} />}
      {open && project && items && whole.has(open.id) && <React.Fragment key={`${open.id}:${panelGen}`}><ItemPanel sprints={sprints} store={store} me={me} isAdmin={workspace?.role === 'admin'} labels={labels} item={open} items={items} members={members} canEdit={canEdit} onDelete={() => remove(open)} reqs={open.processId ? reqs[open.processId] ?? [] : []} changes={changesOf(open)} onClose={() => nav.go({ page: 'board', projectId: project.id })} onOpen={openItem} onSave={e => update(open, e)} error={error} meanwhile={meanwhile} conflict={conflict?.id === open.id ? conflictBox(conflict) : null} onOpenFrd={() => { if (open.processId) nav.go({ page: 'process', processId: open.processId, stage: 'documents' }); }} /></React.Fragment>}
      {columnsOpen && project && items && <ColumnsDialog boardName={project.name} columns={cols} items={items} onSave={saveColumns} onClose={() => setColumnsOpen(false)} />}
    </section>
    </BoardColumnsContext.Provider>
  );
}

const fileName = (name: string) => name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'board';
/** Saves text as a file from the browser. */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A person's mark: two letters in a circle, with the name on hover and for screen readers. */
const OwnerMark = ({ name }: { name: string }) => (
  <span title={name} aria-label={`Owner: ${name}`} className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#002C4B] text-[9px] font-semibold tracking-wide text-white">{initials(name)}</span>
);

/** A text area that is as tall as its text, so a title or description reads like the page, not a form. */
function useAutosize(value: string) {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(() => { const el = ref.current; if (el) { el.style.height = '0px'; el.style.height = `${el.scrollHeight}px`; } }, [value]);
  return ref;
}

/** Said when an item's own read finds nothing: deleted by someone else since the board was read. */
const ITEM_GONE = 'This item could not be opened: it may have been deleted since the board was read. Reload the board.';

/** The item's panel while it reads the item whole (block 3 of 12 to 13 December 2026), or why it could not. */
function OpeningItem({ title, error, onClose }: { title: string; error: string | null; onClose: () => void }) {
  // Escape closes it, as it closes the item's panel (17 December 2026): pressed while the item was still opening it was
  // lost, and the item then opened over the board.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={title} aria-busy={!error} className="flex h-full w-full max-w-[44rem] flex-col bg-white p-6" onClick={e => e.stopPropagation()} data-testid="item-opening">
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        {error ? <><p className="mt-3 text-sm text-red-700" role="alert">{error}</p><div className="mt-3"><Button variant="secondary" onClick={onClose}>Close</Button></div></> : <Spinner label="Opening the item" />}
      </aside>
    </div>
  );
}

function ItemPanel({ sprints, store, me, isAdmin, labels, item, items, members, canEdit, reqs, changes, onClose, onOpen, onSave, onOpenFrd, onDelete, error = null, meanwhile = null, conflict = null }: { error?: string | null; meanwhile?: string | null; conflict?: React.ReactNode; sprints: Sprint[]; store: JourneyStore; me: string; isAdmin: boolean; labels: string[]; item: WorkItem; items: WorkItem[]; members: Member[]; canEdit: boolean; reqs: RequirementCode[]; changes: ReturnType<typeof upstreamChanges>; onClose: () => void; onOpen: (id: string) => void; onSave: (e: WorkItemEdit) => Promise<void>; onOpenFrd: () => void; onDelete: () => Promise<void> }) {
  const modal = React.useRef<HTMLElement>(null);
  useModalFocus(modal);
  const cols = useBoardColumns();
  const [confirming, setConfirming] = React.useState(false);
  const [writing, setWriting] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const parents = allowedParents(item.type, items, item.id);
  const { story, rest } = splitStory(item.description);
  const [title, setTitle] = React.useState(item.title);
  const [description, setDescription] = React.useState(rest);
  const [line, setLine] = React.useState(story ?? '');
  const [estimate, setEstimate] = React.useState(item.estimateHours === null ? '' : String(item.estimateHours));
  const [due, setDue] = React.useState(item.dueDate ?? '');
  const [start, setStart] = React.useState(item.startDate ?? '');
  const dirty = title !== item.title || description !== rest || line !== (story ?? '') || estimate !== (item.estimateHours === null ? '' : String(item.estimateHours)) || due !== (item.dueDate ?? '') || start !== (item.startDate ?? '');
  const reset = () => { setTitle(item.title); setDescription(rest); setLine(story ?? ''); setEstimate(item.estimateHours === null ? '' : String(item.estimateHours)); setDue(item.dueDate ?? ''); setStart(item.startDate ?? ''); };
  // When the item changes under the panel (someone else's save, brought back by this person's own), a field the person
  // has not touched follows it, so the form never holds an old value that a later Save would write back.
  const was = React.useRef(item);
  React.useEffect(() => {
    const prev = was.current, before = splitStory(prev.description);
    was.current = item;
    if (prev === item) return;
    setTitle(t => (t === prev.title ? item.title : t));
    setDescription(d => (d === before.rest ? rest : d));
    setLine(l => (l === (before.story ?? '') ? story ?? '' : l));
    setEstimate(v => (v === (prev.estimateHours === null ? '' : String(prev.estimateHours)) ? (item.estimateHours === null ? '' : String(item.estimateHours)) : v));
    setDue(v => (v === (prev.dueDate ?? '') ? item.dueDate ?? '' : v));
    setStart(v => (v === (prev.startDate ?? '') ? item.startDate ?? '' : v));
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps
  const titleRef = useAutosize(title), descRef = useAutosize(description), storyRef = useAutosize(line);
  const parent = item.parentId ? items.find(i => i.id === item.parentId) ?? null : null;
  const children = item.type === 'epic' ? lanesOf(items, cols).find(l => l.epic?.id === item.id)?.items ?? [] : items.filter(i => i.parentId === item.id);
  // Escape closes the panel, unless there is typing that would be lost.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !dirty && !writing) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dirty, writing, onClose]);
  const quiet = '-mx-2 w-[calc(100%+1rem)] resize-none rounded-md border-0 bg-transparent px-2 py-1 text-slate-900 hover:bg-slate-50 focus:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-slate-300 disabled:hover:bg-transparent';
  const prop = 'w-full border-0 bg-transparent p-0 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-0';
  const heading = 'text-[13px] font-semibold text-slate-900';
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25" onClick={onClose}>
      <aside ref={modal} tabIndex={-1} role="dialog" aria-modal="true" aria-label={item.title} className="flex h-full w-full max-w-[44rem] flex-col bg-white shadow-[-28px_0_56px_-28px_rgba(15,23,42,0.35)]" onClick={e => e.stopPropagation()} data-testid="item-panel">
        <header className="flex items-center gap-2 border-b border-slate-100 px-6 py-3">
          <TypeGlyph type={item.type} />
          <span className="text-sm font-medium text-slate-700">{TYPE[item.type].label}</span>
          {parent && <>
            <span className="text-slate-300" aria-hidden>/</span>
            <button type="button" title={parent.title} onClick={() => onOpen(parent.id)} className="min-w-0 truncate text-sm text-slate-500 hover:text-[#002C4B] hover:underline">{parent.title}</button>
          </>}
          <button type="button" aria-label="Close" onClick={onClose} className="-mr-2 ml-auto shrink-0 rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <svg viewBox="0 0 12 12" className="h-3.5 w-3.5" aria-hidden><path d="m2.5 2.5 7 7m0-7-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 pb-10 pt-5">
          {error && <div className="mb-5" data-testid="item-error"><ErrorNote message={error} /></div>}
          {meanwhile && <p role="status" className="mb-5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="item-meanwhile">{meanwhile}</p>}
          {conflict && <div className="mb-5">{conflict}</div>}
          {changes.length > 0 && (
            <div className="mb-5 rounded-lg bg-amber-50 p-3.5 text-sm text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="upstream-changed">
              <p className="font-semibold">Upstream changed: a linked requirement changed after this item was confirmed.</p>
              <p className="mt-0.5 text-xs">This item was not changed. Update it if the work changes.</p>
              {changes.map(c => (
                <div key={c.code} className="mt-2.5 rounded-md bg-white p-2.5 text-xs leading-5">
                  <p className="font-semibold">{c.code}</p>
                  <p className="mt-1 text-red-800 line-through decoration-red-300">{c.before}</p>
                  <p className="mt-0.5 text-emerald-800">{c.after ?? 'The requirement was removed.'}</p>
                </div>
              ))}
            </div>
          )}
          <textarea ref={titleRef} aria-label="Title" rows={1} value={title} disabled={!canEdit} onChange={e => setTitle(e.target.value.replace(/\n/g, ' '))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} className={cx(quiet, 'font-display text-[1.35rem] font-semibold leading-8 tracking-[-0.01em]')} />
          {story !== null && <div className="mt-2 border-l-2 border-[#FFBC03] pl-3.5" data-testid="story-line"><textarea ref={storyRef} aria-label="User story" rows={1} value={line} disabled={!canEdit} onChange={e => setLine(e.target.value.replace(/\n/g, ' '))} className={cx(quiet, 'text-[15px] leading-6 text-slate-700')} /></div>}

          <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-3">
            <label className="grid gap-1 bg-white px-3 py-2 text-[11px] text-slate-500">Status
              <span className="flex items-center gap-1.5"><span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', dotOf(cols, item.status))} aria-hidden />
                <select aria-label="Status" value={item.status} disabled={!canEdit} onChange={e => onSave({ status: e.target.value })} className={prop}>{cols.filter(c => !c.retired || c.key === item.status).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</select>
              </span>
            </label>
            <label className="grid gap-1 bg-white px-3 py-2 text-[11px] text-slate-500">Owner
              <select aria-label="Owner" value={item.ownerId ?? ''} disabled={!canEdit} onChange={e => onSave({ ownerId: e.target.value || null })} className={cx(prop, !item.ownerId && 'font-normal text-slate-500')}>
                <option value="">Unassigned</option>
                {members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                {item.ownerId && !members.some(m => m.userId === item.ownerId) && <option value={item.ownerId}>Someone no longer in this workspace</option>}
              </select>
            </label>
            <label className="grid gap-1 bg-white px-3 py-2 text-[11px] text-slate-500">Priority
              <select aria-label="Priority" value={item.priority ?? ''} disabled={!canEdit} onChange={e => onSave({ priority: (e.target.value || null) as WorkItem['priority'] })} className={cx(prop, !item.priority && 'font-normal text-slate-500')}><option value="">Not set</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
            </label>
            {item.type !== 'epic' && (
              <label className="grid gap-1 bg-white px-3 py-2 text-[11px] text-slate-500">Parent
                <select aria-label="Parent" value={item.parentId ?? ''} disabled={!canEdit} onChange={e => onSave({ parentId: e.target.value || null })} className={cx(prop, !item.parentId && 'font-normal text-slate-500')}>
                  {!needsParent(item.type) && <option value="">None</option>}
                  {parents.map(p => <option key={p.id} value={p.id}>{TYPE[p.type].label}: {p.title}</option>)}
                </select>
              </label>
            )}
            {item.type !== 'epic' && (sprints.length > 0 || item.sprintId) && (
              <label className="grid gap-1 bg-white px-3 py-2 text-[11px] text-slate-500">Sprint
                <select aria-label="Sprint" value={item.sprintId ?? ''} disabled={!canEdit} onChange={e => onSave({ sprintId: e.target.value || null })} className={cx(prop, !item.sprintId && 'font-normal text-slate-500')}>
                  <option value="">Backlog</option>
                  {sprintChoices(item, sprints).map(x => <option key={x.id} value={x.id}>{x.name}{x.state === 'active' ? ' (active)' : ''}</option>)}
                  {item.sprintId && !sprintChoices(item, sprints).some(x => x.id === item.sprintId) && <option value={item.sprintId}>{sprints.find(x => x.id === item.sprintId)?.name ?? 'A deleted sprint'} (completed)</option>}
                </select>
              </label>
            )}
            <label className="grid gap-1 bg-white px-3 py-2 text-[11px] text-slate-500">Estimate (hours)
              <input aria-label="Estimate in hours" inputMode="decimal" value={estimate} disabled={!canEdit} placeholder="Not set" onChange={e => setEstimate(e.target.value)} className={prop} />
            </label>
            <label className="grid gap-1 bg-white px-3 py-2 text-[11px] text-slate-500">Start date
              <input aria-label="Start date" type="date" value={start} disabled={!canEdit} onChange={e => setStart(e.target.value)} className={cx(prop, !start && 'font-normal text-slate-500')} />
            </label>
            <label className="grid gap-1 bg-white px-3 py-2 text-[11px] text-slate-500">Due date
              <input aria-label="Due date" type="date" value={due} disabled={!canEdit} onChange={e => setDue(e.target.value)} className={cx(prop, !due && 'font-normal text-slate-500')} />
            </label>
          </div>

          <LabelsField labels={item.labels ?? []} suggestions={labels} canEdit={canEdit} onSave={l => onSave({ labels: l })} />

          <h3 className={cx(heading, 'mt-7')}>Description</h3>
          <textarea ref={descRef} aria-label="Description" rows={2} value={description} disabled={!canEdit} placeholder={canEdit ? 'Add what the team needs to know.' : ''} onChange={e => setDescription(e.target.value)} className={cx(quiet, 'mt-1 text-sm leading-6 text-slate-800')} />

          {item.acceptance.length > 0 && <>
            <h3 className={cx(heading, 'mt-7')}>Acceptance criteria</h3>
            <ol className="mt-2 list-decimal space-y-2.5 pl-5 text-sm leading-6 text-slate-700 marker:text-slate-400" data-testid="item-criteria">
              {item.acceptance.map((a, i) => { const parts = criterionParts(a); return <li key={i} className="pl-1">{parts ? parts.map((p, n) => <React.Fragment key={n}>{n > 0 && ', '}<span className="font-semibold text-slate-900">{p.word}</span> {p.text}</React.Fragment>) : a}</li>; })}
            </ol>
          </>}

          {children.length > 0 && <>
            <h3 className={cx(heading, 'mt-7 flex items-center justify-between')}>{item.type === 'epic' ? 'Work in this epic' : 'Work under this item'}<Progress done={children.filter(c => isDone(cols, c.status)).length} total={children.length} className="font-normal" /></h3>
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200" data-testid="item-children">
              {children.map(c => (
                <li key={c.id}><button type="button" onClick={() => onOpen(c.id)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-slate-50">
                  <TypeGlyph type={c.type} /><span className="min-w-0 flex-1 truncate text-slate-800">{c.title}</span>{c.ownerId && members.some(m => m.userId === c.ownerId) && <OwnerMark name={members.find(m => m.userId === c.ownerId)!.name} />}<StatusLabel status={c.status} />
                </button></li>
              ))}
            </ul>
          </>}

          {item.requirements.length > 0 && <>
            <h3 className={cx(heading, 'mt-7 flex items-center justify-between')}>Linked requirements<button type="button" className="text-xs font-medium text-[#002C4B] hover:underline" onClick={onOpenFrd}>Open the documents</button></h3>
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg text-sm ring-1 ring-slate-200" data-testid="item-requirements">
              {item.requirements.map(c => { const r = reqs.find(x => x.code === c); return <li key={c} className="flex gap-3 px-3 py-2.5 leading-6"><span className="w-14 shrink-0 text-xs font-semibold leading-6 text-slate-900">{c}</span><span className="text-slate-700">{r ? r.statement : 'Not found in the process any more.'}</span></li>; })}
            </ul>
          </>}

          <ItemActivity store={store} item={item} items={items} members={members} me={me} isAdmin={isAdmin} sprintName={id => sprints.find(x => x.id === id)?.name} onDirty={setWriting} />

          {canEdit && (
            <div className="mt-8 border-t border-slate-100 pt-5" data-testid="item-delete">
              {!confirming ? (
                <button type="button" onClick={() => { setConfirming(true); setDeleteError(null); }} className="text-sm font-medium text-red-700 hover:underline">Delete this item</button>
              ) : (
                <div role="alertdialog" aria-label="Delete this item" className="rounded-lg bg-red-50 p-3.5 text-sm text-red-950 ring-1 ring-inset ring-red-200">
                  <p>{deleteEffect(item, items)}{item.processId ? ' It came from a process\'s work items; the process itself does not change.' : ''}</p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={async () => { try { await onDelete(); } catch (x) { setDeleteError(troubleOf(x)); } }} className="rounded-lg bg-red-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">Delete</button>
                    <Button variant="ghost" onClick={() => setConfirming(false)}>Keep it</Button>
                  </div>
                  <ErrorNote message={deleteError} />
                </div>
              )}
            </div>
          )}

          <p className="mt-8 text-xs text-slate-500">
            {item.stepIds.length > 0 && `Covers ${item.stepIds.length} ${item.stepIds.length === 1 ? 'step' : 'steps'} of the process. `}
            {item.updatedAt && `Last changed ${when(item.updatedAt)}.`}
          </p>
        </div>
        {canEdit && dirty && (
          <footer className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-3">
            <span className="text-sm text-slate-600">You have changes that are not saved.</span>
            <span className="flex gap-2"><Button variant="ghost" onClick={reset}>Discard</Button><Button onClick={() => {
              // Only what the person changed is saved, so another person's change to the other fields stands.
              const base = { title: item.title, description: joinStory(story === null ? null : (story ?? '').trim() || null, rest), estimateHours: item.estimateHours, startDate: item.startDate, dueDate: item.dueDate };
              const edit = onlyChanged(base, { title, description: joinStory(story === null ? null : line.trim() || null, description), estimateHours: estimate.trim() ? Number(estimate) : null, startDate: start || null, dueDate: due || null });
              if (Object.keys(edit).length) void onSave(edit); else reset();
            }}>Save</Button></span>
          </footer>
        )}
      </aside>
    </div>
  );
}

/** New item: what kind, its title and, where it fits, its parent, owner, priority and description. */
function NewItemDialog({ items, members, onAdd, onClose }: { items: WorkItem[]; members: Member[]; onAdd: (n: Parameters<typeof validateNewItem>[0]) => Promise<void>; onClose: () => void }) {
  const modal = React.useRef<HTMLFormElement>(null);
  useModalFocus(modal);
  const [type, setType] = React.useState<ManualType>('task');
  const [title, setTitle] = React.useState('');
  const [parentId, setParentId] = React.useState('');
  const [ownerId, setOwnerId] = React.useState('');
  const [priority, setPriority] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const parents = allowedParents(type, items);
  React.useEffect(() => { if (parentId && !parents.some(p => p.id === parentId)) setParentId(''); }, [type]); // eslint-disable-line react-hooks/exhaustive-deps
  const empty = !title.trim() && !description.trim();
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && empty) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [empty, onClose]);
  const field = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#002C4B] focus:outline-none focus:ring-2 focus:ring-[#002C4B]/20';
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await onAdd({ type, title, description, parentId: parentId || null, ownerId: ownerId || null, priority: (priority || null) as WorkItem['priority'] });
    } catch (x) { setError(x instanceof BoardError ? x.message : troubleOf(x)); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/25 px-4 py-16" onClick={() => { if (empty) onClose(); }}>
      <form ref={modal} tabIndex={-1} role="dialog" aria-modal="true" aria-label="New item" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); submit(); }}
        className="w-full max-w-lg rounded-xl bg-white p-6 shadow-[0_24px_56px_-20px_rgba(15,23,42,0.45)]" data-testid="new-item">
        <h2 className="font-display text-lg font-semibold text-slate-900">New item</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-800">Kind
            <select aria-label="Kind" value={type} onChange={e => setType(e.target.value as ManualType)} className={field}>
              {MANUAL_TYPES.map(t => <option key={t} value={t}>{WORK_TYPE[t].label}</option>)}
            </select>
          </label>
          {type !== 'epic' && (
            <label className="text-sm font-medium text-slate-800">{needsParent(type) ? 'Belongs to' : 'Parent'}
              <select aria-label={needsParent(type) ? 'Belongs to' : 'Parent'} value={parentId} onChange={e => setParentId(e.target.value)} className={field}>
                <option value="">{needsParent(type) ? 'Choose a story, task or bug' : 'None'}</option>
                {parents.map(p => <option key={p.id} value={p.id}>{WORK_TYPE[p.type].label}: {p.title}</option>)}
              </select>
            </label>
          )}
        </div>
        <label className="mt-4 block text-sm font-medium text-slate-800">Title
          <input autoFocus aria-label="Title" value={title} maxLength={300} onChange={e => setTitle(e.target.value)} className={field} />
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-800">Owner
            <select aria-label="Owner" value={ownerId} onChange={e => setOwnerId(e.target.value)} className={field}>
              <option value="">Unassigned</option>
              {members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-800">Priority
            <select aria-label="Priority" value={priority} onChange={e => setPriority(e.target.value)} className={field}>
              <option value="">Not set</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
            </select>
          </label>
        </div>
        <label className="mt-4 block text-sm font-medium text-slate-800">Description
          <textarea aria-label="Description" rows={4} value={description} onChange={e => setDescription(e.target.value)} className={field} />
        </label>
        <div className="mt-3"><ErrorNote message={error} /></div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add item'}</Button>
        </div>
      </form>
    </div>
  );
}
