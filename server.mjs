import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { stat, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { makeSeed, migrateState, readState, applyAction, QueueError } from './model.mjs';

const project = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(project, 'public');
const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.ico':'image/x-icon', '.woff':'font/woff', '.woff2':'font/woff2'
};

function writeState(file, next) {
  mkdirSync(path.dirname(file), {recursive:true});
  const tmp = file + '.' + randomUUID() + '.tmp';
  writeFileSync(tmp, JSON.stringify(next), {encoding:'utf8', mode:0o600});
  renameSync(tmp, file);
}

async function parseBody(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new QueueError('Ожидается запрос в формате JSON.',415);
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 100000) throw new QueueError('Запрос слишком большой.',413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new QueueError('Ошибка в формате запроса.',400);
  }
}

function json(res, status, result) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(result));
}

export function createQueueServer({dataFile = process.env.DATA_FILE || path.join(project, 'data', 'queue.json')} = {}) {
  const file = path.resolve(dataFile);
  let state;
  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    state = migrateState(saved);
    if (state !== saved) writeState(file,state);
  } else {
    state = makeSeed();
    writeState(file, state);
  }
  return http.createServer(async (req,res) => {
    try {
      const url = new URL(req.url,'http://localhost');
      if (url.pathname === '/api/state' && req.method === 'GET') return json(res,200,readState(state));
      if (url.pathname === '/api/action' && req.method === 'POST') {
        const action = await parseBody(req);
        // Keep validation and the atomic replacement together so concurrent requests see the latest queue.
        const next = applyAction(state,action);
        writeState(file,next);
        state = next;
        return json(res,200,readState(state));
      }
      if (url.pathname.startsWith('/api/')) return json(res,404,{error:'Метод API не найден.'});
      if (!['GET','HEAD'].includes(req.method)) return json(res,405,{error:'Метод запроса не поддерживается.'});
      const pathname = decodeURIComponent(url.pathname);
      const filename = path.resolve(publicDir,'.' + (pathname === '/' ? '/index.html' : pathname));
      if (!filename.startsWith(publicDir + path.sep) || pathname.split('/').some(s => s.startsWith('.'))) throw new QueueError('Файл не найден.',404);
      const info = await stat(filename);
      if (!info.isFile()) throw new QueueError('Файл не найден.',404);
      const body = req.method === 'GET' ? await readFile(filename) : undefined;
      res.writeHead(200, {
        'Content-Type':types[path.extname(filename)] || 'application/octet-stream',
        'Content-Length':info.size,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'
      });
      res.end(body);
    } catch (error) {
      if (error instanceof QueueError) return json(res,error.status,{error:error.message});
      if (error instanceof URIError) return json(res,400,{error:'Некорректный адрес.'});
      if (['ENOTDIR','ENOENT'].includes(error.code)) return json(res,404,{error:'Файл не найден.'});
      console.error(error);
      if (!res.headersSent) json(res,500,{error:'Не удалось сохранить или прочитать данные.'});
      else res.end();
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = createQueueServer();
  server.once('error', error => {
    console.error(error.code === 'EADDRINUSE' ? 'Порт ' + port + ' уже занят. Укажите свободный порт через PORT.' : error.message);
    process.exitCode = 1;
  });
  server.listen(port,host,() => console.log('Умная очередь — http://' + host + ':' + server.address().port));
}
