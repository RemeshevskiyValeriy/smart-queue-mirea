import {ctx, esc, icon, modal, dateLabel, minutesTime} from './ui.js';
import {heroArt} from './tickets.js';
import {openCourse} from './course.js';
import {openPlanner, openAllocation} from './planning.js';

let mode = 'all';
const modes = {all:'Все режимы', booking:'По записи', rotation:'Ротация'};
const upperFirst = s => s.charAt(0).toUpperCase()+s.slice(1);
const today = () => ctx.state.today;
const dayText = d => d === today() ? 'Сегодня' : dateLabel(d);
const activeEntries = s => s.entries.filter(e => ['waiting','active'].includes(e.status));
const ownsWork = (e,c) => e.studentId === ctx.studentId && (!e.courseId || e.courseId === c.id);
const ownEntry = (s,c) => activeEntries(s).find(e => ownsWork(e,c));
const byTime = (a,b) => (a.date+a.time).localeCompare(b.date+b.time);
const future = s => s.status !== 'closed' && s.date >= today();
const regularDates = c => c.sessions.filter(s => s.kind === 'regular').sort(byTime);

function plans() {
  const byId = new Map();
  for (const course of ctx.state.courses) {
    const key = course.planId || course.id;
    if (!byId.has(key)) byId.set(key,[]);
    byId.get(key).push(course);
  }
  return [...byId.values()].map(works => works.sort((a,b) => (a.workIndex||0) - (b.workIndex||0)));
}

// A reserved class can be attached to all the works in one subject. Show the
// physical lesson once, and link to the work the current student is taking.
function upcoming(courses = ctx.state.courses) {
  const physical = new Map();
  for (const course of courses) {
    for (const session of course.sessions.filter(future)) {
      const current = physical.get(session.id);
      if (!current) physical.set(session.id, {course,session});
      else if (session.shared && ctx.role === 'student' && ownEntry(session,course) && !ownEntry(current.session,current.course)) {
        physical.set(session.id, {course,session});
      }
    }
  }
  return [...physical.values()].sort((a,b) => byTime(a.session,b.session));
}

function hero() {
  const student = ctx.role === 'student';
  const next = upcoming().find(({course,session}) => !student || ownEntry(session,course));
  if (!next) return `<section class="feature-banner"><div class="feature-copy"><span class="feature-tag">${icon('ticket',15)} Мои защиты</span>
      <h2>${student?'Запланируйте защиту':'Расписание свободно'}</h2><p>${student?'Выберите работу и подходящее занятие в плане дисциплины.':'Откройте работы семестра или создайте новый план группы.'}</p>
      <button class="hero-btn" data-scroll="discipline-area">К дисциплинам ${icon('arrow-right',16)}</button></div>${heroArt(0)}</section>`;
  const {course:c, session:s} = next;
  const person = ownEntry(s,c);
  const line = activeEntries(s);
  const ahead = person ? line.indexOf(person) : 0;
  const speaking = person?.status === 'active';
  const rank = s.status==='active' && !speaking ? line.filter(e=>e.status==='waiting').indexOf(person)+1 : ahead+1;
  const eta = minutesTime('00:00', (s.liveMinute ?? (60*Number(s.time.slice(0,2))+Number(s.time.slice(3)))) + ahead*c.minutes);
  const placeLabel = speaking ? 'Вы отвечаете' : (s.status==='active'?'Среди ожидающих':'Место')+' <b>№ '+rank+'</b>';
  return `<section class="feature-banner" aria-labelledby="featured-title"><div class="feature-copy">
    <div class="feature-top"><span class="feature-tag"><span class="feature-dot"></span>${student?'Ближайшая защита':'Ближайшая очередь'}</span><span class="feature-date">${esc(dayText(s.date))}, ${esc(s.time)}</span></div>
    <h2 id="featured-title">${esc(c.title)}</h2><p>${esc(c.work)}${s.kind==='reserve'?' · Досдача':''}</p>
    <div class="feature-actions"><button type="button" class="hero-btn" data-discipline="${esc(c.id)}" data-session="${esc(s.id)}">Открыть очередь ${icon('arrow-right',17)}</button>
    <div class="hero-fact">${icon(student?'users':'clipboard-list',17)}<span>${student?placeLabel:`В очереди <b>${line.length}</b>`}</span></div>
    ${speaking&&student?'':`<div class="hero-fact">${icon('clock',17)}<span>${student?`Около <b>${eta}</b>`:`<b>${c.minutes} мин</b> на защиту`}</span></div>`}</div>
    </div>${heroArt(student?rank:Math.max(1,line.length))}</section>`;
}

