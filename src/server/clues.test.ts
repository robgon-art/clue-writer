import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ClueIndex, normalizeAnswer, normalizeClue, rankClues } from './clues.ts';

test('combines case and punctuation variants, displays the most frequent exact wording, then sorts by total frequency', () => {
  const rows = [
    { normalized: normalizeClue('A bust!'), clue: 'A bust!', occurrences: 2 },
    { normalized: normalizeClue('a bust'), clue: 'a bust', occurrences: 5 },
    { normalized: normalizeClue('A BUST?'), clue: 'A BUST?', occurrences: 1 },
    { normalized: normalizeClue('Police action'), clue: 'Police action', occurrences: 7 },
  ];
  assert.deepEqual(rankClues(rows), [
    { clue: 'a bust', count: 8, variants: 3 },
    { clue: 'Police action', count: 7, variants: 1 },
  ]);
});

test('breaks exact-wording ties alphabetically independent of input order', () => {
  const clues = ['Police action?', 'police action', 'Police action!'];
  const rows = clues.map(clue => ({ normalized: normalizeClue(clue), clue, occurrences: 3 }));
  assert.deepEqual(rankClues(rows), [{ clue: 'police action', count: 9, variants: 3 }]);
  assert.deepEqual(rankClues([...rows].reverse()), rankClues(rows));
  assert.deepEqual(rankClues([
    { normalized: 'zebra', clue: 'Zebra', occurrences: 2 },
    { normalized: 'apple', clue: 'Apple', occurrences: 2 },
  ]).map(row => row.clue), ['Apple', 'Zebra']);
});

test('normalizes Unicode punctuation and whitespace without discarding meaningful symbols', () => {
  assert.equal(normalizeClue('  It’s   a “BUST”?! '), 'its a bust');
  assert.equal(normalizeClue('2 + 2?'), '2 + 2');
  assert.equal(normalizeAnswer('o’hare'), 'OHARE');
  assert.equal(normalizeAnswer('*****'), '*****');
});

test('indexes both sources, persists counts, refreshes changed datasets, and rejects malformed records without replacing the good cache', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cluewriter-test-'));
  const daily = join(directory, 'daily.jsonl');
  const mini = join(directory, 'mini.jsonl');
  const db = join(directory, 'clues.sqlite');
  let index: ClueIndex | undefined;
  const records = (rows: unknown[]) => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  try {
    await writeFile(daily, records([
      { word: 'o’hare', clue: 'Chicago airport' },
      { word: 'OHARE', clue: 'Chicago airport' },
      { word: 'ohare', clue: 'chicago airport?' },
      { word: '', clue: 'Exclude this' },
      { word: 'ohare', clue: '   ' },
      { word: 'commas', clue: ',,,,,' },
      { word: '*****', clue: 'Exceptional rating' },
    ]));
    const miniSource = records([
      { word: 'ohare', clue: 'Chicago airport' },
      { word: 'ohare', clue: 'Midway alternative' },
    ]);
    await writeFile(mini, miniSource);
    index = await ClueIndex.open(db, [daily, mini]);
    assert.deepEqual(index.lookup('O HARE'), [
      { clue: 'Chicago airport', count: 4, variants: 2 },
      { clue: 'Midway alternative', count: 1, variants: 1 },
    ]);
    assert.deepEqual(index.lookup('notfound'), []);
    assert.deepEqual(index.lookup('commas'), [{ clue: ',,,,,', count: 1, variants: 1 }]);
    assert.deepEqual(index.lookup('*****'), [{ clue: 'Exceptional rating', count: 1, variants: 1 }]);
    assert.equal(index.stats.indexed, 7);
    assert.equal(index.stats.datasets[0]?.skipped, 2);
    index.close();
    index = undefined;

    index = await ClueIndex.open(db, [daily, mini]);
    assert.equal(index.lookup('ohare')[0]?.count, 4);
    index.close();
    index = undefined;
    await writeFile(mini, miniSource + records([{ word: 'OHARE', clue: 'Midway alternative' }]));
    index = await ClueIndex.open(db, [daily, mini]);
    assert.equal(index.lookup('ohare')[1]?.count, 2);
    index.close();
    index = undefined;

    await writeFile(mini, '{broken JSON\n');
    await assert.rejects(ClueIndex.open(db, [daily, mini]), /Invalid JSON.*line 1/);
    await writeFile(mini, records([{ answer: 'wrong field', clue: 'Invalid shape' }]));
    await assert.rejects(ClueIndex.open(db, [daily, mini]), /Expected string "word" and "clue"/);
    await writeFile(mini, miniSource);
    index = await ClueIndex.open(db, [daily, mini]);
    assert.equal(index.lookup('ohare')[0]?.count, 4);
  } finally {
    index?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
