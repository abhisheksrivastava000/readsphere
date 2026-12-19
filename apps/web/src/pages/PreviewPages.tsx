import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { books } from '../data/books';
import BookCover from '../components/BookCover';
import { Icon } from '../components/Icon';

type ArticleMedia = { kind: 'image' | 'audio' | 'video'; name: string; url: string };
type Article = { id?: string; title: string; subtitle?: string; author: string; authors?: string[]; category: string; body: string; media?: ArticleMedia[] };
type ArticleComment = { author: string; authorId?: string; body: string; createdAt: string };
type PassageEntry = { text: string; bookId: string; bookTitle: string; author: string; chapter: string; color: string; createdAt: string };
const starterArticles: Article[] = [
  { title: 'The art of beginning again', author: 'Mina Lee', category: 'On living', body: 'There is a kind of courage in returning to the page. Not because the page remembers what you meant to do, but because it offers you the space to begin again.' },
  { title: 'A small guide to paying attention', author: 'Ari Flores', category: 'Creative practice', body: 'Attention is a form of generosity. We give it to the things we hope to understand, and sometimes the things we notice change the shape of the day.' },
  { title: 'What the garden taught me about waiting', author: 'Nina Okafor', category: 'Notes from home', body: 'Nothing in the garden arrives on our schedule. The best we can do is tend the soil, make room for light, and learn what patience looks like in green.' },
];

function articleId(article: Article) {
  return article.id ?? `${article.author.toLowerCase()}::${article.title.toLowerCase()}`;
}

function storedPassages(key: string): PassageEntry[] {
  const passages = stored<(PassageEntry | string)[]>(key, []);
  return passages.map((passage) => typeof passage === 'string'
    ? { text: passage, bookId: 'small-hours', bookTitle: 'The Small Hours', author: 'Mara Ellery', chapter: 'Chapter One', color: 'sage', createdAt: new Date().toISOString() }
    : passage);
}

function stored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function PageIntro({ label, title, description }: { label: string; title: string; description: string }) {
  return <div className="page-intro"><span className="eyebrow">{label}</span><h1>{title}</h1><p>{description}</p></div>;
}

function DemoLabel() {
  return <div className="local-data-note"><span className="context-dot" /> Preview mode: changes are saved in this browser only.</div>;
}

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'note'}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeMarkdownUrl(url: string) {
  return /^(https?:\/\/[^\s]+|mailto:[^\s]+|data:image\/(png|jpeg|gif|webp|avif);base64,[\da-z+/]+=*|data:audio\/(mpeg|wav|ogg|mp4|webm);base64,[\da-z+/]+=*|data:video\/(mp4|webm);base64,[\da-z+/]+=*|data:application\/(pdf|zip|octet-stream);base64,[\da-z+/]+=*|data:text\/(plain|csv);base64,[\da-z+/]+=*)$/i.test(url.trim());
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const pattern = /!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|\*\*(.+?)\*\*|~~(.+?)~~|\*(.+?)\*|`([^`]+)`|==(.+?)==|__([^_]+)__|\{\{color:(#[\da-f]{3,8})\|([^}]+)}}|\[\^([\da-z-]+)\]/gi;
  const result: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > lastIndex) result.push(text.slice(lastIndex, match.index));
    const key = `${match.index}-${match[0]}`;
    if (match[1] !== undefined && safeMarkdownUrl(match[2])) {
      result.push(<img key={key} src={match[2]} alt={match[1]} />);
    } else if (match[3] !== undefined && safeMarkdownUrl(match[4])) {
      if (match[3].startsWith('Audio: ') && match[4].startsWith('data:audio/')) result.push(<audio key={key} src={match[4]} controls aria-label={match[3]} />);
      else if (match[3].startsWith('Video: ') && match[4].startsWith('data:video/')) result.push(<video key={key} src={match[4]} controls aria-label={match[3]} />);
      else if (match[3].startsWith('Button: ')) result.push(<a className="markdown-button" key={key} href={match[4]}>{match[3].slice(8)}</a>);
      else result.push(<a key={key} href={match[4]} download={match[3].startsWith('Attachment: ') ? match[3].slice(12) : undefined}>{match[3]}</a>);
    } else if (match[5] !== undefined) result.push(<strong key={key}>{match[5]}</strong>);
    else if (match[6] !== undefined) result.push(<del key={key}>{match[6]}</del>);
    else if (match[7] !== undefined) result.push(<em key={key}>{match[7]}</em>);
    else if (match[8] !== undefined) result.push(<code key={key}>{match[8]}</code>);
    else if (match[9] !== undefined) result.push(<mark key={key}>{match[9]}</mark>);
    else if (match[10] !== undefined) result.push(<u key={key}>{match[10]}</u>);
    else if (match[11] !== undefined) result.push(<span key={key} style={{ color: match[11] }}>{match[12]}</span>);
    else if (match[13] !== undefined) result.push(<sup key={key}>{match[13]}</sup>);
    else result.push(match[0]);
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) result.push(text.slice(lastIndex));
  return result;
}

function MarkdownBody({ body }: { body: string }) {
  const [pollVotes, setPollVotes] = useState<Record<string, string>>({});
  const lines = body.split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    const widget = /^:::(poll|prediction|freewall|math|align)\s*(.*)$/.exec(line);
    if (widget) {
      const content: string[] = [];
      index += 1;
      while (index < lines.length && lines[index] !== ':::') content.push(lines[index++]);
      index += 1;
      if (widget[1] === 'poll' || widget[1] === 'prediction') {
        const prompt = widget[2] || (widget[1] === 'poll' ? 'Poll' : 'Prediction');
        const options = content.filter((item) => item.trim()).map((item) => item.replace(/^[-*]\s+/, ''));
        const selected = pollVotes[prompt];
        blocks.push(<section className="markdown-vote" key={`${widget[1]}-${index}`}><h3>{prompt}</h3>{options.map((option) => <button type="button" className={selected === option ? 'selected' : ''} aria-pressed={selected === option} key={option} onClick={() => setPollVotes({ ...pollVotes, [prompt]: option })}>{option}<span>{selected === option ? 'Your vote' : 'Vote'}</span></button>)}</section>);
      } else if (widget[1] === 'freewall') {
        blocks.push(<aside className="markdown-freewall" key={`freewall-${index}`}><strong>▢ Members-only content</strong><p>{content.join('\n')}</p><small>Access controls become available when memberships are connected.</small></aside>);
      } else if (widget[1] === 'align') {
        blocks.push(<div className={`markdown-aligned markdown-${widget[2] || 'left'}`} key={`align-${index}`}><MarkdownBody body={content.join('\n')} /></div>);
      } else {
        blocks.push(<div className="markdown-equation" key={`math-${index}`}>{content.join('\n')}</div>);
      }
      continue;
    }
    const collapsible = /^:::(details|audience)\s*(.*)$/.exec(line);
    if (collapsible) {
      const content: string[] = [];
      index += 1;
      while (index < lines.length && lines[index] !== ':::') content.push(lines[index++]);
      index += 1;
      if (collapsible[1] === 'audience') {
        blocks.push(<section className="markdown-audience" key={`audience-${index}`}><span>◫ {collapsible[2] || 'Audience-specific content'}</span><MarkdownBody body={content.join('\n')} /></section>);
      } else {
        blocks.push(<details key={`details-${index}`}><summary>{collapsible[2] || 'More'}</summary><MarkdownBody body={content.join('\n')} /></details>);
      }
      continue;
    }
    if (/^\[\^[\da-z-]+\]:/.test(line)) {
      blocks.push(<small className="markdown-footnote" key={`footnote-${index}`}>{line.replace(/^\[\^[\da-z-]+\]:\s*/, '')}</small>);
      index += 1;
      continue;
    }
    if (line.startsWith('```')) {
      const language = line.slice(3).trim().toLowerCase();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith('```')) code.push(lines[index++]);
      index += 1;
      if (language === 'chart') {
        const rows = code.slice(1).map((row) => row.split(',')).filter((row) => row.length >= 2 && Number.isFinite(Number(row[1])));
        const max = Math.max(1, ...rows.map((row) => Number(row[1])));
        blocks.push(<div className="markdown-chart" key={`chart-${index}`}>{rows.map(([label, value]) => <div key={label}><span>{label}</span><i><b style={{ width: `${Math.max(0, Number(value) / max * 100)}%` }} /></i><strong>{value}</strong></div>)}</div>);
      } else {
        blocks.push(<pre key={`code-${index}`}><code>{code.join('\n')}</code></pre>);
      }
      continue;
    }
    if (line.trim() === '$$') {
      const formula: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== '$$') formula.push(lines[index++]);
      index += 1;
      blocks.push(<div className="markdown-equation" key={`equation-${index}`}>{formula.join('\n')}</div>);
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const Heading = `h${heading[1].length}` as 'h1' | 'h2' | 'h3';
      blocks.push(<Heading key={`heading-${index}`}>{renderInlineMarkdown(heading[2])}</Heading>);
      index += 1;
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      blocks.push(<hr key={`divider-${index}`} />);
      index += 1;
      continue;
    }
    if (line.startsWith('> ')) {
      const quote: string[] = [];
      while (index < lines.length && lines[index].startsWith('> ')) quote.push(lines[index++].slice(2));
      blocks.push(<blockquote key={`quote-${index}`}>{quote.map((text) => <p key={text}>{renderInlineMarkdown(text)}</p>)}</blockquote>);
      continue;
    }
    const unordered = /^[-*]\s+/.test(line);
    const ordered = /^\d+\.\s+/.test(line);
    if (unordered || ordered) {
      const items: ReactNode[] = [];
      while (index < lines.length && (unordered ? /^[-*]\s+/.test(lines[index]) : /^\d+\.\s+/.test(lines[index]))) {
        const text = lines[index].replace(unordered ? /^[-*]\s+/ : /^\d+\.\s+/, '');
        const task = /^\[([ xX])\]\s*(.*)$/.exec(text);
        items.push(<li key={`list-${index}`}>{task ? <label className="markdown-task"><input type="checkbox" defaultChecked={task[1].toLowerCase() === 'x'} />{renderInlineMarkdown(task[2])}</label> : renderInlineMarkdown(text)}</li>);
        index += 1;
      }
      const List = unordered ? 'ul' : 'ol';
      blocks.push(<List key={`list-block-${index}`}>{items}</List>);
      continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() && !/^(#{1,3}\s|```|> |[-*]\s+|\d+\.\s|---+$)/.test(lines[index])) {
      paragraph.push(lines[index++]);
    }
    blocks.push(<p key={`paragraph-${index}`}>{paragraph.map((text, lineIndex) => <span key={lineIndex}>{lineIndex > 0 && <br />}{renderInlineMarkdown(text)}</span>)}</p>);
  }
  return <>{blocks}</>;
}

