import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { startBridge } from './bridge';
import { card } from './card';
import { load } from './format';
import { Library } from './library';
import { Outline } from './outline';
import { openPage, readSettings, refreshPage } from './page';
import { Request, WindowInfo, ettmeHome } from './registry';
import { Settings } from './settings';
import { FILL, STYLES } from './styles';
import { Step, Tour, locate, nextStep, previousStep } from './tour';

// The blank page that outdated steps are shown on.
const OUTDATED = 'ettme-outdated';

let controller: vscode.CommentController;
let thread: vscode.CommentThread | undefined;
let highlight: vscode.TextEditorDecorationType;
let dim: vscode.TextEditorDecorationType;
let settings: Settings;
let outline: Outline;
let tree: vscode.TreeView<unknown>;
let library: Library;
let tour: Tour | undefined;
let current: Step | undefined;
const seen = new WeakSet<Step>();
let shown: vscode.Range | undefined; // the highlighted section

const roots = () =>
  (vscode.workspace.workspaceFolders ?? []).map((folder) => fs.realpathSync(folder.uri.fsPath));

export function activate(context: vscode.ExtensionContext): void {
  controller = vscode.comments.createCommentController('ettme', 'ettme');
  applySettings();

  outline = new Outline(() => ({ tour, current, seen }));
  tree = vscode.window.createTreeView('ettme.outline', { treeDataProvider: outline });

  // Agents are configured with a path that must survive extension updates.
  const server = path.join(ettmeHome(), 'mcp.js');
  fs.mkdirSync(ettmeHome(), { recursive: true });
  fs.copyFileSync(path.join(context.extensionPath, 'out', 'server.js'), server);

  library = new Library(roots);
  library.refresh();
  const bridge = startBridge(handle);

  context.subscriptions.push(
    controller,
    { dispose: () => [highlight, dim].forEach((d) => d.dispose()) },
    tree,
    bridge,
    vscode.window.registerTreeDataProvider('ettme.saved', library),
    // Always empty, so VS Code shows the setup text from package.json.
    vscode.window.registerTreeDataProvider<never>('ettme.connect', {
      getChildren: () => [],
      getTreeItem: (item) => item,
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => library.refresh()),
    vscode.commands.registerCommand('ettme.delete', deleteWalkthrough),
    vscode.commands.registerCommand('ettme.replay', (folder: string, root: string) => open(folder, root)),
    vscode.commands.registerCommand('ettme.next', () => {
      const next = tour && current && nextStep(tour, current);
      if (next) return show(next);
    }),
    vscode.commands.registerCommand('ettme.prev', () => {
      const previous = tour && current && previousStep(tour, current);
      if (previous) return show(previous);
    }),
    vscode.commands.registerCommand('ettme.goto', (step: Step) => show(step)),
    vscode.commands.registerCommand('ettme.end', end),
    vscode.commands.registerCommand('ettme.copyConfig', async () => {
      const config = { mcpServers: { ettme: { type: 'stdio', command: 'node', args: [server] } } };
      await vscode.env.clipboard.writeText(JSON.stringify(config, null, 2));
      vscode.window.showInformationMessage('MCP config copied. Paste it to your agent and ask it to add the server.');
    }),
    vscode.window.onDidChangeVisibleTextEditors(decorate),
    vscode.workspace.registerTextDocumentContentProvider(OUTDATED, { provideTextDocumentContent: () => '' }),
    vscode.window.onDidChangeActiveColorTheme(applySettings),
    vscode.commands.registerCommand('ettme.settings', () => openPage(context.extensionUri)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('ettme')) return;
      applySettings();
      refreshPage();
    })
  );
}

export function deactivate(): void {}

/** Picks up the user's settings, at start and whenever they change. */
function applySettings(): void {
  settings = readSettings();
  highlight?.dispose();
  dim?.dispose();
  const { HighContrast, HighContrastLight } = vscode.ColorThemeKind;
  const highContrast = [HighContrast, HighContrastLight].includes(vscode.window.activeColorTheme.kind);
  // Plain is meant to look like VS Code, and high contrast must stay readable: both use theme
  // colours, which can also be overridden in workbench.colorCustomizations.
  const themed = !settings.highlightColor && (settings.cardStyle === 'plain' || highContrast);
  const own = settings.highlightColor || STYLES[settings.cardStyle].highlight;
  const color = themed ? new vscode.ThemeColor('ettme.highlightBorder') : own;
  highlight = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: themed ? new vscode.ThemeColor('ettme.highlightBackground') : `${own}${FILL}`,
    borderColor: color,
    borderStyle: 'solid',
    borderWidth: `0 0 0 ${settings.highlightBar}px`,
    overviewRulerColor: color,
  });
  // Fading the rest of the file draws the eye to the current step.
  dim = vscode.window.createTextEditorDecorationType({ opacity: String((100 - settings.fade) / 100) });
  if (tour && current && thread) thread.comments = [card(tour, current, settings)];
  decorate();
}

// VS Code does not expose its window title, so build a recognisable one.
function windowTitle(): string {
  const file = vscode.window.activeTextEditor?.document.fileName;
  const name = vscode.workspace.name ?? 'Empty window';
  return file ? `${name} — ${path.basename(file)}` : name;
}

