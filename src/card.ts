// The explanation card shown under the highlighted code.
import * as path from 'path';
import * as vscode from 'vscode';
import { Settings } from './settings';
import { layout, toMarkdown } from './styles';
import { Step, Tour, chapterOf, nextStep, previousStep, sanitize } from './tour';

const WARNINGS = {
  changed: 'This code has changed since the walkthrough was written.',
  missing: 'This file no longer exists.',
};

export function card(tour: Tour, step: Step, settings: Settings): vscode.Comment {
  const chapter = chapterOf(tour, step);
  const next = nextStep(tour, step);
  const previous = previousStep(tour, step);
  const relative = path.relative(tour.root, step.file);
  const file = relative.startsWith('..') ? vscode.workspace.asRelativePath(step.file, false) : relative;

  // These share a line with other text, where a line break could open a block of its own.
  const oneLine = (text: string) => sanitize(text.replace(/\s+/g, ' '));

  const blocks = layout(
    settings.cardStyle,
    {
      title: oneLine(step.title),
      file: sanitize(file).replace(/[*_`[\]]/g, '\\$&'), // __init__.py is a name, not bold
      lines: step.endLine > step.startLine ? `${step.startLine}–${step.endLine}` : `${step.startLine}`,
      explanation: sanitize(step.explanation),
      takeaway: step.takeaway && oneLine(step.takeaway),
      position: chapter.steps.indexOf(step) + 1,
      total: chapter.steps.length,
      next: next && oneLine(next.title),
      previous: previous && oneLine(previous.title),
      warning: step.stale && WARNINGS[step.stale],
    },
    settings.accentColor
  );

  const body = new vscode.MarkdownString(toMarkdown(blocks), true);
  body.supportHtml = true;
  body.isTrusted = { enabledCommands: ['ettme.prev', 'ettme.next', 'ettme.end'] };
  return {
    body,
    mode: vscode.CommentMode.Preview,
    author: { name: tour.chapters.length > 1 ? chapter.title : 'Walkthrough' },
  };
}
