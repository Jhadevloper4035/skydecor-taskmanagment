import assert from 'node:assert/strict';
import { test } from 'node:test';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../src/config/env.js';
import { detectUploadType, uploadMultipartFiles } from '../src/services/upload.service.js';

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
