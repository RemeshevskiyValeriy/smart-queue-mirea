import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, makeSeed, migrateState, readState } from './model.mjs';

const today = '2026-09-16';
const wallStart = Date.parse(today + 'T08:10:00Z');
const minute = 60_000;

function addCourse(state, overrides = {}) {
  return applyAction(state, {
    type: 'createCourse',
    role: 'teacher',
    title: 'Математика',
    work: 'Практическая работа № 1',
    teacher: 'Анна Петровна',
    mode: 'booking',
    minutes: 45,
    opensAt: today + 'T08:00',
    sessions: [
      { date: today, time: '11:10', kind: 'regular', room: 'А-101' },
      { date: '2026-09-23', time: '11:10', kind: 'regular', room: 'А-101' },
      { date: '2026-09-30', time: '11:10', kind: 'reserve', room: 'Б-301' }
    ],
    ...overrides
  }, wallStart);
}

function scenario(overrides) {
  let state = addCourse(makeSeed(today, wallStart), overrides);
  const courseId = state.courses.at(-1).id;
  const course = () => state.courses.find(c => c.id === courseId);
  const session = index => course().sessions[index];
  const act = (role, type, index, details, elapsedMinutes = 0) => {
    state = applyAction(state, {
      role, type, courseId, sessionId: session(index).id, ...details
    }, wallStart + elapsedMinutes * minute);
  };
  return {
    state: () => state,
    course,
    session,
    student: (studentId, type, index, details, elapsed) =>
      act('student', type, index, { studentId, ...details }, elapsed),
    teacher: (type, index, details, elapsed) => act('teacher', type, index, details, elapsed)
  };
}

const names = session => session.entries.map(e => e.studentId);

test('перенос на заполненную пару сохраняет место, успешный перенос освобождает его', () => {
  const demo = scenario();
  demo.student('anna', 'book', 0);
  demo.student('ivan', 'book', 1);
  demo.student('maria', 'book', 1);
  const before = structuredClone(demo.state());
  assert.throws(() => demo.student('anna', 'book', 1), /закончились места/);
  assert.deepEqual(demo.state(), before);

  demo.student('maria', 'cancel', 1);
  const previous = demo.state();
  demo.student('anna', 'book', 1);
  demo.student('anna', 'book', 1);
  assert.deepEqual(names(previous.courses.at(-1).sessions[0]), ['anna']);
  assert.deepEqual(names(demo.session(0)), []);
  assert.deepEqual(names(demo.session(1)), ['ivan', 'anna']);
});

test('ротация начинается с порядка записи и ставит первого студента вторым', () => {
  const demo = scenario({ mode: 'rotation', minutes: 6 });
  for (const id of ['sofia', 'anna', 'ivan', 'egor']) demo.student(id, 'book', 0);
  assert.deepEqual(names(demo.session(0)), ['sofia', 'anna', 'ivan', 'egor']);
  assert.deepEqual(names(demo.session(1)), ['egor', 'sofia', 'anna', 'ivan']);
  assert.deepEqual(names(demo.session(2)), []);
});

test('при закрытии пары отмеченный пропуск отделён от тех, кого не успели принять', () => {
  const demo = scenario({ minutes: 30 });
  for (const id of ['anna', 'ivan', 'maria']) demo.student(id, 'book', 0);
  demo.teacher('startSession', 0);
  assert.equal(demo.session(0).entries[0].status, 'active');
  demo.teacher('absent', 0, { studentId: 'anna' });
  assert.equal(demo.session(0).entries[1].status, 'active');
  demo.teacher('complete', 0, {}, 14);
  assert.equal(demo.session(0).entries[2].status, 'active');
  demo.teacher('finishSession', 0, {}, 90);
  assert.deepEqual(demo.session(0).entries.map(e => e.status), ['absent', 'done', 'deferred']);
  assert.deepEqual(demo.course().waitlist, [
    { studentId: 'anna', originSessionId: demo.session(0).id, reason: 'absent' },
    { studentId: 'maria', originSessionId: demo.session(0).id, reason: 'deferred' }
  ]);
});

test('истечение времени само по себе не закрывает пару и не завершает защиту', () => {
  const demo = scenario();
  demo.student('anna', 'book', 0);
  demo.teacher('startSession', 0);
  const later = readState(demo.state(), wallStart + 105 * minute).courses.at(-1).sessions[0];
  assert.equal(later.status, 'active');
  assert.equal(later.entries[0].status, 'active');
  demo.teacher('complete', 0, {}, 105);
  assert.equal(demo.session(0).entries[0].actualMinutes, 105);
});

