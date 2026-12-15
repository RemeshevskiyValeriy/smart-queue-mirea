import { ctx, esc, icon, modal, closeModal, act, dateLabel, minutesTime, studentName, getCourse } from './ui.js';

let view = null;
const pending = e => e.status === 'waiting' || e.status === 'active';
const regular = s => s.kind !== 'reserve';
const stateLabels = { planned: 'Предстоит', active: 'Идёт занятие', closed: 'Завершено' };
const resultLabels = { active: 'Отвечает', done: 'Сдано', absent: 'Отсутствовал', deferred: 'Не успели принять' };
const reasons = { absent: 'пропуск', deferred: 'не успели принять', full: 'места заняты' };
const minuteValue = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const chronological = (a,b) => (a.date+a.time).localeCompare(b.date+b.time);
const ordered = c => [...c.sessions].sort(chronological);
const capacity = (c,s) => s.capacity ?? Math.floor(90 / c.minutes);
const freeSeats = (c,s) => Math.max(0, capacity(c,s) - s.entries.filter(e => pending(e) || e.status === 'done').length);
const lessonDate = s => dateLabel(s.date, { day: 'numeric', month: 'long' });
const labelSession = s => lessonDate(s) + ' · ' + s.time + (regular(s) ? '' : ' · Досдача');
const classOf = s => stateLabels[s.status] || '';
const debtFor = (c,id) => (c.waitlist || []).filter(w => w.studentId === id);
const ownWork = (c,e) => (e.courseId || c.id) === c.id;
const myRow = (c,e) => ownWork(c,e) && e.studentId === ctx.studentId;
const ownEntries = (c,id) => ordered(c).filter(s => s.entries.some(e => ownWork(c,e) && e.studentId === id && pending(e)));
const groupFor = c => c.group || ctx.state.group;
function works(c) {
  return ctx.state.courses.filter(x => groupFor(c) === groupFor(x) &&
    (c.planId ? c.planId === x.planId : x.title === c.title && !x.planId))
    .sort((a,b) => (a.workIndex ?? 0) - (b.workIndex ?? 0));
}
function rotationMeetings(c) {
  return works(c).filter(work => work.mode === 'rotation').flatMap(work =>
    work.sessions.filter(regular).map(session => ({work,session}))).sort((a,b) => chronological(a.session,b.session));
}
const workName = (c,e) => getCourse(e.courseId || c.id)?.work || c.work;
const roomLabel = s => s.room ? 'Ауд. '+String(s.room).replace(/^ауд\.?\s*/i,'') : '';
const btn = (action,label,style='main') => '<button type="button" class="cq-button cq-' + style + '" data-cq="' + action + '">' + esc(label) + '</button>';
const note = text => '<p class="cq-note">' + esc(text) + '</p>';
const section = (title, body, style='') => '<section class="cq-panel '+ style +'"><h3>'+esc(title)+'</h3>'+body+'</section>';

function originChoice(c, debts) {
  if (c.mode !== 'rotation' || !debts.length) return '';
  const options = debts.map(d => {
    const origin = c.sessions.find(x => x.id === d.originSessionId);
    return '<option value="'+esc(d.originSessionId || '')+'">'+esc((origin ? 'Занятие '+lessonDate(origin) : 'Работа')+' · '+(d.transferDate ? 'перенос с '+d.transferDate : reasons[d.reason] || 'досдача'))+'</option>';
  }).join('');
  return '<label class="cq-field">За какое занятие сдаёте<select data-cq-origin>'+options+'</select></label>';
}

