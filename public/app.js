import {ctx, esc, icon, modal, closeModal, act, studentName, applyScope, teachers, staffGroups} from './ui.js';
import {overviewView, bindOverview} from './dashboard.js';
import {scheduleView, recordsView, bindSchedule} from './schedule.js';
import {departmentView, bindDepartment} from './planning.js';
import {refreshCourse} from './course.js';

const roles = {student:'Студент', teacher:'Преподаватель', head:'Заведующий кафедрой'};
const roleIcons = {student:'graduation-cap', teacher:'book', head:'building'};
const roleCaptions = {student:'Запись и перенос защиты', teacher:'Планирование и проведение защит', head:'Спрос на досдачи по дисциплинам'};
const app = document.querySelector('#app');
const initials = name => name.split(' ').filter(Boolean).slice(0,2).map(s => s[0]).join('');

function navItems() {
  const links = [['overview','grid','Обзор'], ['schedule','calendar','Расписание']];
  if (ctx.role === 'student') links.push(['records','ticket','Мои записи']);
  if (ctx.role === 'head') links.push(['department','building','Кафедра']);
  return links;
}

function currentView() {
  const key = location.hash.slice(1);
  return navItems().some(([id]) => id === key) ? key : 'overview';
}

function profile() {
  let name = roles[ctx.role];
  if (ctx.role === 'student') name = studentName(ctx.studentId);
  if (ctx.role === 'teacher') {
    const parts = ctx.teacherName.split(' ');
    name = parts.length > 2 ? parts[0] + ' ' + parts.at(-1) : ctx.teacherName;
  }
  return `<button class="profile-button" id="profile-menu" title="Сменить роль или участника" aria-label="Профиль демо · ${esc(name)}" aria-haspopup="dialog">
    <span class="avatar">${ctx.role==='head' ? icon('building',19) : esc(initials(name))}</span>
    <span class="profile-copy"><b>${esc(name)}</b><small>${ctx.role==='head' ? 'Кафедра' : roles[ctx.role]}</small></span>${icon('chevron-down',14)}</button>`;
}

function groupPicker() {
  if (ctx.role === 'student') return '';
  const options = staffGroups().map(group =>
    `<option value="${esc(group)}"${group===ctx.state.group ? ' selected' : ''}>${esc(group)}</option>`);
  return `<label class="staff-group">${icon('users',16)}<span>Группа</span><select id="group-picker" aria-label="Учебная группа">${options.join('')}</select>${icon('chevron-down',12)}</label>`;
}

function setProfile(role, studentId=ctx.studentId, teacherName=ctx.teacherName) {
  ctx.role = role;
  ctx.studentId = studentId;
  ctx.teacherName = teacherName;
  applyScope();
  sessionStorage.setItem('uq.role',role);
  sessionStorage.setItem('uq.student',ctx.studentId);
  sessionStorage.setItem('uq.teacher',ctx.teacherName);
  sessionStorage.setItem('uq.staffGroup',ctx.staffGroup);
  closeModal();
  const next = role === 'head' ? 'department' : currentView();
  if (location.hash !== '#'+next) location.hash = next;
  render();
}

function resetDialog() {
  const dialog = modal('Восстановить демоданные?',`<p class="form-intro">Сервис вернёт исходные очереди и записи всех трёх групп на 16 сентября. Созданные во время показа планы и изменения будут удалены.</p>
    <div class="dialog-actions"><button class="btn btn-secondary" id="keep-data">Отмена</button><button class="btn btn-primary" id="reset-data">Восстановить</button></div>`);
  dialog.querySelector('#keep-data').onclick = openProfile;
  dialog.querySelector('#reset-data').onclick = async e => {
    e.currentTarget.disabled = true;
    try {
      await act({type:'reset'},'Исходные очереди восстановлены');
      ctx.staffGroup = ctx.source.group;
      setProfile('student','anna',ctx.source.courses[0].teacher);
      location.hash = 'overview';
    } catch { dialog.querySelector('#reset-data').disabled = false; }
  };
}

function participantPicker() {
  if (ctx.role === 'student') {
    const options = (ctx.source.groups || [ctx.state.group]).map(group => {
      const students = ctx.source.students.filter(s => (s.group || ctx.source.group) === group);
      return `<optgroup label="${esc(group)}">${students.map(s => `<option value="${esc(s.id)}" ${s.id===ctx.studentId?'selected':''}>${esc(s.name)}</option>`).join('')}</optgroup>`;
    });
    return `<label class="student-select-label" for="select-student">От имени студента</label><select class="form-control" id="select-student">${options.join('')}</select>`;
  }
  if (ctx.role === 'teacher') {
    const options = teachers().map(name => `<option ${ctx.teacherName===name?'selected':''}>${esc(name)}</option>`);
    return `<label class="student-select-label" for="select-teacher">От имени преподавателя</label><select class="form-control" id="select-teacher">${options.join('')}</select>`;
  }
  return '';
}

