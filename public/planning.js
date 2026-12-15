import { ctx, applyScope, esc, icon, modal, closeModal, act, dateLabel, studentName, getCourse } from './ui.js';
import { openCourse } from './course.js';

let filterPending = false;

const reasonLabel = {
  full: 'Основные пары заполнены',
  absent: 'Пропустил занятие',
  deferred: 'До студента не дошла очередь',
};

function addDays(date, days) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const maxMeetings = 60;
const actions = (next, first = false) => `<div class="plan-actions"><button type="button" class="plan-btn" data-plan-prev>${first ? 'Отмена' : 'Назад'}</button>
  <button type="submit" class="plan-btn primary">${next}</button></div>`;

function steps(active) {
  return '<div class="plan-steps">' + ['Дисциплина','Занятия','Работы'].map((name, i) =>
    `<span class="${i === active ? 'current' : ''}"><b>${i < active ? icon('check', 13) : i + 1}</b>${name}</span>`
  ).join('<i></i>') + '</div>';
}

function makeDraft() {
  const subject = ctx.state.courses[0];
  return {title:'', teacher:ctx.teacherName || subject?.teacher || '', group:ctx.state.group,
    mode:'booking', minutes:15, opensAt:ctx.state.now.slice(0,16), total:14, reserve:2,
    start:addDays(ctx.state.today,1), interval:7, time:'11:10', room:'', overrides:[],
    defaultCount:3, workCount:4, works:[], workMode:null};
}

function estimate(minutes) {
  const total = ctx.state.students.length;
  return `<div class="plan-estimate"><span class="plan-icon-blue">${icon('clock',20)}</span>
    <div><strong>Около ${Math.floor(90 / minutes)} чел. за пару</strong>
    <p>Пара — 90 мин. На всю группу (${total} чел.) ориентировочно потребуется ${total * minutes} мин.</p></div></div>`;
}

function firstStep(draft) {
  const titles = [...new Set(ctx.state.courses.map(c => c.title))];
  const node = modal('План на семестр', `<form class="plan-form" data-plan-first>${steps(0)}
    <div class="plan-profile">${icon('users',17)} <strong>${esc(draft.group)}</strong><span>·</span>${esc(draft.teacher)}</div>
    <label class="plan-input">Дисциплина<input required name="title" maxlength="100" list="plan-course-list" placeholder="Например, Базы данных" value="${esc(draft.title)}"></label>
    <datalist id="plan-course-list">${titles.map(t=>`<option value="${esc(t)}">`).join('')}</datalist>
    <fieldset class="plan-fieldset"><legend>Режим на семестр</legend><div class="plan-modes">
      <label><input type="radio" name="mode" value="booking" ${draft.mode === 'booking' ? 'checked' : ''}>
        <span><strong>Запись на пару</strong><small>Для каждой работы студент выбирает одну из доступных дат.</small></span></label>
      <label><input type="radio" name="mode" value="rotation" ${draft.mode === 'rotation' ? 'checked' : ''}>
        <span><strong>Ротация</strong><small>На каждую работу отводится одна пара. Очерёдность группы сдвигается.</small></span></label>
    </div></fieldset>
    <div class="plan-grid">
      <label class="plan-input">Среднее время защиты, мин<input name="minutes" type="number" step="1" min="1" max="90" value="${draft.minutes}" required></label>
      <label class="plan-input">Открытие записи (МСК)<input type="datetime-local" name="opensAt" required value="${esc(draft.opensAt)}"><small class="plan-time-help">Сейчас в демо ${esc(dateLabel(ctx.state.today))}, ${esc(ctx.state.now.slice(11,16))}</small></label>
    </div><div data-plan-estimate>${estimate(draft.minutes)}</div>
    ${actions('Выбрать занятия ' + icon('arrow-right',16), true)}</form>`, {wide:true});
  const form = node.querySelector('form');
  const fields = form.elements;
  fields.minutes.oninput = () => {
    form.querySelector('[data-plan-estimate]').innerHTML = fields.minutes.validity.valid ? estimate(Number(fields.minutes.value)) : '';
  };
  form.querySelector('[data-plan-prev]').onclick = closeModal;
  form.onsubmit = e => {
    e.preventDefault();
    fields.title.value = fields.title.value.trim();
    if (!fields.title.reportValidity()) return;
    draft.title = fields.title.value;
    draft.mode = fields.mode.value;
    draft.minutes = Number(fields.minutes.value);
    draft.opensAt = fields.opensAt.value;
    if (!draft.room) {
      const match = ctx.state.courses.find(c => c.title === draft.title);
      draft.room = match?.sessions.find(s=>s.kind === 'regular')?.room || '';
    }
    scheduleStep(draft);
  };
}

