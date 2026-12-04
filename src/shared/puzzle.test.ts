import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportPuzzle, parsePuzzle } from './puzzle.ts';

const source = `<ACROSS PUZZLE V2>
<TITLE>
    Test puzzle
<AUTHOR>
    A constructor
<COPYRIGHT>
    Keep this unchanged
<SIZE>
    3x2
<GRID>
    CAT
    ARE
<ACROSS>
    A pet
    <<NO CLUE>>
<DOWN>
    First down
    Second down
    Third down
<NOTEPAD>
    Preserve these notes.
`;

test('derives shared numbering, answers, and clue order from a rectangular grid', () => {
  const puzzle = parsePuzzle(source);
  assert.equal(puzzle.width, 3);
  assert.equal(puzzle.height, 2);
  assert.deepEqual(puzzle.entries.filter(e => e.direction === 'across').map(e => [e.number, e.answer, e.clue]), [
    [1, 'CAT', 'A pet'],
    [4, 'ARE', ''],
  ]);
  assert.deepEqual(puzzle.entries.filter(e => e.direction === 'down').map(e => [e.number, e.answer, e.clue]), [
    [1, 'CA', 'First down'],
    [2, 'AR', 'Second down'],
    [3, 'TE', 'Third down'],
  ]);
});

test('blocks end entries and start new numbered entries', () => {
  const blocked = source
    .replace('3x2', '3x3')
    .replace('    CAT\n    ARE', '    CAT\n    A.E\n    TAR')
    .replace('    A pet\n    <<NO CLUE>>', '    Cat\n    A\n    E\n    Tar')
    .replace('    Third down', '    Third down\n    Fourth down');
  const puzzle = parsePuzzle(blocked);
  assert.deepEqual(puzzle.entries.filter(e => e.direction === 'across').map(e => [e.number, e.answer]), [
    [1, 'CAT'], [4, 'A'], [5, 'E'], [6, 'TAR'],
  ]);
  assert.deepEqual(puzzle.entries.filter(e => e.direction === 'down').map(e => [e.number, e.answer]), [
    [1, 'CAT'], [2, 'A'], [3, 'TER'], [7, 'A'],
  ]);
});

test('export preserves metadata, indentation, BOM, newlines, and untouched clues', () => {
  const original = '\uFEFF' + source.replace(/\n/g, '\r\n');
  const puzzle = parsePuzzle(original);
  assert.equal(exportPuzzle(puzzle, {}), original);
  const exported = exportPuzzle(puzzle, { 'across-1': 'Feline friend?', 'down-2': '' });
  assert.equal(exported, original.replace('    A pet', '    Feline friend?').replace('    Second down', '    <<NO CLUE>>'));
  const roundTrip = parsePuzzle(exported);
  assert.equal(roundTrip.entries.find(e => e.id === 'across-1')?.clue, 'Feline friend?');
  assert.equal(roundTrip.entries.find(e => e.id === 'down-2')?.clue, '');
});

test('rejects malformed grid, mismatched clue counts, and non-text puzzle files', () => {
  assert.throws(() => parsePuzzle('not a puzzle'), /Across Lite/);
  assert.throws(() => parsePuzzle(source.replace('    CAT', '    CA')), /grid rows/);
  assert.throws(() => parsePuzzle(source.replace('    Third down\n', '')), /Not enough down/);
  assert.throws(() => parsePuzzle(source.replace('<DOWN>', '    Extra clue\n<DOWN>')), /across clues does not match/);
  assert.throws(() => parsePuzzle(source.replace('    CAT', '    C1T')), /Rebus/);
});

test('rejects edits that would corrupt the tagged text format', () => {
  const puzzle = parsePuzzle(source);
  assert.throws(() => exportPuzzle(puzzle, { 'across-1': 'one\ntwo' }), /single line/);
  assert.throws(() => exportPuzzle(puzzle, { 'across-1': '<DOWN>' }), /section tag/);
});
