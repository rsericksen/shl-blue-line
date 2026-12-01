import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editDistance, normalize, prepare, searchPlayers, termCost } from '../js/search-match.js';

const players = prepare([
  { pid: 1, name: 'Jagger Eriksson', status: 'active', tpe: 1215 },
  { pid: 2, name: 'Jacob Marsh', status: 'active', tpe: 1712 },
  { pid: 3, name: 'José Peña', status: 'retired', tpe: 900 },
  { pid: 4, name: 'Bishop Van Apeldoorn', status: 'active', tpe: 800 },
  { pid: 5, name: 'Jag Old', status: 'retired', tpe: 2000 },
  { pid: 6, name: 'Jagger Smith', status: 'retired', tpe: 1500 },
]);
const names = (q) => searchPlayers(players, q).map((p) => p.name);

test('normalize drops accents, punctuation and extra spaces', () => {
  assert.equal(normalize('  José  Peña-Ruiz! '), 'jose pena ruiz');
});

test('edit distance counts swaps as one and stops early', () => {
  assert.equal(editDistance('jagger', 'jaggre'), 1);
  assert.equal(editDistance('eriksen', 'eriksson', 2), 2);
  assert.equal(editDistance('abc', 'xyzxyz', 2), 3);
});

test('short words need an exact or prefix match; longer ones forgive typos', () => {
  assert.equal(termCost('jag', 'jagger'), 1);
  assert.equal(termCost('jgr', 'jagger'), null); // 3 letters: no typos allowed
  assert.equal(termCost('jager', 'jagger'), 4); // one typo
  assert.equal(termCost('erikson', 'eriksson'), 4);
});

test('partial words in any order, accents ignored', () => {
  assert.deepEqual(names('eriks jag'), ['Jagger Eriksson']);
  assert.deepEqual(names('pena'), ['José Peña']);
  assert.deepEqual(names('apel'), ['Bishop Van Apeldoorn']);
});

test('typos still find the player', () => {
  assert.deepEqual(names('jager eriksen'), ['Jagger Eriksson']);
  assert.deepEqual(names('jacb marsh'), ['Jacob Marsh']);
  assert.deepEqual(names('vanapeldoorn'), ['Bishop Van Apeldoorn']);
});

test('exact matches beat fuzzy ones, then active players, then TPE', () => {
  // "jag": prefix of Jagger (x2) and exact word "Jag"; exact first.
  assert.deepEqual(names('jag'), ['Jag Old', 'Jagger Eriksson', 'Jagger Smith']);
  assert.deepEqual(names('jagger'), ['Jagger Eriksson', 'Jagger Smith']); // active before retired
});
