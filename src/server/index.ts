import { createServer, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { basename, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ClueIndex, normalizeAnswer } from './clues.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const datasetDirectory = process.env.CLUE_DATA_DIR
  ? resolve(process.env.CLUE_DATA_DIR)
  : resolve(root, 'data');
const samplePath = process.env.CLUE_SAMPLE_PATH
  ? resolve(process.env.CLUE_SAMPLE_PATH)
  : resolve(root, 'examples/Creative Cloud Add-Ons v03.TXT');
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.');

const index = await ClueIndex.open(resolve(root, '.cache/clues.sqlite'), [
  resolve(datasetDirectory, 'crossword-data.jsonl'),
  resolve(datasetDirectory, 'mini-data.jsonl'),
]);
const dist = resolve(root, 'dist');
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  try {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      json(response, 405, { error: 'Method not allowed.' });
      return;
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/api/status') {
      json(response, 200, index.stats);
      return;
    }
    if (url.pathname === '/api/clues') {
      const raw = url.searchParams.get('answer') ?? '';
      const answer = normalizeAnswer(raw);
      if (!answer || raw.length > 200) {
        json(response, 400, { error: 'Provide an answer of up to 200 characters.' });
        return;
      }
      json(response, 200, { answer, suggestions: index.lookup(answer) });
      return;
    }
    if (url.pathname === '/api/sample') {
      json(response, 200, { filename: basename(samplePath), source: await readFile(samplePath, 'utf8') });
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      json(response, 404, { error: 'Unknown API route.' });
      return;
    }
    const path = resolve(dist, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`);
    if (!path.startsWith(dist + sep)) {
      json(response, 403, { error: 'Path is outside the application.' });
      return;
    }
    try {
      const body = await readFile(path);
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        json(response, 404, { error: 'File not found. Run npm run build to serve the app, or npm run dev for development.' });
      } else {
        throw error;
      }
    }
  } catch (error) {
    console.error(error);
    json(response, 500, { error: 'The local server could not complete this request. Check the server terminal for details.' });
  }
});
server.on('error', error => {
  console.error(error);
  index.close();
  process.exitCode = 1;
});
server.listen(port, host, () => {
  const displayHost = host.includes(':') ? `[${host}]` : host;
  console.log(`ClueWriter: http://${displayHost}:${port}`);
  console.log(`${index.stats.indexed.toLocaleString()} clue records ready (${index.stats.answers.toLocaleString()} answers).`);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => {
    index.close();
    process.exit(0);
  }));
}