type ToolbarIconName = 'undo' | 'redo' | 'link' | 'image' | 'audio' | 'video' | 'comment' | 'bullets' | 'align';

function ToolbarIcon({ name }: { name: ToolbarIconName }) {
  const paths: Record<ToolbarIconName, ReactNode> = {
    undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-2" /></>,
    redo: <><path d="m15 4 5 5-5 5" /><path d="M20 9H10a6 6 0 0 0 0 12h2" /></>,
    link: <><path d="m10 13.5 4-4" /><path d="M8.5 15 6 17.5a4 4 0 0 1-5.5-5.8l5-5a4 4 0 0 1 5.7 0" transform="translate(2 1)" /><path d="m15.5 9 2.5-2.5a4 4 0 0 1 5.5 5.8l-5 5a4 4 0 0 1-5.7 0" transform="translate(-2 -1)" /></>,
    image: <><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></>,
    audio: <><path d="M3 13v-2a9 9 0 0 1 18 0v2" /><path d="M3 13h4v7H5a2 2 0 0 1-2-2zm18 0h-4v7h2a2 2 0 0 0 2-2z" /></>,
    video: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></>,
    comment: <><path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.5 8.5 0 0 1-3.5-.8L4 20l1.2-3.5A7.1 7.1 0 0 1 4 12c0-4.1 3.6-7.5 8-7.5s8 3.1 8 7z" /><path d="M8 11h8m-8 3h5" /></>,
    bullets: <><path d="M9 6h12M9 12h12M9 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>,
    align: <><path d="M4 6h16M4 12h10M4 18h16" /></>,
  };
  return <svg className="toolbar-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function RichEditor({
  title,
  subtitle,
  body,
  authors,
  setTitle,
  setSubtitle,
  setBody,
  setAuthors,
  onCancel,
  onContinue,
  continueLabel,
  onExport,
}: {
  title: string;
  subtitle: string;
  body: string;
  authors: string[];
  setTitle: (value: string) => void;
  setSubtitle: (value: string) => void;
  setBody: (value: string) => void;
  setAuthors: (value: string[]) => void;
  onCancel: () => void;
  onContinue: (event: FormEvent) => void;
  continueLabel: string;
  onExport?: () => void;
}) {
  const [previewing, setPreviewing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [alignmentOpen, setAlignmentOpen] = useState(false);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [authorInputOpen, setAuthorInputOpen] = useState(false);
  const [authorInput, setAuthorInput] = useState('');
  const [textStyle, setTextStyle] = useState('Style');
  const [editorPanel, setEditorPanel] = useState<'info' | 'settings' | 'history' | null>(null);
  const [fontSize, setFontSize] = useState(20);
  const [editorError, setEditorError] = useState('');
  const [pendingMedia, setPendingMedia] = useState<'image' | 'audio' | 'video' | 'attachment'>('attachment');
  const textArea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const undoStack = useRef<string[]>([]);
  const redoStack = useRef<string[]>([]);

  const updateBody = (next: string) => {
    if (next === body) return;
    undoStack.current.push(body);
    redoStack.current = [];
    setBody(next);
  };
  const undo = () => {
    const previous = undoStack.current.pop();
    if (previous === undefined) return;
    redoStack.current.push(body);
    setBody(previous);
  };
  const redo = () => {
    const next = redoStack.current.pop();
    if (next === undefined) return;
    undoStack.current.push(body);
    setBody(next);
  };

  const insertMarkdown = (before: string, after = '', fallback = '') => {
    const textarea = textArea.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? body.length;
    const selected = body.slice(start, end) || fallback;
    const next = `${body.slice(0, start)}${before}${selected}${after}${body.slice(end)}`;
    updateBody(next);
    window.requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const insertText = (text: string) => {
    const textarea = textArea.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? body.length;
    updateBody(`${body.slice(0, start)}${text}${body.slice(end)}`);
    window.requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const applyStyle = (style: string) => {
    if (style === 'Paragraph') insertMarkdown('', '', 'Write a paragraph');
    if (style === 'Heading 1') insertMarkdown('# ', '', 'Heading');
    if (style === 'Heading 2') insertMarkdown('## ', '', 'Heading');
    if (style === 'Quote') insertMarkdown('> ', '', 'Quote');
  };

  const addAuthor = () => {
    const name = authorInput.trim();
    if (name && !authors.some((author) => author.toLowerCase() === name.toLowerCase())) setAuthors([...authors, name]);
    setAuthorInput('');
    setAuthorInputOpen(false);
  };

  const pickMedia = (kind: typeof pendingMedia) => {
    setPendingMedia(kind);
    if (fileInput.current) {
      fileInput.current.accept = kind === 'image' ? 'image/*' : kind === 'audio' ? 'audio/*' : kind === 'video' ? 'video/*' : '*/*';
      fileInput.current.click();
    }
  };

  const attachFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const supportedType = /^(image\/(png|jpeg|gif|webp|avif)|audio\/(mpeg|wav|ogg|mp4|webm)|video\/(mp4|webm)|application\/(pdf|zip|octet-stream)|text\/(plain|csv))$/i.test(file.type);
    if (!supportedType) {
      setEditorError('Use a PNG, JPEG, GIF, WebP, AVIF, MP3, WAV, OGG, MP4, WebM, PDF, ZIP, CSV, or plain-text attachment.');
      return;
    }
    if (pendingMedia !== 'attachment' && !file.type.startsWith(`${pendingMedia}/`)) {
      setEditorError(`Choose a ${pendingMedia} file for this toolbar action.`);
      return;
    }
    if (file.size > 256 * 1024) {
      setEditorError('Attachments must be 256 KB or smaller so this local draft can be saved reliably.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setEditorError('This file could not be read. Try another file.');
        return;
      }
      const url = reader.result;
      const currentAttachmentSize = [...body.matchAll(/data:[^)]+/g)].reduce((total, match) => total + match[0].length, 0);
      if (currentAttachmentSize + url.length > 1024 * 1024) {
        setEditorError('Keep embedded attachments under 1 MB total so the draft remains saveable in this browser.');
        return;
      }
      const alt = file.name.replace(/[\])\n]/g, '');
      if (pendingMedia === 'image' || (pendingMedia === 'attachment' && file.type.startsWith('image/'))) {
        insertText(`![${alt}](${url})`);
      } else if (pendingMedia === 'audio' || (pendingMedia === 'attachment' && file.type.startsWith('audio/'))) {
        insertText(`[Audio: ${alt}](${url})`);
      } else if (pendingMedia === 'video' || (pendingMedia === 'attachment' && file.type.startsWith('video/'))) {
        insertText(`[Video: ${alt}](${url})`);
      } else {
        insertText(`[Attachment: ${alt}](${url})`);
      }
      setEditorError('');
    };
    reader.onerror = () => setEditorError('This file could not be read. Try another file.');
    reader.readAsDataURL(file);
  };

  const addSnippet = (snippet: string) => {
    insertMarkdown('\n\n', '\n\n', snippet);
    setMoreOpen(false);
  };

  const applyAlignment = (alignment: 'left' | 'center' | 'right') => {
    insertMarkdown(`\n\n:::align ${alignment}\n`, '\n:::', 'Aligned text');
    setAlignmentOpen(false);
  };

  const addLink = (isButton = false) => {
    const label = window.prompt(isButton ? 'Button label' : 'Link text', isButton ? 'Read more' : 'Link text');
    if (!label) return;
    const url = window.prompt('Link URL');
    if (!url) return;
    if (!safeMarkdownUrl(url)) {
      setEditorError('Enter a valid http(s) or mailto link.');
      return;
    }
    insertMarkdown(`[${isButton ? `Button: ${label}` : label}](`, ')', url);
    setEditorError('');
  };

  return (
    <form className="rich-editor-shell" onSubmit={onContinue}>
      <header className="rich-editor-header">
        <button type="button" className="rich-editor-back" aria-label="Close editor" onClick={onCancel}>
          <span>‹</span>
        </button>
        <div className="rich-editor-save"><span /> Draft</div>
        <div className="rich-editor-actions">
          <button type="button" className={`rich-preview-button ${previewing ? 'active' : ''}`} onClick={() => setPreviewing((current) => !current)}>Preview</button>
          <button type="submit" className="rich-continue-button">{continueLabel}</button>
        </div>
      </header>

      <div className="rich-editor-toolbar" role="toolbar" aria-label="Markdown formatting">
        <div className="toolbar-cluster toolbar-history">
          <button type="button" className="toolbar-icon" aria-label="Undo" title="Undo" disabled={!undoStack.current.length} onClick={undo}><ToolbarIcon name="undo" /></button>
          <button type="button" className="toolbar-icon" aria-label="Redo" title="Redo" disabled={!redoStack.current.length} onClick={redo}><ToolbarIcon name="redo" /></button>
          <span className="toolbar-divider" />
        </div>

        <select className="toolbar-select toolbar-style" aria-label="Text style" value={textStyle} onChange={(event) => { setTextStyle(event.target.value); applyStyle(event.target.value); window.setTimeout(() => setTextStyle('Style'), 0); }}>
          <option disabled>Style</option>
          <option>Paragraph</option>
          <option>Heading 1</option>
          <option>Heading 2</option>
          <option>Quote</option>
        </select>
        <span className="toolbar-divider" />
        <div className="toolbar-cluster toolbar-format">
          <button type="button" onClick={() => insertMarkdown('**', '**', 'bold text')} aria-label="Bold" title="Bold"><strong>B</strong></button>
          <button type="button" onClick={() => insertMarkdown('*', '*', 'italic text')} aria-label="Italic" title="Italic"><em>I</em></button>
          <button type="button" onClick={() => insertMarkdown('~~', '~~', 'strikethrough')} aria-label="Strikethrough" title="Strikethrough"><s>S</s></button>
          <button type="button" onClick={() => insertMarkdown('`', '`', 'code')} aria-label="Code" title="Code">&lt;/&gt;</button>
          <button type="button" onClick={() => insertMarkdown('{{color:#ed3d4e|', '}}', 'colored text')} aria-label="Red text" title="Red text"><span className="color-letter">T</span></button>
          <button type="button" onClick={() => insertMarkdown('==', '==', 'highlight')} aria-label="Highlight" title="Highlight"><span className="highlight-letter">A</span></button>
          <button type="button" onClick={() => { const color = window.prompt('Text color (hex)', '#315caa'); if (!color) return; if (/^#[\da-f]{3}([\da-f]{3})?$/i.test(color)) insertMarkdown(`{{color:${color}|`, '}}', 'colored text'); else setEditorError('Enter a valid 3- or 6-digit hex color, such as #315caa.'); }} aria-label="Choose text color" title="Choose text color"><span className="text-color-letter">A</span><span className="toolbar-caret">⌄</span></button>
        </div>
        <span className="toolbar-divider" />
        <div className="toolbar-cluster toolbar-media">
          <button type="button" onClick={() => addLink()} aria-label="Link" title="Add link"><ToolbarIcon name="link" /></button>
          <button type="button" onClick={() => pickMedia('image')} aria-label="Image" title="Insert image"><ToolbarIcon name="image" /></button>
          <button type="button" onClick={() => pickMedia('audio')} aria-label="Audio" title="Insert audio"><ToolbarIcon name="audio" /></button>
          <button type="button" onClick={() => pickMedia('video')} aria-label="Video" title="Insert video"><ToolbarIcon name="video" /></button>
          <button type="button" onClick={() => insertMarkdown('> **Comment:** ', '', 'Add editorial comment')} aria-label="Comment" title="Add editorial comment"><ToolbarIcon name="comment" /></button>
        </div>
        <span className="toolbar-divider" />
        <div className="toolbar-cluster toolbar-lists">
          <button type="button" onClick={() => insertMarkdown('- ', '', 'List item')} aria-label="Bulleted list" title="Bulleted list"><ToolbarIcon name="bullets" /></button>
          <button type="button" onClick={() => insertMarkdown('1. ', '', 'List item')} aria-label="Numbered list" title="Numbered list">1.</button>
          <div className="toolbar-more-wrap"><button type="button" className="toolbar-alignment" aria-label="Alignment options" title="Alignment" aria-expanded={alignmentOpen} onClick={() => setAlignmentOpen((open) => !open)}><ToolbarIcon name="align" /><span className="toolbar-caret">⌄</span></button>{alignmentOpen && <div className="toolbar-more-menu toolbar-list-menu"><button type="button" onClick={() => applyAlignment('left')}>Align left</button><button type="button" onClick={() => applyAlignment('center')}>Align center</button><button type="button" onClick={() => applyAlignment('right')}>Align right</button><button type="button" onClick={() => { insertMarkdown('- [ ] ', '', 'Task'); setAlignmentOpen(false); }}>Checklist</button></div>}</div>
        </div>
        <span className="toolbar-divider" />
        <button type="button" className="toolbar-select toolbar-button" onClick={() => addLink(true)}>Button <span>⌄</span></button>
        <div className="toolbar-more-wrap"><button type="button" className="toolbar-select toolbar-template" aria-expanded={templateOpen} onClick={() => setTemplateOpen((open) => !open)}>Template <span>⌄</span></button>{templateOpen && <div className="toolbar-more-menu toolbar-template-menu"><button type="button" onClick={() => { addSnippet('## Introduction\n\n## Main idea\n\n## Conclusion'); setTemplateOpen(false); }}>Essay outline</button><button type="button" onClick={() => { addSnippet('## Chapter title\n\nBegin the scene...\n\n## Next chapter'); setTemplateOpen(false); }}>Book chapter</button><button type="button" onClick={() => { addSnippet('## What happened\n\n## What I noticed\n\n## What I will remember'); setTemplateOpen(false); }}>Reading journal</button></div>}</div>
        <div className="toolbar-more-wrap">
          <button type="button" className="toolbar-select toolbar-more" aria-expanded={moreOpen} onClick={() => setMoreOpen((current) => !current)}>More <span>⌄</span></button>
          {moreOpen && <div className="toolbar-more-menu toolbar-more-content">
            <div className="toolbar-menu-group">
              <button type="button" onClick={() => addSnippet('---')}>—　Divider</button>
              <button type="button" onClick={() => addSnippet('Text[^1]\n\n[^1]: Add footnote text')}>＊　Footnote</button>
            </div>
            <div className="toolbar-menu-group">
              <div className="toolbar-submenu-wrap"><button type="button" aria-expanded={audienceOpen} onClick={() => setAudienceOpen((open) => !open)}>◫　Audience-specific content <span>›</span></button>{audienceOpen && <div className="toolbar-audience-submenu"><button type="button" onClick={() => { addSnippet(':::audience Everyone\nWrite content for all readers here.\n:::'); setAudienceOpen(false); }}>Everyone</button><button type="button" onClick={() => { addSnippet(':::audience Subscribers\nWrite subscriber-only content here.\n:::'); setAudienceOpen(false); }}>Subscribers</button><button type="button" onClick={() => { addSnippet(':::audience Supporters\nWrite supporter-only content here.\n:::'); setAudienceOpen(false); }}>Supporters</button></div>}</div>
              <button type="button" onClick={() => addSnippet(':::freewall\nMembers-only content\n:::')}>♙　Freewall</button>
            </div>
            <div className="toolbar-menu-group">
              <button type="button" onClick={() => addSnippet('```text\nWrite code here\n```')}>{'{}'}　Code block</button>
              <button type="button" onClick={() => addSnippet('```chart\nCategory,Value\nFirst,10\nSecond,20\n```')}>▥　Financial chart</button>
              <button type="button" onClick={() => addSnippet(':::math\n\\text{Write equation here}\n:::')}>Σ　LaTeX</button>
              <button type="button" onClick={() => addSnippet(':::details More\nAdd collapsed content here.\n:::')}>▾　Collapsed content</button>
              <button type="button" onClick={() => addSnippet('Write each line of your poem here.\n\nAnd leave a space between stanzas.')}>✎　Poetry</button>
              <button type="button" onClick={() => addSnippet(':::poll What is your favorite option?\nOption one\nOption two\n:::')}>▤　Poll</button>
              <button type="button" onClick={() => addSnippet(':::prediction Which outcome do you expect?\nYes\nNo\n:::')}>◉　Prediction market</button>
              <button type="button" onClick={() => addSnippet('## Recipe\n\n### Ingredients\n- \n\n### Method\n1. ')}>♨　Recipe</button>
            </div>
            <div className="toolbar-menu-group">
            <button type="button" onClick={() => { setMoreOpen(false); pickMedia('attachment'); }}>＋　Attachment…</button>
            {onExport && <button type="button" onClick={() => { onExport(); setMoreOpen(false); }}>↓　Export .md</button>}
            </div>
          </div>}
        </div>
      </div>

      <main className="rich-editor-canvas">
        {previewing ? (
          <article className="rich-editor-preview">
            <h1>{title || 'Untitled'}</h1>
            {subtitle && <p className="rich-editor-preview-subtitle">{subtitle}</p>}
            <div className="rich-editor-preview-author">{authors.length ? authors.map((author) => <span key={author}>{author}</span>) : <span>Author</span>}</div>
            <div className="rich-editor-preview-body">{body ? <MarkdownBody body={body} /> : <p>Start writing...</p>}</div>
          </article>
        ) : (
          <div className="rich-editor-document">
            <button type="button" className="rich-editor-section" onClick={() => insertMarkdown('\n\n', '\n\n', '## Email header\n\n## Email footer')}>
              <span className="folder-icon">▱</span>
              Email header / footer
            </button>
            <input className="rich-editor-title" aria-label="Article title" placeholder="Title" value={title} onChange={(event) => setTitle(event.target.value)} />
            <input className="rich-editor-subtitle" aria-label="Article subtitle" placeholder="Add a subtitle..." value={subtitle} onChange={(event) => setSubtitle(event.target.value)} />
            <div className="rich-editor-author">
              {authors.length ? authors.map((author) => <span className="author-tag" key={author}>{author}<button type="button" aria-label={`Remove ${author}`} onClick={() => setAuthors(authors.filter((item) => item !== author))}>×</button></span>) : <span className="author-tag author-placeholder">Author</span>}
              {authorInputOpen && <div className="author-input-form"><input autoFocus aria-label="Author name" placeholder="Author name" value={authorInput} onChange={(event) => setAuthorInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setAuthorInputOpen(false); if (event.key === 'Enter') { event.preventDefault(); addAuthor(); } }} /><button type="button" onClick={addAuthor}>Add</button></div>}
              <button type="button" className="author-add" aria-label="Add author" title="Add author" onClick={() => setAuthorInputOpen(true)}>+</button>
            </div>
            <textarea ref={textArea} className="rich-editor-body" aria-label="Article body" placeholder="Start writing..." value={body} style={{ fontSize }} onChange={(event) => updateBody(event.target.value)} />
          </div>
        )}
        <input ref={fileInput} className="editor-file-input" type="file" onChange={attachFile} />
        {editorError && <p className="editor-error" role="alert">{editorError}</p>}
      </main>

      <footer className="rich-editor-footer">
        <div className="rich-editor-footer-left">
          <button type="button" aria-label="Version history" title="Version history" onClick={() => setEditorPanel(editorPanel === 'history' ? null : 'history')}>↶</button>
          <button type="button" aria-label="Editor information" title="Editor information" onClick={() => setEditorPanel(editorPanel === 'info' ? null : 'info')}>ⓘ</button>
        </div>
        {editorPanel && <div className="editor-status-panel" role="status">{editorPanel === 'info' ? `${body.trim() ? body.trim().split(/\s+/).length : 0} words · ${body.length} characters` : editorPanel === 'history' ? `${undoStack.current.length} undo step${undoStack.current.length === 1 ? '' : 's'} available` : <label>Writing size <select value={fontSize} onChange={(event) => setFontSize(Number(event.target.value))}><option value={18}>Small</option><option value={20}>Comfortable</option><option value={24}>Large</option></select></label>}</div>}
        <button type="button" className="rich-editor-settings" onClick={() => setEditorPanel(editorPanel === 'settings' ? null : 'settings')}><span>⚙</span> Settings</button>
      </footer>
    </form>
  );
}

export function HighlightsPage() {
  const [items, setItems] = useState<PassageEntry[]>(() => storedPassages('readsphere-highlights'));
  const remove = (index: number) => {
    const next = items.filter((_, itemIndex) => itemIndex !== index);
    setItems(next);
    save('readsphere-highlights', next);
  };
  return <div className="listing-page feature-page"><PageIntro label="YOUR READING NOTES" title="Highlights" description="Passages you marked while reading, gathered across your shelf." /><DemoLabel />
    {items.length ? <div className="saved-list">{items.map((item, index) => <article className={`saved-passage highlight-${item.color}`} key={`${item.text}-${index}`}><span className="eyebrow">{item.bookTitle.toUpperCase()} · {item.chapter.toUpperCase()}</span><blockquote>“{item.text}”</blockquote><div className="passage-actions"><Link to={`/reader/${item.bookId}`}>Open in reader ↗</Link><button onClick={() => remove(index)}>Remove</button></div></article>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="bookmark" size={24} /></span><h2>Your favorite passages will live here</h2><p>Select a passage in a sample and choose Highlight to save it.</p><Link className="button button-dark" to="/reader/small-hours">Try a sample <span>↗</span></Link></div>}
  </div>;
}

export function SavedPage() {
  const [items, setItems] = useState<PassageEntry[]>(() => storedPassages('readsphere-quotes'));
  const remove = (index: number) => {
    const next = items.filter((_, itemIndex) => itemIndex !== index);
    setItems(next);
    save('readsphere-quotes', next);
  };
  return <div className="listing-page feature-page"><PageIntro label="PASSAGES TO KEEP" title="Saved quotes" description="A collection of words worth carrying with you." /><DemoLabel />
    {items.length ? <div className="saved-list">{items.map((item, index) => <article className="saved-passage quote-passage" key={`${item.text}-${index}`}><span className="eyebrow">{item.bookTitle.toUpperCase()} · {item.author.toUpperCase()}</span><blockquote>“{item.text}”</blockquote><div className="passage-actions"><Link to={`/reader/${item.bookId}`}>Open in reader ↗</Link><button onClick={() => navigator.clipboard?.writeText(item.text)}>Copy quote</button><button onClick={() => remove(index)}>Remove</button></div></article>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="heart" size={24} /></span><h2>Save a line that stays with you</h2><p>In the reader, select a passage and choose Save quote.</p><Link className="button button-dark" to="/reader/small-hours">Try a sample <span>↗</span></Link></div>}
  </div>;
}

export function GoalsPage() {
  const [goal, setGoal] = useState(() => stored('readsphere-goal', { target: 12, unit: 'books', period: 'year' }));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(goal);
  const [complete, setComplete] = useState(() => stored('readsphere-goal-complete', 2));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setGoal(draft);
    save('readsphere-goal', draft);
    setEditing(false);
  };
  const percent = Math.min(100, Math.round(complete / Math.max(1, goal.target) * 100));
  return <div className="listing-page feature-page"><PageIntro label="A LITTLE, OFTEN" title="Reading goals" description="Make a gentle intention, then celebrate every page." /><DemoLabel />
    <section className="goal-card"><div className="goal-card-copy"><span className="eyebrow">THIS YEAR'S INTENTION</span><h2>{goal.target} {goal.unit} this {goal.period}</h2><p>{complete} {goal.unit} read so far. Every story counts.</p><div className="goal-progress"><span style={{ width: `${percent}%` }} /></div><span className="goal-progress-label">{percent}% of your goal</span><button className="button button-outline" onClick={() => { setDraft(goal); setEditing(!editing); }}>{editing ? 'Cancel' : 'Edit my goal'}</button></div><div className="goal-ring" style={{ '--goal-progress': `${percent}%` } as React.CSSProperties}><span><strong>{complete}</strong><small>of {goal.target}</small></span></div></section>
    {editing && <form className="inline-form goal-form" onSubmit={submit}><label>My goal<input type="number" min="1" max="365" value={draft.target} onChange={(event) => setDraft({ ...draft, target: Number(event.target.value) })} /></label><label>Measure<select value={draft.unit} onChange={(event) => setDraft({ ...draft, unit: event.target.value })}><option>books</option><option>minutes</option><option>pages</option></select></label><label>Period<select value={draft.period} onChange={(event) => setDraft({ ...draft, period: event.target.value })}><option>year</option><option>month</option><option>day</option></select></label><button className="button button-dark" type="submit">Save goal</button></form>}
    <section className="goal-activity"><span className="eyebrow">YOUR READING RHYTHM</span><h2>Every day is a good day to read.</h2><div className="streak-row">{['M','T','W','T','F','S','S'].map((day, index) => <div key={`${day}-${index}`}><span>{day}</span><i className={index < 4 ? 'read-day' : ''}>{index < 4 ? '✓' : ''}</i></div>)}</div><button className="quiet-text-button" onClick={() => { const next = complete + 1; setComplete(next); save('readsphere-goal-complete', next); }}>Log a reading session</button></section>
  </div>;
}

export function NotepadPage() {
  const [notes, setNotes] = useState<{ title: string; subtitle?: string; body: string; authors?: string[]; updated: string }[]>(() => stored('readsphere-notes', []));
  const [active, setActive] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [authors, setAuthors] = useState<string[]>([]);
  const openNew = () => { setActive(-1); setTitle(''); setSubtitle(''); setBody(''); setAuthors([]); };
  const openNote = (index: number) => { setActive(index); setTitle(notes[index].title); setSubtitle(notes[index].subtitle ?? ''); setBody(notes[index].body); setAuthors(notes[index].authors ?? []); };
  const saveNote = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() && !body.trim()) return;
    const entry = { title: title.trim() || 'Untitled note', subtitle: subtitle.trim(), body, authors, updated: new Date().toLocaleDateString() };
    const next = [...notes];
    if (active === null || active === -1) next.unshift(entry); else next[active] = entry;
    setNotes(next); save('readsphere-notes', next); setActive(null); setSubtitle('');
  };
  return <div className="listing-page feature-page"><PageIntro label="JUST FOR YOU" title="Personal notepad" description="Private drafts and ideas, saved as simple Markdown on this device." /><DemoLabel />
    {active !== null ? <RichEditor title={title} subtitle={subtitle} body={body} authors={authors} setTitle={setTitle} setSubtitle={setSubtitle} setBody={setBody} setAuthors={setAuthors} onCancel={() => { setActive(null); setSubtitle(''); }} onContinue={saveNote} onExport={() => downloadMarkdown(title || 'note', `# ${title || 'Untitled note'}${subtitle ? `\n\n${subtitle}` : ''}\n\n${body}`)} continueLabel="Save note" /> : <><div className="feature-toolbar"><span>{notes.length} private {notes.length === 1 ? 'note' : 'notes'}</span><button className="button button-dark" onClick={openNew}><Icon name="plus" size={16} /> New note</button></div>{notes.length ? <div className="note-grid">{notes.map((note, index) => <article className="note-card" key={`${note.title}-${index}`}><button className="note-card-open" onClick={() => openNote(index)}><span className="eyebrow">MARKDOWN NOTE · {note.updated}</span><strong>{note.title}</strong><span>{note.body.slice(0, 130) || 'An empty page, ready for an idea.'}</span></button><button className="note-export" onClick={() => downloadMarkdown(note.title, `# ${note.title}${note.subtitle ? `\n\n${note.subtitle}` : ''}\n\n${note.body}`)}>Export .md</button></article>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="pen" size={24} /></span><h2>A quiet place for your thoughts</h2><p>Start a private note. Nothing here is published.</p><button className="button button-dark" onClick={openNew}>Write a note <span>↗</span></button></div>}</>}
  </div>;
}

export function BookStudioPage() {
  const [projects, setProjects] = useState<{ title: string; subtitle?: string; body: string; authors?: string[] }[]>(() => stored('readsphere-projects', []));
  const [writing, setWriting] = useState(false);
  const [activeProject, setActiveProject] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [authors, setAuthors] = useState<string[]>([]);
  const startNew = () => { setActiveProject(null); setTitle(''); setSubtitle(''); setBody(''); setAuthors([]); setWriting(true); };
  const openProject = (index: number) => {
    const project = projects[index];
    setActiveProject(index); setTitle(project.title); setSubtitle(project.subtitle ?? ''); setBody(project.body); setAuthors(project.authors ?? []); setWriting(true);
  };
  const create = (event: FormEvent) => {
    event.preventDefault();
    const project = { title: title.trim() || 'Untitled book', subtitle: subtitle.trim(), body, authors };
    const next = [...projects];
    if (activeProject === null) next.unshift(project); else next[activeProject] = project;
    setProjects(next); save('readsphere-projects', next); setWriting(false); setActiveProject(null); setTitle(''); setSubtitle(''); setBody(''); setAuthors([]);
  };
  return <div className="listing-page feature-page"><PageIntro label="YOUR WRITING DESK" title="Book Studio" description="Start a manuscript, draft in Markdown, and keep your ideas in one place." /><DemoLabel />
    {writing ? <RichEditor title={title} subtitle={subtitle} body={body} authors={authors} setTitle={setTitle} setSubtitle={setSubtitle} setBody={setBody} setAuthors={setAuthors} onCancel={() => { setWriting(false); setActiveProject(null); }} onContinue={create} onExport={() => downloadMarkdown(title || 'manuscript', `# ${title || 'Untitled book'}${subtitle ? `\n\n${subtitle}` : ''}\n\n${body}`)} continueLabel="Save draft" /> : <><div className="feature-toolbar"><span>{projects.length} writing {projects.length === 1 ? 'project' : 'projects'}</span><button className="button button-dark" onClick={startNew}><Icon name="plus" size={16} /> Start a book</button></div>{projects.length ? <div className="note-grid">{projects.map((project, index) => <article className="studio-project" key={`${project.title}-${index}`}><span className="eyebrow">MANUSCRIPT · DRAFT</span><BookCover book={books[index % books.length]} /><h3>{project.title}</h3><span>{project.body.split(/\s+/).filter(Boolean).length} words</span>{project.authors?.length ? <span>By {project.authors.join(', ')}</span> : null}<button className="note-export" onClick={() => openProject(index)}>Continue writing</button><button className="note-export" onClick={() => downloadMarkdown(project.title, `# ${project.title}${project.subtitle ? `\n\n${project.subtitle}` : ''}\n\n${project.body}`)}>Export .md</button></article>)}</div> : <div className="studio-empty"><span className="studio-decoration"><Icon name="book" size={32} /></span><h2>There is a book in you.</h2><p>Make a new project and write at your own pace. Publishing and EPUB export will come in a later edition.</p><button className="button button-dark" onClick={startNew}>Start your first draft <span>↗</span></button></div>}</>}
  </div>;
}

export function RequestsPage() {
  const [requests, setRequests] = useState<{ title: string; author: string }[]>(() => stored('readsphere-requests', []));
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const submit = (event: FormEvent) => { event.preventDefault(); if (!title.trim()) return; const next = [{ title: title.trim(), author: author.trim() }, ...requests]; setRequests(next); save('readsphere-requests', next); setTitle(''); setAuthor(''); };
  return <div className="listing-page feature-page"><PageIntro label="CAN'T FIND THE RIGHT BOOK?" title="Request a book" description="Tell us what you would love to read next." /><DemoLabel />
    <form className="inline-form request-form" onSubmit={submit}><label>Book title<input required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="The title you're looking for" /></label><label>Author<input value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Author (optional)" /></label><button className="button button-dark" type="submit">Send request <span>↗</span></button></form>
    <div className="request-list"><SectionMini title="Your requests" /><p>Requests in this preview are saved locally and aren't sent to a catalog team.</p>{requests.map((request, index) => <div className="request-item" key={`${request.title}-${index}`}><span className="request-status">SUBMITTED</span><strong>{request.title}</strong><span>{request.author || 'Author not specified'}</span></div>)}</div>
  </div>;
}

function SectionMini({ title }: { title: string }) { return <h2 className="mini-heading">{title}</h2>; }

export function ProfilePage() {
  const [profile, setProfile] = useState(() => stored('readsphere-profile', { name: 'Reader', bio: '', email: '' }));
  const [articles, setArticles] = useState<Article[]>(() => stored('readsphere-articles', starterArticles));
  const [likedIds, setLikedIds] = useState<string[]>(() => stored('readsphere-liked-articles', []));
  const [comments, setComments] = useState<Record<string, ArticleComment[]>>(() => stored('readsphere-article-comments', {}));
  const [subscribers] = useState<string[]>(() => stored('readsphere-subscribers', []));
  const [saved, setSaved] = useState(false);
  const [activeTab, setActiveTab] = useState<'Posts' | 'Likes' | 'Comments' | 'Subscribers'>('Posts');
  const [editing, setEditing] = useState(false);
  const [, setBookCommentVersion] = useState(0);
  const ownPosts = articles.filter((article) => article.category === 'Your writing');
  const likedArticles = articles.filter((article) => likedIds.includes(articleId(article)));
  const ownComments = [
    ...Object.entries(comments).flatMap(([id, entries]) => entries
      .map((comment, commentIndex) => ({ id, comment, commentIndex }))
      .filter(({ comment }) => comment.authorId === 'local-reader' || comment.author === profile.name)
      .map(({ id, comment, commentIndex }) => ({ source: 'article' as const, id, comment, commentIndex, title: articles.find((item) => articleId(item) === id)?.title }))
      .filter((entry): entry is typeof entry & { title: string } => Boolean(entry.title))),
    ...books.flatMap((book) => stored<(string | { body: string; author: string; createdAt: string })[]>(`readsphere-comments-${book.id}`, [])
      .map((entry, commentIndex) => ({ source: 'book' as const, id: book.id, commentIndex, title: book.title, comment: typeof entry === 'string' ? { body: entry, author: 'Reader', createdAt: '' } : entry }))),
  ];
  const activityCounts = {
    posts: ownPosts.length,
    likes: likedArticles.length,
    comments: ownComments.length,
    subscribers: subscribers.length,
  };
  const tabItems = ['Posts', 'Likes', 'Comments', 'Subscribers'] as const;
  const deletePost = (article: Article) => {
    if (!window.confirm(`Delete "${article.title}"? This will also remove its comments.`)) return;
    const id = articleId(article);
    const nextArticles = articles.filter((item) => articleId(item) !== id);
    const nextLikes = likedIds.filter((item) => item !== id);
    const nextComments = { ...comments };
    delete nextComments[id];
    setArticles(nextArticles);
    setLikedIds(nextLikes);
    setComments(nextComments);
    save('readsphere-articles', nextArticles);
    save('readsphere-liked-articles', nextLikes);
    save('readsphere-article-comments', nextComments);
  };
  const deleteComment = (source: 'article' | 'book', id: string, commentIndex: number) => {
    if (source === 'article') {
      const comment = comments[id]?.[commentIndex];
      if (!comment || (comment.authorId !== 'local-reader' && comment.author !== profile.name)) return;
    }
    if (!window.confirm('Delete this comment?')) return;
    if (source === 'article') {
      const nextEntries = comments[id].filter((_, index) => index !== commentIndex);
      const nextComments = { ...comments, [id]: nextEntries };
      setComments(nextComments);
      save('readsphere-article-comments', nextComments);
    } else {
      const key = `readsphere-comments-${id}`;
      const nextEntries = stored<(string | { body: string; author: string; createdAt: string })[]>(key, []).filter((_, index) => index !== commentIndex);
      save(key, nextEntries);
      setBookCommentVersion((version) => version + 1);
    }
  };
  const renderArticleList = (items: Article[], emptyTitle: string, emptyBody: string) => items.length
    ? <div className="profile-activity-list">{items.map((article) => <article className="profile-activity-card" key={articleId(article)}>
      <span className="eyebrow">{article.category.toUpperCase()} · BY {article.author.toUpperCase()}</span>
      <h3>{article.title}</h3>
      {article.subtitle && <p className="profile-activity-subtitle">{article.subtitle}</p>}
      <p>{article.body.slice(0, 220)}{article.body.length > 220 ? '…' : ''}</p>
      <span className="profile-activity-meta">{(comments[articleId(article)] ?? []).length} comments · {(likedIds.includes(articleId(article)) ? 1 : 0)} likes</span>
      {activeTab === 'Posts' && article.category === 'Your writing' && <button className="profile-delete-button" type="button" onClick={() => deletePost(article)}>Delete post</button>}
    </article>)}</div>
    : <div className="profile-empty"><h3>{emptyTitle}</h3><p>{emptyBody}</p></div>;
  return <div className="listing-page feature-page">
    <PageIntro label="YOUR ACCOUNT" title="Your profile" description="Your writing, reading activity, and community at a glance." />
    <DemoLabel />
    <section className="profile-overview">
      <div className="profile-overview-top">
        <div className="profile-avatar">{profile.name.trim().charAt(0).toUpperCase() || 'R'}</div>
        <div className="profile-overview-copy"><span className="eyebrow">READSPHERE READER</span><h2>{profile.name || 'Reader'}</h2><p>{profile.bio || 'Add a few words about what you love to read.'}</p>{profile.email && <span className="profile-email">{profile.email}</span>}</div>
        <button className="button button-outline profile-edit-button" type="button" onClick={() => setEditing((current) => !current)}>{editing ? 'Close editor' : 'Edit profile'}</button>
      </div>
      <div className="profile-stats" aria-label="Profile activity">
        <div><strong>{activityCounts.posts}</strong><span>Posts</span></div>
        <div><strong>{activityCounts.likes}</strong><span>Likes given</span></div>
        <div><strong>{activityCounts.comments}</strong><span>Comments</span></div>
        <div><strong>{activityCounts.subscribers || '—'}</strong><span>Subscribers</span></div>
      </div>
    </section>
    {editing && <form className="profile-form profile-edit-form" onSubmit={(event) => { event.preventDefault(); save('readsphere-profile', profile); setSaved(true); setEditing(false); }}>
      <label>Display name<input value={profile.name} onChange={(event) => { setProfile({ ...profile, name: event.target.value }); setSaved(false); }} /></label>
      <label>Email address<input type="email" placeholder="Sign-in is not connected" value={profile.email} onChange={(event) => { setProfile({ ...profile, email: event.target.value }); setSaved(false); }} /></label>
      <label>About you<textarea value={profile.bio} onChange={(event) => { setProfile({ ...profile, bio: event.target.value }); setSaved(false); }} placeholder="What do you love to read?" /></label>
      <button className="button button-dark" type="submit">Save profile</button>{saved && <span className="form-success">Saved on this device.</span>}
    </form>}
    <section className="profile-activity">
      <div className="profile-tabs" role="tablist" aria-label="Profile activity">{tabItems.map((tab) => <button key={tab} role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? 'active' : ''} onClick={() => setActiveTab(tab)}>{tab}<span>{tab === 'Subscribers' && !subscribers.length ? '—' : activityCounts[tab.toLowerCase() as keyof typeof activityCounts]}</span></button>)}</div>
      {activeTab === 'Posts' && renderArticleList(ownPosts, 'Your posts will show up here', 'Publish an article in Space and it will appear on your profile.')}
      {activeTab === 'Likes' && renderArticleList(likedArticles, 'No liked posts yet', 'When you like a post in Space, you can find it here.')}
      {activeTab === 'Comments' && (ownComments.length
        ? <div className="profile-activity-list">{ownComments.map(({ source, id, comment, commentIndex, title }, index) => <article className="profile-comment-card" key={`${source}-${id}-${comment.createdAt}-${index}`}><span className="eyebrow">{source === 'article' ? 'COMMENTED ON' : 'BOOK COMMENT'}</span><h3>{title}</h3><blockquote>{comment.body}</blockquote>{comment.createdAt && <time>{new Date(comment.createdAt).toLocaleDateString()}</time>}<button className="profile-delete-button" type="button" onClick={() => deleteComment(source, id, commentIndex)}>Delete comment</button></article>)}</div>
        : <div className="profile-empty"><h3>Your comments will show up here</h3><p>Join the conversation on a Space article to see your comments in this list.</p></div>)}
      {activeTab === 'Subscribers' && (subscribers.length
        ? <div className="profile-subscriber-list">{subscribers.map((subscriber) => <div key={subscriber}><span className="profile-subscriber-avatar">{subscriber.charAt(0).toUpperCase()}</span><strong>{subscriber}</strong></div>)}</div>
        : <div className="profile-empty"><h3>Subscriber details are not connected yet</h3><p>Profiles and sign-in are currently saved in this browser. Subscriber lists will appear here when community accounts are available.</p></div>)}
    </section>
  </div>;
}

export function SettingsPage({ darkMode, onDarkModeChange }: { darkMode: boolean; onDarkModeChange: (enabled: boolean) => void }) {
  const [enabled, setEnabled] = useState(() => stored('readsphere-settings', { reminders: true, analytics: false, largeText: false }));
  const [twoFactorOpen, setTwoFactorOpen] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const toggle = (key: keyof typeof enabled) => { const next = { ...enabled, [key]: !enabled[key] }; setEnabled(next); save('readsphere-settings', next); };
  return <div className="listing-page feature-page"><PageIntro label="MAKE IT YOURS" title="Settings" description="Reading preferences and account security." /><DemoLabel />
    <div className="settings-list"><SettingToggle title="Dark mode" description="Use a darker color scheme throughout the app." enabled={darkMode} onToggle={() => onDarkModeChange(!darkMode)} /><SettingToggle title="Reading reminders" description="A gentle nudge to make time for a few pages." enabled={enabled.reminders} onToggle={() => toggle('reminders')} /><SettingToggle title="Larger reading text" description="Use a larger default size in the reader." enabled={enabled.largeText} onToggle={() => toggle('largeText')} /><SettingToggle title="Share anonymous usage data" description="Help improve the app. No reading content is shared." enabled={enabled.analytics} onToggle={() => toggle('analytics')} /><div className="security-card"><span className="eyebrow">ACCOUNT SECURITY</span><h3>Two-factor authentication</h3><p>Use an authenticator app as a second step at sign-in. Real TOTP enrollment and backup codes require the authentication service.</p><button className="button button-outline" onClick={() => setTwoFactorOpen(!twoFactorOpen)}>{twoFactorOpen ? 'Close setup preview' : 'Set up 2FA'}</button>{twoFactorOpen && <div className="two-factor-preview"><div className="qr-placeholder"><Icon name="settings" size={27} /><span>QR setup unavailable</span></div><div><strong>Connect an authenticator app</strong><p>A production flow will generate a unique secret, verify a time-based code, and offer single-use backup codes. No secret or code is generated in this preview.</p><label>6-digit verification code<input inputMode="numeric" maxLength={6} value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, ''))} placeholder="000000" /></label><button className="button button-dark" disabled={verificationCode.length !== 6}>Verification requires authentication service</button></div></div>}</div></div>
  </div>;
}

