// The settings tab. It edits a draft with a live preview; nothing is saved until Apply.
import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { preview } from './preview';
import { DEFAULTS, Settings, normalize } from './settings';
import { STYLES, Style } from './styles';

export function readSettings(): Settings {
  const config = vscode.workspace.getConfiguration('ettme');
  return normalize(Object.fromEntries(Object.keys(DEFAULTS).map((key) => [key, config.get(key)])));
}

async function save(settings: Settings): Promise<void> {
  const config = vscode.workspace.getConfiguration('ettme');
  for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    // Leaving defaults unset keeps settings.json short, and lets later versions improve them.
    const value = JSON.stringify(settings[key]) === JSON.stringify(DEFAULTS[key]) ? undefined : settings[key];
    await config.update(key, value, vscode.ConfigurationTarget.Global);
  }
}

let panel: vscode.WebviewPanel | undefined;

/** Tells an open page what is now saved. */
export function refreshPage(): void {
  panel?.webview.postMessage({ type: 'saved', settings: readSettings() });
}

export function openPage(extensionUri: vscode.Uri): void {
  if (panel) return panel.reveal();
  const media = vscode.Uri.joinPath(extensionUri, 'media');
  panel = vscode.window.createWebviewPanel('ettme.settings', 'ettme Settings', vscode.ViewColumn.Active, {
    enableScripts: true,
    localResourceRoots: [media],
    retainContextWhenHidden: true, // keeps an unapplied draft
  });
  panel.onDidDispose(() => (panel = undefined));
  const { webview } = panel;
  webview.onDidReceiveMessage(async (message) => {
    if (message.type === 'ready') {
      webview.postMessage({ type: 'init', settings: readSettings(), defaults: DEFAULTS, styles: STYLES });
    } else if (message.type === 'preview') {
      const draft = normalize(message.settings);
      const previews = Object.fromEntries((Object.keys(STYLES) as Style[]).map((s) => [s, preview(s, draft)]));
      webview.postMessage({ type: 'preview', previews });
    } else if (message.type === 'apply') {
      try {
        await save(normalize(message.settings));
        // What was saved may be tidier than the draft, so the page takes it over.
        webview.postMessage({ type: 'applied', settings: readSettings() });
      } catch (error) {
        vscode.window.showErrorMessage(`ettme could not save your settings: ${(error as Error).message}`);
      }
    }
  });
  const uri = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
  webview.html = html(uri('settings.css'), uri('settings.js'), webview.cspSource);
}

export function html(css: string, script: string, source: string): string {
  const nonce = crypto.randomBytes(16).toString('base64');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${source} data:; style-src ${source} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}">
</head>
<body>
<header>
  <h1>ettme settings</h1>
  <button id="reset" class="link">Restore defaults</button>
</header>

<section>
  <h2>Card style</h2>
  <p>The layout and colors of the explanation under your code.</p>
  <div id="styles" role="radiogroup" aria-label="Card style"></div>
</section>

<section>
  <h2>Color and highlight</h2>
  <p>Changes show in the preview below.</p>
  <div id="controls">
    <span class="label">Color</span>
    <div id="colors" class="choices" role="group" aria-label="Color"></div>
    <span class="label custom">Custom</span>
    <span class="custom">
      <label><input type="color" id="accentColor"> Text and buttons</label>
      <label><input type="color" id="highlightColor"> Highlighted code</label>
    </span>
    <span class="label">Highlight bar</span>
    <div class="segmented" data-key="highlightBar" role="group" aria-label="Highlight bar"></div>
    <span class="label">Fade other code</span>
    <div class="segmented" data-key="fade" role="group" aria-label="Fade other code"></div>
  </div>
  <div class="window">
    <div class="tab">login.ts</div>
    <div id="preview" class="editor"></div>
  </div>
</section>

<section>
  <h2>Detail levels</h2>
  <p>How much your agent writes on each step. The default is preselected when you are asked.</p>
  <div id="levels"></div>
  <button id="add" class="secondary">Add level</button>
</section>

<footer id="bar">
  <span id="status"></span>
  <button id="discard" class="secondary">Discard</button>
  <button id="apply">Apply</button>
</footer>

<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}
