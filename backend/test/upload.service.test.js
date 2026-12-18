import assert from 'node:assert/strict';
import { test } from 'node:test';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { env } from '../src/config/env.js';
import { MAX_UPLOAD_BYTES, createAttachmentToken, detectUploadType, trustedAttachment, uploadMultipartFiles } from '../src/services/upload.service.js';
import { scanUpload } from '../src/services/malware-scan.service.js';

async function scanner(reply) {
  const original = net.createConnection;
  net.createConnection = () => {
    const socket = new EventEmitter();
    let writes = 0;
    socket.setTimeout = () => {};
    socket.destroy = () => {};
    socket.write = () => { if (++writes === 4) process.nextTick(() => socket.emit('data', Buffer.from(reply))); };
    process.nextTick(() => socket.emit('connect'));
    return socket;
  };
  return async () => { net.createConnection = original; };
}

test('scanner rejects infected and unavailable files', async () => {
  const close = await scanner('stream: Test FOUND\0');
  try { await assert.rejects(scanUpload(Buffer.from('file')), { statusCode: 400 }); } finally { await close(); }
  const previous = env.clamav.port;
  env.clamav.port = 1;
  try { await assert.rejects(scanUpload(Buffer.from('file')), { statusCode: 503 }); } finally { env.clamav.port = previous; }
});

test('accepts files up to 25 MB and rejects larger files', () => {
  const file = { originalname: 'large.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') };
  assert.equal(MAX_UPLOAD_BYTES, 25 * 1024 * 1024);
  assert.equal(detectUploadType({ ...file, size: MAX_UPLOAD_BYTES })?.key, 'pdf');
  assert.equal(detectUploadType({ ...file, size: MAX_UPLOAD_BYTES + 1 }), null);
});

test('CSV upload rejects formulas including quoted and multiline fields', () => {
  for (const text of ['name,=1+1', 'name,"  +cmd"', 'name,"\n=cmd"', 'name,"x",@cmd']) {
    assert.equal(detectUploadType({ originalname: 'test.csv', mimetype: 'text/csv', buffer: Buffer.from(text) }), null);
  }
  assert.equal(detectUploadType({ originalname: 'test.csv', mimetype: 'text/csv', buffer: Buffer.from('name,"hello, world"') })?.key, 'csv');
});

test('attachment tokens reject modified metadata', () => {
  const file = { key: `${env.s3.uploadPrefix}/file.pdf`, checksum: 'checksum', originalName: 'file.pdf', contentType: 'application/pdf', size: 123 };
  const signed = { ...file, attachmentToken: createAttachmentToken(file) };
  assert.deepEqual(trustedAttachment(signed), file);
  for (const change of [{ originalName: 'other.pdf' }, { contentType: 'text/html' }, { size: 999 }]) {
    assert.equal(trustedAttachment({ ...signed, ...change }), null);
  }
});

test('upload type detection rejects mismatched file content', () => {
  const type = detectUploadType({
    originalname: 'invoice.pdf',
    mimetype: 'application/pdf',
    buffer: Buffer.from('MZ suspicious executable'),
    size: 22,
  });

  assert.equal(type, null);
});

test('a failed batch deletes all attempted object keys', async () => {
  const closeScanner = await scanner('stream: OK\0');
  const originalSend = S3Client.prototype.send;
  const originalBucket = env.s3.bucket;
  env.s3.bucket = 'test-bucket';
  const commands = [];
  S3Client.prototype.send = async (command) => {
    commands.push(command);
    if (command instanceof PutObjectCommand && commands.filter((item) => item instanceof PutObjectCommand).length === 2) throw new Error('Storage failure');
    return {};
  };
  const credentials = [process.env.AWS_ACCESS_KEY_ID, process.env.AWS_SECRET_ACCESS_KEY];
  process.env.AWS_ACCESS_KEY_ID = 'test-access';
  process.env.AWS_SECRET_ACCESS_KEY = 'test-secret';
  const file = { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n'), size: 9 };
  try {
    await assert.rejects(uploadMultipartFiles([file, file], { _id: 'user' }), /Storage failure/);
    const puts = commands.filter((command) => command instanceof PutObjectCommand);
    const deletes = commands.filter((command) => command instanceof DeleteObjectCommand);
    assert.equal(puts.length, 2);
    assert.deepEqual(deletes.map((command) => command.input.Key), puts.map((command) => command.input.Key));
  } finally {
    await closeScanner();
    S3Client.prototype.send = originalSend;
    env.s3.bucket = originalBucket;
    for (const [key, value] of [['AWS_ACCESS_KEY_ID', credentials[0]], ['AWS_SECRET_ACCESS_KEY', credentials[1]]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('upload type detection accepts matching PDF magic bytes', () => {
  const type = detectUploadType({
    originalname: 'invoice.pdf',
    mimetype: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\n'),
    size: 9,
  });

  assert.equal(type.key, 'pdf');
});

test('upload type detection accepts Word and Excel documents', () => {
  const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);
  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]);

  assert.equal(detectUploadType({ originalname: 'brief.doc', mimetype: 'application/msword', buffer: ole, size: ole.length })?.key, 'doc');
  assert.equal(
    detectUploadType({
      originalname: 'brief.docx',
      mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: zip,
      size: zip.length,
    })?.key,
    'docx',
  );
  assert.equal(detectUploadType({ originalname: 'brief.docx', mimetype: 'application/octet-stream', buffer: zip, size: zip.length })?.key, 'docx');
  assert.equal(detectUploadType({ originalname: 'plan.xls', mimetype: 'application/vnd.ms-excel', buffer: ole, size: ole.length })?.key, 'xls');
  assert.equal(
    detectUploadType({
      originalname: 'plan.xlsx',
      mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: zip,
      size: zip.length,
    })?.key,
    'xlsx',
  );
  assert.equal(detectUploadType({ originalname: 'plan.xlsx', mimetype: 'application/zip', buffer: zip, size: zip.length })?.key, 'xlsx');
});
