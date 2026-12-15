import { randomUUID } from 'node:crypto';
import { makeSeed } from './seed.mjs';
import { migrateState } from './migration.mjs';
export { makeSeed, migrateState };

const MINUTE = 60000;
const activeEntry = entry => ['waiting', 'active'].includes(entry.status);
const waiting = studentId => ({ studentId, status: 'waiting' });
const timestamp = (session) => session.date + 'T' + session.time;
const clockMinute = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const seatAvailable = session => session.entries.filter(e => !['absent', 'deferred'].includes(e.status)).length < session.capacity;

export class QueueError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}
function requireThat(condition, message, status = 409) {
  if (!condition) throw new QueueError(message, status);
}
function inputText(value, label) {
  requireThat(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 180, 'Проверьте поле «' + label + '».', 400);
  return value.trim();
}
function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const ms = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}
const validTime = time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const validLocal = value => typeof value === 'string' && value.length === 16 && validDate(value.slice(0, 10)) && value[10] === 'T' && validTime(value.slice(11));
const hasStudent = (state, id, group) => state.students.some(s => s.id === id && s.group === group);
const groupSize = (state, group) => state.students.filter(s => s.group === group).length;
const owns = (course, entry) => entry.courseId === course.id;
const samePlan = (state, course) => state.courses.filter(c => c.group === course.group && c.planId === course.planId);
const regulars = course => course.sessions.filter(s => s.kind === 'regular');

function makeSession(id, date, time, room, kind, capacity, students = []) {
  return { id, date, time, room, kind, status: 'planned', capacity, liveMinute: clockMinute(time), entries: students.map(waiting) };
}
function rotate(ids, offset) {
  if (!ids.length) return [];
  const split = ids.length - offset % ids.length;
  return ids.slice(split).concat(ids.slice(0, split));
}
function syncRotation(courses, roster, size) {
  const meetings = courses.flatMap(course => regulars(course).map(session => ({course,session})))
    .sort((a,b) => timestamp(a.session).localeCompare(timestamp(b.session)));
  for (const course of courses) course.roster = [...roster];
  meetings.forEach(({course, session}, index) => {
    session.capacity = size;
    session.entries = rotate(roster, index).map(studentId => ({...waiting(studentId),courseId:course.id}));
  });
}

// Persisted JSON has one view per work. Reconnect views before changing a physical reserve.
function connectSessions(state) {
  const reserves = new Map();
  for (const course of state.courses) {
    course.sessions = course.sessions.map(session => {
      for (const entry of session.entries) entry.courseId ??= course.id;
      if (!session.shared || session.kind !== 'reserve') return session;
      const key = JSON.stringify([course.group, course.planId, session.id]);
      if (!reserves.has(key)) reserves.set(key, session);
      return reserves.get(key);
    });
  }
}
function demoClockMs(state, wallNow) {
  const elapsed = Math.max(0, wallNow - state.createdAt);
  const dayEnd = Date.parse(state.clockStart.slice(0, 10) + 'T23:59:59.999Z');
  return Math.min(dayEnd, Date.parse(state.clockStart + ':00Z') + elapsed);
}
function teachingStartMinute(session, demoClock) {
  const sinceMidnight = (demoClock - Date.parse(session.date + 'T00:00:00Z')) / MINUTE;
  return Math.max(clockMinute(session.time), sinceMidnight);
}
function currentLessonMinute(session, wallNow) {
  const fromMidnightMs = Math.round(session.effectiveStartMinute * MINUTE) + Math.max(0, wallNow - session.startedAt);
  return Math.floor(fromMidnightMs / MINUTE);
}
export function readState(state, wallNow = Date.now()) {
  state = migrateState(state,wallNow);
  const next = structuredClone(state);
  connectSessions(next);
  next.now = new Date(demoClockMs(state,wallNow)).toISOString().slice(0,16);
  next.today = next.now.slice(0,10);
  for (const course of next.courses) {
    for (const session of course.sessions.filter(s => s.status === 'active')) {
      // Older saved sessions only have the wall clock timestamp of the teacher's start action.
      session.effectiveStartMinute ??= teachingStartMinute(session, demoClockMs(state, session.startedAt));
      const currentMinute = currentLessonMinute(session, wallNow);
      session.remainingMinutes = Math.max(0, clockMinute(session.time) + 90 - currentMinute);
      const answering = session.entries.some(e => e.status === 'active');
      session.liveMinute = Math.max(session.liveMinute, answering ? currentMinute - course.minutes : currentMinute);
    }
  }
  return next;
}

