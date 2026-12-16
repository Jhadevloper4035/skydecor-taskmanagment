import { body, param, validationResult } from 'express-validator';

const objectIdPattern = /^[a-f\d]{24}$/i;
export const isText = (value, max) => typeof value === 'string' && value.length <= max;
export const isObjectId = (value) => typeof value === 'string' && objectIdPattern.test(value);
export const isOptionalId = (value) => value === null || value === '' || isObjectId(value);
export const isIdList = (value, max = 100) => Array.isArray(value) && value.length <= max && value.every(isObjectId);
export const isDate = (value) => typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value));
export const isOptionalDate = (value) => value === null || value === '' || isDate(value);
export const isAttachments = (value) => Array.isArray(value) && value.length <= 10 && value.every((file) => file && typeof file === 'object' && !Array.isArray(file) && isText(file.key, 1024) && Boolean(file.key));

export function checkBody() {
  return body().custom((value) => value !== null && typeof value === 'object' && !Array.isArray(value)).withMessage('Enter valid request data');
}

export function field(name, validate, message, optional = false) {
  const chain = body(name);
  if (optional) chain.optional();
  return chain.custom(validate).withMessage(message);
}

export function idParam(name = 'id') {
  return param(name).custom(isObjectId).withMessage(`Invalid ${name === 'id' ? 'ID' : name}`);
}

export function firstValidationError(req) {
  const result = validationResult(req);
  return result.isEmpty() ? null : result.array({ onlyFirstError: true })[0].msg;
}

export function validationErrors(req, res, next) {
  const message = firstValidationError(req);
  if (message) return res.status(400).json({ error: { message } });
  return next();
}
