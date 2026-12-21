// Real MCP server and real extension code, with a stand-in for the VS Code API.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { ElicitRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ettme-')));
const project = path.join(temp, 'project');
fs.mkdirSync(project);
fs.writeFileSync(path.join(project, 'a.js'), 'const x = 1;\n\nfunction one() {\n  return x;\n}\n\nfunction two() {\n  return 2;\n}\n');
fs.writeFileSync(path.join(temp, 'secret.txt'), 'secret\n');
process.env.ETTME_HOME = path.join(temp, 'home');

const commands = {};
const threads = [];
class Position { constructor(line, character) { Object.assign(this, { line, character }); } }
class Range {
  constructor(a, b, c, d) {
    this.start = typeof a === 'number' ? new Position(a, b) : a;
    this.end = typeof a === 'number' ? new Position(c, d) : b;
  }
}
const disposable = { dispose() {} };
const errors = [];
const executed = [];
// A "new window" is stood in for by a second entry pointing at this same one.
const addWindow = () => {
  const windows = path.join(process.env.ETTME_HOME, 'windows');
  const [first] = fs.readdirSync(windows);
  fs.copyFileSync(path.join(windows, first), path.join(windows, 'second.json'));
};
let confirm;
let hasSaved;
const vscode = {
  Position, Range,
  ThemeColor: class {}, ThemeIcon: class {},
  StatusBarAlignment: { Left: 1 },
  TreeItem: class { constructor(label) { this.label = label; } },
  TreeItemCollapsibleState: { Expanded: 2 },
  EventEmitter: class { fire() {} },
  MarkdownString: class { constructor(value) { this.value = value; } },
  CommentMode: { Preview: 1 },
  CommentThreadCollapsibleState: { Expanded: 1 },
  TextEditorRevealType: { AtTop: 3 },
  Uri: { file: (p) => ({ fsPath: p, toString: () => p }) },
  comments: {
    createCommentController: () => ({
      dispose() {},
      createCommentThread: (uri, range, comments) => {
        const t = { uri, range, comments, disposed: false, dispose() { this.disposed = true; } };
        threads.push(t);
        return t;
      },
    }),
  },
  commands: {
    registerCommand: (id, fn) => { commands[id] = fn; return disposable; },
    executeCommand: async (id, key, value) => { executed.push(id); if (key === 'ettme.hasSaved') hasSaved = value; if (id === 'workbench.action.newWindow') addWindow(); },
  },
  workspace: {
    fs: { delete: async (uri) => fs.rmSync(uri.fsPath, { recursive: true }) },
    name: 'project',
    workspaceFolders: [{ uri: { fsPath: project } }],
    onDidChangeWorkspaceFolders: () => disposable,
    asRelativePath: (p) => path.relative(project, p),
    openTextDocument: async (uri) => {
      const text = fs.readFileSync(uri.fsPath, 'utf8');
      return { uri, getText: () => text, lineCount: text.split('\n').length };
    },
  },
  window: {
    showWarningMessage: async () => confirm,
    showErrorMessage: (m) => errors.push(m),
    visibleTextEditors: [],
    createTextEditorDecorationType: () => disposable,
    createTreeView: () => ({ visible: false, reveal: async () => {}, dispose() {} }),
    registerTreeDataProvider: () => disposable,
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
    onDidChangeVisibleTextEditors: () => disposable,
    showTextDocument: async () => ({ revealRange() {} }),
  },
};
const load = Module._load;
Module._load = (request, ...rest) => (request === 'vscode' ? vscode : load(request, ...rest));

const context = { extensionPath: path.join(__dirname, '..'), subscriptions: [] };
require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '../src/tour.ts')], format: 'cjs', outfile: path.join(temp, 'tour.js') });
require('../out/extension').activate(context);

