import { ctx, esc, icon, minutesTime, getCourse } from './ui.js';
import { openCourse } from './course.js';

const dayNames = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const historyLabels = { done: 'Сдано', absent: 'Пропуск', deferred: 'Не хватило времени' };
const calendar = { offset: 0, date: '', kind: 'all' };
let recordsTab = 'upcoming';
let recordsDiscipline = '';

function dateString(date) {
  return date.toISOString().slice(0, 10);
}

function shiftDate(iso, days) {
  const date = new Date(iso + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return dateString(date);
}

function firstDay(iso, weekOffset) {
  const weekday = new Date(iso + 'T12:00:00Z').getUTCDay();
  return shiftDate(iso, -((weekday + 6) % 7) + 7 * weekOffset);
}

function readableDate(iso, options) {
  return new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', ...options })
    .format(new Date(iso + 'T12:00:00Z'));
}

function weekLabel(start, end) {
  const short = {day: 'numeric', month: 'long'};
  const since = start.slice(0, 7) === end.slice(0, 7)
    ? Number(start.slice(-2))
    : readableDate(start, short);
  return since + ' — ' + readableDate(end, {...short, year:'numeric'}).replace(/\s*г\.$/, '');
}

function allPairs() {
  return ctx.state.courses.flatMap(course =>
    course.sessions.map(session => ({course, session}))
  ).sort((a, b) => a.session.date.localeCompare(b.session.date)
    || a.session.time.localeCompare(b.session.time)
    || a.course.title.localeCompare(b.course.title, 'ru'));
}

function worksLabel(count) {
  const num = count % 100;
  const last = count % 10;
  if (num >= 11 && num <= 14) return count + ' работ';
  if (last === 1) return count + ' работа';
  if (last >= 2 && last <= 4) return count + ' работы';
  return count + ' работ';
}

// Each work links to the same physical reserve meeting.
function calendarPairs() {
  const unique = new Map();
  for (const {course, session} of allPairs()) {
    const key = session.shared ? session.id : course.id + '/' + session.id;
    if (!unique.has(key)) unique.set(key, {course, session, works:[]});
    unique.get(key).works.push(course);
  }
  for (const item of unique.values()) {
    if (item.works.length === 1) continue;
    item.works.sort((a,b) => (a.workIndex || 0) - (b.workIndex || 0));
    const myEntry = ctx.role === 'student' && ownEntry(item.session);
    const mine = item.works.find(course => course.id === myEntry?.courseId);
    const debt = ctx.role === 'student' && item.works.find(course =>
      course.waitlist.some(request => request.studentId === ctx.studentId));
    item.course = mine || debt || item.works[0];
  }
  return [...unique.values()];
}

function weekOffset(date) {
  return Math.round((Date.parse(firstDay(date,0)) - Date.parse(firstDay(ctx.state.today,0))) / (7*86400000));
}

function visibleWeeks(pairs) {
  const offsets = new Set([0, ...pairs.map(({session}) => weekOffset(session.date))]);
  const min = Math.min(...offsets);
  const max = Math.max(...offsets);
  calendar.offset = Math.min(max,Math.max(min,calendar.offset));
  offsets.add(calendar.offset);
  return {min,max,offsets:[...offsets].sort((a,b) => a-b)};
}

function entriesInLine(session) {
  return session.entries.filter(entry => ['waiting', 'active'].includes(entry.status));
}

function pill(text, tone = 'muted') {
  return `<span class="tt-pill tt-pill-${tone}">${esc(text)}</span>`;
}

function emptyState(iconName, title, detail) {
  return `<div class="tt-empty">
    <span class="tt-empty-icon">${icon(iconName,24)}</span>
    <strong>${esc(title)}</strong><span>${esc(detail)}</span>
  </div>`;
}

function courseSymbol(course) {
  const theme = ['blue','violet','teal'].includes(course.theme) ? course.theme : 'blue';
  return `<span class="tt-symbol tt-symbol-${theme}" aria-hidden="true">${icon(course.icon || 'book',22)}</span>`;
}

function queueNote(course, session, entry) {
  if (entry?.status === 'active') return 'Идёт ваша защита';
  if (!entry || entry.status !== 'waiting') return '';
  const queue = entriesInLine(session);
  const index = queue.indexOf(entry);
  if (index < 0) return '';
  const ahead = queue.slice(0,index).reduce((total,person) =>
    total + (getCourse(person.courseId)?.minutes ?? course.minutes), 0);
  const time = session.status === 'active' && Number.isFinite(session.liveMinute)
    ? minutesTime('00:00', session.liveMinute + ahead)
    : minutesTime(session.time,ahead);
  const place = session.status === 'active'
    ? '№ ' + (queue.slice(0,index).filter(person => person.status === 'waiting').length + 1) + ' среди ожидающих'
    : 'Место № ' + (index + 1);
  return place + ' · примерно в ' + time;
}

function statusPill(session, entry, personal) {
  if (entry && historyLabels[entry.status]) {
    return pill(historyLabels[entry.status], entry.status === 'done' ? 'green' : 'muted');
  }
  if (session.status === 'active') return pill('Идёт пара', 'green');
  if (session.status === 'closed') return pill('Завершена');
  if (entry?.status === 'waiting' && !personal) return pill('Вы записаны','blue');
  if (session.kind === 'reserve') return pill('Досдача', 'amber');
  return pill('Основная пара');
}

function roomLabel(room) {
  if (!room) return '';
  return /^(ауд|онлайн|корп|каб)/iu.test(room) ? room : 'Ауд. ' + room;
}

function ownEntry(session, courseId) {
  const entries = session.entries.filter(person => person.studentId === ctx.studentId &&
    (!courseId || !person.courseId || person.courseId === courseId));
  return entries.find(person => ['active','waiting'].includes(person.status)) || entries.at(-1);
}

function pairRow(item, personal) {
  const {course, session} = item;
  const entry = ctx.role === 'student' && ownEntry(session,course.id);
  const ownQueue = entry && queueNote(course, session, entry);
  const shared = !personal && session.shared;
  const workTitle = shared ? 'Общая досдача · ' + worksLabel(item.works.length) : course.work;
  const accessibleName = [course.title, workTitle, readableDate(session.date, {day:'numeric', month:'long'}), session.time, 'Открыть очередь'].join(', ');
  const meta = [roomLabel(session.room), session.kind === 'reserve' ? 'Досдача группы' : course.mode === 'rotation' ? 'Ротация' : 'По записи'];
  if (shared) {
    const occupied = session.entries.filter(person => ['active','waiting','done'].includes(person.status)).length;
    meta[1] = occupied + ' из ' + session.capacity + ' мест';
  }
  if (ownQueue) meta.push(ownQueue);
  if (entry?.status === 'done' && Number.isFinite(entry.actualMinutes)) meta.push('Защита · ' + entry.actualMinutes + ' мин');
  return `<button type="button" class="tt-row" data-course="${esc(course.id)}" data-session="${esc(session.id)}" aria-label="${esc(accessibleName)}">
    <span class="tt-time"><b>${esc(session.time)}</b><small>${esc(minutesTime(session.time,90))}</small></span>
    ${courseSymbol(course)}
    <span class="tt-body"><strong>${esc(course.title)}</strong><span class="tt-work">${esc(workTitle)}</span><small>${esc(meta.filter(Boolean).join(' · '))}</small></span>
    ${statusPill(session, entry, personal)}
    <span class="tt-arrow" aria-hidden="true">${icon('chevron-right',17)}</span>
  </button>`;
}

function dateGroups(pairs, personal = false) {
  const groups = new Map();
  for (const pair of pairs) {
    const key = pair.session.date;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(pair);
  }
  return Array.from(groups, ([day, list]) => `<section class="tt-day-block">
    <div class="tt-day-label"><h2>${esc(readableDate(day,{day:'numeric',month:'long'}))}</h2><span>${esc(readableDate(day,{weekday:'long'}))}</span>${day === ctx.state.today ? pill('Сегодня','blue') : ''}</div>
    <div class="tt-list">${list.map(item => pairRow(item, personal)).join('')}</div>
  </section>`).join('');
}

function weekPicker(start, pairs, weeks) {
  const months = new Map();
  for (const offset of weeks.offsets) {
    const monday = firstDay(ctx.state.today,offset);
    const month = readableDate(shiftDate(monday,3),{month:'long',year:'numeric'}).replace(/\s*г\.$/, '');
    if (!months.has(month)) months.set(month,[]);
    months.get(month).push(`<option value="${offset}"${offset === calendar.offset ? ' selected' : ''}>${esc(weekLabel(monday,shiftDate(monday,6)))}</option>`);
  }
  const options = [...months].map(([month,items]) =>
    `<optgroup label="${esc(month[0].toUpperCase()+month.slice(1))}">${items.join('')}</optgroup>`).join('');
  return `<section class="tt-picker" aria-label="Выбор недели и дня">
    <div class="tt-picker-title"><label class="tt-month"><span class="tt-month-icon">${icon('calendar',19)}</span><select data-week-select aria-label="Перейти к неделе семестра">${options}</select>${icon('chevron-down',15)}</label>
      <div class="tt-week-nav">
        <button type="button" class="tt-nav-arrow" data-step="-1" ${calendar.offset <= weeks.min ? 'disabled' : ''} aria-label="Предыдущая неделя">${icon('chevron-left',17)}</button>
        <button type="button" class="tt-reset-week" data-this-week>Эта неделя</button>
        <button type="button" class="tt-nav-arrow" data-step="1" ${calendar.offset >= weeks.max ? 'disabled' : ''} aria-label="Следующая неделя">${icon('chevron-right',17)}</button>
      </div>
    </div>
    <div class="tt-days">${dayNames.map((day,index) => {
      const date = shiftDate(start,index);
      const hasPairs = pairs.some(item => item.session.date === date);
      const current = date === ctx.state.today;
      const selected = date === calendar.date;
      return `<button type="button" data-date="${date}" aria-label="${esc(readableDate(date,{weekday:'long',day:'numeric',month:'long'}))}" aria-pressed="${selected}" class="tt-day ${current ? 'tt-today' : ''} ${selected ? 'tt-selected' : ''} ${hasPairs ? 'tt-has-pairs' : ''}"><span>${day}</span><b>${Number(date.slice(-2))}</b><i aria-hidden="true"></i></button>`;
    }).join('')}</div>
  </section>`;
}

function scheduleContents() {
  const events = calendarPairs();
  const weeks = visibleWeeks(events);
  const start = firstDay(ctx.state.today, calendar.offset);
  const end = shiftDate(start,6);
  if (calendar.date && (calendar.date < start || calendar.date > end)) calendar.date = '';
  const pairs = events.filter(({session}) => session.date >= start && session.date <= end);
  const filtered = pairs.filter(({session}) =>
    (!calendar.date || session.date === calendar.date) && (calendar.kind === 'all' || session.kind === calendar.kind));
  return `<header class="tt-heading"><div><h1>Расписание</h1><p>Занятия и досдачи группы ${esc(ctx.state.group)}.</p></div></header>
    ${weekPicker(start, pairs, weeks)}
    <div class="tt-toolbar"><div class="tt-switches" aria-label="Тип занятия">${[['all','Все занятия'],['regular','Основные'],['reserve','Досдачи']].map(([value,label]) =>
      `<button type="button" data-kind="${value}" class="tt-switch" aria-pressed="${calendar.kind === value}">${label}</button>`
    ).join('')}</div>${calendar.date ? '<button type="button" class="tt-inline" data-week-view>Вся неделя</button>' : ''}</div>
    ${filtered.length ? dateGroups(filtered) : emptyState('calendar','Занятий нет','Выберите другой день, тип занятия или неделю.')}`;
}

function studentWaitlist() {
  return ctx.state.courses.flatMap(course => (course.waitlist || [])
    .filter(item => item.studentId === ctx.studentId && (!item.courseId || item.courseId === course.id)).map(item => ({course,item})));
}

function waitRow({course,item}) {
  let reason = {absent:'Пропущена пара',deferred:'Не хватило времени на паре',full:'Все места заняты'}[item.reason] || 'Ожидание места';
  const origin = course.sessions.find(s => s.id === item.originSessionId);
  if (origin) reason += ' · ' + readableDate(origin.date,{day:'numeric', month:'long'});
  const reserve = course.sessions.find(s => s.kind === 'reserve' && s.status === 'planned' && s.date >= ctx.state.today);
  return `<button type="button" class="tt-row tt-wait-row" data-course="${esc(course.id)}" data-session="${esc(reserve?.id || item.originSessionId || '')}">
    ${courseSymbol(course)}<span class="tt-body"><strong>${esc(course.title)}</strong><span class="tt-work">${esc(course.work)}</span><small>${esc(reason)}</small></span>
    ${pill('Лист ожидания','amber')}<span class="tt-arrow">${icon('chevron-right',17)}</span>
  </button>`;
}

function recordsContents() {
  const titles = [...new Set(ctx.state.courses.map(course => course.title))].sort((a,b) => a.localeCompare(b,'ru'));
  if (!titles.includes(recordsDiscipline)) recordsDiscipline = '';
  const selectedCourse = course => !recordsDiscipline || course.title === recordsDiscipline;
  const upcoming = [];
  const history = [];
  for (const pair of allPairs()) {
    if (!selectedCourse(pair.course)) continue;
    const entry = ownEntry(pair.session,pair.course.id);
    if (!entry) continue;
    if (pair.session.status === 'closed' || historyLabels[entry.status]) history.push(pair);
    else upcoming.push(pair);
  }
  const waiting = studentWaitlist().filter(({course}) => selectedCourse(course));
  const disciplineControl = titles.length < 2 ? '' : `<label class="tt-course-filter">${icon('filter',15)}
    <select data-record-discipline aria-label="Фильтр записей по дисциплине"><option value="">Все дисциплины</option>${titles.map(name =>
      `<option value="${esc(name)}"${name === recordsDiscipline ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select>${icon('chevron-down',13)}</label>`;
  const tabs = [
    ['upcoming','Предстоящие',upcoming.length],['waiting','Лист ожидания',waiting.length],['history','История',history.length]
  ];
  let section = '';
  if (recordsTab === 'upcoming') {
    section = upcoming.length ? dateGroups(upcoming,true) : emptyState('ticket','Предстоящих записей нет','Откройте очередь по нужной дисциплине и выберите занятие.');
  } else if (recordsTab === 'waiting') {
    section = waiting.length ? `<div class="tt-list">${waiting.map(waitRow).join('')}</div>`
      : emptyState('users','Вы не в листе ожидания','Здесь появятся ваши запросы на досдачу.');
  } else {
    section = history.length ? dateGroups([...history].reverse(),true)
      : emptyState('clock','История пока пуста','После занятия здесь появится результат вашей записи.');
  }
  return `<header class="tt-heading"><div><h1>Мои записи</h1><p>Ваши места в очередях, запросы на досдачу и результаты защит.</p></div></header>
    <div class="tt-toolbar tt-record-tools"><div class="tt-switches" aria-label="Раздел записей">${tabs.map(([value,label,count]) =>
      `<button type="button" data-record-tab="${value}" class="tt-switch" aria-pressed="${recordsTab === value}">${label} <span>${count}</span></button>`
    ).join('')}</div>${disciplineControl}</div>
    ${section}`;
}

export function scheduleView() {
  return `<section class="tt-view" data-tt="schedule">${scheduleContents()}</section>`;
}

export function recordsView() {
  return `<section class="tt-view" data-tt="records">${recordsContents()}</section>`;
}

export function bindSchedule(container) {
  const view = container.matches?.('[data-tt]') ? container : container.querySelector('[data-tt]');
  if (!view) return;
  view.onchange = event => {
    const selector = event.target;
    if (selector.matches('[data-week-select]')) {
      calendar.offset = Number(selector.value);
      calendar.date = '';
      view.innerHTML = scheduleContents();
      view.querySelector('[data-week-select]').focus({preventScroll:true});
    } else if (selector.matches('[data-record-discipline]')) {
      recordsDiscipline = selector.value;
      view.innerHTML = recordsContents();
      view.querySelector('[data-record-discipline]')?.focus({preventScroll:true});
    }
  };
  view.onclick = event => {
    const button = event.target.closest('button');
    if (!button || !view.contains(button)) return;
    if ('course' in button.dataset) {
      openCourse(button.dataset.course, button.dataset.session || undefined);
      return;
    }
    if ('step' in button.dataset) {
      calendar.offset += Number(button.dataset.step);
      calendar.date = '';
    } else if ('thisWeek' in button.dataset) {
      calendar.offset = 0;
      calendar.date = '';
    } else if ('date' in button.dataset) {
      calendar.date = calendar.date === button.dataset.date ? '' : button.dataset.date;
    } else if ('kind' in button.dataset) {
      calendar.kind = button.dataset.kind;
    } else if ('weekView' in button.dataset) {
      calendar.date = '';
    } else if ('recordTab' in button.dataset) {
      recordsTab = button.dataset.recordTab;
    } else {
      return;
    }
    const selected = [...button.attributes].find(attribute => attribute.name.startsWith('data-'));
    view.innerHTML = view.dataset.tt === 'schedule' ? scheduleContents() : recordsContents();
    if (selected) {
      const replacement = [...view.querySelectorAll('button')].find(item => item.getAttribute(selected.name) === selected.value);
      replacement?.focus({preventScroll:true});
    }
  };
}
