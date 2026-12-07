import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/error.middleware.js';
import { authRouter } from './routes/auth.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { meetingRouter } from './routes/meeting.routes.js';
import { notificationRouter } from './routes/notification.routes.js';
import { projectRouter } from './routes/project.routes.js';
import { roleRouter } from './routes/role.routes.js';
import { taskRouter } from './routes/task.routes.js';
import { todoRouter } from './routes/todo.routes.js';
import { uploadRouter } from './routes/upload.routes.js';
import { userRouter } from './routes/user.routes.js';

export const app = express();

export function createTrustProxySetting() {
  if (process.env.TRUST_PROXY === 'true') return true;
  if (process.env.TRUST_PROXY === 'false') return false;
  if (process.env.TRUST_PROXY) return Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY;
  return env.isProduction ? 1 : false;
}

export function createCorsOptions() {
  const corsOrigins = env.corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean);

  if (env.isProduction && corsOrigins.includes('*')) {
    throw new Error('CORS_ORIGIN must list explicit origins in production');
  }

  return { origin: corsOrigins.includes('*') ? true : corsOrigins, credentials: true };
}

app.set('trust proxy', createTrustProxySetting());
app.use(helmet());
app.use(cors(createCorsOptions()));
app.use(express.json({ limit: '1mb' }));
app.use((req, _res, next) => {
  if (req.body === undefined && !req.is('multipart/form-data')) req.body = {};
  next();
});

app.use('/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/meetings', meetingRouter);
app.use('/api/notifications', notificationRouter);
app.use('/api/projects', projectRouter);
app.use('/api/roles', roleRouter);
app.use('/api/tasks', taskRouter);
app.use('/api/todos', todoRouter);
app.use('/api/uploads', uploadRouter);
app.use('/api/users', userRouter);

app.use(notFound);
app.use(errorHandler);
