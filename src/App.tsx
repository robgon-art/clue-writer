import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { ClueResponse, IndexStats } from './shared/api.ts';
import { exportPuzzle, parsePuzzle } from './shared/puzzle.ts';
import type { Entry, Puzzle } from './shared/puzzle.ts';

const storageKey = 'cluewriter.draft.v1';
const themeStorageKey = 'cluewriter.theme';
type Theme = 'light' | 'dark';
const formatNumber = (value: number) => value.toLocaleString('en-US');
const directionName = (entry: Entry) => entry.direction === 'across' ? 'Across' : 'Down';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

function restoreTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeStorageKey);
    return saved === 'light' || saved === 'dark' ? saved : 'dark';
  } catch {
    return 'dark';
  }
}

interface Draft {
  filename: string;
  puzzle: Puzzle;
  edits: Record<string, string>;
  selected: string;
}

function restoreDraft(): { draft: Draft | null; error: string } {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return { draft: null, error: '' };
    const data: unknown = JSON.parse(saved);
    if (typeof data !== 'object' || data === null ||
        !('source' in data) || typeof data.source !== 'string' ||
        !('filename' in data) || typeof data.filename !== 'string' ||
        !('selected' in data) || typeof data.selected !== 'string' ||
        !('edits' in data) || typeof data.edits !== 'object' || data.edits === null || Array.isArray(data.edits)) {
      throw new Error('The saved draft has an invalid format.');
    }
    const puzzle = parsePuzzle(data.source);
    const edits: Record<string, string> = {};
    for (const [id, clue] of Object.entries(data.edits)) {
      if (typeof clue !== 'string' || !puzzle.entries.some(entry => entry.id === id)) {
        throw new Error('The saved draft contains an invalid clue.');
      }
      edits[id] = clue;
    }
    exportPuzzle(puzzle, edits);
    return {
      draft: {
        filename: data.filename,
        puzzle,
        edits,
        selected: puzzle.entries.some(entry => entry.id === data.selected) ? data.selected : puzzle.entries[0]!.id,
      },
      error: '',
    };
  } catch (error) {
    return { draft: null, error: `Could not restore the local draft: ${errorMessage(error)}. Open your puzzle again to continue.` };
  }
}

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
      message += ' Check that the local ClueWriter server is running.';
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export function App() {
  const [initial] = useState(restoreDraft);
  const [theme, setTheme] = useState<Theme>(restoreTheme);
  const [draft, setDraft] = useState<Draft | null>(initial.draft);
  const [error, setError] = useState(initial.error);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [stats, setStats] = useState<IndexStats | null>(null);
  const [serverError, setServerError] = useState('');
  const [suggestions, setSuggestions] = useState<ClueResponse | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [search, setSearch] = useState('');
  const [clueSearch, setClueSearch] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [retry, setRetry] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const editors = useRef(new Map<string, HTMLInputElement>());
  const active = draft?.puzzle.entries.find(entry => entry.id === draft.selected);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem(themeStorageKey, theme);
    } catch (failure) {
      setError(`The ${theme} style is active, but this preference could not be saved: ${errorMessage(failure)}.`);
    }
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    setServerError('');
    void requestJson<IndexStats>('/api/status', controller.signal)
      .then(setStats)
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setServerError(errorMessage(failure));
      });
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (!draft) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        filename: draft.filename,
        source: draft.puzzle.source,
        edits: draft.edits,
        selected: draft.selected,
      }));
      setSaved(true);
      setSaveError('');
    } catch (failure) {
      setSaved(false);
      setSaveError(`Draft could not be saved in this browser: ${errorMessage(failure)}. Export your puzzle to keep your work.`);
    }
  }, [draft]);

  useEffect(() => {
    setSuggestions(null);
    setLookupError('');
    setClueSearch('');
    if (!active) return;
    const controller = new AbortController();
    setLoading(true);
    void requestJson<ClueResponse>(`/api/clues?answer=${encodeURIComponent(active.answer)}`, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setSuggestions(result);
          setLoading(false);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setLookupError(errorMessage(failure));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [active?.answer, retry]);

  function canReplace(): boolean {
    return !draft || window.confirm('Opening a puzzle replaces the saved draft in this browser. Export your current work first if you want to keep it. Continue?');
  }

  function openSource(filename: string, source: string): void {
    const puzzle = parsePuzzle(source);
    setDraft({ filename, puzzle, edits: {}, selected: puzzle.entries[0]!.id });
    setSearch('');
    setSaved(false);
    setError('');
    setAnnouncement(`Opened ${puzzle.title}.`);
  }

  async function openFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canReplace()) return;
    setOpening(true);
    try {
      openSource(file.name, await file.text());
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setOpening(false);
    }
  }

  async function openSample(): Promise<void> {
    if (!canReplace()) return;
    setOpening(true);
    try {
      const result = await requestJson<{ filename: string; source: string }>('/api/sample');
      openSource(result.filename, result.source);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setOpening(false);
    }
  }

  function selectEntry(id: string): void {
    setDraft(current => current && current.selected !== id ? { ...current, selected: id } : current);
    setAnnouncement('');
  }

  function editClue(id: string, clue: string): void {
    setSaved(false);
    setDraft(current => current ? { ...current, edits: { ...current.edits, [id]: clue } } : current);
  }

  function applySuggestion(clue: string): void {
    if (!active) return;
    editClue(active.id, clue);
    setAnnouncement(`Applied suggestion to ${active.number} ${directionName(active)}.`);
    const editor = editors.current.get(active.id);
    editor?.focus({ preventScroll: true });
    editor?.setSelectionRange(clue.length, clue.length);
  }

  function download(): void {
    if (!draft) return;
    try {
      const content = exportPuzzle(draft.puzzle, draft.edits);
      const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${draft.filename.replace(/\.[^.]+$/, '')}-clued.txt`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError('');
      setAnnouncement('Exported puzzle as Across Lite text.');
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  const entries = draft?.puzzle.entries ?? [];
  const clueText = (entry: Entry) => draft?.edits[entry.id] ?? entry.clue;
  const filled = entries.filter(entry => clueText(entry).trim()).length;
  const visible = entries.filter(entry =>
    `${entry.number} ${directionName(entry)} ${entry.answer} ${clueText(entry)}`.toLowerCase().includes(search.toLowerCase().trim()),
  );
  const currentClue = active ? clueText(active) : '';
  const ranked = suggestions?.answer === active?.answer ? suggestions?.suggestions ?? [] : [];
  const uses = ranked.reduce((total, suggestion) => total + suggestion.count, 0);
  const filteredRanked = ranked.filter(suggestion =>
    suggestion.clue.toLowerCase().includes(clueSearch.toLowerCase().trim()),
  );

  return (
    <div className={`app${draft ? ' editing' : ''}`}>
      <header className="app-header">
        <a className="brand" href="/" aria-label="ClueWriter home">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /></span>
          <span>Clue<span className="brand-light">Writer</span><small>A little inspiration. Your own words.</small></span>
        </a>
        {draft && (
          <section className="puzzle-summary" aria-label="Puzzle summary">
            <div>
              <div className="eyebrow">THE WORK IN PROGRESS</div>
              <h1>{draft.puzzle.title}</h1>
              <p>{draft.puzzle.author && <>By {draft.puzzle.author}<span className="separator">/</span></>}{draft.puzzle.width} &times; {draft.puzzle.height}<span className="separator">/</span>{entries.length} entries</p>
            </div>
            <div className="completion">
              <div><strong>{filled}<span> / {entries.length}</span></strong><span>clues written</span></div>
              <progress value={filled} max={entries.length} aria-label="Clues written" />
              <small className={saveError ? 'save-failed' : ''}>{saved ? 'Saved in this browser' : saveError ? 'Not saved - export to keep your work' : 'Saving draft...'}</small>
            </div>
          </section>
        )}
        <div className="header-actions">
          <span className="local-badge"><span /> LOCAL WORKSPACE</span>
          <button
            className="theme-toggle"
            onClick={() => setTheme(current => current === 'dark' ? 'light' : 'dark')}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} style`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} style`}
          >
            <span aria-hidden="true">{theme === 'dark' ? '\u263C' : '\u263E'}</span>
            {theme === 'dark' ? 'Light style' : 'Dark style'}
          </button>
          <input ref={fileInput} className="visually-hidden" type="file" accept=".txt,text/plain" aria-label="Choose Across Lite text file" onChange={event => void openFile(event)} />
          <button className="button secondary" onClick={() => fileInput.current?.click()} disabled={opening}>Open puzzle</button>
          <button className="button primary" onClick={download} disabled={!draft}>Export .txt <span aria-hidden="true">&#8599;</span></button>
        </div>
      </header>

      <main>
        {error && <div className="notice error" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error">&times;</button></div>}
        {saveError && <div className="notice error" role="alert">{saveError}</div>}
        {serverError && <div className="notice error" role="alert"><span>Clue index unavailable: {serverError}</span><button onClick={() => setRetry(value => value + 1)}>Retry connection</button></div>}

        {!draft ? (
          <section className="welcome">
            <div className="eyebrow">YOUR NEXT GREAT CLUE STARTS HERE</div>
            <h1>Find the words<br />behind the words.</h1>
            <p>Bring your crossword. Explore nearly a million historical clues.<br className="desktop-break" /> Make every entry your own.</p>
            <div className="welcome-actions">
              <button className="button primary" onClick={() => fileInput.current?.click()} disabled={opening}>{opening ? 'Opening...' : 'Open an Across Lite text file'}</button>
              <button className="button secondary" onClick={() => void openSample()} disabled={opening}>Open Creative Cloud sample <span aria-hidden="true">&#8594;</span></button>
            </div>
            <div className="welcome-note">Files stay on your computer. No accounts. No uploads.</div>
            <div className="welcome-steps">
              <div><span>01</span><h2>Bring your grid</h2><p>Open your puzzle in Across Lite text format.</p></div>
              <div><span>02</span><h2>Follow a clue</h2><p>See historical clues ranked by how often they appear.</p></div>
              <div><span>03</span><h2>Make it yours</h2><p>Choose, edit, and export your finished clues.</p></div>
            </div>
          </section>
        ) : (
            <div className="workspace">
              <section className="entries-panel" aria-label="Puzzle entries">
                <div className="panel-heading">
                  <div><span className="eyebrow">YOUR PUZZLE</span><h2>Entries &amp; clues <span>{entries.length}</span></h2></div>
                  <span className="panel-hint">Select an entry to explore</span>
                </div>
                <div className="entry-search">
                  <span aria-hidden="true">&#9906;</span>
                  <input aria-label="Find an entry" placeholder="Find an answer or clue..." value={search} onChange={event => setSearch(event.target.value)} />
                  {search && <button aria-label="Clear entry search" onClick={() => setSearch('')}>&times;</button>}
                </div>
                <div className="entry-scroll">
                  {!visible.length && <div className="empty small"><h3>No matching entries</h3><p>Try a different answer, number, or clue.</p></div>}
                  {(['across', 'down'] as const).map(direction => {
                    const group = visible.filter(entry => entry.direction === direction);
                    return group.length > 0 && (
                      <section key={direction} aria-label={`${direction === 'across' ? 'Across' : 'Down'} entries`}>
                        <div className="direction-heading"><span aria-hidden="true">{direction === 'across' ? '\u2192' : '\u2193'}</span><h3>{direction === 'across' ? 'Across' : 'Down'}</h3><span>{group.length}</span></div>
                        {group.map(entry => (
                          <article key={entry.id} className={`entry ${active?.id === entry.id ? 'selected' : ''}`} onFocusCapture={() => selectEntry(entry.id)}>
                            <button className="entry-select" aria-label={`Select ${entry.number} ${directionName(entry)} ${entry.answer}`} aria-pressed={active?.id === entry.id} onClick={() => selectEntry(entry.id)}>
                              <span className="entry-number">{entry.number}</span><strong>{entry.answer}</strong><span className="answer-length">{entry.answer.length}</span>
                            </button>
                            <input
                              ref={element => { if (element) editors.current.set(entry.id, element); else editors.current.delete(entry.id); }}
                              className="clue-editor"
                              aria-label={`${entry.number} ${directionName(entry)} clue`}
                              placeholder="Write a clue..."
                              value={clueText(entry)}
                              onChange={event => editClue(entry.id, event.target.value)}
                              spellCheck
                            />
                          </article>
                        ))}
                      </section>
                    );
                  })}
                </div>
              </section>

              <section className="suggestions-panel" aria-label="Historical clue suggestions">
                <div className="panel-heading"><div><span className="eyebrow">A LITTLE INSPIRATION</span><h2>The clue library</h2></div><span className="library-tag">NYT + MINI</span></div>
                {active && <>
                  <div className="active-answer">
                    <span className="active-number">{active.number}<small>{directionName(active)}</small></span>
                    <div><h3>{active.answer}</h3><span>{active.answer.length} letters</span></div>
                    <span className="answer-dot" aria-hidden="true" />
                  </div>
                  <div className="entry-search clue-search">
                    <span aria-hidden="true">&#9906;</span>
                    <input
                      aria-label="Search historical clues"
                      placeholder="Search clues..."
                      value={clueSearch}
                      onChange={event => setClueSearch(event.target.value)}
                    />
                    {clueSearch && <button aria-label="Clear clue search" onClick={() => setClueSearch('')}>&times;</button>}
                  </div>
                  <div className="suggestion-toolbar"><span>{loading ? 'Finding clues...' : `${formatNumber(filteredRanked.length)}${clueSearch.trim() ? ` of ${formatNumber(ranked.length)}` : ''} unique clues${ranked.length ? ` / ${formatNumber(uses)} uses` : ''}`}</span><span>Frequency <span aria-hidden="true">&#8595;</span></span></div>
                  <div className="suggestion-scroll" aria-busy={loading}>
                    {loading ? <div className="loading" role="status">Looking through the library...</div>
                      : lookupError ? <div className="empty" role="alert"><h3>Could not load clues</h3><p>{lookupError}</p><button className="button secondary" onClick={() => setRetry(value => value + 1)}>Try again</button></div>
                      : !ranked.length ? <div className="empty"><span className="empty-symbol" aria-hidden="true">?</span><h3>A clue only you can write.</h3><p>No historical clues found for <strong>{active.answer}</strong>.<br />Theme answers often need something original.</p><button className="button secondary" onClick={() => editors.current.get(active.id)?.focus()}>Write your own clue <span aria-hidden="true">&#8592;</span></button></div>
                      : !filteredRanked.length ? <div className="empty small"><h3>No matching clues</h3><p>No historical clues contain “{clueSearch.trim()}”.</p><button className="button secondary" onClick={() => setClueSearch('')}>Clear search</button></div>
                      : <ol className="suggestion-list">{filteredRanked.map((suggestion, index) => (
                        <li key={suggestion.clue}>
                          <button
                            className={`suggestion ${currentClue === suggestion.clue ? 'applied' : ''}`}
                            onClick={() => applySuggestion(suggestion.clue)}
                            title={`${suggestion.count} dataset occurrences across ${suggestion.variants} exact wording variant${suggestion.variants === 1 ? '' : 's'}. Click to use this clue.`}
                          >
                            <span className="suggestion-rank">{String(index + 1).padStart(2, '0')}</span>
                            <span className="suggestion-text">{suggestion.clue}</span>
                            <span className="frequency"><strong>{formatNumber(suggestion.count)}</strong><small>{suggestion.count === 1 ? 'use' : 'uses'}</small></span>
                            <span className="apply-icon" aria-hidden="true">{currentClue === suggestion.clue ? '\u2713' : '+'}</span>
                          </button>
                        </li>
                      ))}</ol>}
                  </div>
                </>}
              </section>
            </div>
        )}
      </main>
      <footer className="app-footer">
        <span><span className={`status-dot ${stats && !serverError ? 'ready' : ''}`} />{serverError ? 'Index offline' : stats ? `${formatNumber(stats.indexed)} clue records / ${formatNumber(stats.answers)} answers` : 'Connecting to the local clue index...'}</span>
        <span>{stats && stats.datasets.some(dataset => dataset.skipped > 0) ? `${stats.datasets.reduce((sum, dataset) => sum + dataset.skipped, 0)} empty records excluded. ` : ''}Made for the art of wordplay.</span>
      </footer>
      <div className="visually-hidden" role="status" aria-live="polite">{announcement}</div>
    </div>
  );
}
