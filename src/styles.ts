// The three card designs. One layout drives both the card in the editor and the settings preview.
// No VS Code imports. Comment Markdown allows headings, quotes, rules and <span> with only color,
// background-color and border-radius, in that order.

export const STYLES = {
  plain: {
    label: 'Plain',
    tagline: 'Quiet, like the rest of VS Code',
    accent: '#3b8eea',
    highlight: '#3b8eea',
  },
  outline: {
    label: 'Outline',
    tagline: 'Shows where you came from and what is next',
    accent: '#5a8f69',
    highlight: '#5a8f69',
  },
  print: {
    label: 'Print',
    tagline: 'A technical book, with margin notes',
    accent: '#c25b46',
    highlight: '#c25b46',
  },
} as const;
export type Style = keyof typeof STYLES;

/** How strongly the highlight colour fills the lines: the alpha after '#rrggbb'. */
export const FILL = '26';

export interface CardData {
  title: string;
  file: string;
  lines: string;
  explanation: string;
  takeaway?: string;
  position: number;
  total: number;
  next?: string; // the title of the next step
  previous?: string; // and of the one before
  warning?: string; // why the step may no longer be right
}

export interface Block {
  kind: 'text' | 'heading' | 'quote' | 'rule';
  text: string;
}

/** Black or white, whichever reads better on this colour. */
function on(background: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  return r * 299 + g * 587 + b * 114 > 150000 ? '#000000' : '#ffffff';
}

const colored = (text: string, color: string) => `<span style="color:${color};">${text}</span>`;
const muted = (text: string) => colored(text, 'var(--vscode-descriptionForeground)');
const chip = (text: string, color: string, background: string) =>
  `<span style="color:${color};background-color:${background};border-radius:2px;">&nbsp;&nbsp;${text}&nbsp;&nbsp;</span>`;
const link = (command: string, face: string) => `<a href="command:${command}">${face}</a>`;
const gap = '&nbsp;&nbsp;';

const button = (command: string, label: string, color: string, background: string) =>
  link(command, chip(label, color, background));
const secondary = (command: string, label: string) =>
  button(command, label, 'var(--vscode-button-secondaryForeground)', 'var(--vscode-button-secondaryBackground)');
const text = (value: string): Block => ({ kind: 'text', text: value });
const row = (parts: (string | false | undefined)[], between = gap) => text(parts.filter(Boolean).join(between));
const rule: Block = { kind: 'rule', text: '' };

type Design = (data: CardData, accent: string) => (Block | false | undefined)[];

const DESIGNS: Record<Style, Design> = {
  // Where you are, what it is, then the controls: VS Code's own button colours throughout.
  plain: (d, accent) => [
    text(muted(`${d.file}:${d.lines}${gap}·${gap}Step ${d.position} of ${d.total}`)),
    { kind: 'heading', text: d.title },
    text(d.explanation),
    !!d.takeaway && { kind: 'quote', text: `${colored('<b>Note</b>', accent)}${gap}${d.takeaway}` },
    row([
      d.previous && secondary('ettme.prev', 'Previous'),
      button(d.next ? 'ettme.next' : 'ettme.end', d.next ? 'Next' : 'Done', on(accent), accent),
      d.next && muted(`Next: ${d.next}`),
    ]),
  ],

  // A short contents list around the current step; the neighbours are links.
  outline: (d, accent) => [
    text(
      [
        d.previous && `${muted('✓')}${gap}${link('ettme.prev', muted(d.previous))}`,
        `${colored('●', accent)}${gap}<b>${d.title}</b>${gap}${muted(`${d.position}/${d.total}`)}`,
        d.next && `${muted('○')}${gap}${link('ettme.next', muted(d.next))}`,
      ]
        .filter(Boolean)
        .join('<br>')
    ),
    rule,
    text(d.explanation),
    !!d.takeaway && { kind: 'quote', text: `${colored('<b>Takeaway</b>', accent)}${gap}${d.takeaway}` },
    row([
      button(d.next ? 'ettme.next' : 'ettme.end', d.next ? 'Next step' : 'Finish', on(accent), accent),
      d.previous && secondary('ettme.prev', 'Back'),
      muted(`${d.file}:${d.lines}`),
    ]),
  ],

  // A heading, running text, a note set off by rules, and neighbours named at the foot.
  print: (d, accent) => [
    { kind: 'heading', text: d.title },
    text(muted(`<i>${d.file}, lines ${d.lines}</i>`)),
    text(d.explanation),
    !!d.takeaway && rule,
    !!d.takeaway && text(`${colored('<b>Note.</b>', accent)} <i>${d.takeaway}</i>`),
    rule,
    row(
      [
        d.previous && link('ettme.prev', colored(`← ${d.previous}`, accent)),
        muted(`${d.position} / ${d.total}`),
        link(d.next ? 'ettme.next' : 'ettme.end', colored(d.next ? `${d.next} →` : 'End ∎', accent)),
      ],
      '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;'
    ),
  ],
};

export function layout(style: Style, data: CardData, accent: string): Block[] {
  const warning: Block | undefined = data.warning
    ? { kind: 'quote', text: `$(warning)${gap}<b>${data.warning}</b>` }
    : undefined;
  return [warning, ...DESIGNS[style](data, accent || STYLES[style].accent)].filter(Boolean) as Block[];
}

export function toMarkdown(blocks: Block[]): string {
  const prefix = { heading: '### ', quote: '> ', text: '', rule: '---' };
  return blocks.map((block) => prefix[block.kind] + block.text).join('\n\n');
}

/** For the preview only, whose sample text is HTML already. */
export function toHtml(blocks: Block[]): string {
  const tag = { heading: 'h3', quote: 'blockquote', text: 'div', rule: 'hr' };
  return blocks
    .map(({ kind, text }) => (kind === 'rule' ? '<hr>' : `<${tag[kind]}>${text}</${tag[kind]}>`))
    .join('')
    .replace(/ href="command:[^"]*"/g, '');
}
