import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, basename, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import type { DatasetStats, IndexStats, Suggestion } from '../shared/api.ts';
import { normalizeAnswer } from '../shared/answer.ts';

export { normalizeAnswer };

const alphabet = new Intl.Collator('en', { sensitivity: 'variant', numeric: false });
function alphabetical(a: string, b: string): number {
  return alphabet.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

export function normalizeClue(clue: string): string {
  return clue.normalize('NFKC').toLowerCase().replace(/\p{P}/gu, '').replace(/\s+/gu, ' ').trim();
}

interface Variant {
  normalized: string;
  clue: string;
  occurrences: number;
}

export function rankClues(rows: Variant[]): Suggestion[] {
  const groups = new Map<string, Suggestion & { bestCount: number }>();
  for (const row of rows) {
    const group = groups.get(row.normalized);
    if (!group) {
      groups.set(row.normalized, { clue: row.clue, count: row.occurrences, variants: 1, bestCount: row.occurrences });
      continue;
    }
    group.count += row.occurrences;
    group.variants++;
    if (row.occurrences > group.bestCount ||
        (row.occurrences === group.bestCount && alphabetical(row.clue, group.clue) < 0)) {
      group.clue = row.clue;
      group.bestCount = row.occurrences;
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count || alphabetical(a.clue, b.clue))
    .map(({ clue, count, variants }) => ({ clue, count, variants }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class ClueIndex {
  private db: DatabaseSync;
  readonly stats: IndexStats;

  private constructor(db: DatabaseSync, stats: IndexStats) {
    this.db = db;
    this.stats = stats;
  }

  static async open(databasePath: string, files: string[]): Promise<ClueIndex> {
    if (!files.length) throw new Error('At least one clue dataset is required.');
    const sources = await Promise.all(files.map(async file => {
      const path = resolve(file);
      const info = await stat(path);
      if (!info.isFile()) throw new Error(`Dataset is not a file: ${path}`);
      return { path, size: info.size, modified: info.mtimeMs };
    }));
    await mkdir(dirname(databasePath), { recursive: true });
    const db = new DatabaseSync(databasePath);
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS variants (
          answer TEXT NOT NULL,
          normalized TEXT NOT NULL,
          clue TEXT NOT NULL,
          occurrences INTEGER NOT NULL,
          PRIMARY KEY (answer, normalized, clue)
        ) WITHOUT ROWID;
      `);
      const fingerprint = JSON.stringify({ version: 2, sources });
      const previous = db.prepare("SELECT value FROM metadata WHERE key = 'fingerprint'").get();
      if (previous?.value === fingerprint) {
        const saved = db.prepare("SELECT value FROM metadata WHERE key = 'stats'").get();
        if (!saved || typeof saved.value !== 'string') throw new Error('Index metadata is incomplete. Remove the .cache/clues.sqlite file and restart.');
        return new ClueIndex(db, JSON.parse(saved.value) as IndexStats);
      }
      console.log('Indexing clue datasets. The first run may take a moment...');
      db.exec('BEGIN IMMEDIATE; DELETE FROM variants; DELETE FROM metadata;');
      try {
        const insert = db.prepare(`
          INSERT INTO variants (answer, normalized, clue, occurrences) VALUES (?, ?, ?, 1)
          ON CONFLICT (answer, normalized, clue) DO UPDATE SET occurrences = occurrences + 1
        `);
        const datasets: DatasetStats[] = [];
        for (const source of sources) {
          const stats: DatasetStats = { name: basename(source.path), records: 0, indexed: 0, skipped: 0 };
          const input = createInterface({ input: createReadStream(source.path), crlfDelay: Infinity });
          for await (const line of input) {
            stats.records++;
            let record: unknown;
            try {
              record = JSON.parse(line);
            } catch (error) {
              throw new Error(`Invalid JSON in ${source.path}, line ${stats.records}.`, { cause: error });
            }
            if (!isRecord(record) || typeof record.word !== 'string' || typeof record.clue !== 'string') {
              throw new Error(`Expected string "word" and "clue" fields in ${source.path}, line ${stats.records}.`);
            }
            const answer = normalizeAnswer(record.word);
            const clue = record.clue.trim();
            const normalized = normalizeClue(clue);
            if (!answer || !clue) {
              stats.skipped++;
              continue;
            }
            insert.run(answer, normalized, clue);
            stats.indexed++;
          }
          datasets.push(stats);
          console.log(`${stats.name}: ${stats.indexed.toLocaleString()} indexed, ${stats.skipped} empty records excluded.`);
        }
        const count = db.prepare('SELECT COUNT(DISTINCT answer) AS count FROM variants').get();
        const stats: IndexStats = {
          datasets,
          answers: Number(count?.count),
          indexed: datasets.reduce((total, dataset) => total + dataset.indexed, 0),
        };
        const metadata = db.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)');
        metadata.run('fingerprint', fingerprint);
        metadata.run('stats', JSON.stringify(stats));
        db.exec('COMMIT');
        return new ClueIndex(db, stats);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    } catch (error) {
      db.close();
      throw error;
    }
  }

  lookup(answer: string): Suggestion[] {
    const rows = this.db.prepare('SELECT normalized, clue, occurrences FROM variants WHERE answer = ?')
      .all(normalizeAnswer(answer));
    return rankClues(rows.map(row => ({
      normalized: String(row.normalized),
      clue: String(row.clue),
      occurrences: Number(row.occurrences),
    })));
  }

  *answers(): IterableIterator<string> {
    for (const row of this.db.prepare('SELECT DISTINCT answer FROM variants').iterate()) {
      yield String(row.answer);
    }
  }

  close(): void {
    this.db.close();
  }
}