function sessionsFor(draft) {
  return Array.from({length:draft.total}, (_,i) => ({
    date:addDays(draft.start,draft.interval*i), time:draft.time, room:draft.room, ...draft.overrides[i],
    kind:i < draft.total - draft.reserve ? 'regular' : 'reserve'
  }));
}

function scheduleSummary(sessions) {
  const regular = sessions.filter(s=>s.kind === 'regular').length;
  return `<div class="plan-estimate"><span class="plan-icon-blue">${icon('calendar',20)}</span>
    <div><strong>Основных пар — ${regular} · На досдачу — ${sessions.length - regular}</strong>
    <p>${esc(dateLabel(sessions[0].date,{day:'numeric',month:'long',year:'numeric'}))} — ${esc(dateLabel(sessions.at(-1).date,{day:'numeric',month:'long',year:'numeric'}))}</p></div></div>`;
}

function sessionRows(sessions) {
  return sessions.map((s,i)=>`<fieldset class="plan-session" data-index="${i}"><legend>Пара ${i+1}
    <span class="plan-kind ${s.kind}">${s.kind === 'reserve' ? 'Досдача' : 'Основная'}</span></legend>
    <label class="plan-input">Дата<input type="date" name="date" min="${esc(ctx.state.today)}" value="${esc(s.date)}" required></label>
    <label class="plan-input">Начало<input type="time" name="lessonTime" value="${esc(s.time)}" required></label>
    <label class="plan-input">Аудитория<input name="lessonRoom" value="${esc(s.room)}" maxlength="50" required></label>
  </fieldset>`).join('');
}
function scheduleStep(draft) {
  const sessions = sessionsFor(draft);
  const node = modal('План на семестр', `<form class="plan-form" data-plan-schedule novalidate>${steps(1)}
    <div class="plan-work-line"><strong>${esc(draft.title)}</strong><span>Расписание группы ${esc(draft.group)}</span></div>
    <div class="plan-grid">
      <label class="plan-input">Дата первой пары<input name="start" type="date" min="${esc(ctx.state.today)}" value="${esc(draft.start)}" required></label>
      <label class="plan-input">Периодичность<select name="interval"><option value="7" ${draft.interval===7 ? 'selected':''}>Каждую неделю</option><option value="14" ${draft.interval===14 ? 'selected':''}>Через неделю</option></select></label>
      <label class="plan-input">Время начала (МСК)<input name="time" type="time" value="${esc(draft.time)}" required></label>
      <label class="plan-input">Аудитория<input name="room" value="${esc(draft.room)}" maxlength="50" placeholder="А-207" required></label>
      <label class="plan-input">Всего пар в семестре<input name="total" type="number" min="1" max="${maxMeetings}" value="${draft.total}" required></label>
      <label class="plan-input">Последних пар на досдачу<select name="reserve">${reserveOptions(draft)}</select></label>
    </div>
    <div data-plan-summary>${scheduleSummary(sessions)}</div>
    <details class="plan-all-dates"><summary>Уточнить даты, время и аудитории</summary>
      <div class="plan-sessions" data-plan-rows>${sessionRows(sessions)}</div></details>
    <p class="plan-error" data-plan-error role="alert" hidden></p>
    ${actions('Распределить работы ' + icon('arrow-right',16))}</form>`, {wide:true});
  const form = node.querySelector('form');
  const f = form.elements;
  const rows = form.querySelector('[data-plan-rows]');
  const summary = form.querySelector('[data-plan-summary]');
  const error = form.querySelector('[data-plan-error]');
  form.oninput = e => {
    const field = e.target;
    const row = field.closest('[data-index]');
    error.hidden = true;
    if (row) {
      const prop = {date:'date',lessonTime:'time',lessonRoom:'room'}[field.name];
      const i = Number(row.dataset.index);
      draft.overrides[i] ??= {};
      draft.overrides[i][prop] = field.value;
      summary.innerHTML = scheduleSummary(sessionsFor(draft));
      return;
    }
    if (!field.validity.valid) return;
    if (['total','reserve','interval'].includes(field.name)) draft[field.name] = Number(field.value);
    else draft[field.name] = field.value;
    if (field.name === 'total') {
      draft.reserve = Math.min(draft.reserve, draft.total - 1);
      f.reserve.innerHTML = reserveOptions(draft);
    }
    const refreshed = sessionsFor(draft);
    rows.innerHTML = sessionRows(refreshed);
    summary.innerHTML = scheduleSummary(refreshed);
  };
  form.querySelector('[data-plan-prev]').onclick = () => firstStep(draft);
  form.onsubmit = e => {
    e.preventDefault();
    const invalid = [...form.querySelectorAll('input,select')].find(field=>!field.validity.valid || !field.value.trim());
    if (invalid) {
      const details = invalid.closest('details');
      if (details) details.open = true;
      if (!invalid.value.trim()) invalid.value = '';
      invalid.reportValidity();
      return;
    }
    const all = sessionsFor(draft);
    const starts = all.map(s=>s.date+'T'+s.time);
    let issue = '';
    if (starts.some((s,i)=>i>0 && Date.parse(s+'Z') - Date.parse(starts[i-1]+'Z') < 90*60_000))
      issue = 'Укажите пары в хронологическом порядке с интервалом не меньше 90 минут.';
    if (draft.opensAt > starts[draft.total - draft.reserve - 1]) issue = 'Открытие записи должно быть не позднее начала последней основной пары. Проверьте дату на первом шаге.';
    if (issue) { error.textContent = issue; error.hidden = false; return; }
    workStep(draft);
  };
}

