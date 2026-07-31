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

export const todoRouter = Router();

todoRouter.use(asyncHandler(authenticate));
todoRouter.get('/', asyncHandler(listTodos));
todoRouter.get('/assignees', asyncHandler(listTodoAssignees));
todoRouter.post('/', asyncHandler(createTodo));
todoRouter.patch('/:id', asyncHandler(updateTodo));
todoRouter.delete('/:id', asyncHandler(deleteTodo));
