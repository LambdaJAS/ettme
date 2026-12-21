// The walkthrough files an agent writes: their schema, and the checks before anything is shown.
// No VS Code imports, because the MCP connector runs the same checks before opening VS Code.
import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';
import { isInside } from './paths';
import { Level } from './settings';
import { Tour, locate } from './tour';

export const WALKTHROUGHS = path.join('.ettme', 'walkthroughs');

const text = z.string().trim().min(1);
const manifestSchema = z.strictObject({
  title: text,
  detail: text, // any id, so walkthroughs outlive the level they were written at
  chapters: z.array(z.string().regex(/^[\w.-]+\.json$/, 'must be a .json file name in the same folder')).min(1),
});
const chapterSchema = z.strictObject({
  title: text,
  steps: z
    .array(
      z.strictObject({
        title: text,
        file: text,
        startLine: z.number().int().positive(),
        endLine: z.number().int().positive(),
        anchor: text,
        explanation: text,
        takeaway: text.optional(),
      })
    )
    .min(1),
});

/** The file format, with the instructions of the level the user chose. */
export const format = (level: Level) => `A walkthrough is a folder ${WALKTHROUGHS}/<short-name>/ in the project root.

walkthrough.json
{ "title": "How login works", "detail": "${level.id}", "chapters": ["01-request.json", "02-session.json"] }

01-request.json (one file per chapter)
{ "title": "The request", "steps": [ {
  "title": "The route",
  "file": "src/routes.ts",
  "startLine": 12,
  "endLine": 20,
  "anchor": "router.post('/login', async (req, res) => {",
  "explanation": "Markdown, no links or HTML.",
  "takeaway": "Optional. The one thing to remember."
} ] }

Rules: no other fields. detail is required: "${level.id}", as chosen by the user. file is relative to the project root.
anchor is the exact text of the line at startLine. Keep each step to one idea, ideally under 15 lines.
Write for a small card, with names from the code in backticks. The detail level sets how much each explanation says, never which code is covered.
The user chose ${level.name}: ${level.instructions}
Add a takeaway only where there is something worth remembering, such as a risk or a design choice.`;

/**
 * Reads and checks a walkthrough folder. Returns every problem found, not only the first.
 * Code moves on after a walkthrough is written: to replay one, `allowStale` marks the steps that
 * no longer match instead of rejecting it. A walkthrough an agent has just written gets no such leeway.
 */
export function load(folder: string, root: string, allowStale = false): { tour?: Tour; errors: string[] } {
  const errors: string[] = [];

  function read<T>(name: string, schema: z.ZodType<T>): T | undefined {
    let json: unknown;
    try {
      const file = fs.realpathSync(path.join(folder, name));
      if (!isInside(root, file)) throw new Error('is outside the project');
      json = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      errors.push(`${name}: ${(error as Error).message}`);
      return undefined;
    }
    const result = schema.safeParse(json);
    if (result.success) return result.data;
    for (const issue of result.error.issues) {
      errors.push(`${name}: ${issue.path.join('.') || '(top level)'}: ${issue.message}`);
    }
    return undefined;
  }

  const manifest = read('walkthrough.json', manifestSchema);
  if (!manifest) return { errors };

  const chapters = manifest.chapters.map((name, i) => {
    const chapter = read(name, chapterSchema);
    const steps = (chapter?.steps ?? []).flatMap((step, s) => {
      const where = `${name}: steps.${s}`;
      const named = path.resolve(root, step.file);
      let file = named;
      let lines: string[] | undefined;
      let outside = !isInside(root, named);
      try {
        file = fs.realpathSync(named);
        outside = !isInside(root, file);
        if (!outside) lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      } catch {
        // Gone, or not a file.
      }
      if (step.endLine < step.startLine) errors.push(`${where}.endLine: is before startLine`);
      const range = lines && locate(lines, step.anchor, step.startLine, step.endLine);
      if (range) return [{ ...step, ...range, file }];
      if (allowStale && !outside) return [{ ...step, file, stale: lines ? ('changed' as const) : ('missing' as const) }];
      if (!lines) errors.push(`${where}.file: "${step.file}" is not a file inside the project`);
      else errors.push(`${where}.anchor: no line in ${step.file} contains this text`);
      return [];
    });
    return { id: String(i + 1), title: chapter?.title ?? name, steps };
  });

  if (errors.length) return { errors };
  const id = path.basename(folder);
  return { errors, tour: { id, title: manifest.title, detail: manifest.detail, root, chapters } };
}

/** Saved walkthrough folders in a project, newest first. */
export function saved(root: string): { folder: string; title: string }[] {
  const parent = path.join(root, WALKTHROUGHS);
  let names: string[] = [];
  try {
    names = fs.readdirSync(parent);
  } catch {
    return [];
  }
  return names
    .flatMap((name) => {
      const folder = path.join(parent, name);
      try {
        const manifest = path.join(folder, 'walkthrough.json');
        const { title } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        return [{ folder, title: String(title), time: fs.statSync(manifest).mtimeMs }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.time - a.time)
    .map(({ folder, title }) => ({ folder, title }));
}
