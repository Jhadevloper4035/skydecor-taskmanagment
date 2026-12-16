import { Router } from 'express';
import {
  createTodo,
  deleteTodo,
  listTodoAssignees,
  listTodos,
  updateTodo,
} from '../controllers/todo.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { createTodoValidation, idValidation, updateTodoValidation } from '../validators/work.validation.js';

export const todoRouter = Router();

todoRouter.use(asyncHandler(authenticate));
todoRouter.get('/', asyncHandler(listTodos));
todoRouter.get('/assignees', asyncHandler(listTodoAssignees));
todoRouter.post('/', createTodoValidation, asyncHandler(createTodo));
todoRouter.patch('/:id', updateTodoValidation, asyncHandler(updateTodo));
todoRouter.delete('/:id', idValidation, asyncHandler(deleteTodo));