function prepareWorks(draft) {
  const regular = draft.total - draft.reserve;
  if (draft.mode === 'rotation') {
    draft.defaultCount = 1;
    draft.workCount = regular;
  } else if (draft.workMode !== draft.mode) {
    draft.defaultCount = regular % 3 === 0 ? 3 : regular % 2 === 0 ? 2 : 1;
    draft.workCount = regular / draft.defaultCount;
  } else {
    draft.workCount = Math.min(draft.workCount, regular);
  }
  if (draft.workMode !== draft.mode) draft.works.forEach(w=>{delete w.override;});
  draft.workMode = draft.mode;
  ensureWorks(draft);
}
function reserveOptions(draft) {
  return Array.from({length:draft.total}, (_, n) =>
    `<option value="${n}" ${n===draft.reserve?'selected':''}>${n}</option>`).join('');
}

function ensureWorks(draft) {
  while (draft.works.length < draft.workCount) {
    draft.works.push({title:`Лабораторная работа № ${draft.works.length + 1}`});
  }
}

function effectiveCount(draft, work) {
  return draft.mode === 'rotation' ? 1 : work.override ?? draft.defaultCount;
}

function workRows(draft) {
  const rotation = draft.mode === 'rotation';
  return draft.works.slice(0,draft.workCount).map((w,i)=>`<div class="plan-work-item" data-index="${i}">
    <label class="plan-input">Работа ${i+1}<input required maxlength="120" name="workTitle" value="${esc(w.title)}"></label>
    ${rotation ? '' : `<label class="plan-input">Пар на работу<input type="number" name="workSessions" min="1" max="${draft.total - draft.reserve}" required value="${effectiveCount(draft,w)}"></label>`}
    <div class="plan-work-dates" data-work-dates></div>
  </div>`).join('');
}

