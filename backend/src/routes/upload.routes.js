import { Router } from 'express';
import { uploadFiles } from '../controllers/upload.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { multipartUpload } from '../middleware/upload.middleware.js';
import { rateLimit } from '../middleware/rate-limit.middleware.js';

export const uploadRouter = Router();

uploadRouter.use(asyncHandler(authenticate));
let activeUploads = 0;
const MAX_CONCURRENT_UPLOADS = 2;

export async function handleMultipartUpload(req, res) {
  if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
    res.set('Retry-After', '5');
    return res.status(429).json({ error: { message: 'Upload capacity reached. Please try again shortly.' } });
  }
  activeUploads += 1;
  try {
    await new Promise((resolve, reject) => {
      const aborted = () => reject(new Error('Upload request aborted'));
      req.once('aborted', aborted);
      multipartUpload(req, res, (error) => {
        req.off('aborted', aborted);
        if (error) reject(error);
        else resolve();
      });
    });
    return await uploadFiles(req, res);
  } finally {
    activeUploads -= 1;
  }
}

uploadRouter.post('/multipart', asyncHandler(rateLimit({ scope: 'multipart-upload', limit: 30, windowMs: 15 * 60 * 1000 })), asyncHandler(handleMultipartUpload));