function studentControls(c,s) {
  const id = ctx.studentId;
  const row = s.entries.find(e => myRow(c,e) && pending(e));
  const finished = s.entries.some(e => myRow(c,e) && e.status === 'done');
  const anyDone = c.sessions.some(x => x.entries.some(e => myRow(c,e) && e.status === 'done'));
  const rotation = c.mode === 'rotation' && regular(s);
  const meetings = rotation ? rotationMeetings(c) : [];
  const first = meetings[0]?.session;
  const locked = meetings.some(pair => pair.session.status !== 'planned');
  const debts = debtFor(c,id);
  const opened = !c.opensAt || c.opensAt <= ctx.state.now;
  const available = ordered(c).find(x => x.status === 'planned' && x.date >= ctx.state.today && regular(x) && freeSeats(c,x)>0);
  const canJoinWaiting = c.mode === 'booking' && opened && !anyDone && !ownEntries(c,id).length && !debts.length && !available;
  const waitingPanel = () => section('Список ожидания',note('Свободных мест на основных занятиях нет. Добавьтесь в список, чтобы выбрать досдачу своей группы.')+'<div class="cq-buttons">'+btn('waitlist','Встать в список ожидания','light')+'</div>');

  const otherReservations = ownEntries(c,id).filter(x => x.id !== s.id && (c.mode === 'booking' || !regular(x)));
  const targetSession = otherReservations[0];
  if (row) {
    const position = s.entries.filter(e => e.status === 'waiting').indexOf(row)+1;
    const timeLabel = estimate(c,s,row).replace(/^≈ /,'');
    if (row.status === 'active') return section('Сейчас ваша защита',note('Преподаватель принимает вашу работу.'),'cq-personal');
    const editable = s.status === 'planned' && (!rotation || (!locked && first?.id === s.id));
    const action = editable ? '<div class="cq-buttons">'+btn('askCancel',rotation ? 'Выйти из ротации' : 'Отменить запись','quiet')+'</div>' : '';
    return section('Ваша защита', '<div class="cq-person-stats"><div><strong>№ '+position+'</strong><span>среди ожидающих</span></div><div><strong>≈ '+timeLabel+'</strong><span>начало ответа</span></div></div>'+note('Место сохраняется до отметки преподавателя.')+action,'cq-personal');
  }
  if (finished || (anyDone && c.mode === 'booking')) return section('Работа сдана',note('Преподаватель отметил защиту в журнале очереди.'),'cq-success');
  if (s.status !== 'planned' || s.date < ctx.state.today) {
    const missed = s.entries.find(e => myRow(c,e) && (e.status === 'deferred' || e.status === 'absent'));
    if (missed) return section(resultLabels[missed.status],note('Выберите свободное занятие '+(c.mode === 'rotation' ? 'для досдачи.' : 'в расписании для новой записи.')));
    if (debts.length) return section('Вы в списке ожидания',note('Выберите предстоящее занятие для досдачи.')+(debts.some(d => d.reason === 'full') ? '<div class="cq-buttons">'+btn('unreserve','Выйти из списка','quiet')+'</div>' : ''));
    return (canJoinWaiting ? waitingPanel() : '');
  }
  if (!opened) return section('Запись скоро откроется',note(dateLabel(c.opensAt.slice(0,10),{day:'numeric', month:'long'})+' в '+c.opensAt.slice(11,16)+'.'));
  if (rotation) {
    if (locked) return section('Список группы сформирован',note('На каждом занятии порядок сдвигается на одну позицию. Пропущенные защиты доступны на досдаче.'));
    if (!first || first.id !== s.id) return section('Ротация группы',note('Первоначальный порядок формируется на первом занятии.')+(first ? '<div class="cq-buttons">'+btn('first','Открыть первое занятие','light')+'</div>' : ''));
    return section('Участие в ротации',note('Запишитесь один раз. На следующих занятиях ваше место будет сдвигаться на одну позицию.')+'<div class="cq-buttons">'+btn('book','Встать в очередь')+'</div>');
  }
  const inReserve = !regular(s);
  const movingReserve = targetSession && c.mode === 'rotation';
  if (targetSession?.status === 'active' && c.mode === 'booking') return section('Ваша пара началась',note('Текущее место сохранено. Теперь порядок ведёт преподаватель.'));
  const transferringDebt = targetSession?.entries.find(e => myRow(c,e) && pending(e) && e.reason);
  if (inReserve && !debts.length && !transferringDebt) return (canJoinWaiting ? waitingPanel() : section('Досдача группы',note('На это занятие записываются студенты из списка ожидания.')));
  if (freeSeats(c,s)>0) {
    const otherText = targetSession ? 'Текущая запись — '+labelSession(targetSession)+'. После переноса место освободится.' : 'Можно занять одно место на эту работу. При переносе прежнее место освобождается.';
    const transferable = otherReservations.filter(x => x.status === 'planned' && !regular(x)).map(x => {
      const entry = x.entries.find(e => myRow(c,e) && pending(e));
      return {...entry, transferDate:lessonDate(x)};
    });
    const options = originChoice(c,[...debts,...transferable]);
    const text = movingReserve && (debts.length || transferable.length > 1) ? 'Записаться на досдачу' : targetSession ? 'Перенести запись сюда' : 'Записаться';
    const explanation = movingReserve && (debts.length || transferable.length > 1) ? 'Выберите пропущенную защиту. Её текущая запись, если она есть, будет перенесена.' : otherText;
    return section(targetSession && !movingReserve ? 'Перенос записи' : inReserve ? 'Запись на досдачу' : 'Запись на занятие',note(explanation)+options+'<div class="cq-buttons">'+btn('book',text)+'</div>','cq-personal');
  }
  if (debts.length) return section('Вы в списке ожидания',note('Выберите доступную пару для досдачи.')+(debts.some(d => d.reason === 'full') ? '<div class="cq-buttons">'+btn('unreserve','Выйти из списка','quiet')+'</div>' : ''));
  if (available) return section('Все места заняты',note('Свободные места есть на занятии '+labelSession(available)+'.')+'<div class="cq-buttons">'+btn('available','Выбрать это занятие','light')+'</div>');
  if (targetSession) return section('Все места заняты',note('Ваша запись на '+labelSession(targetSession)+' сохранена.'));
  return (canJoinWaiting ? waitingPanel() : section('Все места заняты',note('Выберите другое занятие в расписании.')));
}

