import { TASK_PRIORITIES, TASK_STATUSES } from '../models/task.model.js';
import { TODO_PRIORITIES, TODO_STATUSES } from '../models/todo.model.js';
import { MEETING_TYPES } from '../models/meeting.model.js';
import { checkBody, field, idParam, isAttachments, isDate, isIdList, isObjectId, isOptionalDate, isOptionalId, isText, validationErrors } from './common.validation.js';

const requiredText = (max) => (value) => isText(value, max) && Boolean(value.trim());
const text = (max) => (value) => isText(value, max);
const listOfText = (value) => isText(value, 2000) || (Array.isArray(value) && value.length <= 12 && value.every(text(120)));
const duration = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isInteger(Number(value)) && Number(value) >= 15 && Number(value) <= 480;
const ids = (name, optional = true, max = 100) => field(name, (value) => isIdList(value, max), `Select valid ${name}`, optional);
const attachments = () => field('attachments', isAttachments, 'Select up to 10 valid attachments', true);
const bodyWithId = () => [idParam(), checkBody()];

function taskFields(optional) {
  return [
    field('title', requiredText(200), 'Enter a task title', optional),
    field('assignee', isObjectId, 'Select a valid assignee', optional),
    ...['description', 'acceptanceCriteria', 'dependenciesBlockers', 'technicalNotes', 'definitionOfDone'].map((name) => field(name, text(10000), `Enter valid ${name}`, true)),
    field('projectEpic', text(200), 'Enter a valid project or epic', true),
    field('estimate', text(200), 'Enter a valid estimate', true),
    field('assignmentReason', text(1000), 'Assignment reason is too long', true),
    field('approvalComment', text(2000), 'Approval message is too long', true),
    field('priority', (value) => TASK_PRIORITIES.includes(value), 'Select a valid task priority', true),
    field('status', (value) => TASK_STATUSES.includes(value), 'Select a valid task status', true),
    field('dueDate', isOptionalDate, 'Select a valid deadline', true),
    ...['project', 'milestone', 'department'].map((name) => field(name, isOptionalId, `Select a valid ${name}`, true)),
    ids('collaborators', true, 20), ids('accessUsers', true, 20),
    field('labels', listOfText, 'Select valid labels', true), attachments(),
  ];
}

export const createTaskValidation = [checkBody(), ...taskFields(false), validationErrors];
export const updateTaskValidation = [...bodyWithId(), ...taskFields(true), validationErrors];
export const delegateTaskValidation = [...bodyWithId(), ...taskFields(false), validationErrors];
export const taskSubmissionValidation = [...bodyWithId(), field('description', requiredText(2000), 'Add a submission description of up to 2,000 characters'), attachments(), validationErrors];
export const taskNoteValidation = [...bodyWithId(), field('title', requiredText(200), 'Enter a note title'), field('description', requiredText(10000), 'Enter a note description'), attachments(), validationErrors];
export const taskRejectValidation = [...bodyWithId(), field('comment', requiredText(2000), 'Enter a rejection note of up to 2,000 characters'), validationErrors];
export const taskArchiveValidation = [...bodyWithId(), field('reason', text(1000), 'Archive reason is too long', true), validationErrors];
export const idValidation = [idParam(), validationErrors];

function todoFields(optional) {
  return [
    field('title', requiredText(200), 'Enter a todo title', optional),
    field('dueDate', isOptionalDate, 'Select a valid deadline', true),
    field('priority', (value) => TODO_PRIORITIES.includes(value), 'Select a valid priority', true),
    field('status', (value) => TODO_STATUSES.includes(value), 'Select a valid status', true),
    field('assignedTo', isObjectId, 'Select a valid assignee', true), attachments(),
  ];
}
export const createTodoValidation = [checkBody(), ...todoFields(false), validationErrors];
export const updateTodoValidation = [...bodyWithId(), ...todoFields(true), validationErrors];

