import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { ClueIndex } from '../src/server/clues.ts';
import { clueShard, shardCount } from '../src/shared/clue-shard.ts';

const output = 'dist-static/clue-data';
const sampleFilename = 'Creative Cloud Add-Ons v03.TXT';
const index = await ClueIndex.open('.cache/clues.sqlite', [
  'data/crossword-data.jsonl',
  'data/mini-data.jsonl',
]);

try {
  await mkdir(output, { recursive: true });
  const shards = Array.from({ length: shardCount }, () => Object.create(null));
  for (const answer of index.answers()) {
    shards[clueShard(answer)][answer] = index.lookup(answer);
  }
  for (const [number, shard] of shards.entries()) {
    await writeFile(`${output}/${number}.json`, JSON.stringify(shard));
  }
  await writeFile(`${output}/status.json`, JSON.stringify(index.stats));
  const source = await readFile(`examples/${sampleFilename}`, 'utf8');
  await writeFile(`${output}/sample.json`, JSON.stringify({ filename: sampleFilename, source }));
  await writeFile('dist-static/.nojekyll', '');
} finally {
  index.close();
}
