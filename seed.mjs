const DAY = 86_400_000;
const MINUTE = 60_000;
const dateAfter = (date, offset) => new Date(Date.parse(date + 'T12:00Z') + offset * DAY).toISOString().slice(0, 10);
const timeInMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

const groups = [
  { name: 'ИКБО-12-24', students: [
    ['anna', 'Анна Кузнецова'], ['ivan', 'Иван Соколов'], ['maria', 'Мария Волкова'],
    ['artem', 'Артём Васильев'], ['sofia', 'Софья Лебедева'], ['egor', 'Егор Смирнов'],
    ['daria', 'Дарья Морозова'], ['kirill', 'Кирилл Орлов'], ['alisa', 'Алиса Павлова'],
    ['nikita', 'Никита Фёдоров'], ['vera', 'Вера Петрова'], ['maksim', 'Максим Белов']
  ] },
  { name: 'ИКБО-13-24', students: [
    ['liza', 'Елизавета Титова'], ['pavel', 'Павел Крылов'], ['diana', 'Диана Егорова'],
    ['timofei', 'Тимофей Марков'], ['olga', 'Ольга Селезнёва'], ['roman', 'Роман Зимин'],
    ['sveta', 'Светлана Попова'], ['semen', 'Семён Яшин'], ['kira', 'Кира Воронцова'],
    ['denis', 'Денис Климов']
  ] },
  { name: 'ИКБО-14-24', students: [
    ['nastya', 'Анастасия Фролова'], ['gleb', 'Глеб Ларионов'], ['zoya', 'Зоя Чернова'],
    ['ilya', 'Илья Зайцев'], ['nina', 'Нина Романова'], ['vadim', 'Вадим Осипов'],
    ['yulia', 'Юлия Беляева'], ['anton', 'Антон Соловьёв'], ['veronika', 'Вероника Зорина']
  ] }
];
const disciplines = [
  { key: 'db', title: 'Базы данных', workKind: 'Лабораторная работа', teacher: 'Алексей Викторович Соколов',
    theme: 'blue', icon: 'database', mode: 'booking', minutes: 15, workCount: 7, reserveCount: 3,
    dayOffset: 0, times: ['11:10', '12:50', '14:40'], room: 'А-312' },
  { key: 'code', title: 'Программирование', workKind: 'Практическая работа', teacher: 'Елена Андреевна Миронова',
    theme: 'violet', icon: 'code', mode: 'booking', minutes: 12, workCount: 7, reserveCount: 2,
    dayOffset: 1, times: ['09:30', '11:10', '12:50'], room: 'Б-204' },
  { key: 'net', title: 'Компьютерные сети', workKind: 'Практическая работа', teacher: 'Дмитрий Олегович Егоров',
    theme: 'teal', icon: 'network', mode: 'rotation', minutes: 7, workCount: 15, reserveCount: 2,
    dayOffset: 2, times: ['12:50', '14:40', '16:20'], room: 'В-106' }
];

