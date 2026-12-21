// The explanation card shown under the highlighted code.
import * as path from 'path';
import * as vscode from 'vscode';
import { Step, Tour, chapterOf, nextStep, previousStep, sanitize } from './tour';

// Comment Markdown allows only a few inline styles, on <span>, in exactly this order.
const ACCENT = '#8b6dff';
const MUTED = 'var(--vscode-descriptionForeground)';
const muted = (text: string) => `<span style="color:${MUTED};">${text}</span>`;
const pill = (text: string, color: string, background: string) =>
  `<span style="color:${color};background-color:${background};border-radius:4px;">&nbsp;&nbsp;${text}&nbsp;&nbsp;</span>`;

function button(label: string, command: string, foreground: string, background: string): string {
  const face = pill(`&nbsp;${label}&nbsp;`, `var(--vscode-${foreground})`, `var(--vscode-${background})`);
  return `<a href="command:${command}">${face}</a>`;
}

export function card(tour: Tour, step: Step): vscode.Comment {
  const chapter = chapterOf(tour, step);
  const position = chapter.steps.indexOf(step) + 1;
  const next = nextStep(tour, step);

  const relative = path.relative(tour.root, step.file);
  const file = relative.startsWith('..') ? vscode.workspace.asRelativePath(step.file, false) : relative;
  const lines = step.endLine > step.startLine ? `${step.startLine}–${step.endLine}` : `${step.startLine}`;

  const buttons: string[] = [];
  if (previousStep(tour, step)) {
    buttons.push(button('← Back', 'ettme.prev', 'button-secondaryForeground', 'button-secondaryBackground'));
  }
  buttons.push(pill(`${position} / ${chapter.steps.length}`, '#ffffff', '#6d4aff'));
  buttons.push(
    button(next ? 'Next →' : 'Finish ✓', next ? 'ettme.next' : 'ettme.end', 'button-foreground', 'button-background')
  );
  if (next) buttons.push('&nbsp;' + muted(`Up next: ${sanitize(next.title)}`));

  const sections = [
    `### ${sanitize(step.title)}`,
    muted(`$(file-code) ${sanitize(file)} : ${lines}`),
    sanitize(step.explanation),
  ];
  if (step.takeaway) {
    // A quoted block reads as a callout.
    sections.push(`> <span style="color:${ACCENT};">$(lightbulb) **Takeaway**</span>&nbsp; ${sanitize(step.takeaway)}`);
  }
  sections.push(buttons.join('&nbsp;&nbsp;'));

  const body = new vscode.MarkdownString(sections.join('\n\n'), true);
  body.supportHtml = true;
  body.isTrusted = { enabledCommands: ['ettme.prev', 'ettme.next', 'ettme.end'] };

  return {
    body,
    mode: vscode.CommentMode.Preview,
    author: { name: tour.chapters.length > 1 ? chapter.title : 'Walkthrough' },
  };
}