test('завершение списка текущей пары сохраняет весь порядок и места следующей', () => {
  const demo = scenario();
  demo.student('anna', 'book', 0);
  demo.student('maria', 'book', 0);
  demo.student('ivan', 'book', 1);
  demo.student('egor', 'book', 1);
  const later = structuredClone(demo.session(1));
  demo.teacher('startSession', 0);
  demo.teacher('complete', 0, {}, 5);
  assert.equal(demo.session(0).entries[1].status, 'active');
  demo.teacher('absent', 0, {studentId:'maria'}, 6);
  assert.deepEqual(demo.session(0).entries.map(e => e.status), ['done', 'absent']);
  assert.deepEqual(demo.session(1), later);
  demo.teacher('finishSession', 0, {}, 7);
  assert.deepEqual(demo.session(1), later);
  assert.equal(demo.course().waitlist[0].studentId, 'maria');
  demo.teacher('startSession', 1, {}, 8);
  assert.equal(demo.session(1).entries[0].studentId, 'ivan');
  assert.equal(demo.session(1).entries[0].status, 'active');
});

test('устаревшие команды отклоняются и оставляют записи на своих местах', () => {
  const demo = scenario();
  demo.student('ivan', 'book', 1);
  demo.teacher('startSession', 0);
  const before = structuredClone(demo.state());
  const unknown = error => error.status === 400 && error.message === 'Неизвестная команда.';
  assert.throws(() => demo.teacher('invite', 0, {studentId:'ivan',sourceSessionId:demo.session(1).id}), unknown);
  assert.throws(() => demo.student('ivan', 'respondInvite', 0, {accept:true}), unknown);
  assert.deepEqual(demo.state(), before);
});

test('миграция удаляет незавершённое предложение и сохраняет записи, журнал и запросы досдачи', () => {
  const demo = scenario();
  demo.student('anna', 'book', 0);
  demo.student('maria', 'book', 0);
  demo.student('ivan', 'book', 1);
  demo.teacher('startSession', 0);
  demo.teacher('complete', 0, {}, 10);
  demo.teacher('absent', 0, {studentId:'maria'}, 11);
  const legacy = JSON.parse(JSON.stringify(demo.state()));
  const course = legacy.courses.at(-1);
  course.invitations = [{studentId:'ivan',sessionId:demo.session(0).id,sourceSessionId:demo.session(1).id,originSessionId:null}];
  const migrated = migrateState(legacy, wallStart + 12 * minute);
  assert.deepEqual(migrated.courses.at(-1), demo.course());
  assert.equal(migrateState(migrated), migrated);
  assert.equal(Object.hasOwn(readState(legacy, wallStart + 12 * minute).courses.at(-1), 'invitations'), false);
  assert.equal(legacy.courses.at(-1).invitations.length, 1);
});

test('опоздание преподавателя на 40 минут сдвигает ориентир и сокращает оставшееся время', () => {
  const demo = scenario();
  demo.student('anna', 'book', 0);
  demo.teacher('startSession', 0, {}, 40);
  const session = demo.session(0);
  assert.equal(session.liveMinute, 11 * 60 + 50);
  assert.equal(session.remainingMinutes, 50);
  const later = readState(demo.state(), wallStart + 41 * minute).courses.at(-1).sessions[0];
  assert.equal(later.entries[0].status, 'active');
  assert.equal(later.remainingMinutes, 49);

  const legacy = structuredClone(demo.state());
  delete legacy.courses.at(-1).sessions[0].effectiveStartMinute;
  const restored = readState(legacy, wallStart + 45 * minute).courses.at(-1).sessions[0];
  assert.equal(restored.effectiveStartMinute, 11 * 60 + 50);
  assert.equal(restored.remainingMinutes, 45);
});

test('в конце занятия остаток времени достигает нуля при позднем начале', () => {
  const demo = scenario();
  demo.teacher('startSession', 0, {}, 89.75);
  assert.equal(demo.session(0).remainingMinutes, 1);
  const after = readState(demo.state(), wallStart + 90 * minute).courses.at(-1).sessions[0];
  assert.equal(after.status, 'active');
  assert.equal(after.remainingMinutes, 0);
});

