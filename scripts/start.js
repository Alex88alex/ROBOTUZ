'use strict';

const path = require('path');
const { spawnSync } = require('child_process');
const { createServer } = require('../src/backend/server.js');

const projectRoot = path.resolve(__dirname, '..');
const buildScript = path.join(__dirname, 'build-pwa.js');
const distDir = path.join(projectRoot, 'dist');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8080);

const build = spawnSync(process.execPath, [buildScript], { stdio: 'inherit' });
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status || 1);

const server = createServer({ rootDir: distDir });
server.listen(port, host, () => {
  console.log(`Smart Robot PWA доступен по адресу http://${host}:${port}`);
});
