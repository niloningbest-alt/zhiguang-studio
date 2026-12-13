import { resolve } from 'node:path'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { openStore, rejected } from './store.mjs'

const host = '127.0.0.1'
const defaultDb = fileURLToPath(new URL('../../zhiguang-data/studio.sqlite', import.meta.url))
// Compare the installation and its data location without exposing either path to a client.
export function workspaceId(dbPath=defaultDb){
  return createHash('sha256').update(JSON.stringify([import.meta.url,resolve(dbPath)])).digest('hex')
}
const limit = 32 * 1024
const security = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    "connect-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self' data:", "media-src 'self' data: blob:"
  ].join('; ')
}

// Local single-owner mode. The signing key lives only for this process and listener.
function sessions(port) {
  const key = randomBytes(32)
  const prefix = 'zg_' + port + '='
  const lifetime = 12 * 60 * 60
  const sign = nonce => createHmac('sha256', key).update(nonce).digest('base64url')
  return {
    issue() {
      const nonce = Date.now() + '.' + randomBytes(16).toString('base64url')
      return prefix + nonce + '.' + sign(nonce) + '; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=' + lifetime
    },
    valid(cookie = '') {
      const tokens = cookie.split(/;\s*/).filter(pair => pair.startsWith(prefix))
      if (tokens.length !== 1) return false
      const token = tokens[0].slice(prefix.length)
      if (!/^\d{13}\.[\w-]{22}\.[\w-]{43}$/.test(token)) return false
      const [time, salt, mac] = token.split('.')
      const age = Date.now() - Number(time)
      return age >= 0 && age < lifetime * 1000 &&
        timingSafeEqual(Buffer.from(mac), Buffer.from(sign(time + '.' + salt)))
    }
  }
}

function send(res, status, type, data) {
  res.writeHead(status, { ...security, 'Content-Type': type + '; charset=utf-8' })
  res.end(data)
}

function reply(res, { http, body }) {
  send(res, http, 'application/json', JSON.stringify(body))
}

async function acceptCommand(req, res, store, media, studio=false) {
  if (!/^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/i.test(req.headers['content-type'] ?? '') ||
      req.headers['content-encoding'] !== undefined)
    return reply(res, rejected(415, 'CONTENT_TYPE', '操作需要 UTF-8 JSON', '请从本机工作台提交。'))

  const chunks = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > (studio ? 256 * 1024 : limit)) {
      res.setHeader('Connection', 'close')
      req.resume()
      return reply(res, rejected(413, 'TOO_LARGE', '提交内容过长', '请缩短文本后重试。'))
    }
    chunks.push(chunk)
  }
  let command
  try {
    command = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    return reply(res, rejected(400, 'BAD_JSON', '无法读取提交内容', '请检查 JSON 格式。'))
  }
  if(studio && command?.operation !== 'Studio')
    return reply(res,rejected(400,'INVALID','仅接受创作操作','请从创作工作台提交。'))
  const result=store.execute(command)
  reply(res,result)
  if(result.http===200&&!result.replayed)media?.wake(command)
}

export async function createStudio({ dbPath = defaultDb, port = 47831, engine, page, mediaOptions } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('本机端口无效')
  const media=engine?null:await (await import('./media-http.mjs')).nativeMedia(dbPath,await import('./engine.mjs'),mediaOptions)
  engine ??= media.engine
  page ??= (await import('../ui/page.mjs')).page
  const html = Buffer.from(page())
  let store, url, authority, session

  async function route(req, res) {
    const { method, headers } = req
    const [path, query = ''] = req.url.split(/\?(.*)/s)
    const api = path.startsWith('/api/')
    const site = headers['sec-fetch-site']
    if (req.socket.remoteAddress !== host || headers.host !== authority ||
        req.headersDistinct.host?.length !== 1 ||
        (headers.origin !== undefined && headers.origin !== url) ||
        (method === 'POST' && headers.origin !== url) ||
        (api && site && site !== 'same-origin' && site !== 'none')) {
      return reply(res, rejected(403, 'ORIGIN', '仅允许本机同源访问', '请从本机工作台重新打开。'))
    }
    if (api && !session.valid(headers.cookie))
      return reply(res, rejected(401, 'SESSION_REQUIRED', '本机会话已失效', '请刷新页面重新连接。'))
    if(media&&/^\/api\/(?:kit|original|raw|media)(?:\/|$)/.test(path))return media.route(req,res,path,query,store,security,reply)
    if (method === 'POST' && path === '/api/command') return acceptCommand(req, res, store, media)
    if (method === 'POST' && path === '/api/studio') return acceptCommand(req, res, store, media, true)
    if (method !== 'GET' || path === '/api/command')
      return reply(res, rejected(405, 'METHOD', '请求方式不支持', '请检查请求方式。'))

    if (path === '/') {
      res.setHeader('X-ZG-Workspace',workspaceId(dbPath))
      res.setHeader('Set-Cookie', session.issue())
      return send(res, 200, 'text/html', html)
    }
    if (path === '/api/state') {
      const cursors = new URLSearchParams(query).getAll('after')
      const after = cursors.length ? Number(cursors[0]) : undefined
      if (cursors.length > 1 || (cursors.length && (!/^\d+$/.test(cursors[0]) || !Number.isSafeInteger(after))))
        return reply(res, rejected(400, 'CURSOR', '事件序号无效', '请刷新并读取完整进度。'))
      const data = store.snapshot(after)
      return send(res, data === undefined ? 204 : 200, 'application/json', data)
    }

    // Literal browser module names only. No filesystem root, server code or test files.
    if (path === '/contracts/c1.mjs' || /^\/ui\/(?!page\.mjs$)[\w-]+\.(mjs|css)$/.test(path) ||
        /^\/(?:adapters\/)?catalog\/(?:view\.(?:mjs|css)|index\.mjs)$/.test(path)) {
      try {
        const file = await readFile(new URL('..' + path, import.meta.url))
        return send(res, 200, path.endsWith('.css') ? 'text/css' : 'text/javascript', file)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }
    reply(res, rejected(404, 'NOT_FOUND', '找不到请求内容', '请从工作台首页进入。'))
  }

  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    route(req, res).catch(() => {
      if (!res.headersSent && !res.destroyed)
        reply(res, rejected(500, 'INTERNAL', '本机服务暂时无法处理', '请刷新核对结果后，用原操作编号重试。'))
      else res.destroy()
    })
  })
  try {
    server.listen(port, host)
    await once(server, 'listening')
    // Acquire the listener before creating, upgrading or pausing any database.
    store = openStore(dbPath, engine)
    const actual = server.address().port
    authority = host + ':' + actual
    url = 'http://' + authority
    session = sessions(actual)
    media?.start(store)
  } catch (error) {
    if(server.listening) server.close()
    await media?.close()
    store?.close()
    throw error
  }

  let closing
  return {
    url,
    close() {
      closing ??= new Promise(resolve => server.close(resolve)).then(()=>media?.close()).finally(() => store.close())
      return closing
    }
  }
}

if (import.meta.main) {
  try {
    const studio = await createStudio({ port: Number(process.argv[2] ?? 47831) })
    console.log('织光 Studio 本机离线演练　' + studio.url)
    process.once('SIGINT', studio.close)
    process.once('SIGTERM', studio.close)
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? '端口已占用，请检查工作台是否已经启动。'
      : '工作台启动失败，请检查程序文件、端口及本机数据目录。')
    process.exitCode = 1
  }
}
