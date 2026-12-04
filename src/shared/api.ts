export interface Suggestion {
  clue: string;
  count: number;
  variants: number;
}

export interface DatasetStats {
  name: string;
  records: number;
  indexed: number;
  skipped: number;
}

export interface IndexStats {
  datasets: DatasetStats[];
  answers: number;
  indexed: number;
}

export interface ClueResponse {
  answer: string;
  suggestions: Suggestion[];
}
