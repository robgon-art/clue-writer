export function normalizeAnswer(answer: string): string {
  const canonical = answer.normalize('NFKC').toUpperCase();
  return canonical.replace(/[^\p{L}\p{N}]/gu, '') || canonical.replace(/\s+/gu, '');
}
