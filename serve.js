#!/usr/bin/env node
/* ==========================================================
   零依赖静态服务器
   ----------------------------------------------------------
   3D 版用了 ES module + importmap，浏览器不允许 file:// 页面
   加载模块（会按跨源直接拦掉），所以必须走 http。
   用法：
     node serve.js            # 默认 127.0.0.1:8123
     node serve.js 8080       # 换端口
     node serve.js 8080 0.0.0.0   # 允许同网段的手机访问
   ========================================================== */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { handleConfig } = require('./config-api.cjs');

const ROOT = __dirname;
const PORT = Number(process.argv[2] || process.env.PORT || 8123);
const HOST = process.argv[3] || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

function send(res, code, body, type) {
  res.writeHead(code, {
    'Content-Type': type || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch (e) {
    return send(res, 400, 'Bad Request');
  }
  if (await handleConfig(req, res, pathname, HOST)) return;
  if (pathname.endsWith('/')) pathname += 'index.html';

  const file = path.resolve(ROOT, '.' + pathname);
  // 防目录穿越：只能读项目目录里的文件
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    return send(res, 403, 'Forbidden');
  }

  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not Found: ' + pathname);
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
  });
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用，换一个：node serve.js ${PORT + 1}`);
  } else {
    console.error('启动失败：', err.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log('阿拉希 3D 版已启动：');
  console.log(`  http://${shown}:${PORT}/`);
  console.log('按 Ctrl+C 停止。');
});