function createPlan(state, a) {
  requireThat(a.role === 'teacher', 'Создать план может преподаватель.', 403);
  const isSemester = a.type === 'createSemester';
  const group = a.group ?? state.group;
  requireThat(state.groups.includes(group), 'Группа не найдена.',404);
  const title = inputText(a.title,'Дисциплина');
  const teacher = inputText(a.teacher,'Преподаватель');
  if (a.teacherName != null) requireThat(a.teacherName === teacher,'Выберите своего преподавателя.',403);
  const { mode, minutes, opensAt } = a;
  requireThat(['booking','rotation'].includes(mode), 'Выберите режим.', 400);
  requireThat(Number.isInteger(minutes) && minutes > 0 && minutes <= 90, 'Укажите длительность от 1 до 90 минут.', 400);
  requireThat(validLocal(opensAt), 'Укажите дату и время открытия записи.', 400);
  requireThat(Array.isArray(a.sessions) && a.sessions.length >= 1 && a.sessions.length <= 60, 'Выберите от 1 до 60 занятий.', 400);
  const planId = randomUUID();
  const capacity = Math.floor(90 / minutes);
  const sessions = a.sessions.map((s, i) => {
    requireThat(s && validDate(s.date) && validTime(s.time) && s.date >= state.today, 'Проверьте дату и время занятия.', 400);
    requireThat(['regular','reserve'].includes(s.kind), 'Укажите вид занятия.', 400);
    return makeSession(planId + '-' + (i+1), s.date, s.time, inputText(s.room, 'Аудитория'), s.kind, capacity);
  }).sort((a,b) => timestamp(a).localeCompare(timestamp(b)));
  requireThat(sessions[0].kind === 'regular', 'Нужна хотя бы одна основная пара.', 400);
  const main = sessions.filter(s => s.kind === 'regular');
  const reserves = sessions.filter(s => s.kind === 'reserve');
  requireThat(sessions.slice(main.length).every(s => s.kind === 'reserve'), 'Оставьте на досдачу последние пары периода.', 400);
  for (let i = 1; i < sessions.length; i++) {
    requireThat(Date.parse(timestamp(sessions[i])+'Z') - Date.parse(timestamp(sessions[i-1])+'Z') >= 90 * MINUTE, 'Пары пересекаются по времени.', 400);
  }
  requireThat(opensAt <= timestamp(main.at(-1)), 'Запись должна открыться до окончания основных занятий.', 400);
  const roster = a.roster ?? [];
  requireThat(Array.isArray(roster) && new Set(roster).size === roster.length && roster.every(id => hasStudent(state,id,group)), 'Проверьте список студентов.', 400);
  const theme = ['blue','violet','teal'].includes(a.theme) ? a.theme : 'blue';
  const icon = ['database','code','network','book','layers'].includes(a.icon) ? a.icon : 'book';
  const works = isSemester ? a.works : [{title:a.work, count:main.length}];
  requireThat(Array.isArray(works) && works.length >= 1 && works.length <= 60, 'Укажите работы семестра.',400);
  requireThat(works.every(w => w && Number.isInteger(w.count) && w.count > 0) && works.reduce((n,w) => n+w.count,0) === main.length, 'Распределите все основные пары по работам.',400);
  if (mode === 'rotation' && isSemester) requireThat(works.every(w => w.count === 1),'В режиме ротации на каждую работу выделяется одна основная пара.',400);
  if (isSemester) for (const session of reserves) session.shared = true;
  let offset = 0;
  const courses = works.map((work, i) => {
    const ordinary = main.slice(offset, offset + work.count);
    offset += work.count;
    return {
      id: isSemester ? planId + '-w' + (i+1) : planId, planId, group, title, teacher, work:inputText(work.title,'Работа'), workIndex:i+1,
      mode, minutes, capacity, opensAt, roster:[], theme, icon, sessions:[...ordinary,...reserves], waitlist:[]
    };
  });
  if (mode === 'rotation') syncRotation(courses,roster,groupSize(state,group));
  state.courses.push(...courses);
}