function openProfile() {
  const choices = Object.entries(roles).map(([id,label]) => `<button type="button" class="role-choice ${id===ctx.role?'chosen':''}" data-role="${id}">
    <span class="role-icon">${icon(roleIcons[id],21)}</span><span><b>${label}</b><small>${roleCaptions[id]}</small></span><i>${icon(id===ctx.role?'check':'chevron-right',16)}</i></button>`).join('');
  const dialog = modal('Профиль демо',`<div class="role-choices">${choices}</div>${participantPicker()}${ctx.role!=='student'?`<div class="profile-foot"><button class="subtle-link" id="reset-dialog">${icon('rotation',15)} Восстановить демоданные</button></div>`:''}`);
  dialog.querySelector('#select-student')?.addEventListener('change', e => setProfile('student',e.target.value));
  dialog.querySelector('#select-teacher')?.addEventListener('change', e => setProfile('teacher',ctx.studentId,e.target.value));
  for (const button of dialog.querySelectorAll('[data-role]')) button.onclick = () => setProfile(button.dataset.role);
  dialog.querySelector('#reset-dialog')?.addEventListener('click',resetDialog);
}

function render() {
  const view = currentView();
  document.title = navItems().find(([id]) => id === view)[2] + ' · Умная очередь';
  app.innerHTML = `<a class="skip-link" href="#main-content">К содержанию</a><header class="topbar"><div class="topbar-inner">
    <a class="brand" href="#overview" aria-label="Умная очередь, на главную"><img src="/mark.svg" width="38" height="38" alt=""><span><b>Умная очередь</b><small>РТУ МИРЭА</small></span></a>
    <nav class="main-nav" aria-label="Основная навигация">${navItems().map(([id,symbol,label])=>`<a href="#${id}" class="nav-item ${view===id?'is-active':''}" ${view===id?'aria-current="page"':''}>${icon(symbol,17)}<span>${label}</span></a>`).join('')}</nav>
    <div class="header-end ${ctx.role==='student'?'':'staff-header'}">${groupPicker()}${profile()}</div></div></header>
    <main class="page-shell" id="main-content" tabindex="-1"><div id="view-content">${({overview:overviewView,schedule:scheduleView,records:recordsView,department:departmentView})[view]()}</div></main>
    <footer class="site-footer"><span>Умная очередь <i></i> РТУ МИРЭА</span><button id="demo-profile" title="Выбрать роль для демонстрации"><span class="demo-light"></span>Деморежим ${icon('chevron-down',12)}</button></footer>`;
  app.querySelector('.skip-link').onclick = e => {e.preventDefault();document.querySelector('#main-content').focus();};
  app.querySelector('#profile-menu').onclick = openProfile;
  app.querySelector('#demo-profile').onclick = openProfile;
  app.querySelector('#group-picker')?.addEventListener('change', e => {
    ctx.staffGroup = e.target.value;
    sessionStorage.setItem('uq.staffGroup',ctx.staffGroup);
    applyScope();
    render();
    app.querySelector('#group-picker')?.focus({preventScroll:true});
  });
  const el = document.querySelector('#view-content');
  if (view === 'overview') bindOverview(el);
  else if (view === 'department') bindDepartment(el);
  else bindSchedule(el);
}
ctx.render = render;

window.addEventListener('hashchange', () => {
  if (ctx.state) {closeModal();render();window.scrollTo(0,0);}
});

async function load(initial=false) {
  const before = ctx.source;
  const res = await fetch('/api/state',{cache:'no-store'});
  if (!res.ok) throw new Error('Сервис временно недоступен');
  const data = await res.json();
  if (!initial && ctx.source !== before) return;
  if (initial || data.revision !== before.revision || data.now !== before.now) {
    applyScope(data);
    render();
    if (!initial) refreshCourse();
  }
}

async function start() {
  try { await load(true); }
  catch {
    app.innerHTML = '<div class="loading"><h2>Не удалось загрузить очереди</h2><button class="btn btn-primary" id="retry">Повторить</button></div>';
    app.querySelector('#retry').onclick = start;
    return;
  }
  let polling = false;
  async function poll() {
    if (polling || document.hidden) return;
    polling = true;
    try { await load(); } catch {} finally { polling = false; }
  }
  setInterval(poll,2300);
  document.addEventListener('visibilitychange',poll);
  window.addEventListener('focus',poll);
}
start();