function remainingMinutes(session) {
  if (Number.isFinite(session.remainingMinutes)) return session.remainingMinutes;
  const elapsed = Math.max(0, Math.floor((Date.now() - session.startedAt) / 60000));
  const scheduled = minuteValue(session.time);
  return Math.max(0, scheduled + 90 - (session.effectiveStartMinute ?? scheduled) - elapsed);
}

function forecast(course,session,current) {
  const waitingCount = session.entries.filter(e => e.status === 'waiting').length;
  const minutesLeft = remainingMinutes(session);
  const waitingMinutes = waitingCount * course.minutes;
  const currentMinutes = Math.max(0, Math.floor((Date.now() - current.startedAt) / 60000));
  const estimatedTotal = waitingMinutes + Math.max(0, course.minutes - currentMinutes);
  const shortfall = estimatedTotal - minutesLeft;
  const guidance = shortfall > 0 && waitingCount > 0
    ? '<p class="cq-forecast-note">По текущему расчёту на все защиты может потребоваться ещё около '+shortfall+' мин сверх времени пары. Вы можете продолжать приём.</p>'
    : '';
  return '<dl class="cq-forecast">'+
    '<div><dt>Ждут после ответа</dt><dd>'+waitingCount+' чел.</dd></div>'+
    '<div><dt>До конца пары</dt><dd>'+minutesLeft+' мин</dd></div>'+
    '<div><dt>На ожидающих</dt><dd>≈ '+waitingMinutes+' мин</dd></div></dl>'+guidance;
}

