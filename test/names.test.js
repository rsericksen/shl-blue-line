import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBotName } from '../js/names.js';

test('league filler bots are recognised; real names with "bot" are not', () => {
  for (const n of ['DET BOT 3', 'NBB BOT 5', 'QCC BOT', 'NL BOT 2', ' SDT BOT 12 ']) assert.equal(isBotName(n), true, n);
  for (const n of ['Joshua Botelho', 'Eric Sobotka', "ZzJack's Robot Hart", 'Saoul Commeunebotte', 'Det Bot 3', 'BOT', 'Mac BOT Jr', null, '']) {
    assert.equal(isBotName(n), false, String(n));
  }
});
