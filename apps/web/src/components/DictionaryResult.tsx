import { Icon } from './Icon';

export type DictionaryEntry = {
  word: string;
  pronunciation: string;
  part: string;
  meaning: string;
  example: string;
  synonyms: string[];
  source: 'google' | 'web' | 'provider' | 'fallback' | string;
  sources?: { title: string; url: string }[];
  searchUrl?: string;
};

export function googleDefinitionUrl(word: string) {
  return `https://www.google.com/search?q=${encodeURIComponent(`define ${word}`)}`;
}

function sourceLabel(source: string) {
  if (source === 'google') return 'GOOGLE SEARCH · ENGLISH';
  if (source === 'web') return 'WEB SEARCH · ENGLISH';
  if (source === 'fallback') return 'EXAMPLE DEFINITION · ENGLISH';
  return 'DICTIONARY · ENGLISH';
}

function sourceHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Source';
  }
}

export function DictionaryResult({ entry, compact = false }: { entry: DictionaryEntry; compact?: boolean }) {
  const sources = (entry.sources ?? []).filter((source) => source && typeof source.url === 'string').slice(0, 4);
  const searchUrl = entry.searchUrl || googleDefinitionUrl(entry.word);
  return (
    <article className={`dictionary-result${compact ? ' dictionary-result-inline' : ''}`}>
      <span className="eyebrow">{sourceLabel(entry.source)}</span>
      <h2>{entry.word} {entry.pronunciation && <small>{entry.pronunciation}</small>}</h2>
      {entry.part && <span className="dictionary-part">{entry.part}</span>}
      <p>{entry.meaning}</p>
      {entry.example && <blockquote>{entry.example}</blockquote>}
      <div className="dictionary-extra">
        <span>Synonyms</span>
        <p>{entry.synonyms.length ? entry.synonyms.join(', ') : 'No synonyms listed for this definition.'}</p>
      </div>
      <div className="dictionary-sources">
        <a href={searchUrl} target="_blank" rel="noreferrer"><Icon name="search" size={13} /> Search on Google ↗</a>
        {sources.map((source) => (
          <a key={source.url} href={source.url} target="_blank" rel="noreferrer" title={source.title}>{sourceHost(source.url)} ↗</a>
        ))}
      </div>
    </article>
  );
}
