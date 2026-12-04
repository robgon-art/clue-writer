export type Direction = 'across' | 'down';

export interface Entry {
  id: string;
  number: number;
  direction: Direction;
  answer: string;
  clue: string;
  line: number;
}

export interface Puzzle {
  title: string;
  author: string;
  width: number;
  height: number;
  entries: Entry[];
  source: string;
}

interface SourceLine {
  text: string;
  line: number;
}

export function parsePuzzle(source: string): Puzzle {
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (!/^<ACROSS PUZZLE V[12]>$/.test(lines[0]?.trim() ?? '')) {
    throw new Error('Expected an Across Lite text file beginning with <ACROSS PUZZLE V1> or <ACROSS PUZZLE V2>.');
  }
  const sections = new Map<string, SourceLine[]>();
  let current: SourceLine[] | undefined;
  for (let line = 1; line < lines.length; line++) {
    const text = lines[line]!.trim();
    if (/^<[A-Z][A-Z 0-9]*>$/.test(text)) {
      if (sections.has(text)) throw new Error(`Duplicate section ${text}.`);
      current = [];
      sections.set(text, current);
    } else if (text) {
      if (!current) throw new Error(`Unexpected text on line ${line + 1}.`);
      current.push({ text, line });
    }
  }
  const size = sections.get('<SIZE>');
  const dimensions = size?.length === 1 ? /^(\d+)x(\d+)$/i.exec(size[0]!.text) : null;
  if (!dimensions) throw new Error('The puzzle must contain a <SIZE> section such as 15x15.');
  const width = Number(dimensions[1]);
  const height = Number(dimensions[2]);
  if (width < 1 || height < 1 || width > 100 || height > 100) {
    throw new Error('Puzzle dimensions must be between 1 and 100.');
  }
  const grid = sections.get('<GRID>')?.map(({ text }) => text.toUpperCase());
  if (!grid || grid.length !== height || grid.some(row => row.length !== width || !/^[A-Z.]+$/.test(row))) {
    throw new Error(`Expected ${height} grid rows of ${width} letters or "." blocks. Rebus and other grid formats are not supported.`);
  }
  const entries: Entry[] = [];
  const offsets = { across: 0, down: 0 };
  let number = 0;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      if (grid[row]![column] === '.') continue;
      const startsAcross = column === 0 || grid[row]![column - 1] === '.';
      const startsDown = row === 0 || grid[row - 1]![column] === '.';
      if (!startsAcross && !startsDown) continue;
      number++;
      for (const direction of ['across', 'down'] as const) {
        if (!(direction === 'across' ? startsAcross : startsDown)) continue;
        const clue = sections.get(`<${direction.toUpperCase()}>`)?.[offsets[direction]++];
        if (!clue) throw new Error(`Not enough ${direction} clues for the grid.`);
        let answer = '';
        let r = row;
        let c = column;
        while (r < height && c < width && grid[r]![c] !== '.') {
          answer += grid[r]![c];
          if (direction === 'across') c++;
          else r++;
        }
        entries.push({
          id: `${direction}-${number}`,
          number,
          direction,
          answer,
          clue: clue.text === '<<NO CLUE>>' ? '' : clue.text,
          line: clue.line,
        });
      }
    }
  }
  for (const direction of ['across', 'down'] as const) {
    if (sections.get(`<${direction.toUpperCase()}>`)?.length !== offsets[direction]) {
      throw new Error(`The number of ${direction} clues does not match the grid.`);
    }
  }
  if (!entries.length) throw new Error('The grid must contain at least one entry.');
  return {
    title: sections.get('<TITLE>')?.map(l => l.text).join(' ') || 'Untitled puzzle',
    author: sections.get('<AUTHOR>')?.map(l => l.text).join(' ') ?? '',
    width,
    height,
    entries,
    source,
  };
}

export function exportPuzzle(puzzle: Puzzle, edits: Record<string, string>): string {
  const newline = puzzle.source.includes('\r\n') ? '\r\n' : '\n';
  const lines = puzzle.source.split(/\r?\n/);
  for (const entry of puzzle.entries) {
    const edited = edits[entry.id];
    if (edited === undefined || edited === entry.clue) continue;
    if (/[\r\n]/.test(edited) || /^<[A-Z][A-Z 0-9]*>$/.test(edited.trim())) {
      throw new Error(`Clue ${entry.number} ${entry.direction} must be a single line and cannot be a section tag.`);
    }
    const indentation = /^\s*/.exec(lines[entry.line]!)![0];
    lines[entry.line] = `${indentation}${edited.trim() || '<<NO CLUE>>'}`;
  }
  return lines.join(newline);
}