test('демонстрация будущей пары начинается с времени по её расписанию', () => {
  const demo = scenario();
  demo.teacher('startSession',1,{},60);
  assert.equal(demo.session(1).effectiveStartMinute, 11 * 60 + 10);
  assert.equal(demo.session(1).remainingMinutes, 90);
});

test('записи двух работ по одной дисциплине независимы', () => {
  const demo = scenario();
  demo.student('anna', 'book', 0);
  const firstCourse = structuredClone(demo.course());
  let state = addCourse(demo.state(), { work: 'Практическая работа № 2' });
  const second = state.courses.at(-1);
  const action = { type: 'book', role: 'student', courseId: second.id, sessionId: second.sessions[1].id, studentId: 'anna' };
  state = applyAction(state, action, wallStart);
  assert.deepEqual(state.courses.find(c => c.id === firstCourse.id), firstCourse);
  assert.deepEqual(names(state.courses.at(-1).sessions[1]), ['anna']);
});

test('повторный запрос резерва учитывается один раз, принятие и отмена места обновляют список', () => {
  const demo = scenario({ minutes: 90 });
  demo.student('ivan', 'book', 0);
  demo.student('maria', 'book', 1);
  demo.student('anna', 'waitlist', 0);
  demo.student('anna', 'waitlist', 0);
  assert.deepEqual(demo.course().waitlist.map(w => w.studentId), ['anna']);
  demo.student('anna', 'book', 2);
  assert.equal(demo.course().waitlist.length, 0);
  demo.student('anna', 'cancel', 2);
  assert.deepEqual(demo.course().waitlist, [{ studentId: 'anna', originSessionId: null, reason: 'full' }]);
});

test('демо открывается 16 сентября и включает личную историю и расписание трёх групп', () => {
  const state = makeSeed();
  assert.equal(state.now, '2026-09-16T11:10');
  assert.equal(state.groups.length, 3);
  assert.equal(new Set(state.students.map(s => s.id)).size, state.students.length);
  const firstCourse = state.courses[0];
  assert.equal(firstCourse.id, 'db');
  const current = firstCourse.sessions[0];
  assert.equal(current.time, '11:10');
  assert.equal(current.entries[2].studentId, 'anna');
  assert.ok(state.courses.some(c => c.sessions.some(s => s.date < today && s.status === 'closed'
    && s.entries.some(e => e.studentId === 'anna' && e.status === 'done'))));
  assert.ok(state.courses.some(c => c.waitlist.some(w => w.studentId === 'anna' && w.reason === 'absent')));
  for (const group of state.groups) {
    const courses = state.courses.filter(c => c.group === group && c.teacher === firstCourse.teacher);
    assert.ok(courses.length > 1);
    const members = new Set(state.students.filter(s => s.group === group).map(s => s.id));
    assert.ok(courses.every(c => c.sessions.every(s => s.entries.every(e => members.has(e.studentId)))));
  }
  const database = state.courses.filter(c => c.planId === firstCourse.planId);
  const reserveDates = ['2026-12-09', '2026-12-16', '2026-12-23'];
  for (const course of database) {
    assert.ok(course.opensAt <= today + 'T11:10');
    assert.deepEqual(course.sessions.filter(s => s.kind === 'reserve').map(s => s.date), reserveDates);
    assert.ok(course.sessions.filter(s => s.kind === 'regular').every(s => s.date < reserveDates[0]));
  }
});

test('преподаватель ведёт три отдельные группы, студент не может занять место в соседней группе', () => {
  const state = makeSeed(undefined, wallStart);
  const foreign = state.courses.find(c => c.id === 'db-g2');
  const action = { type: 'book', role: 'student', courseId: foreign.id, sessionId: foreign.sessions[0].id, studentId: 'anna' };
  const old = structuredClone(state);
  assert.throws(() => applyAction(state, action, wallStart), error => error.status === 403 || error.status === 404);
  assert.deepEqual(state, old);
});

test('один студент может записаться на будущие работы вплоть до конца семестра', () => {
  let state = makeSeed(undefined, wallStart);
  const database = state.courses.filter(c => c.planId === 'plan-db' && c.workIndex > 2);
  for (const course of database) {
    state = applyAction(state, {
      type: 'book', role: 'student', studentId: 'anna', courseId: course.id, sessionId: course.sessions[0].id
    }, wallStart);
  }
  const enrolled = state.courses.filter(c => c.planId === 'plan-db' && c.workIndex >= 2);
  assert.ok(enrolled.every(c => c.sessions[0].entries.some(e => e.studentId === 'anna' && e.status === 'waiting')));
  assert.equal(enrolled.find(c => c.id === 'db').sessions[0].entries[2].studentId, 'anna');
});

