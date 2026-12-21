// What the user can customise, and the checks on it. No VS Code imports: the MCP server uses
// the detail levels too.
import { STYLES, Style } from './styles';

/** How much is written on each step. It never changes which code is covered. */
export interface Level {
  id: string; // stored in saved walkthroughs, so renaming a level keeps it
  name: string;
  summary: string; // shown beside the name when choosing
  instructions: string; // what the agent is told
}

export interface Settings {
  levels: Level[];
  defaultLevel: string;
  cardStyle: Style;
  accentColor: string; // '#rrggbb', or '' for the style's own
  highlightColor: string; // '#rrggbb', or '' for the style's own
  highlightBar: number; // width in pixels
  fade: number; // how far the rest of the file fades, in percent
}

export const DEFAULTS: Settings = {
  levels: [
    {
      id: 'brief',
      name: 'Brief',
      summary: 'what the code does',
      instructions: 'One or two sentences on what the code does.',
    },
    {
      id: 'standard',
      name: 'Standard',
      summary: 'what it does and how it connects',
      instructions: 'Two to four short bullets on what the code does and how it connects to the rest.',
    },
    {
      id: 'deep',
      name: 'Deep dive',
      summary: 'plus why, edge cases and gotchas',
      instructions:
        'Up to six short bullets on what the code does, how it connects, why it is written that way, edge cases and gotchas.',
    },
  ],
  defaultLevel: 'standard',
  cardStyle: 'plain',
  accentColor: '',
  highlightColor: '',
  highlightBar: 3,
  fade: 65,
};

const text = (value: unknown, limit: number) => (typeof value === 'string' ? value.trim().slice(0, limit) : '');
const color = (value: unknown) => (/^#[0-9a-f]{6}$/i.test(String(value)) ? String(value).toLowerCase() : '');
const within = (value: unknown, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(Math.round(value), 0), max) : fallback;

/** Settings can be edited by hand, so anything unusable is replaced by its default. */
export function normalize(raw: { [Key in keyof Settings]?: unknown }): Settings {
  const ids = new Set<string>();
  const levels = (Array.isArray(raw.levels) ? raw.levels : []).flatMap((value): Level[] => {
    const level = {
      id: text(value?.id, 40),
      name: text(value?.name, 40),
      summary: text(value?.summary, 80),
      instructions: text(value?.instructions, 2000),
    };
    if (!/^[\w-]+$/.test(level.id) || ids.has(level.id) || !level.name || !level.instructions) return [];
    ids.add(level.id);
    return [level];
  });
  const usable = levels.length ? levels : DEFAULTS.levels;
  // The one asked for, else Standard, else the first.
  const [chosen] = [text(raw.defaultLevel, 40), DEFAULTS.defaultLevel].filter((id) => usable.some((l) => l.id === id));
  return {
    levels: usable,
    defaultLevel: chosen ?? usable[0].id,
    cardStyle: Object.keys(STYLES).includes(String(raw.cardStyle)) ? (raw.cardStyle as Style) : DEFAULTS.cardStyle,
    accentColor: color(raw.accentColor),
    highlightColor: color(raw.highlightColor),
    highlightBar: within(raw.highlightBar, 8, DEFAULTS.highlightBar),
    fade: within(raw.fade, 85, DEFAULTS.fade),
  };
}