function teacherControls(c,s) {
  if (s.status === 'closed') return '';
  if (s.status === 'planned') {
    const count = s.entries.filter(pending).length;
    const other = works(c).flatMap(work => work.sessions).find(x => x.id !== s.id && x.status === 'active');
    if (other) return section('Другая пара уже идёт',note('Завершите занятие '+labelSession(other)+', чтобы начать следующее.'));
    const summary = count ? count+' чел. × '+c.minutes+' мин = около '+(count*c.minutes)+' мин. Длительность пары — 90 минут.' : 'В очереди пока никого нет.';
    return section('Перед началом пары',note(summary)+'<div class="cq-buttons">'+btn('startSession','Начать занятие')+'</div>','cq-personal');
  }
  const active = s.entries.find(e => e.status === 'active');
  if (active) {
    const duration = Math.max(0,Math.floor((Date.now()-active.startedAt)/60000));
    const subject = s.shared ? '<p class="cq-current-work">'+esc(workName(c,active))+'</p>' : '';
    return '<section class="cq-live"><span class="cq-live-label"><i></i> Сейчас отвечает</span><h3>'+esc(studentName(active.studentId))+'</h3>'+subject+
      '<div class="cq-live-duration">'+icon('clock',15)+'Защита идёт '+duration+' мин · ориентир '+esc(c.minutes)+' мин</div>'+
      '<div class="cq-buttons">'+btn('complete','Работа сдана')+btn('askAbsent','Отсутствует','light')+'</div>'+forecast(c,s,active)+
      '<div class="cq-end">'+btn('askFinish','Завершить занятие','quiet')+'</div></section>';
  }
  return section('Очередь завершена','<div class="cq-buttons">'+btn('finishSession','Завершить занятие')+'</div>');
}

function estimate(c,s,e) {
  const index = s.entries.filter(pending).indexOf(e);
  if (index < 0) return '';
  const start = minuteValue(s.time);
  const anchor = s.status === 'active' ? Math.max(start,s.liveMinute ?? start) : start;
  return '≈ '+minutesTime(s.time, anchor - start + index*c.minutes);
}

function roster(c,s) {
  const waiting = s.entries.filter(e => e.status === 'waiting');
  const current = s.entries.find(e => e.status === 'active');
  const past = s.entries.filter(e => !pending(e));
  function line(e) {
    const isMe = ctx.role === 'student' && e.studentId === ctx.studentId;
    const pos = s.entries.indexOf(e) + 1;
    const waitingRank = s.status === 'active' && e.status === 'waiting' ? '№ '+(waiting.indexOf(e)+1)+' среди ожидающих' : '';
    const caption = [waitingRank,s.shared ? workName(c,e) : ''].filter(Boolean).map(esc).join(' · ');
    const result = resultLabels[e.status] || estimate(c,s,e);
    return '<li class="cq-row'+(isMe ? ' cq-current' : '')+'"><span class="cq-index" title="Номер по списку">'+pos+'</span>'+
      '<span class="cq-name">'+esc(studentName(e.studentId))+(isMe ? ' <small>Вы</small>' : '')+
      (caption ? '<span class="cq-rank">'+caption+'</span>' : '')+'</span><span class="cq-row-state cq-state-'+esc(e.status)+'">'+esc(result)+'</span></li>';
  }
  const header = s.status === 'active' ? 'Ожидают защиты' : 'Порядок защиты';
  const columns = '<div class="cq-list-caption"><span>№ по списку</span><span>Ориентир</span></div>';
  const queue = waiting.length ? '<div class="cq-roster-head"><h3>'+header+'</h3><span>'+waiting.length+' чел.</span></div>'+columns+'<ol class="cq-rows">'+waiting.map(line).join('')+'</ol>' : '';
  const live = current && ctx.role !== 'teacher' && !(ctx.role === 'student' && myRow(c,current)) ? '<div class="cq-roster-head"><h3>Сейчас отвечает</h3></div><ol class="cq-rows cq-current-list">'+line(current)+'</ol>' : '';
  const history = past.length ? '<details data-cq-details="history" class="cq-history" '+(s.status === 'closed'?'open':'')+'><summary tabindex="0">История занятия <span>'+past.length+'</span></summary><ol class="cq-rows">'+past.map(line).join('')+'</ol></details>' : '';
  const blank = !s.entries.length && s.status === 'planned' ? '<div class="cq-empty">Список участников пока пуст.</div>' : '';
  return '<section class="cq-roster">'+live+queue+history+blank+'</section>';
}