function semesterAction(overrides = {}) {
  const sessions = ['2026-09-16', '2026-09-23', '2026-12-09', '2026-12-16'].map((date, index) =>
    ({ date, time: '11:10', kind: index < 2 ? 'regular' : 'reserve', room: 'А-101' }));
  return {
    type: 'createSemester', role: 'teacher', group: 'ИКБО-12-24', teacher: 'Анна Петровна',
    title: 'Теория графов', works: [{ title: 'Деревья', count: 1 }, { title: 'Циклы', count: 1 }],
    mode: 'booking', minutes: 90, opensAt: '2026-09-01T10:00', sessions, ...overrides
  };
}

test('две работы используют одну физическую очередь досдачи после сохранения и загрузки', () => {
  let state = applyAction(makeSeed(undefined, wallStart), semesterAction(), wallStart);
  const [first, second] = state.courses.slice(-2);
  const reserveId = first.sessions[1].id;
  assert.equal(second.sessions[1].id, reserveId);
  const act = (type, role, courseId, sessionId, studentId) => {
    state = applyAction(JSON.parse(JSON.stringify(state)), { type, role, courseId, sessionId, studentId }, wallStart);
  };
  act('book', 'student', first.id, first.sessions[0].id, 'anna');
  act('book', 'student', second.id, second.sessions[0].id, 'maria');
  act('waitlist', 'student', first.id, undefined, 'ivan');
  act('waitlist', 'student', second.id, undefined, 'nikita');
  act('book', 'student', first.id, reserveId, 'ivan');
  assert.throws(() => act('book', 'student', second.id, reserveId, 'nikita'), /места/);
  const byId = id => state.courses.find(c => c.id === id);
  assert.ok(byId(second.id).waitlist.some(w => w.studentId === 'nikita'));
  assert.equal(byId(second.id).sessions[1].entries[0].courseId, first.id);
  act('startSession', 'teacher', second.id, reserveId);
  assert.equal(byId(first.id).sessions[1].entries[0].status, 'active');
  act('complete', 'teacher', second.id, reserveId);
  assert.equal(byId(first.id).sessions[1].entries[0].status, 'done');
  assert.equal(byId(second.id).sessions[1].entries[0].courseId, first.id);
  assert.ok(byId(second.id).waitlist.some(w => w.studentId === 'nikita'));
});

test('план сохраняет выбранный резерв и требует распределить все основные даты', () => {
  const state = makeSeed(undefined, wallStart);
  const plan = semesterAction();
  const withOneReserve = applyAction(state, { ...plan, sessions: plan.sessions.slice(0, -1) }, wallStart);
  assert.equal(withOneReserve.courses.at(-1).sessions.filter(s => s.kind === 'reserve').length, 1);
  const interleaved = structuredClone(plan);
  interleaved.sessions[1].kind = 'reserve';
  interleaved.sessions[2].kind = 'regular';
  assert.throws(() => applyAction(state, interleaved, wallStart), /последние/);
  assert.throws(() => applyAction(state, { ...plan, works: [plan.works[0]] }, wallStart), /основные пары/);
});

test('каждая работа в ротации продолжает порядок предыдущей недели', () => {
  const state = makeSeed(undefined, wallStart);
  const plan = state.courses.filter(c => c.planId === 'plan-net').sort((a, b) => a.workIndex - b.workIndex);
  let previous = names(plan[0].sessions[0]);
  for (const course of plan.slice(1)) {
    assert.equal(course.sessions.filter(s => s.kind === 'regular').length, 1);
    const next = names(course.sessions[0]);
    assert.deepEqual(next, [previous.at(-1), ...previous.slice(0, -1)]);
    previous = next;
  }
});

