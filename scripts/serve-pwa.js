'use strict';

const path = require('path');
const { createServer } = require('../src/backend/server.js');

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8080);
const distDir = path.resolve(__dirname, '..', 'dist');

const server = createServer({ rootDir: distDir });
server.listen(port, host, () => {
  console.log(`PWA preview доступен по адресу http://${host}:${port}`);
});