function workField(c) {
  const list = works(c);
  if (list.length === 1) return '<div class="cq-work">'+esc(c.work)+'</div>';
  return '<label class="cq-field cq-work-field">Работа<select data-cq-work>'+
    list.map(x => '<option value="'+esc(x.id)+'"'+(x.id === c.id ? ' selected' : '')+'>'+esc(x.work)+'</option>').join('')+'</select></label>';
}

function studentDates(c,s) {
  const all = ordered(c);
  const ahead = all.filter(x => x.status !== 'closed' && x.date >= ctx.state.today);
  const past = all.filter(x => !ahead.includes(x));
  const main = ahead.filter(regular);
  const reserves = ahead.filter(x => !regular(x));
  function card(x) {
    const own = x.entries.find(e => myRow(c,e) && pending(e));
    const status = own ? (own.status === 'active' ? 'Вы отвечаете' : 'Вы в очереди · № '+(x.entries.filter(e=>e.status==='waiting').indexOf(own)+1)) : x.status !== 'planned'
      ? classOf(x) : regular(x) && c.mode === 'rotation' ? 'Ротация группы' : 'Свободно '+freeSeats(c,x)+' из '+capacity(c,x);
    return '<button type="button" class="cq-date'+(x.id===s.id?' selected':'')+'" data-cq-date="'+esc(x.id)+'" aria-pressed="'+(x.id===s.id)+'">'+
      '<b>'+esc(lessonDate(x))+' <span>· '+esc(x.time)+'</span></b><small>'+esc(status)+'</small></button>';
  }
  function more(items,label,key,open) {
    if (!items.length) return '';
    return '<details class="cq-date-fold" data-cq-details="'+key+'"'+(open?' open':'')+'><summary tabindex="0">'+esc(label)+' <span>'+items.length+'</span></summary>'+
      '<div class="cq-dates">'+items.map(card).join('')+'</div></details>';
  }
  return '<div class="cq-date-select">'+(main.length ? '<div class="cq-field-label">'+(c.mode==='rotation'?'Занятия ротации':'Основные даты защиты')+'</div><div class="cq-dates">'+main.map(card).join('')+'</div>' : '')+
    more(reserves,s.shared || reserves.some(x=>x.shared) ? 'Общие досдачи группы' : 'Досдачи группы','reserves',reserves.includes(s) || debtFor(c,ctx.studentId).length>0)+
    more(past,'Прошедшие занятия','past',past.includes(s))+'</div>';
}

function staffDate(c,s) {
  const choices = ordered(c).map(x => '<option value="'+esc(x.id)+'"'+(x.id === s.id ? ' selected' : '')+'>'+esc(labelSession(x))+(x.status==='closed' ? ' · Завершено' : '')+'</option>').join('');
  return '<label class="cq-field">Занятие<select data-cq-session>'+choices+'</select></label>';
}

