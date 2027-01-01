'use strict';

const assert = require('assert');
const http = require('http');
const path = require('path');
const { createServer } = require('../src/backend/server.js');

function request(server, options = {}) {
  const address = server.address();

  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: address.port,
      path: options.path || '/',
      method: options.method || 'GET'
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8')
        });
      });
    });

    req.on('error', reject);
    req.end();
  });
}

async function run() {
  const distDir = path.resolve(__dirname, '..', 'dist');
  const server = createServer({ rootDir: distDir });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const root = await request(server);
    assert.strictEqual(root.statusCode, 200);
    assert.match(root.headers['content-type'], /^text\/html/);
    assert.match(root.body, /Smart Robot Vision/);

    const module = await request(server, { path: '/app.js' });
    assert.strictEqual(module.statusCode, 200);
    assert.match(module.headers['content-type'], /^text\/javascript/);

    const manifest = await request(server, { path: '/manifest.webmanifest' });
    assert.strictEqual(manifest.statusCode, 200);
    assert.match(manifest.headers['content-type'], /^application\/manifest\+json/);
    assert.strictEqual(JSON.parse(manifest.body).display, 'standalone');

    const worker = await request(server, { path: '/service-worker.js' });
    assert.strictEqual(worker.statusCode, 200);

    const icon = await request(server, { path: '/icons/icon-192.png' });
    assert.strictEqual(icon.statusCode, 200);
    assert.match(icon.headers['content-type'], /^image\/png/);

    const head = await request(server, { path: '/index.html', method: 'HEAD' });
    assert.strictEqual(head.statusCode, 200);
    assert.strictEqual(head.body, '');

    const missing = await request(server, { path: '/missing.file' });
    assert.strictEqual(missing.statusCode, 404);

    const method = await request(server, { path: '/', method: 'POST' });
    assert.strictEqual(method.statusCode, 405);
    assert.strictEqual(method.headers.allow, 'GET, HEAD');

    const traversal = await request(server, { path: '/%2e%2e/package.json' });
    assert.strictEqual(traversal.statusCode, 403);

    console.log('Server tests passed.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
