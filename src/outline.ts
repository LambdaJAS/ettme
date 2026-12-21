// The sidebar listing chapters and steps.
import * as vscode from 'vscode';
import { Chapter, Step, Tour, allSteps } from './tour';

export type Node = Chapter | Step;
const isChapter = (node: Node): node is Chapter => 'steps' in node;

export class Outline implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly state: () => { tour?: Tour; current?: Step; seen: WeakSet<Step> }) {}

  refresh(): void {
    this.changed.fire();
  }

  getChildren(node?: Node): Node[] {
    if (!node) return this.state().tour?.chapters ?? [];
    return isChapter(node) ? node.steps : [];
  }

  getParent(node: Node): Node | undefined {
    return isChapter(node) ? undefined : this.state().tour?.chapters.find((c) => c.steps.includes(node));
  }

  getTreeItem(node: Node): vscode.TreeItem {
    const { tour, current, seen } = this.state();
    if (isChapter(node)) {
      const item = new vscode.TreeItem(node.title, vscode.TreeItemCollapsibleState.Expanded);
      item.id = `${tour!.id}/${node.id}`;
      item.description = `${node.steps.length}`;
      item.iconPath = new vscode.ThemeIcon('book');
      return item;
    }
    const item = new vscode.TreeItem(node.title);
    item.id = `${tour!.id}/step-${allSteps(tour!).indexOf(node)}`;
    if (node.stale) {
      item.description = 'out of date';
      item.tooltip = node.stale === 'missing' ? 'Its file no longer exists' : 'Its code has changed';
    }
    const [icon, color] = node.stale
      ? ['warning', 'editorWarning.foreground']
      : node === current
        ? ['arrow-circle-right', 'charts.purple']
        : seen.has(node)
          ? ['pass', 'charts.green']
          : ['circle-outline', 'disabledForeground'];
    item.iconPath = new vscode.ThemeIcon(icon, new vscode.ThemeColor(color));
    item.command = { command: 'ettme.goto', title: 'Show step', arguments: [node] };
    return item;
  }
}