export const departmentValidation = [checkBody(), field('name', requiredText(120), 'Enter a valid department name'), field('code', (value) => isText(value, 30) && /^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(value.trim().toUpperCase()), 'Enter a valid department code'), validationErrors];
function projectFields(optional) {
  return [
    field('name', requiredText(120), 'Enter a valid project name', optional),
    field('description', text(2000), 'Enter a valid project description', true),
    field('department', isObjectId, 'Select a valid department', true),
    ids('departments'), ids('members'), ids('viewers'), attachments(),
  ];
}
export const createProjectValidation = [checkBody(), ...projectFields(false), field('departments', (value, { req }) => Array.isArray(value) ? value.length > 0 : isObjectId(req.body.department), 'Select at least one department'), validationErrors];
export const updateProjectValidation = [...bodyWithId(), ...projectFields(true), validationErrors];
export const projectPeopleValidation = [...bodyWithId(), ids('members'), ids('viewers'), validationErrors];
export const milestoneValidation = [checkBody(), field('name', requiredText(120), 'Enter a milestone name'), field('project', isObjectId, 'Select a valid project'), field('dueDate', isOptionalDate, 'Select a valid milestone deadline', true), field('status', (value) => ['planned', 'active'].includes(value), 'Select a valid milestone status', true), validationErrors];
export const milestoneDeclineValidation = [...bodyWithId(), field('comment', requiredText(2000), 'Enter a decline note of up to 2,000 characters'), validationErrors];

function meetingFields(optional) {
  return [
    field('title', requiredText(160), 'Enter a meeting title', optional),
    field('agenda', text(2000), 'Enter a valid agenda', true),
    field('meetingType', (value) => MEETING_TYPES.includes(value), 'Select a valid meeting type', true),
    field('location', optional ? text(300) : requiredText(300), 'Enter a valid meeting location', optional),
    field('externalAttendee', text(160), 'Enter a valid external attendee', true),
    ids('attendees'),
    field('startAt', isDate, 'Select a valid meeting time', optional),
    field('durationMinutes', duration, 'Enter a duration from 15 to 480 minutes', optional),
  ];
}
export const createProjectMeetingValidation = [idParam(), checkBody(), ...meetingFields(false), validationErrors];
export const updateMeetingValidation = [...bodyWithId(), ...meetingFields(true), validationErrors];
export const meetingScheduleValidation = [...bodyWithId(), field('startAt', isDate, 'Select a valid meeting time', true), field('durationMinutes', duration, 'Enter a duration from 15 to 480 minutes', true), field('reason', text(500), 'Reason is too long', true), field('note', text(2000), 'Note is too long', true), validationErrors];
export const meetingNoteValidation = [...bodyWithId(), field('text', requiredText(2000), 'Enter a meeting note of up to 2,000 characters'), attachments(), validationErrors];
export const meetingActionValidation = [idParam(), idParam('meetingId'), checkBody(), field('startAt', isDate, 'Select a valid meeting time', true), field('durationMinutes', duration, 'Enter a duration from 15 to 480 minutes', true), field('reason', text(500), 'Reason is too long', true), validationErrors];
export const meetingMinutesValidation = [idParam(), idParam('meetingId'), checkBody(), field('text', requiredText(4000), 'Enter minutes of up to 4,000 characters'), validationErrors];
export const projectMeetingIdValidation = [idParam(), idParam('meetingId'), validationErrors];
export const roleCreateValidation = [checkBody(), field('name', requiredText(40), 'Enter a valid account type'), field('label', requiredText(120), 'Enter a valid account type label', true), validationErrors];
export const roleUpdateValidation = [...bodyWithId(), field('label', requiredText(120), 'Enter a valid account type label'), validationErrors];
export const notificationReadValidation = [checkBody(), field('all', (value) => typeof value === 'boolean', 'Invalid selection', true), ids('ids'), validationErrors];
