import dotenv from 'dotenv';

dotenv.config({ path: `.env.${process.env.NODE_ENV || 'development'}` });

const isProduction = process.env.NODE_ENV === 'production';
const required = ['AUTH_SECRET', 'MONGODB_URI', ...(isProduction ? ['S3_BUCKET'] : [])];
const missing = required.filter((key) => !process.env[key]);
const smtpValues = ['SMTP_HOST', 'SMTP_FROM', 'SMTP_USER', 'SMTP_PASS'].map((key) => process.env[key]).filter(Boolean);

if (missing.length) {
  throw new Error(`Missing required env: ${missing.join(', ')}`);
}

if (isProduction && ['development-auth-secret-change-me', 'replace-with-a-long-production-secret'].includes(process.env.AUTH_SECRET)) {
  throw new Error('AUTH_SECRET must be changed before production deployment');
}
if (isProduction && process.env.AUTH_SECRET.length < 32) throw new Error('AUTH_SECRET must be at least 32 characters');
if (process.env.SETUP_SECRET && (process.env.SETUP_SECRET.length < 32 || process.env.SETUP_SECRET === process.env.AUTH_SECRET)) {
  throw new Error('SETUP_SECRET must be at least 32 characters and different from AUTH_SECRET');
}

if (smtpValues.length && smtpValues.length !== 4) {
  throw new Error('SMTP_HOST, SMTP_FROM, SMTP_USER, and SMTP_PASS must all be set to enable email notifications');
}

const smtpPort = Number(process.env.SMTP_PORT || 587);
if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
  throw new Error('SMTP_PORT must be a valid port number');
}

export const env = {
  appName: process.env.APP_NAME || 'Task Management API',
  authSecret: process.env.AUTH_SECRET,
  setupSecret: process.env.SETUP_SECRET,
  corsOrigin: process.env.CORS_ORIGIN || '*',
  isProduction,
  mongoUri: process.env.MONGODB_URI,
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  clamav: { host: process.env.CLAMAV_HOST || '127.0.0.1', port: 3310 },
  webUrl: (process.env.APP_WEB_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  email: {
    enabled: smtpValues.length === 4,
    host: process.env.SMTP_HOST,
    port: smtpPort,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM,
    connectionTimeout: 10_000,
    socketTimeout: 20_000,
  },
  s3: {
    bucket: process.env.S3_BUCKET,
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    region: process.env.AWS_REGION || 'us-east-1',
    uploadPrefix: process.env.S3_UPLOAD_PREFIX || 'uploads',
  },
};
