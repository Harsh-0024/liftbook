import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, memoryBackend } from '../store.js';
import { Liftbook } from '../data.js';
import { IMPORT_EXAMPLE } from '../import_guide.js';

async function app() {
  const store = await Store.open(memoryBackend());
  await store.change('profiles', { username: 'tester', full_name: 'Test', bodyweight: 70 });
  return new Liftbook(store, { db: {}, storage: {} }, 'u1');
}

const DAY1 = '31/10/26 Session 1\n\nSquat\n100 x 5, 5, 5\n\nBench press\n60 x 8, 8, 8';

test('logging a workout writes one row per exercise, pending sync', async () => {
  const lb = await app();
  const r = await lb.log(DAY1);
  assert.equal(r.error, undefined);
  assert.equal(r.day, '2026-10-31');
  assert.deepEqual(r.summary.map((s) => [s.name, s.status]), [['Squat', 'NEW'], ['Bench Press', 'NEW']]);
  const logs = lb.history();
  assert.equal(logs.length, 2);
  assert.deepEqual(logs[0].sets, { weights: [100, 100, 100], reps: [5, 5, 5] });
  assert.equal(logs[0].bodyweight, 70);
  assert.equal(lb.store.pending('workout_logs').length, 2);
  assert.equal(lb.workouts()[0].title, 'Session 1');
});

test('a second workout the same day asks first, or joins it', async () => {
  const lb = await app();
  await lb.log(DAY1);
  const again = await lb.log('31/10/26 Extra\n\nCurl\n20 x 10');
  assert.deepEqual(again.existing, { day: '2026-10-31', title: 'Session 1' });
  const joined = await lb.log('31/10/26 Extra\n\nCurl\n20 x 10', { append: true });
  assert.equal(joined.appended, true);
  // Only what was just added, so the day page doesn't hail earlier exercises as news.
  assert.deepEqual(joined.added.map((n) => n.toLowerCase()), ['curl']);
  const w = lb.workout('2026-10-31');
  assert.equal(w.logs.length, 3);
  assert.equal(w.title, 'Session 1');
});

test('a better day is marked as an improvement', async () => {
  const lb = await app();
  await lb.log(DAY1);
  const r = await lb.log('1/11/26 Session 1\n\nSquat\n105 x 5, 5, 5');
  assert.equal(r.summary[0].class, 'improved');
  assert.match(r.summary[0].old, /100/);
});

test('editing replaces the day; deleting is soft', async () => {
  const lb = await app();
  await lb.log(DAY1);
  const text = lb.workoutText(lb.workout('2026-10-31'));
  assert.match(text, /^31\/10\/26 Session 1\n\nSquat\n100 x 5, 5, 5/);
  const r = await lb.log(text.replace('100 x', '110 x'), { replaceDay: '2026-10-31' });
  assert.equal(r.error, undefined);
  assert.equal(lb.workout('2026-10-31').logs[0].top_weight, 110);
  assert.equal(lb.store.all('workout_logs', { deleted: true }).length, 4);
  await lb.deleteWorkout('2026-10-31');
  assert.equal(lb.workouts().length, 0);
  assert.ok(lb.store.all('workout_logs', { deleted: true }).every((l) => l.deleted_at));
});

test('text that can’t be read is refused with a reason', async () => {
  const lb = await app();
  assert.match((await lb.log('')).error, /Type your workout/);
  const r = await lb.log('31/10/26 Session\n\n100 x 5');
  assert.ok(r.error);
  assert.equal(lb.history().length, 0);
});

test('with no date line, a name over sets is an exercise, not the title', async () => {
  const lb = await app();
  const c = lb.check('Squat\n60 70 80, 8 6 5');
  assert.deepEqual(c.errors, []);
  assert.equal(c.parsed.workout_name, '');
  assert.deepEqual(c.parsed.exercises.map((e) => e.name), ['Squat']);
  // A title line over an exercise name stays a title.
  const titled = lb.check('Leg day\nSquat\n60 70 80, 8 6 5');
  assert.equal(titled.parsed.workout_name, 'Leg day');
  assert.deepEqual(titled.parsed.exercises.map((e) => e.name), ['Squat']);
});

test('a bodyweight line updates the profile', async () => {
  const lb = await app();
  await lb.log('31/10/26 Session 1\nBodyweight - 72\n\nPull ups\nbw x 8, 8, 8');
  assert.equal(lb.profile().bodyweight, 72);
  assert.equal(lb.exerciseSetting('Pull Ups').is_bodyweight, true);
});

