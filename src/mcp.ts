// The MCP server the agent talks to. It forwards each call to the right VS Code window.
import * as fs from 'fs';
import * as path from 'path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { version } from '../package.json';
import { format, load, saved } from './format';
import { isInside } from './paths';
import { Request, WindowEntry, WindowInfo, windowsDir } from './registry';
import { DEFAULTS, Level, Settings } from './settings';

interface Window extends WindowInfo {
  windowId: string;
  hasThisProject: boolean;
  entry: WindowEntry;
}

const NEW = 'new';
const project = fs.realpathSync(process.cwd());

/** Throws if the window reports an error; returns undefined if the window is gone. */
async function post(windowId: string, entry: WindowEntry, request: Request): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${entry.port}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${entry.token}` },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if ((error as Error).name === 'TimeoutError') return undefined; // busy, not gone
    fs.rmSync(path.join(windowsDir(), `${windowId}.json`), { force: true });
    return undefined;
  }
  const body = (await response.json()) as { result?: unknown; error?: string };
  if (body.error) throw new Error(body.error);
  return body.result;
}

/** Every open VS Code window running ettme, those with this project first. */
async function windows(): Promise<Window[]> {
  let names: string[] = [];
  try {
    names = fs.readdirSync(windowsDir()).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  const found = await Promise.all(
    names.map(async (name) => {
      try {
        const entry: WindowEntry = JSON.parse(fs.readFileSync(path.join(windowsDir(), name), 'utf8'));
        const windowId = path.basename(name, '.json');
        const info = (await post(windowId, entry, { op: 'describe' })) as WindowInfo | undefined;
        if (!info) return [];
        const hasThisProject = info.folders.some((f) => isInside(f, project) || isInside(project, f));
        return [{ ...info, windowId, hasThisProject, entry }];
      } catch {
        return [];
      }
    })
  );
  return found.flat().sort((a, b) => Number(b.hasThisProject) - Number(a.hasThisProject));
}

/** Has an open window create another, then waits for ettme to start in it. */
async function openNewWindow(): Promise<Window> {
  const open = await windows();
  const [opener] = open;
  if (!opener) throw new Error('No VS Code window with ettme is running. Ask the user to open VS Code.');
  const before = new Set(open.map((w) => w.windowId));
  // VS Code will not open one folder twice; it would only focus the old window. Open an empty one then.
  const alreadyOpen = open.some((w) => w.folders.includes(project));
  await post(opener.windowId, opener.entry, { op: 'open_window', folder: alreadyOpen ? undefined : project });
  for (let attempt = 0; attempt < 60; attempt++) {
    const fresh = (await windows()).find((w) => !before.has(w.windowId));
    if (fresh) return fresh;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('A new window was requested, but ettme did not start in it.');
}

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });

const choices = (open: Window[]) => [
  ...open.map((w) => ({ window: w.windowId, title: w.title + (w.hasThisProject ? '' : ' (other project)') })),
  { window: NEW, title: 'Open in a new window' },
];

interface Choice {
  detail: string;
  window: string;
}

/** What the user chose for the walkthrough being written. */
let session: { window: string; level: Level } | undefined;
/** Set once the dialog has failed to get an answer, cleared when it works. */
let dialogFailed = false;

const label = (level: Level) => (level.summary ? `${level.name}: ${level.summary}` : level.name);

type Levels = Pick<Settings, 'levels' | 'defaultLevel'>;

/** The levels of the window most likely to be used: the list is sorted with this project first. */
const levelsOf = ([first]: Window[]): Levels => (first?.levels?.length ? first : DEFAULTS);

/** By id, or by the name the user said. An id always wins, even over another level's name. */
const findLevel = ({ levels }: Levels, wanted?: string) =>
  levels.find((l) => l.id === wanted) ?? levels.find((l) => l.name.toLowerCase() === wanted?.toLowerCase());

/** Puts the two questions to the user in the agent's own dialog, if the client has one. */
async function askUser(open: Window[], detail?: string): Promise<Choice | undefined> {
  if (!server.server.getClientCapabilities()?.elicitation) return undefined;
  const windows = choices(open);
  const offered = levelsOf(open);
  const { levels, defaultLevel } = offered;
  try {
    const answer = await server.server.elicitInput(
      {
        message: 'ettme: how should this walkthrough be shown?',
        requestedSchema: {
          type: 'object',
          properties: {
            detail: {
              type: 'string',
              title: 'How much detail?',
              enum: levels.map((l) => l.id),
              enumNames: levels.map(label),
              default: findLevel(offered, detail)?.id ?? defaultLevel,
            },
            window: {
              type: 'string',
              title: 'Open in',
              enum: windows.map((w) => w.window),
              enumNames: windows.map((w) => w.title),
              default: windows[0].window,
            },
          },
          required: ['detail', 'window'],
        },
      },
      { timeout: 10 * 60 * 1000 }
    );
    if (answer.action !== 'accept') return undefined;
    return { detail: String(answer.content?.detail), window: String(answer.content?.window) };
  } catch {
    return undefined;
  }
}

async function startWalkthrough(args: { detail?: string; window?: string }) {
  session = undefined;
  const open = await windows();
  const offered = levelsOf(open); // taken now, so editing settings meanwhile changes nothing
  const answered = await askUser(open, args.detail);
  // The dialog is always tried first. Answers passed by the agent count only when it has
  // now failed twice, for clients that cannot show one and relay the questions in chat.
  const choice = answered ?? (dialogFailed && args.detail && args.window ? args : undefined);
  dialogFailed = !answered;
  const level = findLevel(offered, choice?.detail);

  if (!level || !choice?.window) {
    return text({
      ready: false,
      next: 'Ask the user both questions and wait. Then call start_walkthrough again with their answers. Do not choose for them.',
      details: Object.fromEntries(offered.levels.map((l) => [l.id, label(l)])),
      windows: choices(open),
    });
  }
  session = { window: choice.window, level };
  return { content: [{ type: 'text' as const, text: `The user chose detail "${level.name}". Now read the code and write the files.\n\n${format(level)}` }] };
}

async function showWalkthrough(args: { folder: string }) {
  if (!session) throw new Error('Call start_walkthrough first, so the user can choose the detail and window.');
  const folder = path.resolve(project, args.folder);
  // Check everything first, so VS Code is never opened for a broken walkthrough.
  const { tour, errors } = load(folder, project);
  if (tour && tour.detail !== session.level.id) errors.push(`walkthrough.json: detail: the user chose "${session.level.id}"`);
  if (!tour || errors.length) {
    throw new Error(`Not shown. Fix these and call again:\n${errors.join('\n')}\n\n${format(session.level)}`);
  }
  const ignore = path.join(project, '.ettme', '.gitignore');
  if (!fs.existsSync(ignore) && isInside(path.dirname(ignore), folder)) fs.writeFileSync(ignore, '*\n');

  const { window } = session;
  const target = window === NEW ? await openNewWindow() : (await windows()).find((w) => w.windowId === window);
  if (!target) throw new Error('The chosen window was closed. Call start_walkthrough again.');
  const shown = await post(target.windowId, target.entry, { op: 'show', folder, root: project });
  if (!shown) throw new Error('That window stopped responding.');
  session = undefined; // the next walkthrough asks again
  const steps = tour.chapters.reduce((sum, c) => sum + c.steps.length, 0);
  return text({ shownIn: target.title, folder, steps });
}

const server = new McpServer(
  { name: 'ettme', version },
  {
    instructions: [
      'ettme shows a code walkthrough inside the user\'s VS Code. Use it when they ask to be walked through code or code changes.',
      '1. Call start_walkthrough before reading any code. It asks the user how much detail they want and VS Code window, and returns the file format.',
      '2. Read the code and write the files with your own file tools. There is no limit on chapters or steps.',
      '3. Call show_walkthrough once, when complete. If it reports errors, edit those files and call again.',
      'Do not repeat the explanations in chat.',
    ].join('\n'),
  }
);

server.registerTool(
  'start_walkthrough',
  {
    description:
      'Call this first, before reading code. Asks the user how much detail they want and which VS Code window to use, and returns the file format.',
    inputSchema: {
      detail: z.string().optional().describe('Only what the user actually said.'),
      window: z.string().optional().describe('Only what the user actually said: a window id, or "new".'),
    },
  },
  startWalkthrough
);

server.registerTool(
  'show_walkthrough',
  {
    description: 'Check a finished walkthrough folder and show it in VS Code. Requires start_walkthrough first.',
    inputSchema: { folder: z.string().describe('The walkthrough folder, relative to the project root.') },
  },
  showWalkthrough
);

server.registerTool(
  'get_walkthrough',
  {
    description: 'Folders of this project\'s saved walkthroughs, newest first. Read their JSON files directly.',
    inputSchema: {},
  },
  async () => text(saved(project))
);

server.connect(new StdioServerTransport());