function render(c,s) {
  const student = ctx.role === 'student';
  const scope = s.shared ? 'Общая досдача группы' : (!regular(s) ? 'Досдача группы' : '');
  const capacityInfo = s.shared && s.status === 'planned' ? 'Свободно '+freeSeats(c,s)+' из '+capacity(c,s) : '';
  const metadata = [scope,capacityInfo,roomLabel(s),c.minutes+' мин на защиту'].filter(Boolean).map(esc).join(' · ');
  const switches = '<div class="cq-switches'+(student?' cq-vertical':'')+'">'+workField(c)+(student ? '' : staffDate(c,s))+'</div>';
  const lesson = '<div class="cq-session-meta"><span class="cq-state-dot cq-dot-'+esc(s.status)+'">'+esc(classOf(s))+'</span><span>'+metadata+'</span></div>';
  const controls = student ? studentControls(c,s) : ctx.role === 'teacher' ? teacherControls(c,s) : '';
  return '<div class="cq">'+switches+(student ? studentDates(c,s) : '')+lesson+'<div class="cq-action-zone">'+controls+'</div><div class="cq-confirm-slot" aria-live="polite"></div>'+roster(c,s)+'</div>';
}

function pick(c,id) {
  const all = ordered(c);
  return all.find(s => s.id === id) || (ctx.role === 'student' && ownEntries(c,ctx.studentId).find(s => s.date >= ctx.state.today)) || all.find(s => s.status === 'active') || all.find(s => s.status !== 'closed' && s.date >= ctx.state.today) || all[0];
}

function redraw() {
  if (!view?.dialog.isConnected) return;
  const course = getCourse(view.id);
  if (!course) { closeModal(); return; }
  const lesson = pick(course,view.sid);
  view.sid = lesson?.id;
  const target = view.dialog.querySelector('.dialog-body');
  view.revision = course.revision || 1;
  target.innerHTML = lesson ? render(course,lesson) : '<div class="cq-empty">Занятия ещё не назначены.</div>';
}

export function refreshCourse() {
  if (!view?.dialog.isConnected || view.busy || view.confirm) return;
  const selectors = ['[data-cq-origin]', '[data-cq-session]', '[data-cq-work]'];
  const folds = [...view.dialog.querySelectorAll('details[data-cq-details]')].map(el => [el.dataset.cqDetails,el.open]);
  const choices = selectors.map(selector => {
    const field = view.dialog.querySelector(selector);
    return {selector, value:field?.value, focused:field === document.activeElement};
  });
  const body = view.dialog.querySelector('.dialog-body');
  const scroll = body.scrollTop;
  redraw();
  for (const {selector,value,focused} of choices) {
    const field = view.dialog.querySelector(selector);
    if (!field || !Array.from(field.options).some(option => option.value === value)) continue;
    field.value = value;
    if (focused) field.focus({preventScroll:true});
  }
  for (const [key,isOpen] of folds) {
    const detail = view.dialog.querySelector('details[data-cq-details="'+key+'"]');
    if (detail) detail.open = isOpen;
  }
  body.scrollTop = scroll;
}

const confirmations = {
  askFinish: ['Завершить занятие?', 'У всех, кто ещё ждал или отвечал, появится отметка «Не успели принять» и возможность записаться на досдачу.', 'Завершить', 'finishSession'],
  askAbsent: ['Отметить отсутствие?', 'Студент пропустит свой ход и сможет записаться на досдачу.', 'Отметить отсутствие', 'absent'],
  askCancel: ['Отменить запись?', 'Ваше место освободится для другого студента.', 'Отменить запись', 'cancel']
};

function confirmAction(action, c, s) {
  const box = view.dialog.querySelector('.cq-confirm-slot');
  const [title,desc,yes,operation] = confirmations[action];
  let message = desc;
  if (action === 'askAbsent') {
    const active = s.entries.find(e => e.status === 'active');
    if (active) message = studentName(active.studentId)+' пропустит свой ход и сможет записаться на досдачу. Следующий по списку начнёт защиту.';
  }
  if (action === 'askCancel' && regular(s) && c.mode === 'rotation') message = 'Вы выйдете из списка регулярных занятий этого периода.';
  view.confirm = true;
  box.innerHTML = section(title,note(message)+'<div class="cq-buttons">'+btn(operation,yes)+btn('dismissConfirm','Назад','light')+'</div>', 'cq-confirm');
  box.querySelector('[data-cq="dismissConfirm"]').focus();
}