test('retrieve uses the plan and the last sets', async () => {
  const lb = await app();
  await lb.setText('plan', 'Session 1 - Legs\nSquat - [3, 5-8]\nLeg press');
  await lb.log(DAY1);
  const r = lb.retrieveDay('Session', 1);
  assert.match(r.text, /Session 1 - Legs/);
  assert.match(r.text, /Squat - \[3, 5-8\]\n100, 5\n100, 5\n100, 5/);
  assert.equal(r.exercises, 2);
  const custom = lb.retrieveCustom(['Bench Press'], 'Push');
  assert.match(custom.text, /- Push\n/);
  assert.match(custom.text, /Bench Press[^\n]*\n60, 8/);
});

test('renaming moves the logs, plan and future logs; undo puts them back', async () => {
  const lb = await app();
  await lb.setText('plan', 'Session 1\nBench press - [3, 6-8]');
  await lb.log(DAY1);
  const preview = lb.renamePreview('Bench Press', 'Flat Bench');
  assert.equal(preview.logs, 1);
  await lb.rename('Bench Press', 'Flat Bench');
  assert.ok(lb.history().some((l) => l.exercise === 'Flat Bench'));
  assert.match(lb.text('plan'), /Flat Bench - \[3, 6-8\]/);
  await lb.log('1/11/26 Session 1\n\nBench press\n62 x 8');
  assert.equal(lb.workout('2026-11-01').logs[0].exercise, 'Flat Bench', 'the old name is redirected');
  const [rename] = lb.renames();
  await lb.undoRename(rename.id);
  assert.equal(lb.workout('2026-10-31').logs[1].exercise, 'Bench Press');
  assert.equal(lb.renames().length, 0);
});

test('stats come from the local history', async () => {
  const lb = await app();
  await lb.log(DAY1);
  await lb.log('2/11/26 Session 1\n\nSquat\n105 x 5, 5, 5');
  const options = lb.statsOptions();
  assert.ok(options.some((o) => o.value === 'Squat' && o.sessions === 2));
  const chart = lb.chart('Squat');
  assert.equal(chart.labels.length, 2);
  await lb.countView('Squat');
  assert.equal(lb.exerciseSetting('Squat').view_count, 1);
  assert.equal(lb.overview().total, 2);
});

test('settings are one JSON row; plan texts are rows by kind', async () => {
  const lb = await app();
  await lb.setSetting('follow_shared_plan', true);
  await lb.setSetting('stats_range', '90');
  assert.deepEqual(lb.settings(), { follow_shared_plan: true, stats_range: '90' });
  await lb.store.setMeta('shared_plan', { plan: 'Session 1\nDeadlift', rep_ranges: null });
  assert.match(lb.planText(), /Deadlift/);
  await lb.setSetting('follow_shared_plan', false);
  assert.doesNotMatch(lb.planText(), /^Session 1\nDeadlift$/);
});

test('the spreadsheet has the old app’s columns, newest first, and dates can limit it', async () => {
  const lb = await app();
  await lb.log(DAY1);
  await lb.log('1/11/26 Core\n\nPlank\n60, 45');
  const all = lb.csv();
  const lines = all.text.trimEnd().split('\r\n');
  assert.equal(all.count, 3);
  assert.equal(lines[0], 'Date,Workout Name,Exercise,Exercise String,Weights,Reps,Sets JSON,Top Weight (kg),Top Reps,Estimated 1RM (kg),Uses Bodyweight,Bodyweight (kg),Timed');
  assert.match(lines[1], /^2026-11-01T[\d:]+,Core,Plank,/);
  assert.match(lines[1], /,yes$/, 'plank is timed');
  assert.match(lines[2], /^2026-10-31T[\d:]+,Session 1,Squat,"Squat\n100 x 5, 5, 5","100,100,100","5,5,5","{""weights"":\[100,100,100\],""reps"":\[5,5,5\]}",100,5,/);
  assert.match(lines[2], /,no$/);
  assert.equal(lb.csv({ from: '2026-11-01' }).count, 1);
  assert.equal(lb.csv({ to: '2026-10-31' }).count, 2);
  assert.equal(lb.csv({ from: '2027-01-01' }).count, 0);
});

test('a deleted workout can be brought back', async () => {
  const lb = await app();
  await lb.log(DAY1);
  const ids = await lb.deleteWorkout('2026-10-31');
  assert.equal(ids.length, 2);
  assert.equal(lb.workouts().length, 0);
  await lb.restoreLogs(ids);
  assert.equal(lb.workout('2026-10-31').logs.length, 2);
  assert.equal(lb.store.pending('workout_logs').length, 2);
});

test('several deleted workouts come back together', async () => {
  const lb = await app();
  await lb.log(DAY1);
  await lb.log('1/11/26 Session 1\n\nSquat\n105 x 5');
  const ids = await lb.deleteWorkouts(['2026-10-31', '2026-11-01']);
  assert.equal(ids.length, 3);
  assert.equal(lb.workouts().length, 0);
  await lb.restoreLogs(ids);
  assert.equal(lb.workouts().length, 2);
});