function SettingToggle({ title, description, enabled, onToggle }: { title: string; description: string; enabled: boolean; onToggle: () => void }) {
  return <div className="setting-row"><div><strong>{title}</strong><span>{description}</span></div><button className={`toggle ${enabled ? 'on' : ''}`} role="switch" aria-checked={enabled} aria-label={title} onClick={onToggle}><i /></button></div>;
}

export function LoginPage({ onAuthenticated, onNotify }: { onAuthenticated: () => void; onNotify: (message: string) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const googleErrorHandled = useRef(false);
  const location = useLocation();
  const navigate = useNavigate();
  const returnLocation = (location.state as { from?: { pathname?: string; search?: string; hash?: string } } | null)?.from;
  const returnTo = returnLocation?.pathname?.startsWith('/') && !returnLocation.pathname.startsWith('//')
    ? `${returnLocation.pathname}${returnLocation.search ?? ''}${returnLocation.hash ?? ''}`
    : '/';
  useEffect(() => {
    const callbackTokens = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = callbackTokens.get('accessToken');
    const refreshToken = callbackTokens.get('refreshToken');
    if (accessToken && refreshToken) {
      const callbackReturnTo = callbackTokens.get('returnTo');
      const destination = callbackReturnTo?.startsWith('/') && !callbackReturnTo.startsWith('//')
        ? callbackReturnTo
        : returnTo;
      window.sessionStorage.setItem('readsphere-access-token', accessToken);
      window.sessionStorage.setItem('readsphere-refresh-token', refreshToken);
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      onAuthenticated();
      navigate(destination, { replace: true });
      return;
    }

    const googleError = new URLSearchParams(location.search).get('google_error');
    if (googleError && !googleErrorHandled.current) {
      googleErrorHandled.current = true;
      const message = googleError === 'access_denied'
        ? 'Google sign-in was cancelled.'
        : googleError === 'account_blocked'
          ? 'This account has been blocked. Please contact support.'
          : googleError === 'not_configured'
            ? 'Google sign-in is not set up yet. Use email to sign in.'
            : 'Could not sign in with Google. Please try again.';
      setError(message);
      onNotify(message);
      navigate('/login', { replace: true, state: location.state });
    }
  }, [location.search, location.state, navigate, onAuthenticated, onNotify, returnTo]);

  const startGoogleSignIn = () => {
    const query = new URLSearchParams({ returnTo });
    window.location.assign(`${import.meta.env.VITE_API_URL || ''}/auth/google?${query}`);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || ''}/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { message?: string | string[] } | null;
        const message = body?.message;
        throw new Error(Array.isArray(message) ? message.join(', ') : message || 'Authentication failed.');
      }
      const tokens = await response.json() as { accessToken?: string; refreshToken?: string };
      if (!tokens.accessToken || !tokens.refreshToken) throw new Error('The server returned an invalid sign-in response.');
      window.sessionStorage.setItem('readsphere-access-token', tokens.accessToken);
      window.sessionStorage.setItem('readsphere-refresh-token', tokens.refreshToken);
      onAuthenticated();
      navigate(returnTo, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign in.');
      onNotify(cause instanceof Error ? cause.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  };
  return <main className="login-screen">
    <Link className="brand login-brand" to="/" aria-label="ReadSphere">
      <span className="brand-mark"><Icon name="book" size={22} /></span>
      <span className="brand-name">readsphere<span>.</span></span>
    </Link>
    <div className="login-content">
      <div className="login-copy"><span className="eyebrow">YOUR READING LIFE</span><h1>{mode === 'login' ? 'Welcome back.' : 'Make room for stories.'}</h1><p>Sign in to keep your shelf, notes, and reading progress together.</p></div>
      <div className="auth-preview">
        <div className="auth-methods">
          <button className="google-login" type="button" onClick={startGoogleSignIn} disabled={busy}>
            <span aria-hidden="true">G</span>{mode === 'login' ? 'Continue with Google' : 'Sign up with Google'}
          </button>
          <div className="auth-divider"><span>OR CONTINUE WITH EMAIL</span></div>
          <form onSubmit={(event) => void submit(event)}>
            <label>Email address<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
            <label>Password<input required type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" minLength={10} /></label>
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="button button-dark" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'} <span>↗</span></button>
          </form>
          <button className="auth-switch" type="button" onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login'); }}>{mode === 'login' ? 'New to ReadSphere? Create an account' : 'Already have an account? Sign in'}</button>
        </div>
        <div className="auth-note"><span className="studio-decoration"><Icon name="book" size={27} /></span><span className="eyebrow">YOUR SPACE, YOUR PACE</span><p>Your reading notes and private writing belong to you.</p><small>Sign in or create an account to enter ReadSphere.</small></div>
      </div>
    </div>
  </main>;
}

export function DictionaryPage() {
  const [word, setWord] = useState('');
  const words: Record<string, { pronunciation: string; part: string; meaning: string; example: string }> = {
    quiet: { pronunciation: '/ˈkwīət/', part: 'adjective', meaning: 'Making little or no noise; calm or still.', example: '“The quiet harbor waited beneath the evening sky.”' },
    island: { pronunciation: '/ˈīlənd/', part: 'noun', meaning: 'A piece of land surrounded by water.', example: '“She returned to the island where she grew up.”' },
    promise: { pronunciation: '/ˈpräməs/', part: 'noun', meaning: 'A declaration or assurance that one will do something.', example: '“The island had a way of keeping promises for you.”' },
    belonging: { pronunciation: '/bəˈlôNGiNG/', part: 'noun', meaning: 'The feeling of being accepted and at home in a place or group.', example: '“The story explored memory, belonging, and home.”' },
  };
  const result = words[word.toLowerCase().trim()];
  return <div className="listing-page feature-page"><PageIntro label="A WORD, IN CONTEXT" title="Dictionary" description="Look up a word, or select one while reading to see its meaning." /><DemoLabel />
    <form className="dictionary-search" onSubmit={(event) => event.preventDefault()}><Icon name="search" size={18} /><input autoFocus aria-label="Look up a word" value={word} onChange={(event) => setWord(event.target.value)} placeholder="Type a word to look up..." /><span>EN</span></form>
    {result ? <article className="dictionary-result"><span className="eyebrow">DEMO DICTIONARY · ENGLISH</span><h2>{word} <small>{result.pronunciation}</small></h2><span className="dictionary-part">{result.part}</span><p>{result.meaning}</p><blockquote>{result.example}</blockquote><div className="dictionary-extra"><span>Synonyms</span><p>Context suggestions become available when a licensed dictionary is connected.</p></div></article> : word ? <div className="empty-state dictionary-empty"><span className="empty-icon"><Icon name="search" size={24} /></span><h2>No preview definition found</h2><p>Try “quiet”, “island”, “promise”, or “belonging”.</p></div> : <div className="dictionary-hint-card"><span className="eyebrow">TRY A WORD</span><div>{Object.keys(words).map((item) => <button key={item} onClick={() => setWord(item)}>{item}</button>)}</div></div>}
  </div>;
}

export function SubscriptionPage() {
  const [plan, setPlan] = useState('Monthly reader');
  return <div className="listing-page feature-page"><PageIntro label="READ A LITTLE MORE" title="Rent & membership" description="Explore flexible access for the books on your list." /><DemoLabel />
    <div className="plans-grid">{[{ name: '7-day rental', desc: 'A short escape with one book.', price: 'From $1.99' }, { name: '14-day rental', desc: 'A little more time to turn the pages.', price: 'From $3.49' }, { name: '30-day rental', desc: 'Settle in with a longer read.', price: 'From $5.99' }].map((item) => <article className={`plan-card ${plan === item.name ? 'plan-selected' : ''}`} key={item.name}><span className="eyebrow">BOOK RENTAL</span><h2>{item.name}</h2><p>{item.desc}</p><strong>{item.price}</strong><button className="button button-outline" onClick={() => setPlan(item.name)}>{plan === item.name ? 'Selected' : 'Choose duration'}</button></article>)}</div><p className="pricing-explainer">Rental pricing will be based on book length, rental period, and publisher terms. Prices above are examples only. No rental or payment is active.</p>
  </div>;
}

export function SpacePage({ onNotify }: { onNotify: (message: string) => void }) {
  const [tab, setTab] = useState<'Read' | 'Listen' | 'Chat' | 'My writing'>('Read');
  const [articles, setArticles] = useState<Article[]>(() => stored('readsphere-articles', starterArticles));
  const [likedIds, setLikedIds] = useState<string[]>(() => stored('readsphere-liked-articles', []));
  const [articleComments, setArticleComments] = useState<Record<string, ArticleComment[]>>(() => stored('readsphere-article-comments', {}));
  const [commentDraft, setCommentDraft] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [authors, setAuthors] = useState<string[]>([]);
  const [media, setMedia] = useState<ArticleMedia[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<string[]>(() => stored('readsphere-chat', []));
  const mediaUrls = useRef<string[]>([]);
  const narrationRef = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(() => () => {
    mediaUrls.current.forEach((url) => URL.revokeObjectURL(url));
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    narrationRef.current = null;
  }, []);
  const toggleNarration = (article: Article) => {
    if (!('speechSynthesis' in window)) {
      onNotify('Your browser does not support audio narration.');
      return;
    }
    if (playing === article.title) {
      window.speechSynthesis.cancel();
      narrationRef.current = null;
      setPlaying(null);
      return;
    }
    window.speechSynthesis.cancel();
    const narration = new SpeechSynthesisUtterance([article.title, article.subtitle, article.body].filter(Boolean).join('. '));
    narrationRef.current = narration;
    narration.onend = () => {
      if (narrationRef.current === narration) {
        narrationRef.current = null;
        setPlaying(null);
      }
    };
    narration.onerror = () => {
      if (narrationRef.current === narration) {
        narrationRef.current = null;
        setPlaying(null);
        onNotify('The browser could not start audio narration.');
      }
    };
    window.speechSynthesis.speak(narration);
    setPlaying(article.title);
    onNotify('Playing browser narration. Generated audiobook files are not available in this preview.');
  };
  const submitArticle = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !body.trim()) return;
    const article = { id: crypto.randomUUID(), title: title.trim(), subtitle: subtitle.trim(), author: authors.join(', ') || 'You', authors, category: 'Your writing', body, media };
    const next = [article, ...articles];
    setArticles(next); save('readsphere-articles', next.map(({ id, title: articleTitle, subtitle: articleSubtitle, author, authors: articleAuthors, category, body: articleBody }) => ({ id, title: articleTitle, subtitle: articleSubtitle, author, authors: articleAuthors, category, body: articleBody }))); setTitle(''); setSubtitle(''); setBody(''); setAuthors([]); setMedia([]); setDrafting(false); setSelectedArticle(article); setTab('Read'); onNotify('Your article was published in this local preview.');
  };
  const toggleArticleLike = (article: Article) => {
    const id = articleId(article);
    const next = likedIds.includes(id) ? likedIds.filter((item) => item !== id) : [...likedIds, id];
    setLikedIds(next);
    save('readsphere-liked-articles', next);
  };
  const submitArticleComment = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedArticle || !commentDraft.trim()) return;
    const id = articleId(selectedArticle);
    const currentProfile = stored('readsphere-profile', { name: 'Reader' });
    const next = { ...articleComments, [id]: [...(articleComments[id] ?? []), { author: currentProfile.name || 'Reader', authorId: 'local-reader', body: commentDraft.trim(), createdAt: new Date().toISOString() }] };
    setArticleComments(next);
    save('readsphere-article-comments', next);
    setCommentDraft('');
  };
  const addMedia = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    const allowed = files.filter((file) => file.type.startsWith('image/') || file.type.startsWith('audio/') || file.type.startsWith('video/'));
    const oversized = allowed.filter((file) => file.size > 20 * 1024 * 1024);
    if (oversized.length) onNotify('Preview attachments must be smaller than 20 MB each.');
    const accepted = allowed.filter((file) => file.size <= 20 * 1024 * 1024);
    setMedia((current) => [...current, ...accepted.map((file) => {
      const url = URL.createObjectURL(file);
      mediaUrls.current.push(url);
      return { kind: file.type.split('/')[0] as ArticleMedia['kind'], name: file.name, url };
    })]);
    event.target.value = '';
  };
  const sendMessage = (event: FormEvent) => {
    event.preventDefault();
    if (!message.trim()) return;
    const next = [...messages, message.trim()];
    setMessages(next); save('readsphere-chat', next); setMessage('');
  };
  return <div className="listing-page feature-page space-page"><PageIntro label="READ · LISTEN · SHARE" title="Space" description="Ideas to read, voices to listen to, and room to write your own." /><DemoLabel />
    <div className="space-tabs" role="tablist" aria-label="Space sections">{(['Read','Listen','Chat','My writing'] as const).map((item) => <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)}>{item}{item === 'Chat' && <span className="tab-demo">DEMO</span>}</button>)}</div>
    {tab === 'Read' && (selectedArticle ? <article className="article-reading-view">
      <button className="article-back-button" onClick={() => setSelectedArticle(null)}>← Back to articles</button>
      <span className="eyebrow">{selectedArticle.category.toUpperCase()} · 4 MIN READ</span>
      <h2>{selectedArticle.title}</h2>
      {selectedArticle.subtitle && <p className="article-reading-subtitle">{selectedArticle.subtitle}</p>}
      <div className="article-reading-byline">By {selectedArticle.author}</div>
      <div className="article-reading-actions">
        <button className={`button button-outline ${likedIds.includes(articleId(selectedArticle)) ? 'article-liked' : ''}`} aria-pressed={likedIds.includes(articleId(selectedArticle))} onClick={() => toggleArticleLike(selectedArticle)}>{likedIds.includes(articleId(selectedArticle)) ? '♥ Liked' : '♡ Like'} · {likedIds.includes(articleId(selectedArticle)) ? 1 : 0}</button>
        <button className="button button-outline" onClick={() => toggleNarration(selectedArticle)}>{playing === selectedArticle.title ? 'Stop narration' : 'Listen to article'}</button>
      </div>
      <div className="article-reading-body"><MarkdownBody body={selectedArticle.body} /></div>
      {selectedArticle.media?.map((item, index) => item.kind === 'image'
        ? <img className="article-reading-media" key={`${item.name}-${index}`} src={item.url} alt={item.name} />
        : item.kind === 'video'
          ? <video className="article-reading-media" key={`${item.name}-${index}`} src={item.url} controls aria-label={`Video: ${item.name}`} />
          : <audio className="article-reading-audio" key={`${item.name}-${index}`} src={item.url} controls aria-label={`Audio: ${item.name}`} />)}
      <section className="article-comments">
        <h3>Conversation <span>{(articleComments[articleId(selectedArticle)] ?? []).length}</span></h3>
        {(articleComments[articleId(selectedArticle)] ?? []).map((comment, index) => <article className="article-comment" key={`${comment.createdAt}-${index}`}><div className="profile-subscriber-avatar">{comment.author.charAt(0).toUpperCase()}</div><div><strong>{comment.author}</strong><p>{comment.body}</p><time>{new Date(comment.createdAt).toLocaleDateString()}</time></div></article>)}
        <form className="article-comment-form" onSubmit={submitArticleComment}><label htmlFor="article-comment-input">Add to the conversation</label><textarea id="article-comment-input" value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} placeholder="Write a thoughtful comment..." /><button className="button button-dark" type="submit" disabled={!commentDraft.trim()}>Post comment</button></form>
      </section>
      <p className="article-narration-note">Listen uses your browser’s voice. Generated audiobook editions are not connected in this preview.</p>
    </article> : <><div className="feature-toolbar"><span>Stories for curious minds</span><button className="button button-dark" onClick={() => { setAuthors([]); setDrafting(true); }}><Icon name="plus" size={16} /> Write an article</button></div>{drafting && <RichEditor title={title} subtitle={subtitle} body={body} authors={authors} setTitle={setTitle} setSubtitle={setSubtitle} setBody={setBody} setAuthors={setAuthors} onCancel={() => { setDrafting(false); setMedia([]); }} onContinue={submitArticle} continueLabel="Continue" />}<div className="article-list">{articles.map((article, index) => <article className="article-card" key={articleId(article)}><div className={`article-art article-art-${index % 3}`}>{article.media?.[0]?.kind === 'image' ? <img src={article.media[0].url} alt={article.media[0].name} /> : <><span>{article.category}</span><i>✳</i></>}</div><div className="article-copy"><span className="eyebrow">{article.category.toUpperCase()} · 4 MIN READ</span><h2><button className="article-open-button" onClick={() => setSelectedArticle(article)}>{article.title}</button></h2><p>{article.body}</p><button className="article-open-link" onClick={() => setSelectedArticle(article)}>Read article ↗</button><div className="article-byline"><span className="avatar article-avatar">{article.author[0]}</span><span>{article.author}</span><button onClick={() => setSelectedArticle(article)}>Comment · {(articleComments[articleId(article)] ?? []).length}</button></div><div className="article-card-actions"><button className={likedIds.includes(articleId(article)) ? 'article-liked' : ''} aria-pressed={likedIds.includes(articleId(article))} onClick={() => toggleArticleLike(article)}>{likedIds.includes(articleId(article)) ? '♥ Liked' : '♡ Like'} · {likedIds.includes(articleId(article)) ? 1 : 0}</button><button onClick={() => setSelectedArticle(article)}>View conversation</button><button className="listen-inline" onClick={() => toggleNarration(article)}>{playing === article.title ? '■ Stop narration' : '▶ Listen'}</button></div></div></article>)}</div></>)}
    {tab === 'Listen' && <><div className="listen-intro"><span className="listen-wave">♫</span><div><h2>Good words, out loud.</h2><p>Listen with your browser’s voice or open the full article in Read.</p></div></div><div className="listen-list">{articles.map((article, index) => <article className="listen-card" key={`${article.title}-${index}`}><button className={`play-button ${playing === article.title ? 'playing' : ''}`} aria-label={`${playing === article.title ? 'Stop' : 'Play'} ${article.title}`} onClick={() => toggleNarration(article)}>{playing === article.title ? '■' : '▶'}</button><div><span className="eyebrow">{article.author.toUpperCase()} · ARTICLE</span><button className="listen-article-link" onClick={() => { setSelectedArticle(article); setTab('Read'); }}>{article.title}</button><span>Browser narration · No audio file generated</span></div><span className="audio-duration">Article</span></article>)}</div></>}
    {tab === 'Chat' && <div className="chat-preview"><div className="chat-disclaimer"><Icon name="message" size={19} /><span><strong>Reader chat preview</strong><small>Private messaging needs accounts, blocking, reporting, and moderation. This local demo is not sent to anyone.</small></span></div><div className="conversation-list"><span className="eyebrow">SAMPLE CONVERSATIONS</span>{['Mina Lee · Writer', 'Ari Flores · Essayist', 'Nina Okafor · Reader'].map((person, index) => <button className="conversation-row" key={person} onClick={() => setMessage(`Hello ${person.split(' ')[0]}! `)}><span className={`avatar chat-avatar chat-avatar-${index}`}>{person[0]}</span><span><strong>{person.split(' · ')[0]}</strong><small>{person.split(' · ')[1]} · sample profile</small></span><span className="conversation-arrow">↗</span></button>)}</div><div className="chat-messages">{messages.map((text, index) => <p className="chat-message" key={`${text}-${index}`}>{text}</p>)}</div><form className="chat-composer" onSubmit={sendMessage}><input aria-label="Demo message" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Write a local demo message..." /><button className="button button-dark" type="submit">Send</button></form></div>}
    {tab === 'My writing' && <div className="writing-home"><span className="studio-decoration"><Icon name="pen" size={30} /></span><h2>Every good article starts somewhere.</h2><p>Draft a Markdown article, then share it in the Read section. This preview keeps it in your browser only.</p><button className="button button-dark" onClick={() => { setTab('Read'); setDrafting(true); }}>Start writing <span>↗</span></button></div>}
  </div>;
}
