import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

const root = resolve('dist');
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
const port = Number(process.env.PORT ?? 4192);
const host = process.env.BIND_HOST ?? '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口无效');

createServer(async (request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const url = new URL(request.url, 'http://localhost');
  const route = url.pathname === '/' ? '/web/index.html' : url.pathname;
  const match = route.match(/^\/(?:web|src)\/(?:[\w-]+\/)*[\w-]+\.(html|js|css)$/u);
  const path = resolve(root, `.${route}`);
  if (!match || !path.startsWith(root + sep)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const bytes = await readFile(path);
    response.writeHead(200, {
      'Content-Type': `${mime[match[1]]}; charset=utf-8`,
      'Content-Length': bytes.length,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; media-src 'self' blob:; img-src 'self' blob:; style-src 'self'; object-src 'none'; base-uri 'none'",
    }).end(request.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
}).listen(port, host, () => console.log(`http://${host}:${port}`));
