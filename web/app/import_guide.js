// What Import workouts accepts, shown behind the "i" on a new person's Home and on the import
// page itself, so the format is known before pasting. The rules are bulk.js's and the parser's.
import { h } from './ui.js';

export const IMPORT_EXAMPLE = '03/02 Back & Biceps\nPull-Ups\nbw x 10, 8, 6\nBarbell Row\n60 x 8, 8, 7\n\n05/02 Legs\nSquat\n100 x 5, 5, 4\nLeg Press\n140 120, 10 12';

const code = (s) => h('span', { class: 'mono' }, s);

export function importGuide() {
  return h('div', { class: 'import-guide log-guide stack' },
    h('p', {}, h('b', {}, 'Each day starts with its date'), ', day first, and a name if you like: ',
      code('03/02 Back & Biceps'), ', ', code('3 Feb'), ', ', code('3/2/26'), ' or ', code('2026-02-03'),
      '. Without a year, a day takes the year of the one before it.'),
    h('p', {}, h('b', {}, 'Then each exercise'), ' on its own line, with its sets on the next line:'),
    h('p', {}, code('100 x 5, 5, 4'), ' — three sets of 100 for 5, 5 and 4 reps.'),
    h('p', {}, code('32.5 27.5 25, 6 7 8'), ' — weights, then the reps for each.'),
    h('p', {}, code('bw x 8, 8'), ' or ', code('bw+10 x 6'), ' — bodyweight exercises.'),
    h('p', {}, code('1:00, 45s'), ' — timed sets.'),
    h('p', {}, 'For example:'),
    h('pre', { class: 'out import-example' }, IMPORT_EXAMPLE),
    h('p', { class: 'muted' }, 'Days you’ve already logged are skipped, and nothing is saved until you check the days and press Import.'));
}
