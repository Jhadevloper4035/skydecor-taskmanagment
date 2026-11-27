import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PassThrough } from 'node:stream';
import { handleMultipartUpload, uploadRouter } from '../src/routes/upload.routes.js';

test('upload router does not expose direct presigned uploads', () => {
  const routes = uploadRouter.stack.map((layer) => layer.route?.path).filter(Boolean);

  assert.deepEqual(routes, ['/multipart']);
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