async function handleClick(event) {
  const day = event.target.closest('button[data-cq-date]');
  if (day && view && !view.busy) {
    view.sid = day.dataset.cqDate; view.confirm = false; redraw();
    Array.from(view.dialog.querySelectorAll('[data-cq-date]')).find(el=>el.dataset.cqDate===view.sid)?.focus({preventScroll:true});
    return;
  }
  const button = event.target.closest('button[data-cq]');
  if (!button || !view || view.busy) return;
  const c = getCourse(view.id);
  const s = pick(c,view.sid);
  if (!s) return;
  const action = button.dataset.cq;
  if (action in confirmations) { confirmAction(action,c,s); return; }
  if (action === 'dismissConfirm') { view.confirm = false; redraw(); return; }
  if (action === 'first' || action === 'available') {
    if (action === 'first') {
      const first = rotationMeetings(c)[0];
      if (!first) return;
      view.id=first.work.id; view.sid=first.session.id;
    } else view.sid = ordered(c).find(x => regular(x) && x.status==='planned' && x.date>=ctx.state.today && freeSeats(c,x)>0)?.id;
    view.confirm = false; redraw(); return;
  }
  const payload = {type:action, role:ctx.role, group:groupFor(c), courseId:c.id, sessionId:s.id, studentId:ctx.studentId, expectedCourseRevision:view.revision};
  if (action === 'absent') {
    const next = s.entries.find(e => e.status === 'active') || s.entries.find(pending);
    if (!next) return;
    payload.studentId = next.studentId;
  }
  if (action === 'book') {
    const origin = view.dialog.querySelector('[data-cq-origin]')?.value;
    if (origin) payload.originSessionId = origin;
    if (!origin && c.mode === 'rotation' && !regular(s)) {
      const transfer = ownEntries(c,ctx.studentId).find(x => !regular(x));
      const from = transfer?.entries.find(e => myRow(c,e) && pending(e));
      if (from?.originSessionId) payload.originSessionId = from.originSessionId;
    }
  }
  const messages = {book:'Запись сохранена', cancel:'Запись отменена', startSession:'Занятие началось', complete:'Работа отмечена как сданная', absent:'Отсутствие отмечено', finishSession:'Занятие завершено', waitlist:'Вы в списке ожидания', unreserve:'Вы вышли из списка ожидания'};
  const current = view;
  current.busy = true;
  const activeButtons = [...current.dialog.querySelectorAll('button[data-cq]')];
  activeButtons.forEach(b => b.disabled = true);
  try { await act(payload,messages[action]); }
  catch { /* act displays the server message. */ }
  finally {
    current.busy = false; current.confirm = false;
    if (view === current) redraw();
  }
}

export function openCourse(id,sessionId) {
  const c = getCourse(id);
  if (!c) return;
  const s = pick(c,sessionId);
  const panel = modal(c.title,s ? render(c,s) : '<div class="cq-empty">Занятия ещё не назначены.</div>',{wide:true,eyebrow:groupFor(c)+' · '+c.teacher});
  view = {id, sid:s?.id, dialog:panel, busy:false, confirm:false, revision:c.revision || 1};
  panel.addEventListener('click',handleClick);
  panel.addEventListener('change',e => {
    if (!view || view.busy) return;
    if (e.target.matches('[data-cq-work]')) {
      const work = getCourse(e.target.value);
      if (!work) return;
      const linked = work.sessions.find(x => x.id === view.sid);
      view.id = work.id; view.sid = (linked || pick(work))?.id; view.confirm = false; redraw();
      panel.querySelector('[data-cq-work]')?.focus({preventScroll:true});
    } else if (e.target.matches('[data-cq-session]')) {
      view.sid = e.target.value; view.confirm = false; redraw();
      panel.querySelector('[data-cq-session]')?.focus();
    }
  });
}
