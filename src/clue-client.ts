import type { ClueResponse, IndexStats, Suggestion } from './shared/api.ts';
import { normalizeAnswer } from './shared/answer.ts';
import { clueShard } from './shared/clue-shard.ts';

const staticBuild = import.meta.env.MODE === 'static';
const dataPath = `${import.meta.env.BASE_URL}clue-data/`;

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, signal ? { signal } : {});
  if (!response.ok) {
    const text = await response.text();
    let message = `Request failed (${response.status}).`;
    try {
      const body: unknown = JSON.parse(text);
      if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
        message = body.error;
      }
    } catch {
      message += staticBuild
        ? ' Check that the static clue files were published with the app.'
        : ' Check that the local ClueWriter server is running.';
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export function loadIndexStats(signal: AbortSignal): Promise<IndexStats> {
  return requestJson(staticBuild ? `${dataPath}status.json` : '/api/status', signal);
}

export async function lookupClues(raw: string, signal: AbortSignal): Promise<ClueResponse> {
  if (!staticBuild) {
    return requestJson(`/api/clues?answer=${encodeURIComponent(raw)}`, signal);
  }
  const answer = normalizeAnswer(raw);
  if (!answer || raw.length > 200) {
    throw new Error('Provide an answer of up to 200 characters.');
  }
  const shard = await requestJson<Record<string, Suggestion[]>>(`${dataPath}${clueShard(answer)}.json`, signal);
  return { answer, suggestions: Object.hasOwn(shard, answer) ? shard[answer]! : [] };
}

export function loadSample(): Promise<{ filename: string; source: string }> {
  return requestJson(staticBuild ? `${dataPath}sample.json` : '/api/sample');
}