const shortSlot = s => dateLabel(s.date,{day:'numeric',month:'short',year:'numeric'}) + ' · ' + s.time;
function showAllocation(regular, list, counts, distribution) {
  let cursor = 0;
  [...list.children].forEach((row,i)=>{
    const assigned = regular.slice(cursor,cursor+counts[i]);
    row.querySelector('[data-work-dates]').textContent = assigned.length
      ? assigned.map(shortSlot).join('  /  ') : 'Доступных основных пар не осталось';
    cursor += counts[i];
  });
  const balance = regular.length - cursor;
  distribution.classList.toggle('over',balance!==0);
  distribution.textContent = balance === 0 ? `Распределены все основные пары (${regular.length})`
    : balance > 0 ? `Осталось распределить пар: ${balance} из ${regular.length}`
    : `Основных пар не хватает: ${-balance}. Доступно: ${regular.length}.`;
  return balance === 0;
}

function reservePreview(reserve) {
  if (!reserve.length) return '';
  return `<div class="plan-reserved"><strong>${icon('calendar',16)} Досдачи группы</strong>
    <div>${reserve.map(s=>`<span>${esc(shortSlot(s))} · ${esc(s.room)}</span>`).join('')}</div></div>`;
}

function workStep(draft) {
  prepareWorks(draft);
  const sessions = sessionsFor(draft);
  const regular = sessions.filter(s=>s.kind==='regular');
  const reserve = sessions.filter(s=>s.kind==='reserve');
  const rotation = draft.mode === 'rotation';
  const node = modal('План на семестр', `<form class="plan-form" data-plan-works>${steps(2)}
    <div class="plan-work-line"><strong>${esc(draft.title)}</strong><span>${esc(draft.group)} · ${rotation ? 'Ротация' : 'Запись на пару'}</span></div>
    ${rotation ? `<p class="plan-intro">На каждую работу отведена одна пара для всей группы. Работ в семестре — ${regular.length}.</p>` :
    `<div class="plan-grid"><label class="plan-input">Количество работ<input type="number" name="workCount" min="1" max="${regular.length}" required value="${draft.workCount}"></label>
    <label class="plan-input">Пар на работу по умолчанию<input type="number" name="defaultCount" min="1" max="${regular.length}" required value="${draft.defaultCount}"></label></div>`}
    <div class="plan-distribution" data-distribution aria-live="polite"></div>
    <div class="plan-work-list" data-work-list>${workRows(draft)}</div>
    ${reservePreview(reserve)}
    <p class="plan-error" data-plan-error role="alert" hidden></p>
    ${actions('Создать план')}</form>`, {wide:true});
  const form = node.querySelector('form');
  const list = form.querySelector('[data-work-list]');
  const error = form.querySelector('[data-plan-error]');
  const submit = form.querySelector('[type=submit]');
  const distribution = form.querySelector('[data-distribution]');
  function preview() {
    const counts = draft.works.slice(0,draft.workCount).map(w=>effectiveCount(draft,w));
    const valid = showAllocation(regular,list,counts,distribution);
    submit.disabled = !valid || !form.checkValidity();
  }
  list.oninput = e => {
    const f = e.target;
    const w = draft.works[Number(f.closest('[data-index]').dataset.index)];
    if (f.name === 'workTitle') w.title = f.value;
    if (f.name === 'workSessions' && f.validity.valid) {
      if (Number(f.value) === draft.defaultCount) delete w.override;
      else w.override = Number(f.value);
    }
    error.hidden = true;
    preview();
  };
  form.querySelectorAll('[name=workCount],[name=defaultCount]').forEach(field=>field.oninput = () => {
    if (field.validity.valid) {
      draft[field.name] = Number(field.value);
      ensureWorks(draft);
      list.innerHTML = workRows(draft);
    }
    error.hidden = true;
    preview();
  });
  form.querySelector('[data-plan-prev]').onclick = () => scheduleStep(draft);
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    const works = draft.works.slice(0,draft.workCount).map(w=>({title:w.title.trim(),count:effectiveCount(draft,w)}));
    if (works.some(w=>!w.title)) {
      error.textContent = 'Укажите название каждой работы.'; error.hidden = false; return;
    }
    submit.disabled = true;
    const subject = ctx.state.courses.find(c=>c.title===draft.title);
    try {
      await act({type:'createSemester',group:draft.group,title:draft.title,teacher:draft.teacher,mode:draft.mode,
        minutes:draft.minutes,opensAt:draft.opensAt,theme:subject?.theme||'blue',icon:subject?.icon||'book',
        works,sessions:sessions.map(s=>({...s,room:s.room.trim()}))},'Семестровый план создан');
      closeModal();
    } catch (failure) {
      error.textContent = failure.message; error.hidden = false; preview();
    }
  };
  preview();
}