test('history is kept between calls but follows every change, here or synced', async () => {
  const lb = await app();
  await lb.log(DAY1);
  const order = lb.history().map((l) => l.id);
  lb.history().reverse();
  assert.deepEqual(lb.history().map((l) => l.id), order, 'a caller’s copy can’t change the kept list');
  await lb.log('1/11/26 Session 1\n\nSquat\n105 x 5');
  assert.equal(lb.history().length, 3);
  assert.equal(lb.workouts().length, 2);
  const nov1 = lb.history().find((l) => l.date.startsWith('2026-11-01'));
  await lb.store.applyRemote('workout_logs', [{ ...nov1, workout_name: 'From phone', updated_at: '2099-01-01T00:00:00Z' }]);
  assert.equal(lb.workout('2026-11-01').title, 'From phone');
  await lb.deleteWorkout('2026-11-01');
  assert.equal(lb.workouts().length, 1);
});

test('turning bodyweight off asks about old logs, and each answer reads them its way', async () => {
  for (const [resolution, uses] of [['future_only', true], ['keep_offsets', true], ['literal', false]]) {
    const lb = await app();
    await lb.log('20/10/26 Pull\n\nWeighted Dips\nbw+10 x 8, 8');
    assert.equal(lb.bodyweightOn('Weighted Dips'), true);
    const c = lb.bodyweightConflict('Weighted Dips');
    assert.deepEqual([c.total, c.bodyweight_logs], [1, 1]);
    const before = lb.history()[0].top_weight;
    await lb.turnOffBodyweight('Weighted Dips', resolution);
    const log = lb.history()[0];
    assert.equal(log.uses_bodyweight, uses, resolution);
    assert.equal(lb.bodyweightOn('Weighted Dips'), false);
    if (resolution === 'literal') assert.ok(log.top_weight < before, 'plain weight is lighter than bodyweight + 10');
    else assert.equal(log.top_weight, before);
  }
});

test('bulk import reads many days, skips logged ones, saves the rest', async () => {
  const lb = await app();
  await lb.log(DAY1);
  const text = '29/10/26 Pull\n\nRow\n60 x 8, 8\n\n31/10 Again\n\nCurl\n20 x 10\n\n1/11 Legs\n\nSquat\n105 x 5\n\n2/11 Bad\n\nnothing here';
  const days = lb.bulkCheck(text, { now: new Date(2026, 10, 4) });
  assert.deepEqual(days.map((d) => [d.date, d.status]), [
    ['2026-10-29', 'ready'], ['2026-10-31', 'skipped'], ['2026-11-01', 'ready'], ['2026-11-02', 'failed']]);
  assert.equal(days[2].guessed, true);
  const later = lb.bulkCheck('1/11/26 Legs\n\nSquat\n105 x 5\n\n3/10 Back\n\nRow\n60 x 8', { now: new Date(2026, 10, 4) });
  assert.deepEqual(later.map((d) => [d.date, d.status]), [['2026-11-01', 'ready'], ['2027-10-03', 'failed']]);
  const r = await lb.bulkImport(text, { now: new Date(2026, 10, 4) });
  assert.equal(r.saved, 2);
  assert.equal(lb.workout('2026-11-01').title, 'Legs');
  assert.equal(lb.workout('2026-10-31').title, 'Session 1');
  assert.equal(lb.workouts().length, 3);
});

test('the import guide\'s example imports as written', async () => {
  const lb = await app();
  const days = lb.bulkCheck(IMPORT_EXAMPLE, { now: new Date(2026, 10, 4) });
  assert.deepEqual(days.map((d) => [d.date, d.status, d.check?.exercise_count, d.check?.errors?.length || 0]), [
    ['2026-02-03', 'ready', 2, 0], ['2026-02-05', 'ready', 2, 0]]);
  assert.equal(days[0].check.parsed.workout_name, 'Back & Biceps');
});

