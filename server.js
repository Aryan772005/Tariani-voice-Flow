import 'dotenv/config'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleGeminiApi } from './server/gemini-api.js'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))
const distDirectory = resolve(projectRoot, 'dist')
const mimeTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.zip', 'application/zip'],
])

function setSecurityHeaders(response) {
  response.setHeader('Cross-Origin-Embedder-Policy', 'credentialless')
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.setHeader('X-Content-Type-Options', 'nosniff')
}

async function serveStatic(request, response) {
  if (!['GET', 'HEAD'].includes(request.method || '')) {
    response.writeHead(405, { Allow: 'GET, HEAD' })
    response.end('Method not allowed.')
    return
  }

  let pathname
  try {
    pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname)
  } catch {
    response.writeHead(400)
    response.end('Invalid URL.')
    return
  }

  let filePath = resolve(distDirectory, `.${pathname}`)
  if (filePath !== distDirectory && !filePath.startsWith(`${distDirectory}${sep}`)) {
    response.writeHead(404)
    response.end('Not found.')
    return
  }

  try {
    let fileInfo = await stat(filePath)
    if (fileInfo.isDirectory()) {
      filePath = resolve(filePath, 'index.html')
      fileInfo = await stat(filePath)
    }
    if (!fileInfo.isFile()) throw new Error('Not a file.')
  } catch {
    if (extname(pathname)) {
      response.writeHead(404)
      response.end('Not found.')
      return
    }
    filePath = resolve(distDirectory, 'index.html')
    try {
      await stat(filePath)
    } catch {
      response.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Production build not found. Run npm run build first.')
      return
    }
  }

  const extension = extname(filePath).toLowerCase()
  setSecurityHeaders(response)
  response.setHeader('Cache-Control', extension === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable')
  response.setHeader('Content-Length', (await stat(filePath)).size)
  response.setHeader('Content-Type', mimeTypes.get(extension) || 'application/octet-stream')
  response.writeHead(200)
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  createReadStream(filePath).on('error', (error) => {
    console.error(`Static file read failed: ${error.message}`)
    if (!response.headersSent) response.writeHead(500)
    response.end()
  }).pipe(response)
}

const port = Number.parseInt(process.env.PORT || '3000', 10)
const host = process.env.HOST || '127.0.0.1'
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.')
}

const server = createServer(async (request, response) => {
  if (await handleGeminiApi(request, response)) return
  await serveStatic(request, response)
})

server.requestTimeout = 95000
server.headersTimeout = 96000
server.listen(port, host, () => {
  console.log(`Tariani Voice is listening on http://${host}:${port}`)
})
