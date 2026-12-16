import { body, param } from 'express-validator';
import { USER_STATUSES } from '../models/user.model.js';
import { normalizePhone } from '../services/phone.service.js';
import { checkBody, field, isIdList, isObjectId, isOptionalId, isText, validationErrors } from './common.validation.js';

export { firstValidationError } from './common.validation.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isEmail = (value) => isText(value, 254) && emailPattern.test(value.trim());
const isPassword = (value) => typeof value === 'string' && value.length >= 8 && value.length <= 128;

const userFields = (optional) => [
  checkBody(),
  field('name', (value) => isText(value, 120) && Boolean(value.trim()), 'Enter a valid name', optional),
  field('email', isEmail, 'Enter a valid email address', optional),
  field('phone', (value) => isText(value, 40) && Boolean(normalizePhone(value)), 'Enter a valid 10-digit Indian mobile number', optional),
  field('role', (value) => isText(value, 40) && /^[a-z][a-z0-9-]{1,39}$/.test(value.trim().toLowerCase()), 'Select a valid account type', optional),
  field('designation', (value) => isText(value, 120), 'Enter a valid designation', true),
  field('status', (value) => typeof value === 'string' && USER_STATUSES.includes(value), 'Select a valid user status', true),
  field('manager', isOptionalId, 'Select a valid reporting person', true),
  field('department', isOptionalId, 'Select a valid department', true),
  field('additionalDirectors', (value) => isIdList(value), 'Select valid additional directors', true),
  field('reportingTo', (value) => isIdList(value), 'Select valid reporting relationships', true),
  field('timezone', (value) => {
    if (!isText(value, 100) || !value) return false;
    try { Intl.DateTimeFormat(undefined, { timeZone: value }); return true; } catch { return false; }
  }, 'Select a valid timezone', true),
];

export const createUserValidation = [...userFields(false), validationErrors];
export const updateUserValidation = [param('id').custom(isObjectId).withMessage('Invalid user ID'), ...userFields(true), validationErrors];
export const userIdValidation = [param('id').custom(isObjectId).withMessage('Invalid user ID'), validationErrors];
export const resetUserPasswordValidation = [param('id').custom(isObjectId).withMessage('Invalid user ID'), checkBody(), field('password', isPassword, 'Enter a password of 8 to 128 characters'), validationErrors];
export const bulkUsersValidation = [checkBody(), field('users', (value) => Array.isArray(value) && value.length >= 1 && value.length <= 100, 'Provide between 1 and 100 users')];

export const loginValidation = [
  checkBody(),
  body().custom((value) => {
    const identifier = value?.identifier ?? value?.email;
    return isText(identifier, 254) && Boolean(identifier.trim());
  }).withMessage('User ID and password are required'),
  field('password', (value) => typeof value === 'string' && value.length > 0 && value.length <= 128, 'Enter a valid password'),
  validationErrors,
];
export const requestPasswordResetValidation = [checkBody(), field('email', isEmail, 'Enter a valid email address'), validationErrors];
export const confirmPasswordResetValidation = [checkBody(), field('email', isEmail, 'Enter a valid email address'), field('code', (value) => (typeof value === 'string' || typeof value === 'number') && /^\d{6}$/.test(String(value).trim()), 'Enter the six-digit code'), field('password', isPassword, 'Enter a password of 8 to 128 characters'), validationErrors];
export const changePasswordValidation = [checkBody(), field('currentPassword', (value) => typeof value === 'string' && value.length > 0 && value.length <= 128, 'Enter your current password'), field('password', isPassword, 'Enter a password of 8 to 128 characters'), validationErrors];
export const refreshTokenValidation = [checkBody(), field('refreshToken', (value) => typeof value === 'string' && value.length > 0 && value.length <= 1024, 'Invalid refresh token', true), validationErrors];
export const setupAdminValidation = [
  field('name', (value) => isText(value, 120) && Boolean(value.trim()), 'Enter a valid name'),
  field('email', isEmail, 'Enter a valid email address'),
  field('phone', (value) => isText(value, 40) && Boolean(normalizePhone(value)), 'Enter a valid 10-digit Indian mobile number'),
  field('password', isPassword, 'Enter a password of 8 to 128 characters'),
];