function status(c) {
  const ordinary = regularDates(c).filter(future);
  if (ctx.role === 'student') {
    if (c.waitlist.some(i => i.studentId === ctx.studentId)) return ['amber','Ждёте досдачи'];
    if (c.sessions.some(s => future(s) && ownEntry(s,c))) return c.mode==='rotation' ? ['violet','В ротации'] : ['blue','Вы записаны'];
    if (c.sessions.some(s => s.entries.some(e => ownsWork(e,c) && e.status==='done'))) return ['green','Работа сдана'];
  }
  if (!ordinary.length) return ['gray','Основные пары прошли'];
  if (c.opensAt > ctx.state.now) return ['gray','Скоро запись'];
  if (ordinary.some(s => s.status==='active')) return ['green','Идёт пара'];
  if (c.mode === 'rotation') return ['violet','Ротация'];
  const free = ordinary.some(s => s.entries.filter(e=>!['absent','deferred'].includes(e.status)).length<s.capacity);
  return free ? ['green','Запись открыта'] : ['amber','Мест нет'];
}
function badge(c) {
  const [tone,label] = status(c);
  return `<span class="status-badge badge-${tone}"><i></i>${esc(label)}</span>`;
}

function card(works) {
  const sessions = upcoming(works);
  const next = sessions.find(p=>p.session.kind==='regular') || sessions[0];
  const course = next?.course || works.at(-1);
  const theme = ['violet','teal'].includes(course.theme)?course.theme:'blue';
  const dates = next ? dayText(next.session.date)+', '+next.session.time : 'Период завершён';
  const planLabel = works.length>1 ? 'Работы семестра' : 'План работы';
  return `<article class="subject-card theme-${theme}"><div class="subject-top"><span class="subject-icon">${icon(course.icon,26)}</span>${badge(course)}</div>
    <h3>${esc(course.title)}</h3><div class="subject-work">${esc(course.work)} · ${course.mode==='booking'?'По записи':'Ротация'}</div>
    <div class="subject-facts"><span>${icon('calendar',15)}${esc(dates)}</span><span>${icon('timer',15)}${Number(course.minutes)} мин на защиту</span></div>
    <div class="subject-footer"><button class="all-works" data-works="${esc(course.id)}">${icon(course.mode==='rotation'?'repeat':'list',15)}${planLabel} <span class="work-count">${works.length}</span></button>
    <button type="button" data-discipline="${esc(course.id)}" aria-label="${esc('Открыть очередь · '+course.title)}">К очереди ${icon('arrow-right',15)}</button></div></article>`;
}

function renderCards() {
  const shown = plans().filter(works => mode==='all' || works[0].mode===mode);
  return shown.length ? shown.map(card).join('') : '<div class="no-courses">В этом режиме пока нет очередей.</div>';
}