const card = () => threads.filter((t) => !t.disposed).at(-1);
const body = () => card().comments[0].body.value;
const step = (title, startLine, anchor, extra) => ({
  title, file: 'a.js', startLine, endLine: startLine + 2, anchor, explanation: 'Explained.', ...extra,
});
const write = (name, value) => {
  const file = path.join(project, '.ettme/walkthroughs/demo', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
};

(async () => {
  // This client has a dialog, like Claude Code: it answers ettme's form.
  const asked = [];
  let answer;
  const client = new Client({ name: 'test', version: '1' }, { capabilities: { elicitation: {} } });
  client.setRequestHandler(ElicitRequestSchema, async (request) => {
    asked.push(request.params.requestedSchema.properties);
    return answer;
  });
  await client.connect(new StdioClientTransport({
    command: 'node',
    args: [path.join(process.env.ETTME_HOME, 'mcp.js')],
    cwd: project,
    env: { ...process.env },
  }));
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content[0].text;
    return result.isError ? { error: text } : JSON.parse(text);
  };
  const show = () => call('show_walkthrough', { folder: '.ettme/walkthroughs/demo' });

  assert.strictEqual(hasSaved, false);

  // Nothing is shown until the user has answered, and agent guesses do not count.
  assert((await show()).error.includes('start_walkthrough'));
  answer = { action: 'cancel' };
  assert.strictEqual((await call('start_walkthrough', { detail: 'brief', window: 'new' })).ready, false);
  assert((await show()).error.includes('start_walkthrough'));
  assert.deepStrictEqual(asked[0].window.enumNames, ['project', 'Open in a new window']);
  const start = async (detail) => {
    answer = { action: 'accept', content: { detail, window: asked[0].window.enum[0] } };
    const result = await client.callTool({ name: 'start_walkthrough', arguments: {} });
    assert(result.content[0].text.includes('walkthrough.json'));
  };
  await start('standard');

  // One cancel does not hand the choice to the agent once the dialog has worked.
  answer = { action: 'cancel' };
  assert.strictEqual((await call('start_walkthrough', { detail: 'brief', window: 'new' })).ready, false);
  await start('standard');

  // Every problem is reported at once, and nothing is shown.
  write('walkthrough.json', { title: 'T', chapters: ['01.json'] });
  assert((await show()).error.includes('walkthrough.json: detail'));
  write('walkthrough.json', { title: 'T', detail: 'standard', chapters: ['01.json', '02.json', '03.json'] });
  write('01.json', { title: 'A', steps: [step('x', 1, 'const x = 1;', { startLine: '1', colour: 'red' })] });
  write('02.json', {
    title: 'B',
    steps: [step('gone', 1, 'nothing like this'), step('outside', 1, 'secret', { file: '../secret.txt' })],
  });
  write('03.json', '{ not json');
  const bad = (await show()).error;
  for (const expected of ['01.json: steps.0.startLine', 'colour', '02.json: steps.0.anchor', '02.json: steps.1.file', '03.json:']) {
    assert(bad.includes(expected), expected);
  }
  assert.strictEqual(card(), undefined);

  write('walkthrough.json', { title: 'T', detail: 'standard', chapters: ['01.json', '02.json'] });
  write('01.json', {
    title: 'A',
    steps: [
      step('one', 1, 'function one() {'), // wrong line number: the anchor wins
      step('x', 1, 'const x = 1;', { explanation: '[run](command:ettme.end) <a href="command:ettme.end">no</a> `a<b`' }),
    ],
  });
  write('02.json', { title: 'B', steps: [step('two', 7, 'function two() {', { takeaway: 'Remember <this>.' })] });
  assert.strictEqual((await show()).steps, 3);
  assert.strictEqual(card().range.start.line, 2);
  assert.strictEqual(fs.readFileSync(path.join(project, '.ettme/.gitignore'), 'utf8'), '*\n');

  await commands['ettme.next']();
  assert(!body().includes('](command:') && !body().includes('<a href="command:ettme.end">no'));
  assert(body().includes('`a<b`'));
  await commands['ettme.next']();
  assert(body().includes('Finish') && body().includes('Takeaway') && body().includes('&lt;this>'));
  commands['ettme.end']();

  const [latest] = await call('get_walkthrough', {});
  assert.strictEqual(latest.title, 'T');
  await commands['ettme.replay'](latest.folder, project);
  assert.strictEqual(hasSaved, true);
  assert(body().includes('### one'));

  // A new window is opened by an existing one, then the walkthrough is shown in it.
  answer = { action: 'accept', content: { detail: 'standard', window: 'new' } };
  await client.callTool({ name: 'start_walkthrough', arguments: {} });
  assert.strictEqual((await show()).steps, 3);
  assert(executed.includes('workbench.action.newWindow'));
  assert.deepStrictEqual(errors, []);

  // Agent text cannot smuggle in links or images, including behind escaped backticks.
  const { sanitize } = require(path.join(temp, 'tour.js'));
  for (const attack of ['![x](https://e.com/p.png)', '\\`![x](https://e.com/p.png)\\`', '\\`<img src=x>\\`', '[x][y]\n[y]: https://e.com']) {
    const safe = sanitize(attack);
    assert(!safe.includes('](') && !safe.includes('][') && !/^\[y\]:/m.test(safe) && !safe.includes('<img'), safe);
  }
  for (const code of ['`a<b && c[0](d)`', '``a ` <b>``', '```js\nif (a < b) x[0](1);\n```']) {
    assert.strictEqual(sanitize(code), code);
  }

  // Deleting asks first, and closes the walkthrough if it is the one on screen.
  const item = { label: 'T', command: { arguments: [latest.folder, project] } };
  await commands['ettme.delete'](item);
  assert(fs.existsSync(latest.folder) && card());
  confirm = 'Delete';
  await commands['ettme.delete'](item);
  assert(!fs.existsSync(latest.folder));
  assert.strictEqual(hasSaved, false);
  assert.strictEqual(card(), undefined);

  await client.close();
  context.subscriptions.forEach((s) => s.dispose());
  fs.rmSync(temp, { recursive: true, force: true });
  console.log('All checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
