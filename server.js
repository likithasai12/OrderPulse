import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const CLEAN_ROUTE_MAP = new Map([
  ['/', 'index.html'],
  ['/home', 'index.html'],
  ['/track', 'track.html'],
  ['/admin', 'admin/login.html'],
  ['/admin/login', 'admin/login.html'],
  ['/admin/dashboard', 'admin/dashboard.html'],
]);

/**
 * Parse .env file contents into a plain key-value map without mutating process.env.
 */
export function parseEnvContent(content) {
  const result = {};
  if (!content) return result;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    result[key] = value;
  }

  return result;
}

/**
 * Load public runtime configuration from .env files and environment variables.
 * Never exposes service-role keys.
 */
export function loadPublicConfig(rootDir = __dirname) {
  const envData = {};
  for (const fileName of ['.env', '.env.local']) {
    const filePath = path.join(rootDir, fileName);
    if (fs.existsSync(filePath)) {
      Object.assign(envData, parseEnvContent(fs.readFileSync(filePath, 'utf8')));
    }
  }

  const supabaseUrl = process.env.SUPABASE_URL || envData.SUPABASE_URL || '';
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || envData.SUPABASE_ANON_KEY || '';
  const port = Number(process.env.PORT || envData.PORT || 3000);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    supabaseUrl: supabaseUrl.trim(),
    supabaseAnonKey: supabaseAnonKey.trim(),
  };
}

/**
 * Resolve a request URL path safely within rootDir.
 */
export function resolveStaticPath(urlPath, rootDir = __dirname) {
  const cleanPath = (urlPath || '/').split('?')[0].split('#')[0];
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(cleanPath);
  } catch {
    return null;
  }

  const mappedFile = CLEAN_ROUTE_MAP.get(decodedPath);
  const relativeTarget = mappedFile || decodedPath.replace(/^\/+/, '');

  // Block hidden files, server source, .env, tests, and supabase SQL scripts from HTTP access
  const normalizedSegments = relativeTarget.split(/[\\/]+/).filter(Boolean);
  if (normalizedSegments.length === 0) {
    return path.join(rootDir, 'index.html');
  }

  const firstSegment = normalizedSegments[0];
  if (
    firstSegment.startsWith('.') ||
    ['server.js', 'package.json', 'package-lock.json', 'tests', 'supabase', 'README.md'].includes(firstSegment)
  ) {
    return null;
  }

  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, relativeTarget);

  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    return null;
  }

  return resolvedTarget;
}

export function createAppServer({ rootDir = __dirname, getConfig } = {}) {
  const resolveConfig = getConfig || (() => loadPublicConfig(rootDir));

  return http.createServer((req, res) => {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const requestPath = (req.url || '/').split('?')[0];

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');

    if (requestPath === '/env.js') {
      const cfg = resolveConfig();
      const payload = `window.__ORDERPULSE_ENV__ = ${JSON.stringify({
        supabaseUrl: cfg.supabaseUrl,
        supabaseAnonKey: cfg.supabaseAnonKey,
      })};\n`;
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(method === 'HEAD' ? undefined : payload);
      return;
    }

    const filePath = resolveStaticPath(requestPath, rootDir);
    if (!filePath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    fs.stat(filePath, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      });

      if (method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('Internal server error');
      });
      stream.pipe(res);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const cfg = loadPublicConfig(__dirname);
  const server = createAppServer({ rootDir: __dirname });
  server.listen(cfg.port, () => {
    console.log(`OrderPulse server running at http://localhost:${cfg.port}`);
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || cfg.supabaseUrl.includes('your-orderpulse-project-id')) {
      console.log('Note: Supabase credentials are not configured yet. Copy .env.example to .env and add your OrderPulse SUPABASE_URL and SUPABASE_ANON_KEY.');
    }
  });
}
