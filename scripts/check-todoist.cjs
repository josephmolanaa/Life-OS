const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const context = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/lib/todoist.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
const { validTaskDate, validTaskTime, addDays, visibleTasks, parseTaskDateInput, dailyTimeline, dailyTaskBar, weeklyTaskBar, monthGrid, shiftMonth, weekStart, dueTaskReminders } = context.exports;
assert(validTaskDate(null)); assert(validTaskDate('2028-02-29'));
for (const bad of ['2026-02-29', '2026-13-01', '2026-04-31', '', 1, {}, '2026-1-01']) assert.equal(validTaskDate(bad), false);
assert.equal(addDays('2026-12-31', 1), '2027-01-01');

// Test validTaskTime
assert(validTaskTime(null));
assert(validTaskTime('14:30'));
assert(validTaskTime('00:00'));
assert(validTaskTime('23:59'));
for (const bad of ['24:00', '12:60', '7:30', '', 123, {}]) assert.equal(validTaskTime(bad), false);

// Test natural language date & time parsing
// 2026-10-28 adalah Rabu (Wednesday)
assert.equal(parseTaskDateInput('benerin sepedah di hari jumat jam 15:30', '2026-10-28').dueDate, '2026-10-30');
assert.equal(parseTaskDateInput('benerin sepedah di hari jumat jam 15:30', '2026-10-28').dueTime, '15:30');
assert.equal(parseTaskDateInput('benerin sepedah di hari jumat jam 15:30', '2026-10-28').label, 'benerin sepedah');

assert.equal(parseTaskDateInput('beli susu besok jam 3 sore', '2026-10-28').dueDate, '2026-10-29');
assert.equal(parseTaskDateInput('beli susu besok jam 3 sore', '2026-10-28').dueTime, '15:00');
assert.equal(parseTaskDateInput('beli susu besok jam 3 sore', '2026-10-28').label, 'beli susu');

assert.equal(parseTaskDateInput('rapat penting hari ini jam 8 malam', '2026-10-28').dueDate, '2026-10-28');
assert.equal(parseTaskDateInput('rapat penting hari ini jam 8 malam', '2026-10-28').dueTime, '20:00');
assert.equal(parseTaskDateInput('rapat penting hari ini jam 8 malam', '2026-10-28').label, 'rapat penting');

assert.equal(parseTaskDateInput('Nanti Jam 12 malam udah harus kelar tugas tugas kuliah', '2026-10-28').dueDate, '2026-10-28');
assert.equal(parseTaskDateInput('Nanti Jam 12 malam udah harus kelar tugas tugas kuliah', '2026-10-28').dueTime, '00:00');
assert.equal(parseTaskDateInput('Nanti Jam 12 malam udah harus kelar tugas tugas kuliah', '2026-10-28').label, 'udah harus kelar tugas tugas kuliah');

assert.equal(parseTaskDateInput('meeting jam 14:00', '2026-10-28').dueDate, '2026-10-28');
assert.equal(parseTaskDateInput('meeting jam 14:00', '2026-10-28').dueTime, '14:00');
assert.equal(parseTaskDateInput('meeting jam 14:00', '2026-10-28').label, 'meeting');

assert.equal(parseTaskDateInput('service laptop lusa at 10:00 am', '2026-10-28').dueDate, '2026-10-30');
assert.equal(parseTaskDateInput('service laptop lusa at 10:00 am', '2026-10-28').dueTime, '10:00');
assert.equal(parseTaskDateInput('service laptop lusa at 10:00 am', '2026-10-28').label, 'service laptop');

assert.equal(parseTaskDateInput('tugas kuliah senin depan', '2026-10-28').dueDate, '2026-11-09');
assert.equal(parseTaskDateInput('tugas kuliah senin depan', '2026-10-28').dueTime, null);
assert.equal(parseTaskDateInput('tugas kuliah senin depan', '2026-10-28').label, 'tugas kuliah');