export function openPlanner() {
  if (ctx.role === 'teacher') firstStep(makeDraft());
}
function layoutSignature(courses) {
  return JSON.stringify(courses.map(c=>[c.id,c.sessions.filter(s=>s.kind==='regular').map(s=>s.id)]));
}

export function openAllocation(courseId) {
  const course = getCourse(courseId);
  if (!course?.planId || course.mode !== 'booking' || ctx.role !== 'teacher') return;
  const courses = ctx.state.courses.filter(c=>c.planId===course.planId && c.group===course.group)
    .sort((a,b)=>a.workIndex-b.workIndex);
  const regular = courses.flatMap(c=>c.sessions.filter(s=>s.kind==='regular')).sort(bySlot);
  const reserve = course.sessions.filter(s=>s.kind==='reserve').sort(bySlot);
  const layout = layoutSignature(courses);
  const node = modal('Распределение пар',`<form class="plan-form" data-plan-allocation>
    <div class="plan-work-line"><strong>${esc(course.title)}</strong><span>${esc(ctx.state.group)} · ${esc(course.teacher)}</span></div>
    <p class="plan-intro">Меняйте число пар у работ. Прошедшие, начатые и занятые занятия закреплены за своей работой.</p>
    <div class="plan-distribution" data-distribution aria-live="polite"></div>
    <div class="plan-work-list" data-work-list>${courses.map(c=>`<div class="plan-work-item"><strong class="plan-allocation-title">${esc(c.work)}</strong>
      <label class="plan-input">Пар на работу<input type="number" name="workSessions" min="1" max="${regular.length}" required value="${c.sessions.filter(s=>s.kind==='regular').length}"></label>
      <div class="plan-work-dates" data-work-dates></div></div>`).join('')}</div>
    ${reservePreview(reserve)}
    <div><p class="plan-error" data-plan-error role="alert" hidden></p>
      <button class="plan-btn" type="button" data-plan-reload hidden>Загрузить актуальный план</button></div>${actions('Сохранить',true)}</form>`,{wide:true});
  const form = node.querySelector('form');
  const list = form.querySelector('[data-work-list]');
  const fields = [...form.querySelectorAll('[name=workSessions]')];
  const distribution = form.querySelector('[data-distribution]');
  const error = form.querySelector('[data-plan-error]');
  const submit = form.querySelector('[type=submit]');
  const preview = () => {
    const counts = fields.map(f=>Math.max(0,Number(f.value)));
    const valid = showAllocation(regular,list,counts,distribution);
    submit.disabled = !valid || !form.checkValidity();
  };
  const reload = form.querySelector('[data-plan-reload]');
  reload.onclick = async () => {
    reload.disabled = true;
    try {
      const response = await fetch('/api/state',{cache:'no-store'});
      if (!response.ok) throw new Error('Не удалось загрузить актуальный план.');
      applyScope(await response.json());
      ctx.render();
      if (getCourse(courseId)) openAllocation(courseId);
      else closeModal();
    } catch (failure) {
      error.textContent = failure.message; error.hidden = false; reload.disabled = false;
    }
  };
  form.querySelector('[data-plan-prev]').onclick = closeModal;
  list.oninput = () => { error.hidden = true; preview(); };
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const latest = ctx.state.courses.filter(c=>c.planId===course.planId && c.group===course.group)
        .sort((a,b)=>a.workIndex-b.workIndex);
      if (layoutSignature(latest) !== layout) throw new Error('Распределение уже изменилось. Загрузите актуальный план.');
      await act({type:'updateAllocation',courseId:course.id,planId:course.planId,group:ctx.state.group,
        expectedRevision:ctx.state.revision,works:courses.map((c,i)=>({courseId:c.id,count:Number(fields[i].value)}))}, 'Распределение сохранено');
      closeModal();
    } catch (failure) {
      error.textContent = failure.message; error.hidden = false;
      reload.hidden = !/обновилась|изменилось/.test(failure.message);
      preview();
    }
  };
  preview();
}

