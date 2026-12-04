const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { CLASSES, CLASS_ORDER, CLASS_FAMILY } = require('./data.js');
const rules = require('./js/visual-rules.js');

const endpoint = '/api/visual-config';
const catalog = rules.catalog(CLASS_ORDER, CLASSES);
const configDir = path.join(__dirname, 'config');
const maxBytes = 128 * 1024;
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const bindHosts = new Set(['localhost', '127.0.0.1', '::1']);
const etagFor = contents => '"' + createHash('sha256').update(contents).digest('hex') + '"';

function respond(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function currentFile(file) {
  if (fs.realpathSync(configDir) !== configDir || !fs.lstatSync(file).isFile()) {
    throw new Error('配置路径无效');
  }
  const contents = fs.readFileSync(file, 'utf8');
  return { contents, etag: etagFor(contents) };
}

async function handleConfig(req, res, pathname, host) {
  if (pathname !== endpoint && !pathname.startsWith(endpoint + '/')) return false;
  const port = req.socket.localPort;
  const allowedHosts = ['localhost', '127.0.0.1', '[::1]'].map(name => name + ':' + port);
  if (port === 80) allowedHosts.push('localhost', '127.0.0.1', '[::1]');
  if (!bindHosts.has(host) || !loopback.has(req.socket.remoteAddress) || !allowedHosts.includes(req.headers.host)) {
    respond(res, 404, { error: '外观配置服务仅在本机开放。' });
    return true;
  }
  if (pathname === endpoint && req.method === 'GET') {
    respond(res, 200, { enabled: true });
    return true;
  }

  const type = pathname.slice(endpoint.length + 1);
  if (!Object.hasOwn(rules.files, type)) {
    respond(res, 404, { error: '配置不存在。' });
    return true;
  }
  const file = path.join(configDir, rules.files[type]);
  try {
    if (req.method === 'GET') {
      const { contents, etag } = currentFile(file);
      const data = rules.read(type, JSON.parse(contents.replace(/^\uFEFF/, '')), catalog, CLASS_FAMILY);
      respond(res, 200, data, { ETag: etag });
    } else if (req.method !== 'PUT') {
      respond(res, 405, { error: '请求方法无效。' }, { Allow: 'GET, PUT' });
    } else if (req.headers.origin !== 'http://' + req.headers.host) {
      respond(res, 403, { error: '请在本地编辑页面提交。' });
    } else if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
      respond(res, 415, { error: '配置应为 JSON。' });
    } else if (!req.headers['if-match']) {
      respond(res, 428, { error: '请先读取配置文件版本。' });
    } else {
      await save(req, res, file, type);
    }
  } catch (error) {
    respond(res, 500, { error: '配置文件操作失败。' });
    console.error('外观配置文件操作失败', rules.files[type], error);
  }
  return true;
}

async function save(req, res, file, type) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= maxBytes) chunks.push(chunk);
  }
  if (size > maxBytes) return respond(res, 413, { error: '配置文件过大。' });
  let data;
  try {
    data = rules.validate(type, JSON.parse(Buffer.concat(chunks).toString('utf8')), catalog, CLASS_FAMILY);
  } catch (error) {
    return respond(res, 422, { error: error.message });
  }
  const current = currentFile(file);
  if (current.etag !== req.headers['if-match']) {
    return respond(res, 412, { error: '文件已更新。草稿仍在，可先查看文件中的最新配置。' });
  }
  const contents = JSON.stringify(data, null, 2) + '\n';
  const tmp = path.join(configDir, '.' + rules.files[type] + '.' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(tmp, contents, { flag: 'wx' });
    if (currentFile(file).etag !== current.etag) {
      return respond(res, 412, { error: '文件已更新。草稿仍在，可先查看文件中的最新配置。' });
    }
    fs.renameSync(tmp, file);
    respond(res, 200, data, { ETag: etagFor(contents) });
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

module.exports = { handleConfig };