assert.equal(parseTaskDateInput('baca buku', '2026-10-28').dueDate, null);
assert.equal(parseTaskDateInput('baca buku', '2026-10-28').dueTime, null);
assert.equal(parseTaskDateInput('baca buku', '2026-10-28').label, 'baca buku');
const tasks = [
 {id:'1',label:'Overdue',done:false,priority:'LOW',due_date:'2026-10-27'},
 {id:'2',label:'Today',done:false,priority:'HIGH',due_date:'2026-10-28'},
 {id:'3',label:'Future',done:false,priority:'MEDIUM',due_date:'2026-10-30'},
 {id:'4',label:'No date',done:false,priority:'LOW',due_date:null},
 {id:'5',label:'Done',done:true,priority:'HIGH',due_date:'2026-10-28'}
];
const ids = (view, done=false, priority='all', search='', sort='default') => Array.from(visibleTasks(tasks,view,'2026-10-28','2026-10-28',done,priority,search,sort), t=>t.id);
assert.deepEqual(ids('today'),['1','2']);
assert.deepEqual(ids('upcoming'),['2','3']);
assert.deepEqual(ids('inbox'),['1','2','3','4']);
assert.deepEqual(ids('today',true),['1','2','5']);
assert.deepEqual(ids('inbox',false,'HIGH'),['2']);
assert.deepEqual(ids('inbox',false,'all',' FUTURE '),['3']);
assert.deepEqual(ids('today',false,'all','','priority'),['2','1']);
assert.equal(tasks[0].id,'1');
const idsRange = (view, start, end, done=false) => Array.from(visibleTasks(tasks,view,'2026-10-28',start,done,'all','','default',end), t=>t.id);
assert.deepEqual(idsRange('upcoming','2026-10-28','2026-10-31'),['2','3']);
assert.deepEqual(idsRange('upcoming','2026-10-29','2026-10-31'),['3']);
assert.deepEqual(idsRange('upcoming','2026-11-01','2026-11-30'),[]);
const now = new Date('2026-12-21T02:36').getTime();
const range = dailyTimeline(now);
assert.equal(new Date(range.start).getDate(), 20);
assert.equal(new Date(range.start).getHours(), 23);
assert.equal(new Date(range.end).getDate(), 22);
assert.equal(new Date(range.end).getHours(), 2);
assert.equal(new Date(range.end).getMinutes(), 36);
assert.equal(range.columns[0].to - range.columns[0].from, 24 * 60_000);
assert.equal(range.columns.at(-1).to - range.columns.at(-1).from, 36 * 60_000);
assert.equal(range.columns.reduce((sum, col) => sum + col.to - col.from, 0), 27 * range.hour);
const bar = (due_date, due_time, times = {}) => dailyTaskBar({ due_date, due_time, done: false, ...times }, range, now);
assert.equal(bar('2026-12-20', '22:36'), null);
assert.equal(bar('2026-12-20', '23:00').offset, 0);
assert.equal(bar('2026-12-21', '02:06').progress, 50);
assert.equal(bar('2026-12-21', null).offset, 9.4);
assert.equal(bar('2026-12-22', '02:00').duration, 0.6);
assert.equal(bar('2026-12-22', '02:36'), null);
assert.equal(bar('2026-12-22', '01:30', { start_time: '01:00', end_time: '01:30', done: true }).duration, 0.5);
assert.equal(bar('2026-12-22', '01:30', { done: true }).progress, 100);
const overnight = { due_date: '2026-12-20', start_time: '23:00', end_time: '05:00', done: false };
const weekBar = task => weeklyTaskBar(task, '2026-12-20', 7, new Date(now));
assert.equal(weekBar(overnight).offset, 23 / 24);
assert.equal(weekBar(overnight).duration, 6 / 24);
assert.equal(weekBar(overnight).progress, 60);
assert.equal(weeklyTaskBar(overnight, '2026-12-21', 7, new Date(now)).duration, 5 / 24);
assert.equal(dailyTaskBar(overnight, range, now).duration, 5.4);
assert.equal(weekBar({ ...overnight, start_time: '08:00', end_time: '08:15' }).duration, 15 / 1440);
assert.equal(weekBar({ due_date: '2026-12-22', due_time: '06:00', done: false }).offset, 2.25);
assert.equal(weekBar({ due_date: '2026-12-22', done: false }).duration, 0);
assert.equal(weekBar({ due_date: '2026-12-27', done: false }), null);
assert.equal(weekStart('2026-12-21'), '2026-12-21');
assert.equal(weekStart('2027-01-03'), '2026-12-28');
assert.equal(addDays(weekStart('2027-01-03'), 6), '2027-01-03');
assert.equal(shiftMonth('2027-01-31', 1), '2027-02-01');
assert.equal(shiftMonth('2027-01-31', -1), '2026-12-01');
const feb = monthGrid('2028-02');
assert.equal(feb.length, 42);
assert.equal(feb[0], '2028-01-31');
assert(feb.includes('2028-02-29'));

// Task reminders: 5 min before start and 5 min before end.
const remTasks = [
  { id: 'a', label: 'Belajar', done: false, due_date: '2026-12-21', start_time: '10:00', end_time: '11:00' },
  { id: 'b', label: 'Selesai', done: true, due_date: '2026-12-21', due_time: '10:00' },
  { id: 'c', label: 'Tanpa jam', done: false, due_date: '2026-12-21' },
  { id: 'd', label: 'Malam', done: false, due_date: '2026-12-21', start_time: '23:30', end_time: '00:30' },
  { id: 'e', label: 'Pendek', done: false, due_date: '2026-12-21', start_time: '10:00', end_time: '10:03' },
];
const at = hhmm => new Date(`2026-12-21T${hhmm}:00`).getTime();
const phases = now => dueTaskReminders(remTasks, now).map(r => `${r.key.split(':')[0]}:${r.phase}`).sort();
assert.deepEqual(phases(at('09:54')), []);
assert.deepEqual(phases(at('09:55')), ['a:start', 'e:start']);
assert.deepEqual(phases(at('09:59')), ['a:start', 'e:start']);
assert.deepEqual(phases(at('10:00')), ['e:end']);
assert.deepEqual(phases(at('10:55')), ['a:end']);
assert.deepEqual(phases(at('11:00')), []);
assert.deepEqual(dueTaskReminders(remTasks, at('23:25')).filter(r => r.key.startsWith('d:')).map(r => r.phase), ['start']);
assert.deepEqual(dueTaskReminders(remTasks, new Date('2026-12-22T00:25:00').getTime()).filter(r => r.key.startsWith('d:')).map(r => r.phase), ['end']);
assert.equal(dueTaskReminders(remTasks, at('09:55'))[0].label, 'Belajar');
assert.equal(dueTaskReminders([{ id: 'x', label: 'Bad', done: false, due_date: '2026-12-21', due_time: '25:00' }], at('09:00')).length, 0);
console.log('Todoist checks passed: dates, views, filters, sorting, Daily, Weekly, Monthly, and task reminders.');