function workList(courseId) {
  const works = plans().find(list => list.some(c => c.id===courseId));
  if (!works) return;
  const first = works[0];
  const rows = works.map(c => {
    const days = regularDates(c).map(s => dateLabel(s.date,{day:'numeric', month:'short'}));
    return `<button class="work-option" data-open-work="${esc(c.id)}"><span class="work-number">${c.workIndex||1}</span><span class="work-caption"><b>${esc(c.work)}</b><small>${esc(days.join(' · '))}</small></span>${badge(c)}${icon('chevron-right',16)}</button>`;
  }).join('');
  const canEdit = ctx.role === 'teacher' && first.mode === 'booking' && first.planId && works.length > 1;
  const node = modal(first.title,`<div class="work-list-heading"><h3>Работы семестра</h3>${canEdit?`<button class="btn btn-secondary" id="edit-allocation">${icon('filter',15)} Распределение пар</button>`:''}</div>
    <div class="work-options">${rows}</div>`,{wide:true,eyebrow:ctx.state.group});
  node.querySelector('#edit-allocation')?.addEventListener('click',()=>openAllocation(courseId));
  node.querySelectorAll('[data-open-work]').forEach(button => button.onclick = () => openCourse(button.dataset.openWork));
}

function table() {
  const rows = upcoming().slice(0,3).map(({course:c,session:s})=>{
    const d = dateLabel(s.date,{weekday:'short'}).replace('.','');
    return `<button class="upcoming-row" data-discipline="${esc(c.id)}" data-session="${esc(s.id)}"><span class="mini-date"><b>${Number(s.date.slice(-2))}</b><small>${esc(d)}</small></span><span class="upcoming-course"><strong>${esc(c.title)}</strong><small>${s.shared?'Досдача группы':esc(c.work)}</small></span><span class="upcoming-room">${icon('pin',15)} ${esc(s.room)}</span><span class="upcoming-time">${icon('clock',15)} ${esc(s.time)} – ${minutesTime(s.time,90)}</span><span class="row-arrow">${icon('chevron-right',17)}</span></button>`;
  }).join('');
  return `<section class="upcoming"><div class="section-bar"><h2>Ближайшие занятия</h2><a class="text-link" href="#schedule">Расписание ${icon('arrow-right',15)}</a></div><div class="upcoming-list">${rows||'<div class="no-courses">Занятий пока нет.</div>'}</div></section>`;
}

export function overviewView() {
  const weekday = upperFirst(dateLabel(today(),{weekday:'long'}));
  const count = plans().length;
  const singleSubject = ctx.role === 'teacher' && count === 1;
  if (singleSubject) mode = 'all';
  return `<div class="page-heading"><div><h1>Обзор очередей</h1><p>${ctx.role==='student'?'Ваши защиты и расписание группы':'Защиты и расписание группы'} <span>${esc(ctx.state.group)}</span></p></div>
    <div class="heading-tools">${ctx.role==='teacher'?`<button id="new-period" class="btn btn-primary">${icon('plus',17)} Создать план</button>`:`<span class="date-pill">${icon('calendar',17)} ${esc(weekday)}, ${dateLabel(today())}</span>`}</div></div>
    ${hero()}
    <div class="${singleSubject?'teaching-overview':''}">
    <section class="subjects" id="discipline-area"><div class="section-bar"><h2>Дисциплины <span class="count">${count}</span></h2>
      ${singleSubject?'':`<label class="mode-filter">${icon('filter',16)}<select id="mode-filter" aria-label="Режим очереди">${Object.entries(modes).map(([v,l])=>`<option value="${v}" ${v===mode?'selected':''}>${l}</option>`).join('')}</select>${icon('chevron-down',13)}</label>`}</div>
      <div id="discipline-cards" class="subject-grid">${renderCards()}</div></section>${table()}</div>`;
}

export function bindOverview(el) {
  el.querySelector('#mode-filter')?.addEventListener('change', e => {
    mode = e.target.value;
    el.querySelector('#discipline-cards').innerHTML = renderCards();
  });
  el.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.discipline) openCourse(button.dataset.discipline,button.dataset.session);
    if (button.dataset.works) workList(button.dataset.works);
    if (button.id === 'new-period') openPlanner();
    if (button.dataset.scroll) document.getElementById('discipline-area')?.scrollIntoView({behavior:'smooth'});
  });
}
