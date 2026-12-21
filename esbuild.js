// Bundles the extension and the MCP server. --production minifies and collects dependency licences.
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const production = process.argv.includes('--production');

const options = {
  entryPoints: { extension: 'src/extension.ts', server: 'src/mcp.ts' },
  outdir: 'out',
  bundle: true,
  platform: 'node',
  target: 'node18',
  external: ['vscode'],
  minify: production,
  metafile: true,
  logLevel: 'warning',
};

/** The licences of every package that ends up inside the bundles must ship with them. */
function writeNotices(metafile) {
  const packages = new Set();
  for (const input of Object.keys(metafile.inputs)) {
    const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (match) packages.add(match[1]);
  }
  const notices = [...packages].sort().map((directory) => {
    const { name, version, license } = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    const file = fs.readdirSync(directory).find((entry) => /^licen[cs]e/i.test(entry));
    const text = file ? fs.readFileSync(path.join(directory, file), 'utf8').trim() : `Licence: ${license}`;
    return `## ${name} ${version}\n\n${text}\n`;
  });
  fs.writeFileSync('out/THIRD_PARTY_NOTICES.txt', notices.join('\n'));
}

async function main() {
  if (process.argv.includes('--watch')) return (await esbuild.context(options)).watch();
  fs.rmSync('out', { recursive: true, force: true });
  const { metafile } = await esbuild.build(options);
  if (production) writeNotices(metafile);
}

main().catch(() => process.exit(1));