function activeBookings(course, studentId) {
  return course.sessions.flatMap(session => session.entries
    .filter(e => owns(course,e) && e.studentId === studentId && activeEntry(e)).map(entry => ({session, entry})));
}
function updateAllocation(state, a) {
  requireThat(a.role === 'teacher','Изменить распределение может преподаватель.',403);
  const courses = state.courses.filter(c => c.planId === a.planId).sort((a,b) => a.workIndex - b.workIndex);
  requireThat(courses.length && (a.courseId == null || courses.some(c => c.id === a.courseId)),'План семестра не найден.',404);
  requireThat(courses.every(c => (a.group == null || c.group === a.group) && (a.teacherName == null || c.teacher === a.teacherName)),
    'Этот план относится к другой группе или преподавателю.',403);
  requireThat(courses.every(c => c.mode === 'booking'),'Для ротации предусмотрена одна основная пара на работу.');
  requireThat(Array.isArray(a.works) && a.works.length === courses.length &&
    a.works.every(w => w && Number.isInteger(w.count) && w.count > 0),'Укажите число пар для каждой работы.',400);
  const counts = new Map(a.works.map(w => [w.courseId,w.count]));
  requireThat(courses.every(c => counts.has(c.id)),'Укажите все работы этого плана ровно по одному разу.',400);
  const lessons = courses.flatMap(c => regulars(c).map(session => ({session, owner:c})))
    .sort((a,b) => timestamp(a.session).localeCompare(timestamp(b.session)));
  const total = a.works.reduce((sum,w) => sum + w.count,0);
  requireThat(total === lessons.length,'Общее число основных пар должно остаться равным ' + lessons.length + '.',400);
  const referenced = new Set();
  for (const c of courses) {
    for (const debt of c.waitlist) referenced.add(debt.originSessionId);
    for (const session of c.sessions) for (const entry of session.entries) referenced.add(entry.originSessionId);
  }
  let offset = 0;
  for (const course of courses) {
    const assigned = lessons.slice(offset,offset + counts.get(course.id));
    for (const {session, owner} of assigned) {
      if (course.id === owner.id) continue;
      const safe = session.status === 'planned' && timestamp(session) > state.now &&
        !session.entries.length && session.startedAt == null && !referenced.has(session.id);
      const date = session.date.split('-').reverse().join('.');
      requireThat(safe,'Пару ' + date + ' в ' + session.time + ' по работе «' + owner.work + '» уже используют или она прошла. Сохраните её за этой работой.');
    }
    course.sessions = [...assigned.map(x => x.session), ...course.sessions.filter(s => s.kind === 'reserve')];
    offset += assigned.length;
  }
}
function removeMatchingWait(course, studentId, originSessionId) {
  course.waitlist = course.waitlist.filter(w => !(w.studentId === studentId && (course.mode === 'booking' || w.originSessionId === originSessionId)));
}
function addDebt(course, studentId, originSessionId, reason) {
  removeMatchingWait(course, studentId, originSessionId);
  course.waitlist.push({studentId,originSessionId,reason});
}
function matchingDebt(course, studentId, originSessionId) {
  return course.waitlist.find(w => w.studentId === studentId && (!originSessionId || w.originSessionId === originSessionId));
}
function enrollRotation(state, course, session, studentId, remove = false) {
  const peers = samePlan(state,course);
  const meetings = peers.flatMap(regulars).sort((a,b) => timestamp(a).localeCompare(timestamp(b)));
  requireThat(meetings.every(s => s.status === 'planned'), 'Состав ротации закреплён после начала первой пары.');
  requireThat(session.id === meetings[0].id, 'Для участия выберите первую пару ротации.');
  if (remove) course.roster = course.roster.filter(id => id !== studentId);
  else if (!course.roster.includes(studentId)) course.roster.push(studentId);
  syncRotation(peers, course.roster, groupSize(state,course.group));
}
function book(state, course, session, a) {
  const {studentId, originSessionId} = a;
  requireThat(state.now >= course.opensAt, 'Запись ещё не открылась.');
  requireThat(session.status === 'planned' && session.date >= state.today, 'Запись на эту пару завершена.');
  if (course.mode === 'rotation' && session.kind === 'regular') {
    enrollRotation(state,course,session,studentId);
    return;
  }
  const slots = activeBookings(course, studentId);
  const old = course.mode === 'booking' ? slots[0] : slots.find(({entry,session:s}) => s.kind === 'reserve' && entry.originSessionId === originSessionId);
  if (old?.session.id === session.id) return;
  requireThat(!session.entries.some(e => owns(course,e) && e.studentId === studentId && activeEntry(e)), 'Вы уже записаны на эту пару.');
  requireThat(seatAvailable(session), 'На выбранной паре закончились места.');
  requireThat(!old || old.session.status === 'planned', 'Преподаватель уже начал вашу пару.');
  if (course.mode === 'booking') requireThat(!course.sessions.some(s => s.entries.some(e => owns(course,e) && e.studentId === studentId && e.status === 'done')), 'Эта работа уже сдана.');
  const debt = matchingDebt(course,studentId,originSessionId);
  if (session.kind === 'reserve') requireThat(debt || old?.entry.reason, 'На досдачу записываются студенты, ожидающие место по этой работе.');
  const entry = {...waiting(studentId), courseId:course.id};
  if (old?.entry.reason || debt) {
    entry.reason = old?.entry.reason || debt.reason;
    entry.originSessionId = old?.entry.originSessionId ?? debt?.originSessionId ?? null;
  }
  if (old) old.session.entries = old.session.entries.filter(e => e !== old.entry);
  if (debt) removeMatchingWait(course,studentId,entry.originSessionId);
  session.entries.push(entry);
}
function cancel(state, course, session, {studentId}) {
  requireThat(session.status === 'planned', 'Во время занятия запись меняет преподаватель.');
  if (course.mode === 'rotation' && session.kind === 'regular') return enrollRotation(state,course,session,studentId,true);
  const entry = session.entries.find(e => owns(course,e) && e.studentId === studentId && e.status === 'waiting');
  requireThat(entry, 'Запись уже изменилась.');
  session.entries = session.entries.filter(e => e !== entry);
  if (entry.reason) addDebt(course,studentId,entry.originSessionId ?? null,entry.reason);
}
function joinWaitlist(state,course,{studentId}) {
  requireThat(state.now >= course.opensAt, 'Запись ещё не открылась.');
  requireThat(course.mode === 'booking', 'Пропуски в ротации отмечает преподаватель.');
  requireThat(!activeBookings(course,studentId).length, 'У вас уже есть место.');
  requireThat(!course.sessions.some(s => s.entries.some(e => owns(course,e) && e.studentId === studentId && e.status === 'done')), 'Эта работа уже сдана.');
  requireThat(!regulars(course).some(s => s.date >= state.today && s.status === 'planned' && seatAvailable(s)), 'На основных парах ещё есть свободные места.');
  if (!matchingDebt(course,studentId)) addDebt(course,studentId,null,'full');
}
function markUnanswered(course,session,entry,reason) {
  entry.status = reason;
  addDebt(course, entry.studentId, entry.originSessionId || session.id, reason);
}
function tickSession(session,wallNow) {
  session.liveMinute = Math.max(session.liveMinute, currentLessonMinute(session,wallNow));
}
function advance(session,wallNow) {
  if (session.entries.some(e => e.status === 'active')) return;
  const first = session.entries.find(e => e.status === 'waiting');
  if (first) {
    tickSession(session,wallNow);
    first.status = 'active';
    first.startedAt = wallNow;
  }
}

