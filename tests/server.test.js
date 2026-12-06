import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createAppServer,
  parseEnvContent,
  resolveStaticPath,
} from '../server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('parseEnvContent parses quoted and unquoted entries and skips comments', () => {
  const parsed = parseEnvContent(`
    # Comment
    PORT=3005
    SUPABASE_URL="https://abc.supabase.co"
    SUPABASE_ANON_KEY='anon-key-123'
  `);
  assert.equal(parsed.PORT, '3005');
  assert.equal(parsed.SUPABASE_URL, 'https://abc.supabase.co');
  assert.equal(parsed.SUPABASE_ANON_KEY, 'anon-key-123');
});

test('resolveStaticPath blocks sensitive files and path traversal', () => {
  assert.equal(resolveStaticPath('/.env', rootDir), null);
  assert.equal(resolveStaticPath('/server.js', rootDir), null);
  assert.equal(resolveStaticPath('/supabase/schema.sql', rootDir), null);
  assert.equal(resolveStaticPath('/../package.json', rootDir), null);
  assert.ok(resolveStaticPath('/', rootDir).endsWith('index.html'));
  assert.ok(resolveStaticPath('/track', rootDir).endsWith('track.html'));
  assert.ok(resolveStaticPath('/admin/login', rootDir).endsWith(path.join('admin', 'login.html')));
  assert.ok(resolveStaticPath('/admin/dashboard', rootDir).endsWith(path.join('admin', 'dashboard.html')));
});

test('HTTP server serves pages, security headers, and safe /env.js without service_role', async () => {
  const server = createAppServer({
    rootDir,
    getConfig: () => ({
      port: 0,
      supabaseUrl: 'https://demo.supabase.co',
      supabaseAnonKey: 'public-anon-key',
      serviceRoleKey: 'SECRET_SHOULD_NEVER_APPEAR',
    }),
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(homeRes.headers.get('x-frame-options'), 'DENY');
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /Track your order\./);

    const envRes = await fetch(`${baseUrl}/env.js`);
    assert.equal(envRes.status, 200);
    const envJs = await envRes.text();
    assert.match(envJs, /https:\/\/demo\.supabase\.co/);
    assert.match(envJs, /public-anon-key/);
    assert.doesNotMatch(envJs, /SECRET_SHOULD_NEVER_APPEAR/);

    const blockedRes = await fetch(`${baseUrl}/supabase/schema.sql`);
    assert.equal(blockedRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
