import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillIndexIds } from '../js/index-links.js';

const fields = ['id', 'season'];
const data = {
  skaterFields: fields, goalieFields: fields,
  names: { 10: 'Julie Kim', 20: 'Old Namesake', 21: 'Old Namesake', 30: 'Twin', 31: 'Twin', 40: 'Taken', 50: 'Jose Pena', '-60': 'Split' },
  skaters: [[20, 60], [21, 89], [30, 90], [31, 90], [40, 90], [50, 91], [-60, 80]],
  goalies: [[10, 90], [10, 91]],
};
const minFirst = (r) => r.draft - 1;

test('missing IDs are filled from a unique, recent same-name career', () => {
  const rows = [
    { pid: 1, name: 'Julie Kim', draft: 88, shlIndexID: null },
    { pid: 2, name: 'Old Namesake', draft: 88, shlIndexID: null }, // S60 career is too early: only 21 fits
    { pid: 3, name: 'Twin', draft: 88, shlIndexID: null }, // two careers: ambiguous
    { pid: 4, name: 'Taken', draft: 88, shlIndexID: null },
    { pid: 5, name: 'Taken', draft: 88, shlIndexID: 40 }, // already linked to someone else
    { pid: 6, name: 'José Peña', draft: 89, shlIndexID: null }, // accents don't matter
    { pid: 7, name: 'Known', draft: 88, shlIndexID: 99 }, // untouched
  ];
  assert.equal(fillIndexIds(rows, 'shlIndexID', data, minFirst), 3);
  assert.deepEqual(rows.map((r) => r.shlIndexID), [10, 21, null, null, 40, 50, 99]);
});

test('two unlinked players with the same name are both left alone', () => {
  const rows = [{ pid: 1, name: 'Julie Kim', draft: 88, shlIndexID: null }, { pid: 2, name: 'Julie Kim', draft: 89, shlIndexID: null }];
  assert.equal(fillIndexIds(rows, 'shlIndexID', data, minFirst), 0);
});
