import {icon} from './icons.js';
export {icon};
const rememberedRole = sessionStorage.getItem('uq.role');
export const ctx = {
  state: null,
  source: null,
  role: ['student','teacher','head'].includes(rememberedRole) ? rememberedRole : 'student',
  studentId: sessionStorage.getItem('uq.student') || 'anna',
  teacherName: sessionStorage.getItem('uq.teacher') || '',
  staffGroup: sessionStorage.getItem('uq.staffGroup') || '',
  render: () => {}
};
export function teachers() {
  return [...new Set(ctx.source.courses.map(course => course.teacher))];
}
export function staffGroups() {
  const groups = ctx.source.groups || [ctx.source.group];
  if (ctx.role !== 'teacher') return groups;
  const taught = new Set(ctx.source.courses.filter(course => course.teacher === ctx.teacherName).map(course => course.group || ctx.source.group));
  return groups.filter(group => taught.has(group));
}
export function applyScope(source = ctx.source) {
  ctx.source = source;
  const student = source.students.find(person => person.id === ctx.studentId) || source.students[0];
  ctx.studentId = student.id;
  const names = teachers();
  if (!names.includes(ctx.teacherName)) ctx.teacherName = names[0] || '';
  const groups = staffGroups();
  if (!groups.includes(ctx.staffGroup)) ctx.staffGroup = groups.includes(student.group) ? student.group : groups[0];
  const group = (ctx.role === 'student' ? student.group : ctx.staffGroup) || source.group;
  ctx.state = {
    ...source, group,
    students: source.students.filter(person => (person.group || source.group) === group),
    courses: source.courses.filter(course =>
      (course.group || source.group) === group && (ctx.role !== 'teacher' || course.teacher === ctx.teacherName))
  };
}
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
export const studentName = id => ctx.state.students.find(s => s.id === id)?.name || 'Студент';
export const getCourse = id => ctx.state.courses.find(c => c.id === id);
export function dateLabel(iso, options = {day:'numeric', month:'long'}) {
  const d = new Date(String(iso).slice(0,10) + 'T12:00:00Z');
  if (Number.isNaN(+d)) return '';
  return d.toLocaleDateString('ru-RU', {...options, timeZone:'UTC'});
}
export function minutesTime(time, delta=0) {
  const [h,m] = String(time).split(':').map(Number);
  const total = (h * 60 + m + Number(delta) + 1440) % 1440;
  return String(Math.floor(total / 60)).padStart(2,'0') + ':' + String(total % 60).padStart(2,'0');
}
let returnFocus, onDismiss;
export function modal(title, body, options={}) {
  const root = document.querySelector('#dialog-root');
  if (!root.firstChild) returnFocus = document.activeElement;
  onDismiss = options.onClose;
  root.innerHTML = `<div class="dialog-backdrop"><section class="dialog ${options.wide?'dialog-wide':''}" role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabindex="-1">
    <div class="dialog-heading"><div>${options.eyebrow?`<div class="dialog-eyebrow">${esc(options.eyebrow)}</div>`:''}<h2 id="dialog-title">${esc(title)}</h2></div><button type="button" class="icon-btn dialog-close" title="Закрыть" aria-label="Закрыть">${icon('x',20)}</button></div>
    <div class="dialog-body">${body}</div></section></div>`;
  document.body.classList.add('modal-open');
  document.querySelector('#app').inert = true;
  root.querySelector('.dialog-close').onclick = closeModal;
  root.querySelector('.dialog-backdrop').onmousedown = e => { if (e.target === e.currentTarget) closeModal(); };
  const dialog = root.querySelector('.dialog');
  dialog.focus({preventScroll:true});
  return dialog;
}
export function closeModal() {
  const root=document.querySelector('#dialog-root');
  if (!root.firstChild) return;
  root.replaceChildren();
  document.body.classList.remove('modal-open');
  document.querySelector('#app').inert = false;
  const callback=onDismiss;
  onDismiss=null;
  callback?.();
  if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
}
document.addEventListener('keydown', e => {
  const dialog = document.querySelector('#dialog-root .dialog');
  if (!dialog) return;
  if (e.key==='Escape') { e.preventDefault(); closeModal(); return; }
  if (e.key!=='Tab') return;
  const els = [...dialog.querySelectorAll('button:not(:disabled),[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')].filter(el=>el.getClientRects().length);
  if (!els.length) {e.preventDefault();return;}
  if (e.shiftKey && [els[0],dialog].includes(document.activeElement)) {e.preventDefault();els.at(-1).focus();}
  else if (!e.shiftKey && document.activeElement===els.at(-1)) {e.preventDefault();els[0].focus();}
});
export function toast(message) {
  const el=document.createElement('div');
  el.className='toast';
  el.textContent=message;
  document.querySelector('#toasts').append(el);
  setTimeout(()=>el.remove(),4000);
}
export async function act(payload, successMessage) {
  try {
    const response=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      role:ctx.role,studentId:ctx.studentId,group:ctx.state.group,
      ...(ctx.role === 'teacher' ? {teacherName:ctx.teacherName} : {}), ...payload
    })});
    const result=await response.json();
    if (!response.ok) throw new Error(result.error || 'Не удалось сохранить изменение');
    applyScope(result);
    ctx.render();
    if (successMessage) toast(successMessage);
    return result;
  } catch (e) {
    toast(e.message==='Failed to fetch'?'Потеряно соединение с сервисом':e.message);
    throw e;
  }
}
