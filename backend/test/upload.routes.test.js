import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PassThrough } from 'node:stream';
import { handleMultipartUpload, uploadRouter } from '../src/routes/upload.routes.js';
import { multipartUpload } from '../src/middleware/upload.middleware.js';
import { MAX_UPLOAD_BYTES } from '../src/services/upload.service.js';

test('upload router does not expose direct presigned uploads', () => {
  const routes = uploadRouter.stack.map((layer) => layer.route?.path).filter(Boolean);

  assert.deepEqual(routes, ['/multipart']);
});

test('multipart uploads accept 25 MB and reject larger files', async () => {
  const parse = (size) => new Promise((resolve, reject) => {
    const request = new PassThrough();
    request.method = 'POST';
    request.headers = { 'content-type': 'multipart/form-data; boundary=test', 'transfer-encoding': 'chunked' };
    multipartUpload(request, {}, (error) => error ? reject(error) : resolve(request.files));
    request.write('--test\r\nContent-Disposition: form-data; name="files"; filename="test.pdf"\r\nContent-Type: application/pdf\r\n\r\n');
    request.write(Buffer.alloc(size));
    request.end('\r\n--test--\r\n');
  });

  const files = await parse(MAX_UPLOAD_BYTES);
  assert.equal(files[0].size, MAX_UPLOAD_BYTES);
  await assert.rejects(parse(MAX_UPLOAD_BYTES + 2), { code: 'LIMIT_FILE_SIZE' });
});

test('upload concurrency is limited and aborted requests release capacity', async () => {
  const request = () => {
    const stream = new PassThrough();
    stream.method = 'POST';
    stream.headers = { 'content-type': 'multipart/form-data; boundary=test', 'transfer-encoding': 'chunked' };
    return stream;
  };
  const response = () => ({ statusCode: 200, set() { return this; }, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } });
  const first = request();
  const second = request();
  const firstResult = handleMultipartUpload(first, response());
  const secondResult = handleMultipartUpload(second, response());
  const denied = response();
  await handleMultipartUpload(request(), denied);
  assert.equal(denied.statusCode, 429);
  first.emit('aborted');
  second.emit('aborted');
  await Promise.all([assert.rejects(firstResult, /aborted/), assert.rejects(secondResult, /aborted/)]);
  const next = request();
  const nextResult = handleMultipartUpload(next, response());
  next.emit('aborted');
  await assert.rejects(nextResult, /aborted/);
});
