// The tour itself. No VS Code imports, so it can be reasoned about on its own.
export interface Step {
  title: string;
  file: string; // absolute path
  startLine: number; // 1-based, inclusive
  endLine: number;
  anchor: string;
  explanation: string;
  takeaway?: string;
  stale?: 'changed' | 'missing'; // set when the code no longer matches
}

export interface Chapter {
  id: string;
  title: string;
  steps: Step[];
}

export interface Tour {
  id: string;
  title: string;
  detail: string; // the id of a detail level
  root: string; // the agent's project folder
  chapters: Chapter[];
}

export function allSteps(tour: Tour): Step[] {
  return tour.chapters.flatMap((chapter) => chapter.steps);
}

export function chapterOf(tour: Tour, step: Step): Chapter {
  return tour.chapters.find((chapter) => chapter.steps.includes(step))!;
}

export function nextStep(tour: Tour, step: Step): Step | undefined {
  const steps = allSteps(tour);
  return steps[steps.indexOf(step) + 1];
}

export function previousStep(tour: Tour, step: Step): Step | undefined {
  const steps = allSteps(tour);
  return steps[steps.indexOf(step) - 1];
}

/**
 * Agents often get line numbers slightly wrong, and files change. Find the anchor line
 * closest to the claimed start and move the range with it. undefined if it is gone.
 */
export function locate(
  lines: string[],
  anchor: string,
  startLine: number,
  endLine: number
): { startLine: number; endLine: number } | undefined {
  const wanted = anchor.trim().split('\n')[0].trim();
  if (!wanted) return undefined;
  const find = (matches: (line: string) => boolean) =>
    lines
      .map((line, i) => (matches(line.trim()) ? i + 1 : 0))
      .filter(Boolean)
      .sort((a, b) => Math.abs(a - startLine) - Math.abs(b - startLine))[0];
  const start = find((line) => line === wanted) ?? find((line) => line.includes(wanted));
  if (!start) return undefined;
  const length = Math.max(endLine - startLine, 0);
  return { startLine: start, endLine: Math.min(start + length, lines.length) };
}

// Left as written: backslash escapes, fenced blocks and inline code spans. Matching escapes
// first matters, or an escaped backtick would pass for the start of a code span.
const AS_WRITTEN_OR_UNSAFE =
  /(\\[\s\S]|^ {0,3}```[^`\n]*\n[\s\S]*?^ {0,3}```[ \t]*$|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\2(?!`))|`+|&|<|\](?=[(\[:])/gm;

/** Agent text may use Markdown, but not links, images or HTML. */
export function sanitize(markdown: string): string {
  return markdown.replace(AS_WRITTEN_OR_UNSAFE, (match: string, asWritten?: string) => {
    if (asWritten) return asWritten;
    // A backtick with no partner could pair with one in the next title and uncover its HTML.
    if (match.startsWith('`')) return match.replace(/`/g, '\\`');
    if (match === '&') return '&amp;';
    return match === '<' ? '&lt;' : ']\\';
  });
}