const bySlot = (a,b) => (a.date+a.time).localeCompare(b.date+b.time);

function reserveSessions(course) {
  return course.sessions.filter(s=>s.kind === 'reserve' && s.status !== 'closed' && s.date >= ctx.state.today)
    .sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
}

function freeSeats(course, session) {
  const used = session.entries.filter(e=>['waiting','active','done'].includes(e.status)).length;
  return Math.max(0, session.capacity - used);
}

function departmentStat(name, value, glyph, theme) {
  return `<div class="dept-stat"><span class="dept-glyph ${theme}">${icon(glyph,22)}</span>
    <div><span>${name}</span><strong>${value}</strong></div></div>`;
}

function courseDemand(course) {
  const reserve = reserveSessions(course);
  const waiting = course.waitlist?.length || 0;
  const free = reserve.reduce((sum,s)=>sum + freeSeats(course,s),0);
  return `<button type="button" class="dept-demand-row" data-demand="${esc(course.id)}">
    <span class="dept-glyph ${esc(course.theme)}">${icon(course.icon,20)}</span>
    <span class="dept-title"><strong>${esc(course.title)}</strong><small>${esc(course.work)}</small></span>
    <span class="dept-count ${waiting ? 'waiting' : ''}">Ждут: ${waiting}</span>
    <span class="dept-free">${reserve.some(s=>s.shared) ? 'Общих мест на досдачу' : 'Мест на досдачу'}: ${free}</span>
    ${icon('chevron-right',16)}</button>`;
}

function openDemand(course) {
  const waiting = course.waitlist || [];
  const reserve = reserveSessions(course);
  const node = modal(course.title, `<div class="dept-detail" data-dept-detail="${esc(course.id)}" data-revision="${ctx.state.revision}"><p class="dept-subtitle">${esc(course.work)} · ${esc(ctx.state.group)}</p>
    <h3>Ожидают места <span>${waiting.length}</span></h3>
    ${waiting.length ? `<ul class="dept-people">${waiting.map(w=>`<li><strong>${esc(studentName(w.studentId))}</strong><span>${esc(reasonLabel[w.reason] || 'Ожидает записи')}</span></li>`).join('')}</ul>` :
    '<p class="dept-empty">Все запросы по этой работе закрыты.</p>'}
    <h3>Досдачи группы <span>${reserve.length}</span></h3>
    ${reserve.length ? reserve.map(s=>`<button type="button" class="dept-slot" data-dept-session="${esc(s.id)}"><span>${icon('calendar',17)} ${esc(dateLabel(s.date))} · ${esc(s.time)} · ${esc(s.room)}</span><b>Свободно: ${freeSeats(course,s)}</b>${icon('chevron-right',15)}</button>`).join('') :
    '<p class="dept-empty">В расписании периода пока нет пар для досдачи.</p>'}
    <div class="plan-actions"><button class="plan-btn" type="button" data-close-demand>Закрыть</button></div></div>`);
  node.querySelector('[data-close-demand]').onclick = closeModal;
  node.querySelectorAll('[data-dept-session]').forEach(btn => btn.onclick = () => openCourse(course.id, btn.dataset.deptSession));
}

