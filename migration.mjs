import { makeSeed } from './seed.mjs';

// Keep legacy bookings, history and IDs together when moving their demo day to September.
export function migrateState(previous, wallNow = Date.now()) {
  if (previous.version === 2 && Array.isArray(previous.courses)) {
    if (!previous.courses.some(course => Object.hasOwn(course,'invitations'))) return previous;
    const state = structuredClone(previous);
    for (const course of state.courses) delete course.invitations;
    state.revision++;
    return state;
  }
  if (previous.version !== 1 || !Array.isArray(previous.courses) || !Array.isArray(previous.students)) {
    throw new Error('Неизвестный формат сохранённых данных очереди.');
  }
  const state = structuredClone(previous);
  const reference = makeSeed(undefined, wallNow);
  // Version 1 starts at revision 1. Every booking, edit or reset advances it.
  if (state.revision === 1) return {...reference, revision:2};
  const originalDay = state.clockStart.slice(0,10);
  const shift = Date.parse(reference.today + 'T00:00Z') - Date.parse(originalDay + 'T00:00Z');
  const moveDate = str => new Date(Date.parse(str.slice(0,10)+'T00:00Z') + shift).toISOString().slice(0,10) + str.slice(10);
  for (const student of state.students) student.group = state.group;
  for (const course of state.courses) {
    delete course.invitations;
    course.group = state.group;
    course.planId = course.id;
    course.workIndex = 1;
    course.opensAt = moveDate(course.opensAt);
    for (const session of course.sessions) {
      session.date = moveDate(session.date);
      for (const entry of session.entries) entry.courseId = course.id;
      if (session.status === 'active' && !session.entries.some(e => e.status === 'active')) {
        const first = session.entries.find(e => e.status === 'waiting');
        if (first) Object.assign(first,{status:'active',startedAt:wallNow});
      }
    }
  }
  state.students.push(...reference.students.filter(s => s.group !== reference.group));
  state.courses.push(...reference.courses.filter(c => c.group !== reference.group));
  Object.assign(state,{version:2,groups:[...new Set([state.group,...reference.groups])],today:reference.today,
    now:reference.now,clockStart:reference.clockStart,createdAt:wallNow,revision:state.revision+1});
  return state;
}