test('the check says which names are new, and suggests the one you meant', async () => {
  const lb = await app();
  await lb.log('1/9/26 Push\n\nFlat Barbell Press - [3]\n50, 8\n\nZercher Squat\n100, 5');
  // The old app's own cases: a typo, and a superset label in front of a known name.
  const c = lb.check('1/9/26 Push\n\nFlat Barbel Pres - [3]\n52.5 50, 8\n\nFlat Barbell Press - [3]\n50, 8\n\nA1 Zercher Squat\n100, 5\n\nCable Crunch\n30, 12\n\nFlat barbell press\n50, 8');
  assert.deepEqual(c.notes.map((n) => n.state), ['suggest', 'dup', 'suggest', 'new', 'dup']);
  assert.equal(c.notes[0].suggestion, 'Flat Barbell Press');
  assert.equal(c.notes[0].fixLine, 'Flat Barbell Press - [3]');
  assert.equal(c.parsed.exercises[0].line, 3);
  assert.equal(c.notes[2].fixLine, 'Zercher Squat');
  const other = lb.check('2/9/26 Arms\n\nBarbell Curl\n20, 10\n\nBarbell Curl\n20, 8\n\nIncline Dumbell Press\n30, 8');
  assert.deepEqual(other.notes.map((n) => n.state), ['ok', 'twice', 'suggest'], 'the built-in plan’s names are known');
  assert.equal(other.notes[2].suggestion, 'Incline Dumbbell Press');
  assert.match(other.notes[1].note, /Also at no\. 1/);
});

test('sets right under the first line: that line is the exercise, not a title', async () => {
  const lb = await app();
  // fix/first-line-exercise reads "Back Squat" as the exercise, so nothing is left nameless.
  const c = lb.check('Back Squat\n100 100, 5 5\n\nLeg Press\n120, 10');
  assert.deepEqual(c.errors, []);
  assert.deepEqual(c.parsed.exercises.map((e) => e.name), ['Back Squat', 'Leg Press']);
  // Further down, the plain message stays.
  const later = lb.check('26/11/26 Legs\n\n100, 5');
  assert.match(later.errors.join(' '), /Line 3: sets without an exercise name above them/);
});

test('a date after today is flagged, but still saves', async () => {
  const lb = await app();
  const now = new Date(2026, 10, 17, 9, 0);
  assert.equal(lb.check('17/11/26 Push\n\nSquat\n100 x 5', { now }).future, false);
  const ahead = lb.check('17/11/27 Push\n\nSquat\n100 x 5', { now });
  assert.equal(ahead.future, true);
  assert.equal(ahead.ok, true);
  assert.equal(lb.check('18/11/26 Push\n\nSquat\n100 x 5', { now }).future, true);
});

test('a month-first date gets the day-first fix in its message', async () => {
  const lb = await app();
  const swapped = lb.check('02/13 Push\n\nSquat\n100 x 5').errors.find((e) => e.includes('isn’t a date'));
  assert.match(swapped, /Write the day first: “13\/02”\./);
  const unclear = lb.check('45/45 Push\n\nSquat\n100 x 5').errors.find((e) => e.includes('isn’t a date'));
  if (unclear) assert.match(unclear, /Write the day first, as 13\/02 or 13 Feb\./);
});

test('checking an edit doesn’t call the workout’s own exercises “already in that day’s workout”', async () => {
  const lb = await app();
  await lb.log('1/9/26 Push\n\nFlat Barbell Press\n50, 8');
  const text = '1/9/26 Push\n\nFlat Barbell Press\n52.5, 8';
  assert.equal(lb.check(text).notes[0].state, 'dup');
  assert.notEqual(lb.check(text, { replaceDay: '2026-09-01' }).notes[0].state, 'dup');
});

test('a typo in a sets line is quoted as that exercise’s sets, not “no sets under it”', async () => {
  const lb = await app();
  const c = lb.check('1/9/26 Legs\n\nHyper Extension\nBe/4 be/4, 1 1\n\nPlank\nBw bw, 30 30');
  assert.deepEqual(c.errors, ['“Hyper Extension”: couldn’t read its sets (“Be/4 be/4, 1 1”).']);
  assert.equal(c.exercise_count, 1, 'the typo line is not an exercise of its own');
  // The check list quotes the line under its exercise and gives the line no row.
  const hyper = c.parsed.exercises.find((e) => e.name === 'Hyper Extension');
  assert.equal(hyper.typo_sets, 'Be/4 be/4, 1 1');
  assert.ok(c.parsed.exercises.some((e) => e.typo_line));
  await lb.log('1/9/26 Legs\n\nHyper Extension\nBe/4 be/4, 1 1\n\nPlank\nBw bw, 30 30');
  assert.deepEqual(lb.workout('2026-09-01').logs.map((l) => l.exercise), ['Plank']);
  assert.ok(lb.check('1/9/26 Legs\n\nHyper Extension\n\nPlank\nBw bw, 30 30').errors.includes('“Hyper Extension”: no sets under it.'));
});

test('timedOn: the built-in list, your own choice, and plain lifts', async () => {
  const lb = await app();
  assert.equal(lb.timedOn('Plank'), true);
  assert.equal(lb.timedOn('Barbell Curl'), false);
  await lb.setExerciseSetting('Barbell Curl', { is_timed: true });
  assert.equal(lb.timedOn('Barbell Curl'), true);
});