function demandList(courses) {
  const relevant = courses.filter(c => !filterPending || c.waitlist?.length);
  return relevant.length ? relevant.map(courseDemand).join('') : '<p class="dept-empty">Сейчас никто не ждёт места.</p>';
}

export function departmentView() {
  const courses = ctx.state.courses;
  const physical = new Map();
  for (const c of courses) {
    for (const s of reserveSessions(c)) {
      if (!physical.has(s.id)) physical.set(s.id,{c,s});
    }
  }
  const reserve = [...physical.values()].sort((a,b)=>bySlot(a.s,b.s));
  const pending = courses.reduce((sum,c)=>sum+(c.waitlist?.length || 0),0);
  const free = reserve.reduce((sum,{c,s})=>sum+freeSeats(c,s),0);
  return `<section class="dept-page"><header><h1>Сводка кафедры</h1>
    <p>Заявки и места на досдачу в расписании группы ${esc(ctx.state.group)}.</p></header>
    <div class="dept-stats">${departmentStat('Заявки на место',pending,'users','blue')}
    ${departmentStat('Пары для досдачи',reserve.length,'calendar','violet')}
    ${departmentStat('Свободные места',free,'ticket','teal')}</div>
    <section class="dept-section"><div class="dept-section-head"><h2>Заявки по работам</h2>
      <label class="dept-filter"><input type="checkbox" data-dept-filter ${filterPending ? 'checked' : ''}> Только с заявками</label></div>
      <div class="dept-demand-list" data-dept-demands>${demandList(courses)}</div>
    </section>
    <section class="dept-section"><div class="dept-section-head"><h2>Расписание досдач</h2></div>
      <div class="dept-reserve-list">${reserve.length ? reserve.map(({c,s})=>`<button class="dept-reserve-row" type="button" data-dept-course="${esc(c.id)}" data-dept-session="${esc(s.id)}">
        <span class="dept-reserve-date"><b>${s.date.slice(8)}</b><small>${esc(new Intl.DateTimeFormat('ru',{month:'short',timeZone:'UTC'}).format(new Date(s.date+'T12:00:00Z')))}</small></span>
        <span class="dept-title"><strong>${esc(c.title)}</strong><small>${s.shared ? 'Общая досдача по работам семестра' : esc(c.work)}</small></span>
        <span class="dept-time">${esc(s.time)} · ${esc(s.room)}</span><span class="dept-count">Мест: ${freeSeats(c,s)}</span>${icon('chevron-right',16)}</button>`).join('') :
        '<p class="dept-empty">Пары для досдачи появятся после планирования периода.</p>'}</div>
    </section></section>`;
}

export function bindDepartment(container) {
  const filter = container.querySelector('[data-dept-filter]');
  const list = container.querySelector('[data-dept-demands]');
  if (!filter || !list) return;
  const detail = document.querySelector('[data-dept-detail]');
  if (detail && Number(detail.dataset.revision) !== ctx.state.revision) {
    const course = getCourse(detail.dataset.deptDetail);
    if (course) openDemand(course);
    else closeModal();
  }
  filter.onchange = () => {
    filterPending = filter.checked;
    list.innerHTML = demandList(ctx.state.courses);
  };
  list.onclick = e => {
    const button = e.target.closest('[data-demand]');
    if (button) openDemand(getCourse(button.dataset.demand));
  };
  container.querySelectorAll('[data-dept-course]').forEach(button => button.onclick = () =>
    openCourse(button.dataset.deptCourse,button.dataset.deptSession));
}
