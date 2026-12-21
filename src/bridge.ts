// A local HTTP endpoint through which the MCP server reaches this window.
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { Request, WindowEntry, windowsDir } from './registry';

export type Handler = (request: Request) => Promise<unknown>;

export function startBridge(handle: Handler) {
  const token = crypto.randomBytes(24).toString('hex');
  const file = path.join(windowsDir(), `${process.pid}.json`);
  // Requests are handled one at a time, so parallel chapter writers cannot interleave.
  let queue: Promise<unknown> = Promise.resolve();

  const server = http.createServer((req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${token}`) return reply(401, { error: 'Unauthorized' });

    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      queue = queue.then(async () => {
        try {
          const request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Request;
          reply(200, { result: await handle(request) });
        } catch (error) {
          reply(400, { error: (error as Error).message });
        }
      });
    });
  });

  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number };
    fs.mkdirSync(windowsDir(), { recursive: true, mode: 0o700 });
    const entry: WindowEntry = { port, token };
    fs.writeFileSync(file, JSON.stringify(entry), { mode: 0o600 });
  });

  return {
    dispose: () => {
      server.close();
      fs.rmSync(file, { force: true });
    },
  };
}
