// What the MCP server and the VS Code windows share: how to find a window and what to ask it.
import * as os from 'os';
import * as path from 'path';
import type { Level } from './settings';

export const ettmeHome = () => process.env.ETTME_HOME ?? path.join(os.homedir(), '.ettme');
export const windowsDir = () => path.join(ettmeHome(), 'windows');

/** Each window drops one of these in `windowsDir()`. */
export interface WindowEntry {
  port: number;
  token: string;
}

export interface WindowInfo {
  title: string;
  folders: string[];
  levels: Level[];
  defaultLevel: string;
}

export type Request =
  | { op: 'describe' }
  | { op: 'show'; folder: string; root: string }
  /** Without a folder, opens an empty window. */
  | { op: 'open_window'; folder?: string };
