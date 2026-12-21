# ettme

Ask your AI agent for a walkthrough and read it inside VS Code.

ettme opens the right file, highlights the section and shows the explanation beneath it. **Next** and **Back** move through the story, across files.

![ettme highlighting code and explaining it, step by step](media/demo.gif)

- "Walk me through how login works."
- "Walk me through what you just changed."

## Features

- The current section is highlighted and the rest of the file fades.
- A sidebar outlines the chapters and steps; click any step to jump to it.
- You choose the detail: brief, standard, deep dive, or levels you define.
- A settings page for levels, card style and colors, with a live preview.
- Walkthroughs are saved in your project and can be replayed without an agent.
- If the code has changed since, the affected steps are marked as out of date.
- No API keys. Your own agent writes the explanations.

## Requirements

- VS Code 1.90 or later
- [Node.js](https://nodejs.org) 18 or later
- An AI agent that supports MCP

## Setup

1. Install ettme and open your project.
2. Open the ettme sidebar and click **Copy MCP config** under **Settings and Connections**.
3. Paste it to your agent and ask it to add the server.

For Claude Code you can instead run:

```sh
claude mcp add ettme -- node ~/.ettme/mcp.js
```

Then ask: *"Use ettme to walk me through how X works."*

| Key | Action |
| --- | --- |
| `Alt+]` | Next step |
| `Alt+[` | Previous step |
| `Esc` | End the walkthrough |

## Settings

Click **Open Settings** in the ettme sidebar, or run **ettme: Settings**. Changes are previewed as you make them and take effect when you click **Apply**.

- **Card style:** Plain, Outline or Print, each with its own layout and color.
- **Color and highlight:** preset or custom colors, the highlight bar, and how much the other code fades.
- **Detail levels:** add, edit or delete levels, with your own instructions to the agent.

## Where things live

- `.ettme/walkthroughs/` in your project holds saved walkthroughs. ettme adds a `.gitignore` there; delete it if you want to commit them. The folder is hidden from VS Code's Explorer and search; to show it, set `"files.exclude": { "**/.ettme": false }`.
- `~/.ettme/` holds the MCP server script and a small file for each open window.

## Privacy and security

ettme collects no data and calls no model. The agent talks to VS Code over a local connection on `127.0.0.1`, protected by a token. Links, images and HTML in walkthrough text are not rendered as such. Your agent handles your code under its own terms.

## Troubleshooting

- **The agent cannot start the server:** agents do not always see your shell's `PATH`, especially with nvm. Replace `node` in the config with the output of `which node` (Windows: `where node`).
- **"No VS Code window with ettme is running":** open VS Code, then ask again.

## Development

```sh
npm install
npm test          # build, then run the end-to-end test
npm run package   # build a .vsix
npm run install:local   # build and install it into VS Code
```

Press `F5` in VS Code to try your changes.

To release, update `CHANGELOG.md`, then run `npm version patch` (or `minor`) and `git push --follow-tags`. GitHub Actions tests, packages and publishes it.

## License

[MIT](LICENSE)
