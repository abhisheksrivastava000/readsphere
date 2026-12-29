import { Icon } from '../components/Icon';
import type { DictionaryEntry } from '../components/DictionaryResult';
import type { ReaderSelection } from '../utils/readerSelection';
import { assignExternal } from '../utils/externalRedirect';

type Theme = 'light' | 'sepia' | 'dark';
type Font = 'serif' | 'sans' | 'dyslexia';

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'sepia', label: 'Sepia' },
  { value: 'dark', label: 'Dark' },
];
const FONT_OPTIONS: { value: Font; label: string }[] = [
  { value: 'serif', label: 'Serif' },
  { value: 'sans', label: 'Sans' },
  { value: 'dyslexia', label: 'Dyslexia' },
];
const SPACING_OPTIONS: { value: number; label: string }[] = [
  { value: 1.55, label: 'Compact' },
  { value: 1.75, label: 'Comfortable' },
  { value: 2.1, label: 'Relaxed' },
];
const ASSISTANT_PROMPTS = ['Explain simply', 'Summarise this', 'What does this mean here?'];

export function ReaderSettingsPanel({
  format,
  theme,
  onThemeChange,
  fontSize,
  onFontSizeChange,
  font,
  onFontChange,
  lineSpacing,
  onLineSpacingChange,
  zoom,
  onZoomChange,
}: {
  format: 'EPUB' | 'PDF' | undefined;
  theme: Theme;
  onThemeChange: (value: Theme) => void;
  fontSize: number;
  onFontSizeChange: (updater: (size: number) => number) => void;
  font: Font;
  onFontChange: (value: Font) => void;
  lineSpacing: number;
  onLineSpacingChange: (value: number) => void;
  zoom: number;
  onZoomChange: (amount: number) => void;
}) {
  if (format === 'PDF') {
    return (
      <div className="m-reader-settings">
        <div className="m-reader-setting-row">
          <span>PDF zoom</span>
          <div className="m-reader-text-size">
            <button type="button" onClick={() => onZoomChange(-10)} disabled={zoom <= 50} aria-label="Zoom out"><Icon name="minus" size={14} /></button>
            <span>{zoom}%</span>
            <button type="button" onClick={() => onZoomChange(10)} disabled={zoom >= 200} aria-label="Zoom in"><Icon name="plus" size={14} /></button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="m-reader-settings">
      <div className="m-reader-setting-row">
        <span>Theme</span>
        <div className="m-reader-segment" role="group" aria-label="Reader theme">
          {THEME_OPTIONS.map((option) => (
            <button type="button" key={option.value} className={theme === option.value ? 'active' : ''} aria-pressed={theme === option.value} onClick={() => onThemeChange(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className="m-reader-setting-row">
        <span>Text size</span>
        <div className="m-reader-text-size">
          <button type="button" onClick={() => onFontSizeChange((size) => Math.max(80, size - 10))} disabled={fontSize <= 80} aria-label="Decrease text size"><Icon name="minus" size={14} /></button>
          <span>{fontSize}%</span>
          <button type="button" onClick={() => onFontSizeChange((size) => Math.min(200, size + 10))} disabled={fontSize >= 200} aria-label="Increase text size"><Icon name="plus" size={14} /></button>
        </div>
      </div>
      <div className="m-reader-setting-row">
        <span>Typeface</span>
        <div className="m-reader-segment m-reader-segment-font" role="group" aria-label="Typeface">
          {FONT_OPTIONS.map((option) => (
            <button type="button" key={option.value} className={font === option.value ? 'active' : ''} aria-pressed={font === option.value} onClick={() => onFontChange(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className="m-reader-setting-row">
        <span>Line spacing</span>
        <div className="m-reader-segment" role="group" aria-label="Line spacing">
          {SPACING_OPTIONS.map((option) => (
            <button type="button" key={option.value} className={lineSpacing === option.value ? 'active' : ''} aria-pressed={lineSpacing === option.value} onClick={() => onLineSpacingChange(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SelectionSheet({
  selection,
  selectionMessage,
  wordEntry,
  wordLoading,
  wordError,
  assistantOpen,
  assistantQuestion,
  assistantAnswer,
  assistantError,
  assistantBusy,
  onClear,
  onSavePassage,
  onLookupWord,
  onOpenAssistant,
  onCloseAssistant,
  onQuestionChange,
  onAsk,
}: {
  selection: ReaderSelection;
  selectionMessage: string;
  wordEntry: DictionaryEntry | null;
  wordLoading: boolean;
  wordError: string;
  assistantOpen: boolean;
  assistantQuestion: string;
  assistantAnswer: string;
  assistantError: string;
  assistantBusy: boolean;
  onClear: () => void;
  onSavePassage: (kind: 'highlight' | 'quote') => void;
  onLookupWord: (word: string) => void;
  onOpenAssistant: () => void;
  onCloseAssistant: () => void;
  onQuestionChange: (value: string) => void;
  onAsk: () => void;
}) {
  const searchUrl = wordEntry?.searchUrl || `https://www.google.com/search?q=${encodeURIComponent(`define ${wordEntry?.word || ''}`)}`;
  return (
    <div className="m-reader-sheet-backdrop" onClick={onClear}>
      <section className="m-reader-sheet" aria-label="Selected passage actions" onClick={(event) => event.stopPropagation()}>
        <div className="m-reader-sheet-head">
          <span>{assistantOpen ? 'BOOK COMPANION' : selection.isWord ? 'SELECTED WORD' : 'SELECTED PASSAGE'}</span>
          <button type="button" aria-label="Clear selection" onClick={onClear}><Icon name="close" size={16} /></button>
        </div>
        {!assistantOpen ? (
          <>
            <blockquote className="m-reader-selection-quote">{selection.text}</blockquote>
            <div className="m-reader-sheet-actions">
              <button type="button" onClick={() => onSavePassage('highlight')}><Icon name="bookmark" size={15} /> Highlight</button>
              <button type="button" onClick={() => onSavePassage('quote')}><Icon name="quote" size={15} /> Save quote</button>
              {selection.isWord && <button type="button" onClick={() => onLookupWord(selection.text)}><Icon name="message" size={15} /> View meaning</button>}
              <button type="button" onClick={onOpenAssistant}><Icon name="sparkle" size={15} /> Ask AI</button>
            </div>
            {selectionMessage && <p className="m-reader-sheet-message" role="status">{selectionMessage}</p>}
            {(wordLoading || wordError || wordEntry) && (
              <div className="m-reader-dict" aria-live="polite">
                {wordLoading ? (
                  <p><span className="m-feature-eyebrow">DICTIONARY · LOOKING UP</span><br />Looking up “{selection.text.replace(/[.,!?;:]/g, '')}”…</p>
                ) : wordError ? (
                  <p role="alert">{wordError}</p>
                ) : wordEntry ? (
                  <>
                    <span className="m-feature-eyebrow">{wordEntry.source === 'fallback' ? 'EXAMPLE DEFINITION' : 'DICTIONARY · ENGLISH'}</span>
                    <h2>{wordEntry.word} {wordEntry.pronunciation && <small>{wordEntry.pronunciation}</small>}</h2>
                    {wordEntry.part && <span className="m-feature-pill">{wordEntry.part}</span>}
                    <p>{wordEntry.meaning}</p>
                    {wordEntry.example && <blockquote>“{wordEntry.example}”</blockquote>}
                    <div className="m-feature-extra"><strong>Synonyms</strong><span>{wordEntry.synonyms.length ? wordEntry.synonyms.join(', ') : 'No synonyms listed.'}</span></div>
                    <div className="m-feature-sources">
                      <button type="button" onClick={() => assignExternal(searchUrl)}>Search on Google ↗</button>
                      {(wordEntry.sources ?? []).slice(0, 4).map((source) => (
                        <button type="button" key={source.url} onClick={() => assignExternal(source.url)}>{source.title || 'Source'} ↗</button>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            )}
          </>
        ) : (
          <div className="m-reader-assistant">
            <p className="m-reader-selection-quote">{selection.context.length > 260 ? `${selection.context.slice(0, 260)}…` : selection.context}</p>
            <div className="m-feature-chips">
              {ASSISTANT_PROMPTS.map((prompt) => (
                <button type="button" key={prompt} onClick={() => onQuestionChange(prompt)}>{prompt}</button>
              ))}
            </div>
            <form className="m-reader-assistant-form" onSubmit={(event) => { event.preventDefault(); onAsk(); }}>
              <input
                value={assistantQuestion}
                maxLength={1000}
                onChange={(event) => onQuestionChange(event.target.value)}
                placeholder="Ask about this passage…"
                aria-label="Ask the book companion"
              />
              <button type="submit" disabled={assistantBusy || !assistantQuestion.trim()}>{assistantBusy ? 'Thinking…' : 'Ask'}</button>
            </form>
            {assistantBusy && <p className="m-reader-sheet-message" role="status">Thinking about this passage…</p>}
            {assistantAnswer && <p className="m-reader-ai-answer">{assistantAnswer}</p>}
            {assistantError && <p className="m-reader-sheet-message" role="alert">{assistantError}</p>}
            <small className="m-reader-ai-note">The selected passage is sent to the AI service with your question.</small>
            <button type="button" className="m-feature-link" onClick={onCloseAssistant}>Back to selection actions</button>
          </div>
        )}
      </section>
    </div>
  );
}