export function applyAction(state, a, wallNow = Date.now()) {
  requireThat(a && typeof a === 'object' && !Array.isArray(a), 'Некорректная команда.',400);
  requireThat(['student','teacher','head'].includes(a.role), 'Выберите роль.',403);
  if (a.expectedRevision != null) requireThat(a.expectedRevision === state.revision,'Очередь уже обновилась. Проверьте новое состояние.');
  if (a.type === 'reset') {
    requireThat(['teacher','head'].includes(a.role), 'Сброс доступен в кабинете преподавателя или кафедры.',403);
    const fresh = makeSeed(undefined,wallNow);
    fresh.revision = state.revision + 1;
    for (const course of fresh.courses) course.revision = fresh.revision;
    return fresh;
  }
  const next = readState(state,wallNow);
  const affectedPlan = a.type === 'updateAllocation' ? a.planId : next.courses.find(c => c.id === a.courseId)?.planId;
  const watched = next.courses.filter(c => c.planId === affectedPlan);
  const before = new Map(watched.map(course => [course.id, JSON.stringify(course)]));
  if (a.type === 'updateAllocation') updateAllocation(next,a);
  else if (['createCourse','createSemester'].includes(a.type)) createPlan(next,a);
  else {
    const course = next.courses.find(c => c.id === a.courseId);
    requireThat(course, 'Очередь не найдена.',404);
    if (a.expectedCourseRevision != null) {
      requireThat(a.expectedCourseRevision === (course.revision || 1),'Эта очередь уже обновилась. Проверьте новое состояние.');
    }
    requireThat(a.group == null || a.group === course.group,'Очередь принадлежит другой группе.',403);
    if (a.role === 'teacher' && a.teacherName != null) requireThat(a.teacherName === course.teacher,'Эту дисциплину ведёт другой преподаватель.',403);
    const peers = samePlan(next,course);
    const ownerOf = entry => {
      const owner = peers.find(c => c.id === entry.courseId && c.sessions.some(s => s.id === a.sessionId));
      requireThat(owner,'Запись относится к другой работе или паре.');
      return owner;
    };
    const studentActions = ['book','cancel','waitlist','unreserve'];
    const teacherActions = ['startSession','callNext','complete','absent','finishSession'];
    const isStudent = studentActions.includes(a.type);
    requireThat(isStudent || teacherActions.includes(a.type), 'Неизвестная команда.',400);
    requireThat(a.role === (isStudent ? 'student' : 'teacher'), 'Для действия нужна другая роль.',403);
    if (isStudent || a.type === 'absent') requireThat(hasStudent(next,a.studentId,course.group),'Студент не найден.',404);
    const session = course.sessions.find(s => s.id === a.sessionId);
    if (!['waitlist','unreserve'].includes(a.type)) requireThat(session,'Занятие не найдено.',404);
    switch (a.type) {
      case 'book': book(next,course,session,a); break;
      case 'cancel': cancel(next,course,session,a); break;
      case 'waitlist': joinWaitlist(next,course,a); break;
      case 'unreserve': {
        const debt = matchingDebt(course,a.studentId,a.originSessionId);
        requireThat(debt, 'Запрос уже обработан.');
        removeMatchingWait(course,a.studentId,debt.originSessionId);
        break;
      }
      case 'startSession': {
        requireThat(session.status === 'planned', 'Очередь уже открыта или завершена.');
        requireThat(!peers.some(c => c.sessions.some(s => s.status === 'active')), 'Сначала завершите текущую пару.');
        session.status = 'active';
        session.startedAt = wallNow;
        session.effectiveStartMinute = teachingStartMinute(session,demoClockMs(next,wallNow));
        session.liveMinute = Math.floor(session.effectiveStartMinute);
        session.remainingMinutes = Math.max(0,clockMinute(session.time) + 90 - session.liveMinute);
        advance(session,wallNow);
        break;
      }
      case 'callNext': {
        requireThat(session.status === 'active', 'Сначала откройте пару.');
        advance(session,wallNow);
        break;
      }
      case 'complete': {
        const entry = session.entries.find(e => e.status === 'active');
        requireThat(session.status === 'active' && entry, 'Сейчас никто не отвечает на этой паре.');
        tickSession(session,wallNow);
        entry.status = 'done';
        entry.finishedAt = wallNow;
        entry.actualMinutes = Math.round(Math.max(0,wallNow-entry.startedAt)/6000)/10;
        const owner = ownerOf(entry);
        if (owner.mode === 'booking' || entry.originSessionId) removeMatchingWait(owner,entry.studentId,entry.originSessionId);
        advance(session,wallNow);
        break;
      }
      case 'absent': {
        const entry = session.entries.find(activeEntry);
        requireThat(session.status === 'active' && entry?.studentId === a.studentId, 'Можно отметить отсутствие только следующего или отвечающего студента.');
        tickSession(session,wallNow);
        markUnanswered(ownerOf(entry),session,entry,'absent');
        advance(session,wallNow);
        break;
      }
      case 'finishSession': {
        requireThat(session.status === 'active', 'Пара уже закрыта или ещё не началась.');
        for (const entry of session.entries.filter(activeEntry)) markUnanswered(ownerOf(entry),session,entry,'deferred');
        tickSession(session,wallNow);
        session.status = 'closed';
        session.finishedAt = wallNow;
        break;
      }
    }
  }
  next.revision++;
  // Only edits to this work or its shared reserves invalidate its open dialog.
  for (const course of watched) {
    if (JSON.stringify(course) !== before.get(course.id)) course.revision = next.revision;
  }
  return next;
}