test('старое сохранение переносит пользовательскую очередь и историю в сентябрь', () => {
  const legacy = {
    version: 1, revision: 3, clockStart: '2026-12-09T11:10', now: '2026-12-09T11:10',
    today: '2026-12-09', createdAt: wallStart, group: 'ИКБО-12-24',
    students: [{ id: 'my-student', name: 'Студент из прежней версии' }],
    courses: [{
      id: 'custom-plan', title: 'Прежняя дисциплина', work: 'Лабораторная № 1', teacher: 'Виктор Андреевич',
      mode: 'booking', capacity: 6, minutes: 15, opensAt: '2026-12-01T09:00', roster: [], invitations: [], waitlist: [],
      sessions: [{ id: 'my-session', date: '2026-12-07', time: '13:00', kind: 'regular', status: 'closed',
        capacity: 6, liveMinute: 840, entries: [{ studentId: 'my-student', status: 'done' }] }]
    }]
  };
  const migrated = migrateState(legacy, wallStart);
  const course = migrated.courses.find(c => c.id === 'custom-plan');
  assert.equal(migrated.today, '2026-09-16');
  assert.equal(migrated.groups.length, 3);
  assert.equal(course.sessions[0].date, '2026-09-14');
  assert.equal(course.sessions[0].entries[0].status, 'done');
  assert.equal(course.sessions[0].entries[0].courseId, course.id);
  assert.equal(migrated.students.find(s => s.id === 'my-student').group, course.group);
  assert.equal(legacy.version, 1);
  assert.deepEqual(migrateState(migrated, wallStart), migrated);
});

test('после публикации свободная пара меняет работу, занятая или проведённая сохраняет своё назначение', () => {
  const ordinaryDates = ['2026-09-23', '2026-09-30', '2026-10-07', '2026-10-14'];
  const sessions = ordinaryDates.concat(['2026-12-09', '2026-12-16']).map((date, index) => ({
    date, time: '11:10', kind: index < 4 ? 'regular' : 'reserve', room: 'А-101'
  }));
  const state = applyAction(makeSeed(undefined, wallStart), semesterAction({
    sessions, works: [{ title: 'Деревья', count: 2 }, { title: 'Циклы', count: 2 }]
  }), wallStart);
  const [first, second] = state.courses.slice(-2);
  const allocation = {
    type: 'updateAllocation', role: 'teacher', group: first.group, teacherName: first.teacher, planId: first.planId,
    works: [{ courseId: first.id, count: 1 }, { courseId: second.id, count: 3 }]
  };
  const movable = first.sessions[1].id;
  const updated = applyAction(state, { ...allocation, expectedRevision: state.revision }, wallStart);
  const moved = updated.courses.find(c => c.id === second.id);
  assert.deepEqual(moved.sessions.filter(s => s.kind === 'regular').map(s => s.date), ordinaryDates.slice(1));
  assert.equal(moved.sessions[0].id, movable);
  assert.deepEqual(moved.sessions.filter(s => s.kind === 'reserve'), first.sessions.filter(s => s.kind === 'reserve'));

  const occupied = applyAction(state, {
    type: 'book', role: 'student', courseId: first.id, sessionId: movable, studentId: 'anna'
  }, wallStart);
  assert.throws(() => applyAction(occupied, allocation, wallStart), error => error.status === 409);
  assert.equal(occupied.courses.find(c => c.id === first.id).sessions[1].entries[0].studentId, 'anna');
  const run = (saved, type) => applyAction(saved, {
    type, role: 'teacher', group: first.group, teacherName: first.teacher, courseId: first.id, sessionId: movable
  }, wallStart);
  const closed = run(run(run(occupied, 'startSession'), 'complete'), 'finishSession');
  assert.throws(() => applyAction(closed, allocation, wallStart), error => error.status === 409);
  const invalid = { ...allocation, works: [{ courseId: first.id, count: 1 }, { courseId: second.id, count: 5 }] };
  assert.throws(() => applyAction(state, invalid, wallStart));
});

test('запись на другую работу не мешает начать текущую пару, повторная отметка сдачи защищена', () => {
  let state = makeSeed(undefined, wallStart);
  const current = state.courses.find(c => c.id === 'db');
  const later = state.courses.find(c => c.id === 'db-w3');
  const start = {role:'teacher', type:'startSession', courseId:current.id, sessionId:'db-1', expectedCourseRevision:1};
  state = applyAction(state, {role:'student', type:'book', studentId:'anna', courseId:later.id, sessionId:later.sessions[0].id}, wallStart);
  state = applyAction(state, start, wallStart);
  const mark = {...start, type:'complete', expectedCourseRevision:state.courses.find(c => c.id === 'db').revision};
  state = applyAction(state, mark, wallStart);
  assert.throws(() => applyAction(state, mark, wallStart), /очередь уже обновилась/);
  const rows = state.courses.find(c => c.id === 'db').sessions[0].entries;
  assert.equal(rows.find(e => e.status === 'active').studentId, 'maria');
});