// ---- Requests from the agent ----

async function handle(request: Request): Promise<unknown> {
  switch (request.op) {
    case 'describe':
      return {
        title: windowTitle(),
        folders: roots(),
        levels: settings.levels,
        defaultLevel: settings.defaultLevel,
      } satisfies WindowInfo;
    case 'show':
      await open(request.folder, request.root);
      return { ok: true };
    case 'open_window':
      // VS Code does this itself, so no `code` command is needed on any platform.
      await (request.folder
        ? vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(request.folder), { forceNewWindow: true })
        : vscode.commands.executeCommand('workbench.action.newWindow'));
      return { ok: true };
    default:
      throw new Error('Unknown operation. Restart your agent so it picks up the current ettme server.');
  }
}

/** Shows a saved walkthrough from its first step. */
async function open(folder: string, root: string): Promise<void> {
  const loaded = load(folder, root, true);
  if (!loaded.tour) {
    const message = `ettme cannot show this walkthrough: ${loaded.errors[0]}`;
    vscode.window.showErrorMessage(message);
    throw new Error(message);
  }
  end();
  tour = loaded.tour;
  outline.refresh();
  library.refresh();
  await vscode.commands.executeCommand('setContext', 'ettme.active', true);
  const first = tour.chapters[0].steps[0];
  await show(first);
  // Bring the sidebar forward, so the outline is there from the start.
  await tree.reveal(first, { select: true, focus: false }).then(undefined, () => {});
}

/** Asks first, then moves the folder to the Trash so it can be recovered. */
async function deleteWalkthrough(item: vscode.TreeItem): Promise<void> {
  const [folder, root] = item.command!.arguments as [string, string];
  const answer = await vscode.window.showWarningMessage(
    `Delete the walkthrough "${item.label}"?`,
    { modal: true, detail: 'Its folder is moved to the Trash.' },
    'Delete'
  );
  if (answer !== 'Delete') return;
  // The open tour is named after its folder; close it if it is the one being deleted.
  if (tour?.id === path.basename(folder) && tour.root === root) end();
  await vscode.workspace.fs.delete(vscode.Uri.file(folder), { recursive: true, useTrash: true });
  library.refresh();
}

// ---- Display ----

async function show(step: Step): Promise<void> {
  if (!tour) return;
  current = step;
  // The file may have changed, or gone, since the step was written.
  const source = fs.existsSync(step.file)
    ? await vscode.workspace.openTextDocument(vscode.Uri.file(step.file))
    : undefined;
  const now = source && locate(source.getText().split(/\r?\n/), step.anchor, step.startLine, step.endLine);
  if (now) Object.assign(step, now);
  step.stale = now ? undefined : source ? 'changed' : 'missing';

  // VS Code shades whatever a card is attached to, so an outdated one goes on a blank page instead.
  const uri = step.stale ? vscode.Uri.from({ scheme: OUTDATED, path: step.file }) : source!.uri;
  const document = step.stale ? await vscode.workspace.openTextDocument(uri) : source!;
  const editor = await vscode.window.showTextDocument(document, { preview: true });
  if (current !== step || !tour) return; // superseded or closed while this one opened
  const last = document.lineCount;
  const range = step.stale
    ? new vscode.Range(0, 0, 0, 0)
    : new vscode.Range(
        Math.min(step.startLine, last) - 1, 0,
        Math.min(step.endLine, last) - 1, Number.MAX_SAFE_INTEGER
      );

  thread?.dispose();
  shown = step.stale ? undefined : range;
  thread = controller.createCommentThread(uri, range, []);
  thread.canReply = false;
  thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
  thread.label = tour.title;
  thread.contextValue = [previousStep(tour, step) && 'hasPrev', nextStep(tour, step) && 'hasNext']
    .filter(Boolean)
    .join(' ');
  thread.comments = [card(tour, step, settings)];
  decorate();

  // Keep a couple of lines of context above, leaving room for the explanation below.
  const top = new vscode.Position(Math.max(range.start.line - 2, 0), 0);
  editor.revealRange(new vscode.Range(top, top), vscode.TextEditorRevealType.AtTop);

  seen.add(step);
  outline.refresh();
  if (tree.visible) tree.reveal(step, { select: true, focus: false }).then(undefined, () => {});
}

function decorate(): void {
  for (const editor of vscode.window.visibleTextEditors) {
    const range = shown;
    if (!thread || !range || editor.document.uri.toString() !== thread.uri.toString()) {
      editor.setDecorations(highlight, []);
      editor.setDecorations(dim, []);
      continue;
    }
    const last = editor.document.lineCount - 1;
    const rest: vscode.Range[] = [];
    if (range.start.line > 0) rest.push(new vscode.Range(0, 0, range.start.line - 1, Number.MAX_SAFE_INTEGER));
    if (range.end.line < last) rest.push(new vscode.Range(range.end.line + 1, 0, last, Number.MAX_SAFE_INTEGER));
    editor.setDecorations(highlight, [range]);
    editor.setDecorations(dim, rest);
  }
}

function end(): void {
  thread?.dispose();
  thread = undefined;
  tour = undefined;
  current = undefined;
  decorate();
  outline.refresh();
  vscode.commands.executeCommand('setContext', 'ettme.active', false);
}
