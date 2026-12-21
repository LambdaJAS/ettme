// The sidebar list of saved walkthroughs; click one to replay it without an agent.
import * as path from 'path';
import * as vscode from 'vscode';
import { saved } from './format';

export class Library implements vscode.TreeDataProvider<vscode.TreeItem> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly roots: () => string[]) {}

  refresh(): void {
    // The sidebar words itself differently once there is something to replay.
    vscode.commands.executeCommand('setContext', 'ettme.hasSaved', this.getChildren().length > 0);
    this.changed.fire();
  }

  getChildren(): vscode.TreeItem[] {
    return this.roots().flatMap((root) =>
      saved(root).map(({ folder, title }) => {
        const item = new vscode.TreeItem(title);
        item.description = path.basename(folder);
        item.iconPath = new vscode.ThemeIcon('history');
        item.contextValue = 'walkthrough';
        item.command = { command: 'ettme.replay', title: 'Replay', arguments: [folder, root] };
        return item;
      })
    );
  }

  getTreeItem(item: vscode.TreeItem): vscode.TreeItem {
    return item;
  }
}