function rotate(ids, offset) {
  const split = ids.length - offset % ids.length;
  return ids.slice(split).concat(ids.slice(0, split));
}
function regularBookings(spec, ids, workIndex, part, groupIndex, today, opensAt) {
  const capacity = Math.floor(90 / spec.minutes);
  if (workIndex === 1) return ids.slice(part * capacity, (part + 1) * capacity);
  if (opensAt > today + 'T11:10') return [];
  if (groupIndex === 0 && workIndex === 2) {
    const slots = spec.key === 'db' ? [[1, 2, 0, 3, 4], [5, 6, 7]] : [[4, 1, 9], [10, 11]];
    return slots[part].map(i => ids[i]);
  }
  if (groupIndex === 0 && workIndex >= 3) {
    if (workIndex === 3) return part === 0 ? [ids[2], ids[4]] : [ids[6]];
    return [];
  }
  const demand = groupIndex === 1 ? ids.length : ids.length - 2;
  const ordered = rotate(ids, workIndex + groupIndex).slice(0, demand);
  return ordered.slice(part * capacity, (part + 1) * capacity);
}
function closePastSession(session, course, ids, groupIndex, week, clockStart, wallNow) {
  const start = wallNow + Date.parse(session.date + 'T' + session.time + ':00Z') - Date.parse(clockStart + ':00Z');
  const absentStudent = ids[(course.icon === 'code' ? groupIndex : 4 + groupIndex + week) % ids.length];
  const deferredStudent = week % 2 === 1 ? session.entries.at(-1)?.studentId : undefined;
  const defendedCount = session.entries.filter(e => ![absentStudent, deferredStudent].includes(e.studentId)).length;
  let elapsed = 0;
  let defended = 0;
  for (const [index, entry] of session.entries.entries()) {
    if (entry.studentId === absentStudent || entry.studentId === deferredStudent) {
      entry.status = entry.studentId === absentStudent ? 'absent' : 'deferred';
      course.waitlist.push({ studentId: entry.studentId, originSessionId: session.id, reason: entry.status });
    } else {
      entry.status = 'done';
      // Долгие ответы заполняют пару, последний студент остаётся на досдачу.
      defended++;
      entry.actualMinutes = deferredStudent ? Math.round(90 * defended / defendedCount) - elapsed
        : course.minutes - (index + week) % 4;
      entry.startedAt = start + elapsed * MINUTE;
      elapsed += entry.actualMinutes;
      entry.finishedAt = start + elapsed * MINUTE;
    }
  }
  session.status = 'closed';
  session.startedAt = start;
  session.finishedAt = start + 90 * MINUTE;
  session.effectiveStartMinute = timeInMinutes(session.time);
  session.liveMinute = session.effectiveStartMinute + 90;
  session.remainingMinutes = 0;
}
function semesterPlan(spec, group, groupIndex, today, wallNow) {
  const ids = group.students.map(([id]) => id);
  const rotation = spec.mode === 'rotation';
  const roster = [2, 5, 7, 4, 6, 0, 9, 3, 1, 8, 11, 10].filter(i => i < ids.length).map(i => ids[i]);
  const currentWork = rotation ? 3 : 2;
  const weeksPerWork = rotation ? 1 : 2;
  const prefix = spec.key + (groupIndex ? '-g' + (groupIndex + 1) : '');
  const planId = 'plan-' + prefix;
  const weekDate = week => dateAfter(today, -14 + spec.dayOffset + week * 7);
  const time = spec.times[groupIndex];
  const capacity = Math.floor(90 / spec.minutes);
  const session = (id, week, kind) => ({
    id, kind, date: weekDate(week), time, room: spec.room, status: 'planned', capacity,
    liveMinute: timeInMinutes(time), entries: []
  });
  const reserves = Array.from({ length: spec.reserveCount }, (_, index) => ({
    ...session(prefix + '-reserve-' + (index + 1), spec.workCount * weeksPerWork + index, 'reserve'), shared: true
  }));
  const courses = [];
  for (let workIndex = 1; workIndex <= spec.workCount; workIndex++) {
    const id = workIndex === currentWork ? prefix : prefix + '-w' + workIndex;
    const firstWeek = (workIndex - 1) * weeksPerWork;
    const startOfTerm = spec.key === 'db' && groupIndex === 0;
    const opensAt = startOfTerm ? dateAfter(weekDate(0), -1) + 'T09:00'
      : dateAfter(weekDate(rotation ? 0 : firstWeek), rotation ? -3 : -16) + 'T09:00';
    const course = {
      id, planId, workIndex, title: spec.title, work: spec.workKind + ' № ' + workIndex, teacher: spec.teacher,
      group: group.name, minutes: spec.minutes, capacity, theme: spec.theme, icon: spec.icon, mode: spec.mode,
      opensAt, roster: rotation ? roster.slice() : [], waitlist: [], sessions: []
    };
    for (let part = 0; part < weeksPerWork; part++) {
      const week = firstWeek + part;
      const meeting = session(id + '-' + (part + 1), week, 'regular');
      const participants = rotation ? rotate(roster, week) : regularBookings(spec, ids, workIndex, part, groupIndex, today, opensAt);
      meeting.entries = participants.map(studentId => ({ studentId, courseId: id, status: 'waiting' }));
      if (meeting.date < today) closePastSession(meeting, course, ids, groupIndex, week, today + 'T11:10', wallNow);
      course.sessions.push(meeting);
    }
    course.sessions.push(...reserves);
    courses.push(course);
  }
  // Назначенная досдача занимает одно место в общей паре семестра.
  const previous = courses[0];
  const debtIndex = previous.waitlist.findIndex(w => w.studentId !== ids[0]);
  if (debtIndex >= 0) {
    const [debt] = previous.waitlist.splice(debtIndex, 1);
    reserves[0].entries.push({ ...debt, status: 'waiting', courseId: previous.id });
  }
  return { current: courses[currentWork - 1], others: courses.filter(c => c.workIndex !== currentWork) };
}

export function makeSeed(today = '2026-09-16', wallNow = Date.now()) {
  const students = groups.flatMap(group => group.students.map(([id, name]) => ({ id, name, group: group.name })));
  const courses = groups.flatMap((group, index) => {
    const plans = disciplines.map(spec => semesterPlan(spec, group, index, today, wallNow));
    return [...plans.map(plan => plan.current), ...plans.flatMap(plan => plan.others)];
  });
  const clockStart = today + 'T11:10';
  return {
    version: 2, revision: 1, today, now: clockStart, clockStart, createdAt: wallNow,
    groups: groups.map(group => group.name), group: groups[0].name, students, courses
  };
}
