export const shardCount = 1024;

export function clueShard(answer: string): number {
  let hash = 2166136261;
  for (let index = 0; index < answer.length; index++) {
    hash = Math.imul(hash ^ answer.charCodeAt(index), 16777619);
  }
  return (hash >>> 0) % shardCount;
}
