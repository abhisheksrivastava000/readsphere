import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { books } from '../data/books';
import BookCover from '../components/BookCover';
import { Icon } from '../components/Icon';
import { apiJson, apiUpload, authenticatedFetch, responseError } from '../utils/apiClient';
import { useAutoSave } from '../utils/useAutoSave';
import { formatDualMoney } from '../utils/pricing';
import { assignExternal } from '../utils/externalRedirect';
import { fitCamera, renderBoard, requestImage, type BoardAppState, type BoardElement } from '../whiteboard/engine';
import { WhiteboardPreview } from '../whiteboard/WhiteboardPreview';
import { DictionaryResult, type DictionaryEntry } from '../components/DictionaryResult';
import { browserSupportsPush, currentPushSubscription, subscribeToPush, unsubscribeFromPush } from '../utils/pushReminders';

type PassageEntry = { id: string; kind: 'HIGHLIGHT' | 'QUOTE'; text: string; bookId: string; bookTitle: string; author: string; chapter: string; color: string; createdAt: string };
export type ApiArticle = { id: string; title: string; subtitle: string; category: string; body: string; status: 'DRAFT' | 'PUBLISHED'; visibility: string; commentPermission: string; commentOrder: string; tags: string[]; draftToken: string; socialTitle: string; socialDescription: string; seoTitle: string; seoDescription: string; createdAt: string; updatedAt: string; author: { id: string; name: string; following?: boolean }; likeCount: number; commentCount: number; liked: boolean; mine: boolean; locked?: boolean; lockReason?: 'subscription' | 'purchase' | null; hasFirewall?: boolean; priceCents?: number; priceInrCents?: number; currency?: string };
export type PostSettings = { visibility: 'everyone' | 'subscribers' | 'paid'; commentPermission: 'everyone' | 'subscribers' | 'none'; commentOrder: 'top' | 'newest' | 'oldest'; tags: string[]; draftToken: string; socialTitle: string; socialDescription: string; seoTitle: string; seoDescription: string; priceCents: number; priceInrCents: number };
export function newDraftToken() { return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }
export function defaultPostSettings(): PostSettings { return { visibility: 'everyone', commentPermission: 'everyone', commentOrder: 'newest', tags: [], draftToken: newDraftToken(), socialTitle: '', socialDescription: '', seoTitle: '', seoDescription: '', priceCents: 0, priceInrCents: 0 }; }
export type ApiComment = { id: string; body: string; createdAt: string; author: { id: string; name: string }; mine: boolean };
type ApiActivity = {
  posts: ApiArticle[];
  liked: ApiArticle[];
  comments: { id: string; kind: 'ARTICLE' | 'BOOK'; body: string; createdAt: string; article?: { id: string; title: string }; bookId?: string }[];
  followers: number;
  following: number;
};

type NoteEntry = { id: string; title: string; subtitle: string; body: string; authors: string[]; updatedAt: string; bookId?: string | null; bookTitle?: string | null };
type GoalState = { target: number; unit: string; period: string; completed: number; streak: number; week: { date: string; label: string; read: boolean; today: boolean }[] };
export function errorText(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

export function stored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

export function PageIntro({ label, title, description }: { label: string; title: string; description: string }) {
  return <div className="page-intro"><span className="eyebrow">{label}</span><h1>{title}</h1><p>{description}</p></div>;
}

export function DemoLabel() {
  return <div className="local-data-note"><span className="context-dot" /> Preview: Space chat, audio and settings are still limited in this version.</div>;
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
  return /^(https?:\/\/[^\s]+|\/(?!\/)[^\s)]*|mailto:[^\s]+|data:image\/(png|jpeg|gif|webp|avif);base64,[\da-z+/]+=*|data:audio\/(mpeg|mp3|x-mp3|wav|x-wav|aac|aiff|x-aiff|ogg|mp4|webm);base64,[\da-z+/]+=*|data:video\/(mp4|webm|quicktime|x-msvideo|avi|x-matroska|ogg);base64,[\da-z+/]+=*|data:application\/(pdf|zip|octet-stream);base64,[\da-z+/]+=*|data:text\/(plain|csv);base64,[\da-z+/]+=*)$/i.test(url.trim());
}

function normalizeEditorUrl(rawUrl: string) {
  return rawUrl.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
}

const SPACE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const SPACE_MEDIA_MAX_BYTES = 25 * 1024 * 1024;

async function uploadSpaceMedia(file: File) {
  const uploaded = await apiUpload<{ id: string; url: string }>('/space/media', file);
  return uploaded.url;
}

function renderInlineMarkdown(text: string): ReactNode[] {
      const pattern = /!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|\*\*(.+?)\*\*|~~(.+?)~~|~([^~\n]+)~|\*(.+?)\*|`([^`]+)`|==(.+?)==|__([^_]+)__|\{\{color:(#[\da-f]{3,8})\|([^}]+)}}|\[\^([^\]\n]+)\]/gi;
  const result: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > lastIndex) result.push(text.slice(lastIndex, match.index));
    const key = `${match.index}-${match[0]}`;
    if (match[1] !== undefined && safeMarkdownUrl(match[2])) {
      result.push(<img key={key} src={match[2]} alt={match[1]} />);
    } else if (match[3] !== undefined && safeMarkdownUrl(match[4])) {
      const audioMeta = /^Audio( narration)?( download)?: (.+)$/.exec(match[3]);
      if (audioMeta) result.push(<span className="markdown-audio" key={key}><audio src={match[4]} controls aria-label={`Audio: ${audioMeta[3]}`} />{audioMeta[2] && <a href={match[4]} download={audioMeta[3]}>Download audio</a>}</span>);
      else if (match[3].startsWith('Video: ')) result.push(<video key={key} src={match[4]} controls aria-label={match[3].slice(7)} />);
      else if (match[3].startsWith('Button: ')) result.push(<a className="markdown-button" key={key} href={match[4]}>{match[3].slice(8)}</a>);
      else result.push(<a key={key} href={match[4]} download={match[3].startsWith('Attachment: ') ? match[3].slice(12) : undefined}>{match[3]}</a>);
    } else if (match[5] !== undefined) result.push(<strong key={key}>{match[5]}</strong>);
    else if (match[6] !== undefined) result.push(<del key={key}>{match[6]}</del>);
    else if (match[7] !== undefined) result.push(<sub key={key}>{match[7]}</sub>);
    else if (match[8] !== undefined) result.push(<em key={key}>{match[8]}</em>);
    else if (match[9] !== undefined) result.push(<code key={key}>{match[9]}</code>);
    else if (match[10] !== undefined) result.push(<mark key={key}>{match[10]}</mark>);
    else if (match[11] !== undefined) result.push(<u key={key}>{match[11]}</u>);
    else if (match[12] !== undefined) result.push(<span key={key} style={{ color: match[12] }}>{match[13]}</span>);
    else if (match[14] !== undefined) result.push(<sup key={key}>{match[14]}</sup>);
    else result.push(match[0]);
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) result.push(text.slice(lastIndex));
  return result;
}

function getEmbeddedWhiteboardIds(body: string) {
  const ids: string[] = [];
  const pattern = /^:::whiteboard\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*$/gim;
  let match = pattern.exec(body);
  while (match) {
    if (!ids.includes(match[1])) ids.push(match[1]);
    match = pattern.exec(body);
  }
  return ids;
}

function notePreviewText(body: string) {
  return body.replace(/^:::whiteboard\s+[0-9a-f-]{36}\s*\n:::\s*$/gim, ' ').replace(/\s+/g, ' ').trim();
}

export function MarkdownBody({ body }: { body: string }) {
  const [pollVotes, setPollVotes] = useState<Record<string, string>>({});
  const lines = body.split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    if (/^:::freewall\s*$/i.test(line.trim())) {
      blocks.push(<div className="markdown-firewall" key={`firewall-line-${index}`}><span>▢ Firewall · Paid content below</span></div>);
      index += 1;
      continue;
    }
    const boardEmbed = /^:::whiteboard\s+([0-9a-f-]{36})\s*$/i.exec(line.trim());
    if (boardEmbed) {
      index += 1;
      while (index < lines.length && lines[index].trim() !== ':::') index += 1;
      index += 1;
      blocks.push(<WhiteboardPreview key={`whiteboard-${index}`} boardId={boardEmbed[1]} height={240} showHeader linkState={{ from: '/notepad' }} />);
      continue;
    }
    const widget = /^:::(poll|prediction|freewall|math|align|pullquote|callout)\s*(.*)$/.exec(line);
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
        blocks.push(<div className="markdown-firewall-block" key={`freewall-${index}`}><div className="markdown-firewall"><span>▢ Firewall · Paid content below</span></div><MarkdownBody body={content.join('\n')} /></div>);
      } else if (widget[1] === 'align') {
        blocks.push(<div className={`markdown-aligned markdown-${widget[2] || 'left'}`} key={`align-${index}`}><MarkdownBody body={content.join('\n')} /></div>);
      } else if (widget[1] === 'pullquote') {
        blocks.push(<blockquote className="markdown-pullquote" key={`pullquote-${index}`}>{content.filter((text) => text.trim()).map((text, lineIndex) => <p key={lineIndex}>{renderInlineMarkdown(text)}</p>)}</blockquote>);
      } else if (widget[1] === 'callout') {
        blocks.push(<aside className="markdown-callout" key={`callout-${index}`}>{widget[2] && <strong>{widget[2]}</strong>}<MarkdownBody body={content.join('\n')} /></aside>);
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

type ToolbarIconName = 'undo' | 'redo' | 'link' | 'image' | 'gallery' | 'search' | 'sparkle' | 'audio' | 'video' | 'quote' | 'bullets' | 'align';

type TextFormat = 'normal' | 'superscript' | 'subscript';
const TEXT_FORMATS: { id: TextFormat; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'superscript', label: 'Superscript' },
  { id: 'subscript', label: 'Subscript' },
];

const TAG_SUGGESTIONS = ['Essay', 'Fiction', 'Reading', 'Books', 'Ideas', 'Culture', 'Writing', 'Reviews'];

type EditorButtonMenuItem = { label: string; text?: string; url?: string; caption?: boolean; custom?: boolean };

const EDITOR_BUTTON_MENU: EditorButtonMenuItem[][] = [
  [
    { label: 'Subscribe', text: 'Subscribe', url: '/membership' },
    { label: 'Subscribe w/ caption', text: 'Subscribe', url: '/membership', caption: true },
  ],
  [
    { label: 'Share post', text: 'Share post', url: '/space' },
    { label: 'Share post w/ caption', text: 'Share post', url: '/space', caption: true },
    { label: 'Share publication', text: 'Share publication', url: '/space' },
  ],
  [
    { label: 'Leave a comment', text: 'Leave a comment', url: '/space' },
    { label: 'Send a message', text: 'Send a message', url: '/space' },
  ],
  [
    { label: 'Custom...', custom: true },
  ],
  [
    { label: 'Get the app', text: 'Get the app', url: '/' },
    { label: 'Refer a writer', text: 'Refer a writer', url: '/space' },
    { label: 'Link to survey', text: 'Link to survey', url: '/requests' },
  ],
];

function ToolbarIcon({ name }: { name: ToolbarIconName }) {
  const paths: Record<ToolbarIconName, ReactNode> = {
    undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-2" /></>,
    redo: <><path d="m15 4 5 5-5 5" /><path d="M20 9H10a6 6 0 0 0 0 12h2" /></>,
    link: <><path d="m10 13.5 4-4" /><path d="M8.5 15 6 17.5a4 4 0 0 1-5.5-5.8l5-5a4 4 0 0 1 5.7 0" transform="translate(2 1)" /><path d="m15.5 9 2.5-2.5a4 4 0 0 1 5.5 5.8l-5 5a4 4 0 0 1-5.7 0" transform="translate(-2 -1)" /></>,
    image: <><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></>,
    gallery: <><rect x="3" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
    sparkle: <><path d="m4 20 9.5-9.5" /><path d="m15 4 1.1 2.9L19 8l-2.9 1.1L15 12l-1.1-2.9L11 8l2.9-1.1z" /><path d="M19 15v4m-2-2h4" /></>,
    audio: <><path d="M3 13v-2a9 9 0 0 1 18 0v2" /><path d="M3 13h4v7H5a2 2 0 0 1-2-2zm18 0h-4v7h2a2 2 0 0 0 2-2z" /></>,
    video: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></>,
    quote: <><path d="M10 11H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5v7z" /><path d="M21 11h-5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5v7z" /><path d="M3 11v2a5 5 0 0 0 5 5m8-7v2a5 5 0 0 0 5 5" /></>,
    bullets: <><path d="M9 6h12M9 12h12M9 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>,
    align: <><path d="M4 6h16M4 12h10M4 18h16" /></>,
  };
  return <svg className="toolbar-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function RichEditor({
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
  exportLabel,
  epubMode,
  titlePlaceholder,
  subtitlePlaceholder,
  bodyPlaceholder,
  onDetails,
  saveStatus,
  secondaryLabel,
  onSecondary,
  onDelete,
  onHistory,
  settings: settingsProp,
  onSettingsChange,
  onAddWhiteboard,
  renderEmbeds,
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
  exportLabel?: string;
  epubMode?: boolean;
  titlePlaceholder?: string;
  subtitlePlaceholder?: string;
  bodyPlaceholder?: string;
  onDetails?: () => void;
  saveStatus?: string;
  secondaryLabel?: string;
  onSecondary?: () => void;
  onDelete?: () => void;
  onHistory?: () => void;
  settings?: PostSettings;
  onSettingsChange?: (patch: Partial<PostSettings>) => void;
  onAddWhiteboard?: (noteTitle: string) => Promise<string | null>;
  renderEmbeds?: (body: string, actions: { removeWhiteboard: (boardId: string) => void }) => ReactNode;
}) {
  const [previewing, setPreviewing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [buttonMenuOpen, setButtonMenuOpen] = useState(false);
  const [buttonMenuPos, setButtonMenuPos] = useState({ left: 0, top: 0 });
  const [buttonDialogOpen, setButtonDialogOpen] = useState(false);
  const [buttonText, setButtonText] = useState('');
  const [buttonUrl, setButtonUrl] = useState('');
  const [buttonError, setButtonError] = useState('');
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState('');
  const [textFormatOpen, setTextFormatOpen] = useState(false);
  const [textFormatPos, setTextFormatPos] = useState({ left: 0, top: 0 });
  const [textFormat, setTextFormat] = useState<TextFormat>('normal');
  const [imageMenuOpen, setImageMenuOpen] = useState(false);
  const [imageMenuPos, setImageMenuPos] = useState({ left: 0, top: 0 });
  const [quoteMenuOpen, setQuoteMenuOpen] = useState(false);
  const [quoteMenuPos, setQuoteMenuPos] = useState({ left: 0, top: 0 });
  const [mediaDialog, setMediaDialog] = useState<'stock' | 'generate' | null>(null);
  const [audioDialogOpen, setAudioDialogOpen] = useState(false);
  const [audioFile, setAudioFile] = useState<{ name: string; url: string; size: number } | null>(null);
  const [audioUploading, setAudioUploading] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [audioNarration, setAudioNarration] = useState(false);
  const [audioDownload, setAudioDownload] = useState(false);
  const [audioDragOver, setAudioDragOver] = useState(false);
  const [audioRecording, setAudioRecording] = useState(false);
  const [videoDialogOpen, setVideoDialogOpen] = useState(false);
  const [videoFile, setVideoFile] = useState<{ name: string; url: string; size: number } | null>(null);
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [videoDragOver, setVideoDragOver] = useState(false);
  const [videoRecording, setVideoRecording] = useState(false);
  const [alignmentOpen, setAlignmentOpen] = useState(false);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [authorInputOpen, setAuthorInputOpen] = useState(false);
  const [authorInput, setAuthorInput] = useState('');
  const [textStyle, setTextStyle] = useState('Style');
  const [editorPanel, setEditorPanel] = useState<'info' | 'settings' | 'history' | null>(null);
  const [fontSize] = useState(20);
  const [localSettings, setLocalSettings] = useState<PostSettings>(() => defaultPostSettings());
  const postSettings = settingsProp ?? localSettings;
  const updatePostSettings = (patch: Partial<PostSettings>) => {
    if (onSettingsChange) onSettingsChange(patch);
    else setLocalSettings((current) => ({ ...current, ...patch }));
  };
  const { visibility, commentPermission, commentOrder, tags: postTags, draftToken, socialTitle, socialDescription, seoTitle, seoDescription, priceCents, priceInrCents } = postSettings;
  const [priceInput, setPriceInput] = useState(() => (priceCents ? (priceCents / 100).toString() : ''));
  const [priceInrInput, setPriceInrInput] = useState(() => (priceInrCents ? (priceInrCents / 100).toString() : ''));
  const [tagQuery, setTagQuery] = useState('');
  const [tagsOpen, setTagsOpen] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [settingsNotice, setSettingsNotice] = useState('');
  const [socialEditing, setSocialEditing] = useState(false);
  const [seoOpen, setSeoOpen] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [addingWhiteboard, setAddingWhiteboard] = useState(false);
  const [pendingMedia, setPendingMedia] = useState<'image' | 'gallery' | 'audio' | 'video' | 'attachment'>('attachment');
  const textArea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const buttonTrigger = useRef<HTMLButtonElement>(null);
  const textFormatTrigger = useRef<HTMLButtonElement>(null);
  const imageTrigger = useRef<HTMLButtonElement>(null);
  const quoteTrigger = useRef<HTMLButtonElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const audioRecorder = useRef<MediaRecorder | null>(null);
  const audioStream = useRef<MediaStream | null>(null);
  const audioChunks = useRef<Blob[]>([]);
  const videoInput = useRef<HTMLInputElement>(null);
  const videoRecorder = useRef<MediaRecorder | null>(null);
  const videoStream = useRef<MediaStream | null>(null);
  const videoChunks = useRef<Blob[]>([]);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const lastTypingAt = useRef(0);
  const MAX_HISTORY = 100;

  const restoreCaret = (position?: number) => {
    window.requestAnimationFrame(() => {
      const textarea = textArea.current;
      if (!textarea) return;
      textarea.focus();
      const pos = Math.min(position ?? textarea.value.length, textarea.value.length);
      textarea.setSelectionRange(pos, pos);
    });
  };

  const updateBody = (next: string, coalesce = false) => {
    if (next === body) return;
    const now = Date.now();
    const merge = coalesce && lastTypingAt.current > 0 && now - lastTypingAt.current < 800;
    if (!merge) setUndoStack((stack) => [...stack.slice(-(MAX_HISTORY - 1)), body]);
    lastTypingAt.current = coalesce ? now : 0;
    setRedoStack([]);
    setBody(next);
  };
  const undo = () => {
    const previous = undoStack[undoStack.length - 1];
    if (previous === undefined) return;
    lastTypingAt.current = 0;
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) => [...stack.slice(-(MAX_HISTORY - 1)), body]);
    setBody(previous);
    restoreCaret(previous.length);
  };
  const redo = () => {
    const next = redoStack[redoStack.length - 1];
    if (next === undefined) return;
    lastTypingAt.current = 0;
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack.slice(-(MAX_HISTORY - 1)), body]);
    setBody(next);
    restoreCaret(next.length);
  };
  const handleBodyKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    } else if (key === 'y') {
      event.preventDefault();
      redo();
    }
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

  const addWhiteboardEmbed = async () => {
    if (!onAddWhiteboard || addingWhiteboard) return;
    setAddingWhiteboard(true);
    try {
      const id = await onAddWhiteboard(title);
      if (!id) return;
      const token = `:::whiteboard ${id}\n:::`;
      const textarea = textArea.current;
      const start = textarea?.selectionStart ?? body.length;
      const end = textarea?.selectionEnd ?? body.length;
      const before = body.slice(0, start).replace(/\s+$/, '');
      const after = body.slice(end).replace(/^\s+/, '');
      const next = `${before ? `${before}\n\n` : ''}${token}${after ? `\n\n${after}` : ''}`;
      updateBody(next);
      setEditorError('');
      window.requestAnimationFrame(() => {
        textarea?.focus();
        const caret = (before ? before.length + 2 : 0) + token.length;
        textarea?.setSelectionRange(caret, caret);
        window.setTimeout(() => {
          document.querySelector(`.note-board-embed[data-board-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 80);
      });
    } catch (cause) {
      setEditorError(cause instanceof Error ? cause.message : 'Could not add a whiteboard. Try again.');
    } finally {
      setAddingWhiteboard(false);
    }
  };

  const removeEmbeddedWhiteboard = (boardId: string) => {
    const lines = body.split('\n');
    const index = lines.findIndex((line) => line.trim() === `:::whiteboard ${boardId}`);
    if (index === -1) return;
    const end = index + 1 < lines.length && lines[index + 1].trim() === ':::' ? index + 2 : index + 1;
    lines.splice(index, end - index);
    updateBody(lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, ''));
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
      fileInput.current.multiple = kind === 'gallery';
      fileInput.current.accept = kind === 'image' || kind === 'gallery' ? 'image/*' : kind === 'audio' ? 'audio/*' : kind === 'video' ? 'video/*' : '*/*';
      fileInput.current.click();
    }
  };

  const attachFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    if (!files.length) return;
    const kind = pendingMedia;
    const supportedType = /^(image\/(png|jpeg|gif|webp|avif)|audio\/(mpeg|mp3|wav|x-wav|ogg|mp4|x-m4a|m4a|webm)|video\/(mp4|webm|quicktime|ogg)|application\/(pdf|zip|octet-stream)|text\/(plain|csv))$/i;
    const imageType = /^image\/(png|jpeg|gif|webp|avif)$/i;
    if (kind === 'gallery') {
      if (!files.every((file) => imageType.test(file.type))) {
        setEditorError('Use PNG, JPEG, GIF, WebP, or AVIF images for the gallery.');
        return;
      }
    } else {
      const file = files[0];
      if (!supportedType.test(file.type)) {
        setEditorError('Use a PNG, JPEG, GIF, WebP, AVIF, MP3, M4A, WAV, OGG, WebM, MP4, MOV, PDF, ZIP, CSV, or plain-text attachment.');
        return;
      }
      if (kind !== 'attachment' && !file.type.startsWith(`${kind}/`)) {
        setEditorError(`Choose a ${kind} file for this toolbar action.`);
        return;
      }
    }
    const selectedFiles = kind === 'gallery' ? files : [files[0]];
    let currentAttachmentSize = [...body.matchAll(/data:[^)]+/g)].reduce((total, match) => total + match[0].length, 0);
    const snippets: string[] = [];
    try {
      for (const file of selectedFiles) {
        const isImage = kind === 'image' || kind === 'gallery' || (kind === 'attachment' && file.type.startsWith('image/'));
        const isAudio = kind === 'audio' || (kind === 'attachment' && file.type.startsWith('audio/'));
        const isVideo = kind === 'video' || (kind === 'attachment' && file.type.startsWith('video/'));
        let url: string;
        if (isImage || isAudio || isVideo) {
          if (isImage && file.size > SPACE_IMAGE_MAX_BYTES) {
            setEditorError('Images must be 5 MB or smaller.');
            return;
          }
          if (!isImage && file.size > SPACE_MEDIA_MAX_BYTES) {
            setEditorError('Audio and video files must be 25 MB or smaller.');
            return;
          }
          try {
            url = await uploadSpaceMedia(file);
          } catch (cause) {
            setEditorError(cause instanceof Error ? cause.message : 'Could not upload this file. Try again.');
            return;
          }
        } else {
          if (file.size > 256 * 1024) {
            setEditorError('Attachments must be 256 KB or smaller so this local draft can be saved reliably.');
            return;
          }
          url = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') resolve(reader.result);
              else reject(new Error('read'));
            };
            reader.onerror = () => reject(new Error('read'));
            reader.readAsDataURL(file);
          });
          if (currentAttachmentSize + url.length > 1024 * 1024) {
            setEditorError('Keep embedded attachments under 1 MB total so the draft remains saveable in this browser.');
            return;
          }
          currentAttachmentSize += url.length;
        }
        const alt = file.name.replace(/[\])\n]/g, '');
        if (isImage) snippets.push(`![${alt}](${url})`);
        else if (isAudio) snippets.push(`[Audio: ${alt}](${url})`);
        else if (isVideo) snippets.push(`[Video: ${alt}](${url})`);
        else snippets.push(`[Attachment: ${alt}](${url})`);
      }
    } catch {
      setEditorError('This file could not be read. Try another file.');
      return;
    }
    insertText(snippets.join(kind === 'gallery' ? '\n\n' : ''));
    setEditorError('');
  };

  const addSnippet = (snippet: string) => {
    insertMarkdown('\n\n', '\n\n', snippet);
    setMoreOpen(false);
  };

  const addFirewall = () => {
    if (/^\s*:::freewall\s*$/im.test(body)) {
      setEditorError('This article already has a firewall. Remove the existing firewall line before adding another.');
      return;
    }
    const textarea = textArea.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? body.length;
    const before = body.slice(0, start).trimEnd();
    const after = body.slice(end).trimStart();
    const marker = ':::freewall';
    const next = `${before ? `${before}\n\n` : ''}${marker}\n\n${after}`;
    updateBody(next);
    if (visibility === 'everyone') updatePostSettings({ visibility: 'paid' });
    setEditorError('');
    setMoreOpen(false);
    const caret = (before ? before.length + 2 : 0) + marker.length + 2;
    window.requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(caret, caret);
    });
  };

  const addAudienceSnippet = (audience: string) => {
    addSnippet(`:::audience ${audience}\nWrite content for ${audience === 'Custom' ? 'your custom audience' : audience.toLowerCase()} here.\n:::`);
    setAudienceOpen(false);
  };

  const applyAlignment = (alignment: 'left' | 'center' | 'right') => {
    insertMarkdown(`\n\n:::align ${alignment}\n`, '\n:::', 'Aligned text');
    setAlignmentOpen(false);
  };

  const openLinkDialog = () => {
    const textarea = textArea.current;
    setLinkText(textarea ? body.slice(textarea.selectionStart, textarea.selectionEnd) : '');
    setLinkUrl('');
    setLinkError('');
    setMoreOpen(false);
    setTemplateOpen(false);
    setButtonMenuOpen(false);
    setTextFormatOpen(false);
    setImageMenuOpen(false);
    setAlignmentOpen(false);
    setAudienceOpen(false);
    setLinkDialogOpen(true);
  };

  const toggleImageMenu = () => {
    if (imageMenuOpen) {
      setImageMenuOpen(false);
      return;
    }
    const rect = imageTrigger.current?.getBoundingClientRect();
    if (rect) setImageMenuPos({ left: Math.max(12, Math.min(rect.left, window.innerWidth - 250)), top: rect.bottom + 8 });
    setImageMenuOpen(true);
    setQuoteMenuOpen(false);
    setMoreOpen(false);
    setTemplateOpen(false);
    setButtonMenuOpen(false);
    setTextFormatOpen(false);
    setAlignmentOpen(false);
    setAudienceOpen(false);
  };

  const chooseImageAction = (action: 'image' | 'gallery' | 'stock' | 'generate') => {
    setImageMenuOpen(false);
    if (action === 'image' || action === 'gallery') {
      pickMedia(action);
      return;
    }
    setMediaDialog(action);
  };

  const toggleQuoteMenu = () => {
    if (quoteMenuOpen) {
      setQuoteMenuOpen(false);
      return;
    }
    const rect = quoteTrigger.current?.getBoundingClientRect();
    if (rect) setQuoteMenuPos({ left: Math.max(12, Math.min(rect.left, window.innerWidth - 262)), top: rect.bottom + 8 });
    setQuoteMenuOpen(true);
    setMoreOpen(false);
    setTemplateOpen(false);
    setButtonMenuOpen(false);
    setTextFormatOpen(false);
    setImageMenuOpen(false);
    setAlignmentOpen(false);
    setAudienceOpen(false);
  };

  const applyQuoteBlock = (kind: 'block' | 'pull' | 'callout') => {
    setQuoteMenuOpen(false);
    if (kind === 'block') insertMarkdown('\n\n> ', '\n\n', 'Write a quote here');
    else if (kind === 'pull') insertMarkdown('\n\n:::pullquote\n', '\n:::', 'Write a pull quote here');
    else insertMarkdown('\n\n:::callout\n', '\n:::', 'Write a callout here');
  };

  const stopAudioTracks = () => {
    const recorder = audioRecorder.current;
    if (recorder) {
      recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
    }
    audioStream.current?.getTracks().forEach((track) => track.stop());
    audioRecorder.current = null;
    audioStream.current = null;
    audioChunks.current = [];
    setAudioRecording(false);
  };

  const openAudioDialog = () => {
    stopAudioTracks();
    setAudioFile(null);
    setAudioError('');
    setAudioNarration(false);
    setAudioDownload(false);
    setAudioDragOver(false);
    setMoreOpen(false);
    setTemplateOpen(false);
    setButtonMenuOpen(false);
    setTextFormatOpen(false);
    setImageMenuOpen(false);
    setAlignmentOpen(false);
    setAudienceOpen(false);
    setAudioDialogOpen(true);
  };

  const closeAudioDialog = () => {
    stopAudioTracks();
    setAudioDialogOpen(false);
    setAudioFile(null);
    setAudioError('');
    setAudioNarration(false);
    setAudioDownload(false);
    setAudioDragOver(false);
  };

  const loadAudioFile = async (file: File) => {
    setAudioError('');
    const audioType = /^audio\/(mpeg|mp3|wav|x-wav|ogg|mp4|x-m4a|m4a|webm)$/i;
    if (!audioType.test(file.type) && !/\.(mp3|m4a|wav|ogg|webm|mp4)$/i.test(file.name)) {
      setAudioError('Use an MP3, M4A, WAV, OGG, WebM, or MP4 audio file.');
      return;
    }
    if (file.size > SPACE_MEDIA_MAX_BYTES) {
      setAudioError('Audio files must be 25 MB or smaller.');
      return;
    }
    setAudioUploading(true);
    try {
      const url = await uploadSpaceMedia(file);
      setAudioFile({ name: file.name.replace(/[\])\n]/g, ''), url, size: file.size });
    } catch (cause) {
      setAudioError(cause instanceof Error ? cause.message : 'Could not upload this audio file. Try again.');
    } finally {
      setAudioUploading(false);
    }
  };

  const startAudioRecording = async () => {
    setAudioError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setAudioError('Audio recording is not available in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStream.current = stream;
      const recorder = new MediaRecorder(stream);
      audioRecorder.current = recorder;
      audioChunks.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) audioChunks.current.push(event.data); };
      recorder.onstop = () => {
        const chunks = audioChunks.current;
        audioChunks.current = [];
        audioStream.current?.getTracks().forEach((track) => track.stop());
        audioStream.current = null;
        audioRecorder.current = null;
        setAudioRecording(false);
        if (!chunks.length) return;
        const mime = (recorder.mimeType || 'audio/webm').split(';')[0];
        const ext = mime === 'audio/mp4' ? 'm4a' : mime === 'audio/mpeg' ? 'mp3' : mime === 'audio/ogg' ? 'ogg' : 'webm';
        const blob = new Blob(chunks, { type: mime });
        void loadAudioFile(new File([blob], `recording.${ext}`, { type: mime }));
      };
      recorder.start();
      setAudioRecording(true);
    } catch {
      audioStream.current?.getTracks().forEach((track) => track.stop());
      audioStream.current = null;
      setAudioError('Microphone access was denied. Allow the microphone or choose an audio file.');
    }
  };

  const stopAudioRecording = () => {
    const recorder = audioRecorder.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  };

  const insertAudio = () => {
    if (!audioFile) return;
    const prefix = `Audio${audioNarration ? ' narration' : ''}${audioDownload ? ' download' : ''}: `;
    const snippet = `[${prefix}${audioFile.name}](${audioFile.url})`;
    if (audioNarration) {
      updateBody(`${snippet}\n\n${body}`);
      window.requestAnimationFrame(() => textArea.current?.focus());
    } else {
      insertText(snippet);
    }
    closeAudioDialog();
  };

  const createLink = () => {
    const text = linkText.trim().replace(/[\[\]]/g, '');
    if (!text) {
      setLinkError('Enter link text.');
      return;
    }
    const rawUrl = linkUrl.trim();
    if (!rawUrl) {
      setLinkError('Enter a link URL.');
      return;
    }
    const url = normalizeEditorUrl(rawUrl);
    if (!safeMarkdownUrl(url)) {
      setLinkError('Enter a valid http(s), mailto, or page URL.');
      return;
    }
    const textarea = textArea.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? body.length;
    textarea?.setSelectionRange(start, end);
    insertText(`[${text}](${url})`);
    setLinkError('');
    setLinkDialogOpen(false);
  };

  const closeButtonMenu = () => setButtonMenuOpen(false);
  const toggleButtonMenu = () => {
    if (buttonMenuOpen) {
      setButtonMenuOpen(false);
      return;
    }
    const rect = buttonTrigger.current?.getBoundingClientRect();
    if (rect) setButtonMenuPos({ left: Math.max(12, Math.min(rect.left, window.innerWidth - 250)), top: rect.bottom + 8 });
    setButtonMenuOpen(true);
    setMoreOpen(false);
    setTemplateOpen(false);
    setTextFormatOpen(false);
    setImageMenuOpen(false);
    setAlignmentOpen(false);
    setAudienceOpen(false);
  };

  const toggleTextFormatMenu = () => {
    if (textFormatOpen) {
      setTextFormatOpen(false);
      return;
    }
    const textarea = textArea.current;
    const start = textarea?.selectionStart ?? 0;
    const end = textarea?.selectionEnd ?? 0;
    const selected = body.slice(start, end);
    const before = body.slice(0, start);
    const after = body.slice(end);
    let detected: TextFormat = 'normal';
    if (/^\[\^[^\]\n]+\]$/.test(selected) || (/\[\^[^\]\n]*$/.test(before) && /^[^\]\n]*\]/.test(after))) detected = 'superscript';
    else if (/^~[^~\n]+~$/.test(selected) || (/~[^~\n]*$/.test(before) && /^[^~\n]*~/.test(after))) detected = 'subscript';
    setTextFormat(detected);
    const rect = textFormatTrigger.current?.getBoundingClientRect();
    if (rect) setTextFormatPos({ left: Math.max(12, Math.min(rect.left, window.innerWidth - 236)), top: rect.bottom + 8 });
    setTextFormatOpen(true);
    setMoreOpen(false);
    setTemplateOpen(false);
    setButtonMenuOpen(false);
    setImageMenuOpen(false);
    setAlignmentOpen(false);
    setAudienceOpen(false);
  };

  const applyTextFormat = (format: TextFormat) => {
    setTextFormat(format);
    setTextFormatOpen(false);
    const textarea = textArea.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? body.length;
    if (format === 'normal') {
      const selected = body.slice(start, end);
      if (!selected) return;
      const normalized = selected.replace(/\[\^([^\]\n]+)\]/g, '$1').replace(/~([^~\n]+)~/g, '$1');
      if (normalized !== selected) {
        updateBody(`${body.slice(0, start)}${normalized}${body.slice(end)}`);
        restoreCaret(start + normalized.length);
      }
      return;
    }
    insertMarkdown(format === 'superscript' ? '[^' : '~', format === 'superscript' ? ']' : '~', 'text');
  };

  const insertButtonMarkdown = (label: string, url: string, caption = false) => {
    const cleanLabel = label.replace(/[\[\]]/g, '').trim();
    const textarea = textArea.current;
    const end = textarea ? Math.max(textarea.selectionStart ?? body.length, textarea.selectionEnd ?? body.length) : body.length;
    const before = body.slice(0, end);
    const prefix = before.trim() && !before.endsWith('\n') ? '\n\n' : before.endsWith('\n') && !before.endsWith('\n\n') ? '\n' : '';
    textarea?.setSelectionRange(end, end);
    const markdown = `${prefix}[Button: ${cleanLabel}](${url})${caption ? '\n\nWrite a caption for this button.' : ''}`;
    insertText(markdown);
  };

  const insertEditorButton = (label: string, url: string, caption = false) => {
    insertButtonMarkdown(label, url, caption);
    closeButtonMenu();
  };

  const stopVideoTracks = () => {
    const recorder = videoRecorder.current;
    if (recorder) {
      recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
    }
    videoStream.current?.getTracks().forEach((track) => track.stop());
    videoRecorder.current = null;
    videoStream.current = null;
    videoChunks.current = [];
    setVideoRecording(false);
  };

  const openVideoDialog = () => {
    stopVideoTracks();
    setVideoFile(null);
    setVideoError('');
    setVideoDragOver(false);
    setMoreOpen(false);
    setTemplateOpen(false);
    setButtonMenuOpen(false);
    setTextFormatOpen(false);
    setImageMenuOpen(false);
    setAlignmentOpen(false);
    setAudienceOpen(false);
    setVideoDialogOpen(true);
  };

  const closeVideoDialog = () => {
    stopVideoTracks();
    setVideoDialogOpen(false);
    setVideoFile(null);
    setVideoError('');
    setVideoDragOver(false);
  };

  const loadVideoFile = async (file: File) => {
    setVideoError('');
    const videoType = /^video\/(mp4|webm|quicktime|ogg)$/i;
    if (!videoType.test(file.type) && !/\.(mp4|webm|mov|ogv)$/i.test(file.name)) {
      setVideoError('Use an MP4, WebM, MOV, or OGV video file.');
      return;
    }
    if (file.size > SPACE_MEDIA_MAX_BYTES) {
      setVideoError('Video files must be 25 MB or smaller.');
      return;
    }
    setVideoUploading(true);
    try {
      const url = await uploadSpaceMedia(file);
      setVideoFile({ name: file.name.replace(/[\])\n]/g, ''), url, size: file.size });
    } catch (cause) {
      setVideoError(cause instanceof Error ? cause.message : 'Could not upload this video file. Try again.');
    } finally {
      setVideoUploading(false);
    }
  };

  const startVideoRecording = async () => {
    setVideoError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVideoError('Video recording is not available in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      videoStream.current = stream;
      const recorder = new MediaRecorder(stream);
      videoRecorder.current = recorder;
      videoChunks.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) videoChunks.current.push(event.data); };
      recorder.onstop = () => {
        const chunks = videoChunks.current;
        videoChunks.current = [];
        videoStream.current?.getTracks().forEach((track) => track.stop());
        videoStream.current = null;
        videoRecorder.current = null;
        setVideoRecording(false);
        if (!chunks.length) return;
        const mime = (recorder.mimeType || 'video/webm').split(';')[0];
        const ext = mime === 'video/mp4' ? 'mp4' : mime === 'video/quicktime' ? 'mov' : 'webm';
        const blob = new Blob(chunks, { type: mime });
        void loadVideoFile(new File([blob], `recording.${ext}`, { type: mime }));
      };
      recorder.start();
      setVideoRecording(true);
    } catch {
      videoStream.current?.getTracks().forEach((track) => track.stop());
      videoStream.current = null;
      setVideoError('Camera access was denied. Allow the camera or choose a video file.');
    }
  };

  const stopVideoRecording = () => {
    const recorder = videoRecorder.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  };

  const insertVideo = () => {
    if (!videoFile) return;
    insertText(`[Video: ${videoFile.name}](${videoFile.url})`);
    closeVideoDialog();
  };

  const openCustomButton = () => {
    setButtonText('');
    setButtonUrl('');
    setButtonError('');
    setButtonMenuOpen(false);
    setImageMenuOpen(false);
    setButtonDialogOpen(true);
  };

  useEffect(() => {
    if (editorPanel !== 'settings' || testEmail) return;
    let active = true;
    apiJson<{ email?: string }>('/me/profile')
      .then((profile) => { if (active && profile.email) setTestEmail((current) => current || profile.email || ''); })
      .catch(() => {});
    return () => { active = false; };
  }, [editorPanel, testEmail]);

  const addPostTag = (raw: string) => {
    const tag = raw.trim().replace(/^#/, '');
    if (!tag) { setTagQuery(''); return; }
    if (!postTags.some((item) => item.toLowerCase() === tag.toLowerCase())) updatePostSettings({ tags: [...postTags, tag] });
    setTagQuery('');
    setTagsOpen(false);
  };

  const removePostTag = (tag: string) => updatePostSettings({ tags: postTags.filter((item) => item !== tag) });

  const copyDraftLink = () => {
    const copyWithFallback = () => {
      try {
        const area = document.createElement('textarea');
        area.value = draftLink;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(area);
        setSettingsNotice(copied ? 'Draft link copied.' : 'Could not copy the draft link. Select the link and copy it.');
      } catch {
        setSettingsNotice('Could not copy the draft link. Select the link and copy it.');
      }
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(draftLink).then(() => setSettingsNotice('Draft link copied.')).catch(copyWithFallback);
    } else {
      copyWithFallback();
    }
  };

  const sendTestEmail = () => {
    const email = testEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setSettingsNotice('Enter a valid email address.');
      return;
    }
    setSettingsNotice('Test email sending is not connected in this preview. No email was sent.');
  };

  const deletePost = () => {
    setEditorPanel(null);
    if (onDelete) void onDelete();
  };

  const createCustomButton = () => {
    const text = buttonText.trim().replace(/[\[\]]/g, '');
    if (!text) {
      setButtonError('Enter button text.');
      return;
    }
    const rawUrl = buttonUrl.trim();
    if (!rawUrl) {
      setButtonError('Enter a button URL.');
      return;
    }
    const url = normalizeEditorUrl(rawUrl);
    if (!safeMarkdownUrl(url)) {
      setButtonError('Enter a valid http(s), mailto, or page URL.');
      return;
    }
    insertButtonMarkdown(text, url);
    setButtonError('');
    setButtonDialogOpen(false);
  };

  const draftLink = `${typeof window !== 'undefined' ? window.location.origin : 'https://readsphere.app'}/space/draft/${draftToken}`;
  const previewDomain = typeof window !== 'undefined' ? window.location.host : 'readsphere.app';
  const previewTitle = socialTitle.trim() || title.trim() || 'Untitled';
  const previewDescription = socialDescription.trim() || subtitle.trim() || body.trim().replace(/\s+/g, ' ').slice(0, 140) || 'Add a subtitle or summary for social sharing.';
  const tagCandidate = tagQuery.trim().replace(/^#/, '');
  const filteredTags = TAG_SUGGESTIONS.filter((tag) => !postTags.some((item) => item.toLowerCase() === tag.toLowerCase()) && tag.toLowerCase().includes(tagCandidate.toLowerCase()));
  const showCreateTag = Boolean(tagCandidate) && !postTags.some((item) => item.toLowerCase() === tagCandidate.toLowerCase()) && !TAG_SUGGESTIONS.some((tag) => tag.toLowerCase() === tagCandidate.toLowerCase());

  return (
    <form className="rich-editor-shell" onSubmit={onContinue}>
      <header className="rich-editor-header">
        <button type="button" className="rich-editor-back" aria-label="Close editor" onClick={onCancel}>
          <span>‹</span>
        </button>
        <div className="rich-editor-save"><span /> {saveStatus ?? 'Draft'}</div>
        <div className="rich-editor-actions">
          <button type="button" className={`rich-preview-button ${previewing ? 'active' : ''}`} onClick={() => setPreviewing((current) => !current)}>Preview</button>
          {onHistory && <button type="button" className="rich-secondary-button" onClick={onHistory}>History</button>}
          {onDetails && <button type="button" className="rich-secondary-button" onClick={onDetails}>Book details</button>}
          {secondaryLabel && <button type="button" className="rich-secondary-button" onClick={onSecondary}>{secondaryLabel}</button>}
          <button type="submit" className="rich-continue-button">{continueLabel}</button>
        </div>
      </header>

      <div className="rich-editor-toolbar" role="toolbar" aria-label="Markdown formatting">
        <div className="toolbar-cluster toolbar-history">
          <button type="button" className="toolbar-icon" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!undoStack.length} onClick={undo}><ToolbarIcon name="undo" /></button>
          <button type="button" className="toolbar-icon" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!redoStack.length} onClick={redo}><ToolbarIcon name="redo" /></button>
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
          <div className="toolbar-more-wrap">
            <button ref={textFormatTrigger} type="button" className="toolbar-text-format-trigger" aria-haspopup="menu" aria-expanded={textFormatOpen} aria-label="Text format" title="Text format" onClick={toggleTextFormatMenu}><span className="text-color-letter">A</span><span className="toolbar-caret">⌄</span></button>
            {textFormatOpen && <div className="toolbar-more-menu toolbar-text-format-menu" role="menu" aria-label="Text format" style={textFormatPos}>
              {TEXT_FORMATS.map((item) => <button key={item.id} type="button" role="menuitemradio" aria-checked={textFormat === item.id} onClick={() => applyTextFormat(item.id)}>
                <span className={`text-format-icon text-format-icon-${item.id}`} aria-hidden="true">{item.id === 'normal' ? <u>A</u> : item.id === 'superscript' ? <><i>x</i><sup>2</sup></> : <><i>x</i><sub>2</sub></>}</span>
                <span className="text-format-label">{item.label}</span>
                {textFormat === item.id && <span className="text-format-check" aria-hidden="true">✓</span>}
              </button>)}
            </div>}
          </div>
        </div>
        <span className="toolbar-divider" />
        <div className="toolbar-cluster toolbar-media">
          <button type="button" onClick={openLinkDialog} aria-label="Link" title="Add link"><ToolbarIcon name="link" /></button>
          <div className="toolbar-more-wrap">
            <button ref={imageTrigger} type="button" onClick={toggleImageMenu} aria-label="Image" title="Insert image" aria-haspopup="menu" aria-expanded={imageMenuOpen}><ToolbarIcon name="image" /></button>
            {imageMenuOpen && <div className="toolbar-more-menu toolbar-image-menu" role="menu" aria-label="Image options" style={imageMenuPos}>
              <div className="toolbar-menu-group" role="group">
                <button type="button" role="menuitem" onClick={() => chooseImageAction('image')}><span className="image-menu-icon"><ToolbarIcon name="image" /></span>Image</button>
                <button type="button" role="menuitem" onClick={() => chooseImageAction('gallery')}><span className="image-menu-icon"><ToolbarIcon name="gallery" /></span>Gallery</button>
              </div>
              <div className="toolbar-menu-group" role="group">
                <button type="button" role="menuitem" onClick={() => chooseImageAction('stock')}><span className="image-menu-icon"><ToolbarIcon name="search" /></span>Stock photos</button>
                <button type="button" role="menuitem" onClick={() => chooseImageAction('generate')}><span className="image-menu-icon"><ToolbarIcon name="sparkle" /></span>Generate image</button>
              </div>
            </div>}
          </div>
          <button type="button" onClick={openAudioDialog} aria-label="Audio" title="Insert audio"><ToolbarIcon name="audio" /></button>
          <button type="button" onClick={openVideoDialog} aria-label="Video" title="Insert video"><ToolbarIcon name="video" /></button>
          {onAddWhiteboard && (
            <button type="button" className="toolbar-whiteboard" onClick={() => void addWhiteboardEmbed()} disabled={addingWhiteboard} aria-label="Add whiteboard" title="Add a whiteboard inside this note">
              <Icon name="board" size={17} /><span>{addingWhiteboard ? 'Adding…' : 'Add whiteboard'}</span>
            </button>
          )}
          <div className="toolbar-more-wrap">
            <button ref={quoteTrigger} type="button" onClick={toggleQuoteMenu} aria-label="Quote" title="Quote" aria-haspopup="menu" aria-expanded={quoteMenuOpen}><ToolbarIcon name="quote" /></button>
            {quoteMenuOpen && <div className="toolbar-more-menu toolbar-quote-menu" role="menu" aria-label="Quote options" style={quoteMenuPos}>
              <button type="button" role="menuitem" onClick={() => applyQuoteBlock('block')}>Block quote</button>
              <button type="button" role="menuitem" onClick={() => applyQuoteBlock('pull')}>Pull quote</button>
              <button type="button" role="menuitem" onClick={() => applyQuoteBlock('callout')}>Callout block</button>
            </div>}
          </div>
          {!epubMode && <button type="button" className="toolbar-firewall" onClick={addFirewall} aria-label="Add firewall" title="Add firewall. Readers must pay to see content below this line.">▢ Firewall</button>}
        </div>
        <span className="toolbar-divider" />
        <div className="toolbar-cluster toolbar-lists">
          <button type="button" onClick={() => insertMarkdown('- ', '', 'List item')} aria-label="Bulleted list" title="Bulleted list"><ToolbarIcon name="bullets" /></button>
          <button type="button" onClick={() => insertMarkdown('1. ', '', 'List item')} aria-label="Numbered list" title="Numbered list">1.</button>
          <div className="toolbar-more-wrap"><button type="button" className="toolbar-alignment" aria-label="Alignment options" title="Alignment" aria-expanded={alignmentOpen} onClick={() => setAlignmentOpen((open) => !open)}><ToolbarIcon name="align" /><span className="toolbar-caret">⌄</span></button>{alignmentOpen && <div className="toolbar-more-menu toolbar-list-menu"><button type="button" onClick={() => applyAlignment('left')}>Align left</button><button type="button" onClick={() => applyAlignment('center')}>Align center</button><button type="button" onClick={() => applyAlignment('right')}>Align right</button><button type="button" onClick={() => { insertMarkdown('- [ ] ', '', 'Task'); setAlignmentOpen(false); }}>Checklist</button></div>}</div>
        </div>
        <span className="toolbar-divider" />
        <div className="toolbar-more-wrap">
          <button ref={buttonTrigger} type="button" className="toolbar-select toolbar-button" aria-haspopup="menu" aria-expanded={buttonMenuOpen} onClick={toggleButtonMenu}>Button <span>⌄</span></button>
          {buttonMenuOpen && <div className="toolbar-more-menu toolbar-button-menu" role="menu" aria-label="Button options" style={buttonMenuPos}>
            {EDITOR_BUTTON_MENU.map((group, groupIndex) => <div className="toolbar-menu-group" role="group" key={groupIndex}>
              {group.map((item) => item.custom
                ? <button key={item.label} type="button" role="menuitem" onClick={openCustomButton}>{item.label}</button>
                : <button key={item.label} type="button" role="menuitem" onClick={() => insertEditorButton(item.text ?? item.label, item.url ?? '/', item.caption)}>{item.label}</button>)}
            </div>)}
          </div>}
        </div>
        <div className="toolbar-more-wrap"><button type="button" className="toolbar-select toolbar-template" aria-expanded={templateOpen} onClick={() => setTemplateOpen((open) => !open)}>Template <span>⌄</span></button>{templateOpen && <div className="toolbar-more-menu toolbar-template-menu"><button type="button" onClick={() => { addSnippet('## Introduction\n\n## Main idea\n\n## Conclusion'); setTemplateOpen(false); }}>Essay outline</button><button type="button" onClick={() => { addSnippet('## Chapter title\n\nBegin the scene...\n\n## Next chapter'); setTemplateOpen(false); }}>Book chapter</button><button type="button" onClick={() => { addSnippet('## What happened\n\n## What I noticed\n\n## What I will remember'); setTemplateOpen(false); }}>Reading journal</button></div>}</div>
        <div className="toolbar-more-wrap">
          <button type="button" className="toolbar-select toolbar-more" aria-expanded={moreOpen} onClick={() => { setAudienceOpen(false); setMoreOpen((current) => !current); }}>More <span>⌄</span></button>
          {moreOpen && <div className={`toolbar-more-menu ${audienceOpen ? 'toolbar-audience-menu' : 'toolbar-more-content'}`}>
            {audienceOpen ? <div className="toolbar-menu-group" role="group" aria-label="Audience options">
              <button type="button" onClick={() => addAudienceSnippet('Free readers')}>Free readers</button>
              <button type="button" onClick={() => addAudienceSnippet('Paid readers')}>Paid readers</button>
              <button type="button" onClick={() => addAudienceSnippet('Custom')}>Custom</button>
            </div> : <>
            <div className="toolbar-menu-group">
              <button type="button" onClick={() => addSnippet('---')}>—　Divider</button>
              <button type="button" onClick={() => addSnippet('Text[^1]\n\n[^1]: Add footnote text')}>＊　Footnote</button>
            </div>
            {!epubMode && <div className="toolbar-menu-group">
              <button type="button" aria-expanded={audienceOpen} onClick={() => setAudienceOpen(true)}>◫　Audience-specific content <span>›</span></button>
              <button type="button" onClick={() => addFirewall}>♙　Freewall</button>
            </div>}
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
            {onExport && <button type="button" onClick={() => { onExport(); setMoreOpen(false); }}>↓　{exportLabel || 'Export .md'}</button>}
            </div>
            </>}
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
            <input className="rich-editor-title" aria-label="Article title" placeholder={titlePlaceholder || 'Title'} value={title} onChange={(event) => setTitle(event.target.value)} />
            <input className="rich-editor-subtitle" aria-label="Article subtitle" placeholder={subtitlePlaceholder || 'Add a subtitle...'} value={subtitle} onChange={(event) => setSubtitle(event.target.value)} />
            <div className="rich-editor-author">
              {authors.length ? authors.map((author) => <span className="author-tag" key={author}>{author}<button type="button" aria-label={`Remove ${author}`} onClick={() => setAuthors(authors.filter((item) => item !== author))}>×</button></span>) : <span className="author-tag author-placeholder">Author</span>}
              {authorInputOpen && <div className="author-input-form"><input autoFocus aria-label="Author name" placeholder="Author name" value={authorInput} onChange={(event) => setAuthorInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setAuthorInputOpen(false); if (event.key === 'Enter') { event.preventDefault(); addAuthor(); } }} /><button type="button" onClick={addAuthor}>Add</button></div>}
              <button type="button" className="author-add" aria-label="Add author" title="Add author" onClick={() => setAuthorInputOpen(true)}>+</button>
            </div>
            <textarea ref={textArea} className="rich-editor-body" aria-label="Article body" placeholder={bodyPlaceholder || 'Start writing...'} value={body} style={{ fontSize }} onChange={(event) => updateBody(event.target.value, true)} onKeyDown={handleBodyKeyDown} />
            {renderEmbeds && <div className="note-embeds">{renderEmbeds(body, { removeWhiteboard: removeEmbeddedWhiteboard })}</div>}
          </div>
        )}
        <input ref={fileInput} className="editor-file-input" type="file" onChange={(event) => { void attachFile(event); }} />
        {editorError && <p className="editor-error" role="alert">{editorError}</p>}
      </main>

      <footer className="rich-editor-footer">
        <div className="rich-editor-footer-left">
          <button type="button" aria-label="Version history" title="Version history" onClick={() => setEditorPanel(editorPanel === 'history' ? null : 'history')}>↶</button>
          <button type="button" aria-label="Editor information" title="Editor information" onClick={() => setEditorPanel(editorPanel === 'info' ? null : 'info')}>ⓘ</button>
        </div>
        {editorPanel && editorPanel !== 'settings' && <div className="editor-status-panel" role="status">{editorPanel === 'info' ? `${body.trim() ? body.trim().split(/\s+/).length : 0} words · ${body.length} characters` : `${undoStack.length} undo step${undoStack.length === 1 ? '' : 's'} available`}</div>}
        {!epubMode && <button type="button" className="rich-editor-settings" aria-expanded={editorPanel === 'settings'} onClick={() => { setEditorPanel(editorPanel === 'settings' ? null : 'settings'); setSettingsNotice(''); }}><span>⚙</span> Settings</button>}
      </footer>
      {!epubMode && editorPanel === 'settings' && <div className="post-settings-overlay" role="dialog" aria-modal="true" aria-labelledby="post-settings-title" onKeyDown={(event) => { if (event.key === 'Escape') setEditorPanel(null); }}>
        <div className="post-settings-header">
          <h2 id="post-settings-title">Post settings</h2>
          <button type="button" className="post-settings-done" onClick={() => setEditorPanel(null)}>Done</button>
        </div>
        <div className="post-settings-scroll">
          <div className="post-settings-column">
            <section className="post-settings-card">
              <h3>Who can see your full post</h3>
              <label className={`post-settings-option${visibility === 'everyone' ? ' selected' : ''}`}>
                <span className="post-settings-option-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg></span>
                <span className="post-settings-option-copy"><strong>Everyone</strong><small>Anyone who visits</small></span>
                <input type="radio" className="post-settings-radio" name="post-visibility" aria-label="Everyone" checked={visibility === 'everyone'} onChange={() => updatePostSettings({ visibility: 'everyone' })} />
              </label>
              <label className={`post-settings-option${visibility === 'subscribers' ? ' selected' : ''}`}>
                <span className="post-settings-option-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><path d="M16 5.5a3 3 0 0 1 0 5.5" /><path d="M19 20a5 5 0 0 0-3-4.5" /></svg></span>
                <span className="post-settings-option-copy"><strong>Paid members only</strong><small>Active ReadSphere members can read the full post</small></span>
                <input type="radio" className="post-settings-radio" name="post-visibility" aria-label="Paid members only" checked={visibility === 'subscribers'} onChange={() => updatePostSettings({ visibility: 'subscribers' })} />
              </label>
              <label className={`post-settings-option${visibility === 'paid' ? ' selected' : ''}`}>
                <span className="post-settings-option-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v18" /><path d="M16 7.5C15.3 5.5 13.7 5 12 5c-2.2 0-4 1.3-4 3.2 0 4 8 2 8 6 0 1.9-1.8 3.3-4 3.3-1.8 0-3.4-.7-4.2-2.5" /></svg></span>
                <span className="post-settings-option-copy"><strong>Paid article</strong><small>Readers pay your price once to unlock the full post</small></span>
                <input type="radio" className="post-settings-radio" name="post-visibility" aria-label="Paid article" checked={visibility === 'paid'} onChange={() => updatePostSettings({ visibility: 'paid' })} />
              </label>
              {(visibility === 'paid' || (visibility === 'everyone' && /^\s*:::freewall\s*$/im.test(body))) && <div className="post-settings-price">
                <div className="post-settings-price-pair">
                  <div>
                    <label htmlFor="post-settings-price">Article price (USD)</label>
                    <div className="post-settings-price-row"><span>$</span><input id="post-settings-price" type="number" min="1" max="500" step="0.01" placeholder="2.99" aria-label="Article price in US dollars" value={priceInput} onChange={(event) => { const next = event.target.value; setPriceInput(next); const value = Number(next); updatePostSettings({ priceCents: Number.isFinite(value) && value > 0 ? Math.min(50000, Math.round(value * 100)) : 0 }); }} /></div>
                  </div>
                  <div>
                    <label htmlFor="post-settings-price-inr">Article price (INR)</label>
                    <div className="post-settings-price-row"><span>₹</span><input id="post-settings-price-inr" type="number" min="1" max="50000" step="0.01" placeholder="249.00" aria-label="Article price in Indian rupees" value={priceInrInput} onChange={(event) => { const next = event.target.value; setPriceInrInput(next); const value = Number(next); updatePostSettings({ priceInrCents: Number.isFinite(value) && value > 0 ? Math.min(5000000, Math.round(value * 100)) : 0 }); }} /></div>
                  </div>
                </div>
                <small>{visibility === 'everyone' ? 'Your firewall still locks the content below it as a paid article. Set both prices to publish.' : 'Readers pay once in USD or INR. You earn 90% of each sale.'}</small>
              </div>}
            </section>
            <section className="post-settings-card">
              <h3>Who can comment</h3>
              <label className={`post-settings-option${commentPermission === 'everyone' ? ' selected' : ''}`}>
                <span className="post-settings-option-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg></span>
                <span className="post-settings-option-copy"><strong>Everyone</strong><small>Anyone who can read this post</small></span>
                <input type="radio" className="post-settings-radio" name="post-comment-permission" aria-label="Comments by everyone" checked={commentPermission === 'everyone'} onChange={() => updatePostSettings({ commentPermission: 'everyone' })} />
              </label>
              <label className={`post-settings-option${commentPermission === 'subscribers' ? ' selected' : ''}`}>
                <span className="post-settings-option-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><path d="M16 5.5a3 3 0 0 1 0 5.5" /><path d="M19 20a5 5 0 0 0-3-4.5" /></svg></span>
                <span className="post-settings-option-copy"><strong>Subscribers only</strong><small>Anyone who is subscribed to you</small></span>
                <input type="radio" className="post-settings-radio" name="post-comment-permission" aria-label="Comments by subscribers only" checked={commentPermission === 'subscribers'} onChange={() => updatePostSettings({ commentPermission: 'subscribers' })} />
              </label>
              <label className={`post-settings-option${commentPermission === 'none' ? ' selected' : ''}`}>
                <span className="post-settings-option-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.5 8.5 0 0 1-3.5-.8L4 20l1.2-3.5A7.1 7.1 0 0 1 4 12c0-4.1 3.6-7.5 8-7.5s8 3.1 8 7z" /><path d="m4 4 17 17" /></svg></span>
                <span className="post-settings-option-copy"><strong>No one (disable comments)</strong><small>Comments are turned off for this post</small></span>
                <input type="radio" className="post-settings-radio" name="post-comment-permission" aria-label="No one (disable comments)" checked={commentPermission === 'none'} onChange={() => updatePostSettings({ commentPermission: 'none' })} />
              </label>
              <div className="post-settings-order">
                <h4>Order comments by...</h4>
                <label className="post-settings-order-option"><input type="radio" className="post-settings-radio small" name="post-comment-order" aria-label="Top comments first" checked={commentOrder === 'top'} onChange={() => updatePostSettings({ commentOrder: 'top' })} />Top comments first</label>
                <label className="post-settings-order-option"><input type="radio" className="post-settings-radio small" name="post-comment-order" aria-label="Newest comments first" checked={commentOrder === 'newest'} onChange={() => updatePostSettings({ commentOrder: 'newest' })} />Newest comments first</label>
                <label className="post-settings-order-option"><input type="radio" className="post-settings-radio small" name="post-comment-order" aria-label="Oldest comments first" checked={commentOrder === 'oldest'} onChange={() => updatePostSettings({ commentOrder: 'oldest' })} />Oldest comments first</label>
              </div>
            </section>
            <section className="post-settings-section">
              <h3>Add tags</h3>
              <div className="post-settings-tags">
                <div className="post-settings-tags-control" onClick={() => { const input = document.getElementById('post-settings-tag-input') as HTMLInputElement | null; input?.focus(); setTagsOpen(true); }}>
                  {postTags.map((tag) => <span className="post-settings-tag-chip" key={tag}>{tag}<button type="button" aria-label={`Remove ${tag}`} onClick={(event) => { event.stopPropagation(); removePostTag(tag); }}>×</button></span>)}
                  <input id="post-settings-tag-input" aria-label="Add tags" placeholder={postTags.length ? '' : 'Select or create tags'} value={tagQuery} onFocus={() => setTagsOpen(true)} onBlur={() => window.setTimeout(() => setTagsOpen(false), 120)} onChange={(event) => { setTagQuery(event.target.value); setTagsOpen(true); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); event.stopPropagation(); addPostTag(tagQuery); } else if (event.key === 'Escape') setTagsOpen(false); }} />
                  <span className="post-settings-tags-arrow" aria-hidden="true"><svg width="12" height="8" viewBox="0 0 12 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m1 1 5 5 5-5" /></svg></span>
                </div>
                {tagsOpen && (filteredTags.length > 0 || showCreateTag) && <div className="post-settings-tags-menu" role="listbox" aria-label="Tag suggestions">
                  {showCreateTag && <button type="button" role="option" onMouseDown={(event) => event.preventDefault()} onClick={() => addPostTag(tagCandidate)}>Create “{tagCandidate}”</button>}
                  {filteredTags.map((tag) => <button type="button" role="option" key={tag} onMouseDown={(event) => event.preventDefault()} onClick={() => addPostTag(tag)}>{tag}</button>)}
                </div>}
              </div>
            </section>
            <section className="post-settings-section">
              <h3>Send test email</h3>
              <div className="post-settings-email-row">
                <input type="email" aria-label="Test email address" placeholder="name@example.com" value={testEmail} onChange={(event) => { setTestEmail(event.target.value); setSettingsNotice(''); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); } }} />
                <button type="button" onClick={sendTestEmail}>Send</button>
              </div>
              <p className="post-settings-help">This will send two test emails: one with the version your free subscribers will receive and another with the version for paid subscribers.</p>
            </section>
            <section className="post-settings-section">
              <h3>Secret draft link</h3>
              <div className="post-settings-link-row">
                <input aria-label="Secret draft link" readOnly value={draftLink} onFocus={(event) => event.target.select()} />
                <button type="button" className="post-settings-copy-button" aria-label="Copy draft link" title="Copy draft link" onClick={copyDraftLink}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg></button>
              </div>
              <p className="post-settings-help">Anyone can view your draft using this link, even if it is not published. <button type="button" className="post-settings-link-button" onClick={() => { updatePostSettings({ draftToken: newDraftToken() }); setSettingsNotice('Draft link reset.'); }}>Reset link</button></p>
            </section>
            {settingsNotice && <p className="post-settings-notice" role="status">{settingsNotice}</p>}
            <section className="post-settings-section">
              <h3>Social preview</h3>
              <div className="post-settings-social-card">
                {socialEditing ? <div className="post-settings-social-edit">
                  <label>Title<input aria-label="Social preview title" value={socialTitle} onChange={(event) => updatePostSettings({ socialTitle: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); } }} placeholder="Enter a title..." /></label>
                  <label>Description<textarea aria-label="Social preview description" rows={3} value={socialDescription} onChange={(event) => updatePostSettings({ socialDescription: event.target.value })} placeholder="Enter a description..." /></label>
                  <div className="post-settings-social-actions"><button type="button" className="post-settings-save" onClick={() => setSocialEditing(false)}>Save</button><button type="button" className="post-settings-cancel" onClick={() => { updatePostSettings({ socialTitle: '', socialDescription: '' }); setSocialEditing(false); }}>Cancel</button></div>
                </div> : <>
                  <div className="post-settings-social-copy"><strong>{previewTitle}</strong><p>{previewDescription}</p><span>{previewDomain}</span></div>
                  <button type="button" className="post-settings-edit-button" onClick={() => { updatePostSettings({ socialTitle: previewTitle, socialDescription: previewDescription }); setSocialEditing(true); }}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg> Edit</button>
                </>}
              </div>
            </section>
            <section className="post-settings-seo">
              <button type="button" className="post-settings-seo-toggle" aria-expanded={seoOpen} onClick={() => setSeoOpen((open) => !open)}>SEO Options<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={seoOpen ? 'm5 15 7-7 7 7' : 'm5 9 7 7 7-7'} /></svg></button>
              {seoOpen && <div className="post-settings-seo-body">
                <label>SEO title<input aria-label="SEO title" value={seoTitle} onChange={(event) => updatePostSettings({ seoTitle: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); } }} placeholder={title || 'Enter an SEO title...'} /></label>
                <label>SEO description<textarea aria-label="SEO description" rows={3} value={seoDescription} onChange={(event) => updatePostSettings({ seoDescription: event.target.value })} placeholder={subtitle || 'Enter an SEO description...'} /></label>
              </div>}
            </section>
            {onDelete && <section className="post-settings-danger">
              <h3>Danger zone</h3>
              <button type="button" className="post-settings-delete" onClick={deletePost}>Delete Post</button>
            </section>}
          </div>
        </div>
      </div>}
      {buttonDialogOpen && <div className="editor-button-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setButtonDialogOpen(false); }} onKeyDown={(event) => { if (event.key === 'Escape') setButtonDialogOpen(false); if (event.key === 'Enter') { event.preventDefault(); createCustomButton(); } }}>
        <div className="editor-button-dialog" role="dialog" aria-modal="true" aria-labelledby="create-button-title">
          <h2 id="create-button-title">Create a button</h2>
          <input autoFocus aria-label="Button text" placeholder="Enter text..." value={buttonText} onChange={(event) => setButtonText(event.target.value)} />
          <input aria-label="Button URL" placeholder="Enter URL..." value={buttonUrl} onChange={(event) => setButtonUrl(event.target.value)} />
          {buttonError && <p className="editor-button-dialog-error" role="alert">{buttonError}</p>}
          <div className="editor-button-dialog-actions">
            <button type="button" className="editor-button-dialog-ok" onClick={createCustomButton}>OK</button>
            <button type="button" className="editor-button-dialog-cancel" onClick={() => setButtonDialogOpen(false)}>Cancel</button>
          </div>
        </div>
      </div>}
      {linkDialogOpen && <div className="editor-button-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setLinkDialogOpen(false); }} onKeyDown={(event) => { if (event.key === 'Escape') setLinkDialogOpen(false); if (event.key === 'Enter') { event.preventDefault(); createLink(); } }}>
        <div className="editor-button-dialog" role="dialog" aria-modal="true" aria-labelledby="create-link-title">
          <h2 id="create-link-title">Create a link</h2>
          <input autoFocus aria-label="Link text" placeholder="Enter text..." value={linkText} onChange={(event) => setLinkText(event.target.value)} />
          <input aria-label="Link URL" placeholder="Enter URL..." value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} />
          {linkError && <p className="editor-button-dialog-error" role="alert">{linkError}</p>}
          <div className="editor-button-dialog-actions">
            <button type="button" className="editor-button-dialog-ok" onClick={createLink}>Link</button>
            <button type="button" className="editor-button-dialog-cancel" onClick={() => setLinkDialogOpen(false)}>Cancel</button>
          </div>
        </div>
      </div>}
      {audioDialogOpen && <div className="editor-button-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) closeAudioDialog(); }} onKeyDown={(event) => { if (event.key === 'Escape') closeAudioDialog(); }}>
        <div className="editor-button-dialog audio-dialog" role="dialog" aria-modal="true" aria-labelledby="add-audio-title">
          <div className="audio-dialog-header">
            <h2 id="add-audio-title">Add audio</h2>
            <button type="button" className="audio-dialog-close" aria-label="Close audio dialog" onClick={closeAudioDialog}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
          </div>
          <div className="audio-dialog-body">
            <div className={`audio-dropzone${audioDragOver ? ' dragging' : ''}`} role="button" tabIndex={0} onClick={() => audioInput.current?.click()} onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); audioInput.current?.click(); } }} onDragOver={(event) => { event.preventDefault(); setAudioDragOver(true); }} onDragLeave={(event) => { event.preventDefault(); setAudioDragOver(false); }} onDrop={(event) => { event.preventDefault(); setAudioDragOver(false); const file = event.dataTransfer.files?.[0]; if (file) void loadAudioFile(file); }}>
              <input ref={audioInput} className="editor-file-input" type="file" accept=".mp3,.m4a,.wav,.ogg,.webm,.mp4,audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void loadAudioFile(file); }} />
              {audioFile ? <div className="audio-selected" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <audio controls src={audioFile.url} aria-label={`Selected audio: ${audioFile.name}`} />
                <strong>{audioFile.name}</strong>
                <span>{Math.max(1, Math.round(audioFile.size / 1024))} KB · Click the box to choose another file.</span>
              </div> : <>
                <span className="audio-upload-icon"><svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6.5 6.5 0 0 1 19 10.5a3.75 3.75 0 0 1-.25 7.5" /><path d="M12 12v8m0-8-3 3m3-3 3 3" /></svg></span>
                <strong className="audio-drop-title">Drop your audio file here or click to browse</strong>
                <span className="audio-drop-hint">MP3, M4A, WAV, OGG, WebM or MP4 up to 25 MB</span>
                <div className="audio-dialog-or"><span>OR</span></div>
                <button type="button" className={`audio-record-button${audioRecording ? ' recording' : ''}`} onClick={(event) => { event.stopPropagation(); if (audioRecording) stopAudioRecording(); else void startAudioRecording(); }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" /></svg>
                  {audioRecording ? 'Stop recording' : 'Record audio'}
                </button>
              </>}
            </div>
            {audioError && <p className="audio-dialog-error" role="alert">{audioError}</p>}
            <div className="audio-dialog-settings">
              <label className="audio-setting">
                <span><strong>This is my narration of the post</strong><small>Subscribers will see an optional play button at the top of the post.</small></span>
                <input type="checkbox" className="audio-toggle" checked={audioNarration} onChange={(event) => setAudioNarration(event.target.checked)} />
              </label>
              <label className="audio-setting">
                <span><strong>Include download button on web</strong><small>This is only applicable for audio embeds.</small></span>
                <input type="checkbox" className="audio-toggle" checked={audioDownload} onChange={(event) => setAudioDownload(event.target.checked)} />
              </label>
            </div>
          </div>
          <div className="audio-dialog-footer">
            <button type="button" className="audio-dialog-cancel" onClick={closeAudioDialog}>Cancel</button>
            <button type="button" className="audio-dialog-insert" disabled={!audioFile || audioUploading} onClick={insertAudio}>{audioUploading ? 'Uploading…' : 'Insert'}</button>
          </div>
        </div>
      </div>}
      {videoDialogOpen && <div className="editor-button-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) closeVideoDialog(); }} onKeyDown={(event) => { if (event.key === 'Escape') closeVideoDialog(); }}>
        <div className="editor-button-dialog video-dialog" role="dialog" aria-modal="true" aria-labelledby="embed-video-title">
          <div className="audio-dialog-header">
            <h2 id="embed-video-title">Embed video</h2>
            <button type="button" className="audio-dialog-close" aria-label="Close video dialog" onClick={closeVideoDialog}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
          </div>
          <div className="audio-dialog-body">
            <div className={`audio-dropzone${videoDragOver ? ' dragging' : ''}`} role="button" tabIndex={0} onClick={() => videoInput.current?.click()} onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); videoInput.current?.click(); } }} onDragOver={(event) => { event.preventDefault(); setVideoDragOver(true); }} onDragLeave={(event) => { event.preventDefault(); setVideoDragOver(false); }} onDrop={(event) => { event.preventDefault(); setVideoDragOver(false); const file = event.dataTransfer.files?.[0]; if (file) void loadVideoFile(file); }}>
              <input ref={videoInput} className="editor-file-input" type="file" accept=".mp4,.webm,.mov,.ogv,video/mp4,video/webm,video/quicktime,video/ogg" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void loadVideoFile(file); }} />
              {videoFile ? <div className="audio-selected" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <video controls src={videoFile.url} aria-label={`Selected video: ${videoFile.name}`} />
                <strong>{videoFile.name}</strong>
                <span>{Math.max(1, Math.round(videoFile.size / 1024))} KB · Click the box to choose another file.</span>
              </div> : <>
                <span className="audio-upload-icon"><svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6.5 6.5 0 0 1 19 10.5a3.75 3.75 0 0 1-.25 7.5" /><path d="M12 12v8m0-8-3 3m3-3 3 3" /></svg></span>
                <strong className="audio-drop-title">Drop your video file here or click to browse</strong>
                <span className="audio-drop-hint">MP4, WebM or MOV up to 25 MB</span>
                <div className="audio-dialog-or"><span>OR</span></div>
                <button type="button" className={`audio-record-button${videoRecording ? ' recording' : ''}`} onClick={(event) => { event.stopPropagation(); if (videoRecording) stopVideoRecording(); else void startVideoRecording(); }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" /></svg>
                  {videoRecording ? 'Stop recording' : 'Record video'}
                </button>
              </>}
            </div>
            {videoError && <p className="audio-dialog-error" role="alert">{videoError}</p>}
            <button type="button" className="video-dialog-insert" disabled={!videoFile || videoUploading} onClick={insertVideo}>{videoUploading ? 'Uploading…' : 'Insert'}</button>
          </div>
        </div>
      </div>}
      {mediaDialog && <div className="editor-button-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setMediaDialog(null); }} onKeyDown={(event) => { if (event.key === 'Escape') setMediaDialog(null); }}>
        <div className="editor-button-dialog" role="dialog" aria-modal="true" aria-labelledby="media-dialog-title">
          <h2 id="media-dialog-title">{mediaDialog === 'stock' ? 'Stock photos' : 'Generate image'}</h2>
          <p className="editor-button-dialog-note">{mediaDialog === 'stock' ? 'Stock photo search is not connected in this preview. Use Image or Gallery to add your own photo.' : 'Image generation is not connected in this preview. Use Image or Gallery to add your own image.'}</p>
          <div className="editor-button-dialog-actions">
            <button type="button" className="editor-button-dialog-cancel" onClick={() => setMediaDialog(null)}>Close</button>
          </div>
        </div>
      </div>}
    </form>
  );
}

function usePassages(kind: 'HIGHLIGHT' | 'QUOTE') {
  const [items, setItems] = useState<PassageEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<PassageEntry[]>(`/me/passages?kind=${kind}`)
      .then((list) => { if (active) { setItems(list); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load passages.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind]);
  const remove = async (id: string) => {
    try {
      await apiJson(`/me/passages/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setItems((current) => current.filter((item) => item.id !== id));
    } catch (cause) {
      setError(errorText(cause, 'Could not remove the passage.'));
    }
  };
  return { items, loading, error, remove };
}

export function HighlightsPage() {
  const { items, loading, error, remove } = usePassages('HIGHLIGHT');
  return <div className="listing-page feature-page"><PageIntro label="YOUR READING NOTES" title="Highlights" description="Passages you marked while reading, gathered across your shelf." />
    {error && <p className="login-error" role="alert">{error}</p>}
    {loading ? <p>Loading your highlights…</p> : items.length ? <div className="saved-list">{items.map((item) => <article className={`saved-passage highlight-${item.color}`} key={item.id}><span className="eyebrow">{item.bookTitle.toUpperCase()}{item.chapter ? ` · ${item.chapter.toUpperCase()}` : ''}</span><blockquote>“{item.text}”</blockquote><div className="passage-actions"><Link to={`/reader/${item.bookId}`}>Open in reader ↗</Link><button onClick={() => void remove(item.id)}>Remove</button></div></article>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="bookmark" size={24} /></span><h2>Your favorite passages will live here</h2><p>Select a passage in a book and choose Highlight to save it.</p><Link className="button button-dark" to="/">Browse the store <span>↗</span></Link></div>}
  </div>;
}

export function SavedPage() {
  const { items, loading, error, remove } = usePassages('QUOTE');
  return <div className="listing-page feature-page"><PageIntro label="PASSAGES TO KEEP" title="Saved quotes" description="A collection of words worth carrying with you." />
    {error && <p className="login-error" role="alert">{error}</p>}
    {loading ? <p>Loading your quotes…</p> : items.length ? <div className="saved-list">{items.map((item) => <article className="saved-passage quote-passage" key={item.id}><span className="eyebrow">{item.bookTitle.toUpperCase()}{item.author ? ` · ${item.author.toUpperCase()}` : ''}</span><blockquote>“{item.text}”</blockquote><div className="passage-actions"><Link to={`/reader/${item.bookId}`}>Open in reader ↗</Link><button onClick={() => navigator.clipboard?.writeText(item.text)}>Copy quote</button><button onClick={() => void remove(item.id)}>Remove</button></div></article>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="heart" size={24} /></span><h2>Save a line that stays with you</h2><p>In the reader, select a passage and choose Save quote.</p><Link className="button button-dark" to="/">Browse the store <span>↗</span></Link></div>}
  </div>;
}

export function GoalsPage() {
  const [goal, setGoal] = useState<GoalState>({ target: 12, unit: 'books', period: 'year', completed: 0, streak: 0, week: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [sessionAmount, setSessionAmount] = useState('1');
  const [draft, setDraft] = useState({ target: 12, unit: 'books', period: 'year' });
  useEffect(() => {
    let active = true;
    apiJson<GoalState>('/me/goals')
      .then((result) => { if (active) { setGoal(result); setDraft(result); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your goal.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const result = await apiJson<GoalState>('/me/goals', { method: 'PUT', body: JSON.stringify({ target: draft.target, unit: draft.unit, period: draft.period }) });
      setGoal(result);
      setDraft(result);
      setEditing(false);
      setError('');
    } catch (cause) {
      setError(errorText(cause, 'Could not save your goal.'));
    }
  };
  const logSession = async () => {
    const amount = Math.min(100, Math.max(1, Math.round(Number(sessionAmount) || 1)));
    try {
      const result = await apiJson<GoalState>('/me/goals/sessions', { method: 'POST', body: JSON.stringify({ amount }) });
      setGoal(result);
      setSessionAmount('1');
      setError('');
    } catch (cause) {
      setError(errorText(cause, 'Could not log the session.'));
    }
  };
  const week = goal.week?.length ? goal.week : ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, index) => ({ date: `${index}`, label, read: false, today: false }));
  const percent = Math.min(100, Math.round(goal.completed / Math.max(1, goal.target) * 100));
  return <div className="listing-page feature-page"><PageIntro label="A LITTLE, OFTEN" title="Reading goals" description="Make a gentle intention, then celebrate every page." />
    {error && <p className="login-error" role="alert">{error}</p>}
    {loading ? <p>Loading your goal…</p> : <>
    <section className="goal-card"><div className="goal-card-copy"><span className="eyebrow">THIS YEAR'S INTENTION</span><h2>{goal.target} {goal.unit} this {goal.period}</h2><p>{goal.completed} {goal.unit} read so far. Every story counts.</p><div className="goal-progress"><span style={{ width: `${percent}%` }} /></div><span className="goal-progress-label">{percent}% of your goal</span><button className="button button-outline" onClick={() => { setDraft({ target: goal.target, unit: goal.unit, period: goal.period }); setEditing(!editing); }}>{editing ? 'Cancel' : 'Edit my goal'}</button></div><div className="goal-ring" style={{ '--goal-progress': `${percent}%` } as React.CSSProperties}><span><strong>{goal.completed}</strong><small>of {goal.target}</small></span></div></section>
    {editing && <form className="inline-form goal-form" onSubmit={(event) => void submit(event)}><label>My goal<input type="number" min="1" max="365" value={draft.target} onChange={(event) => setDraft({ ...draft, target: Number(event.target.value) })} /></label><label>Measure<select value={draft.unit} onChange={(event) => setDraft({ ...draft, unit: event.target.value })}><option>books</option><option>minutes</option><option>pages</option></select></label><label>Period<select value={draft.period} onChange={(event) => setDraft({ ...draft, period: event.target.value })}><option>year</option><option>month</option><option>day</option></select></label><button className="button button-dark" type="submit">Save goal</button></form>}
    <section className="goal-activity"><span className="eyebrow">YOUR READING RHYTHM</span><h2>{goal.streak > 0 ? `${goal.streak}-day reading streak.` : 'Every day is a good day to read.'}</h2><div className="streak-row">{week.map((day) => <div key={day.date}><span>{day.label}</span><i className={`${day.read ? 'read-day' : ''} ${day.today ? 'today' : ''}`}>{day.read ? '✓' : ''}</i></div>)}</div><div className="goal-session-log"><label htmlFor="goal-session-amount">Log {goal.unit}</label><input id="goal-session-amount" type="number" min="1" max="100" value={sessionAmount} onChange={(event) => setSessionAmount(event.target.value)} /><button className="quiet-text-button" onClick={() => void logSession()}>Log a reading session</button></div></section>
    </>}
  </div>;
}

type ScribbleSummary = { id: string; title: string; elementCount: number; shared: boolean; createdAt: string; updatedAt: string };

function ScribbleThumbnail({ board, preview }: { board: ScribbleSummary; preview: boolean }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [detail, setDetail] = useState<{ elements: BoardElement[]; appState: BoardAppState } | null>(null);
  const [width, setWidth] = useState(0);
  const [imageTick, setImageTick] = useState(0);
  const shouldLoad = preview && board.elementCount > 0;
  useEffect(() => {
    if (!shouldLoad) return;
    let active = true;
    apiJson<{ elements: BoardElement[]; appState: BoardAppState | null }>(`/me/whiteboards/${encodeURIComponent(board.id)}`)
      .then((data) => { if (active) setDetail({ elements: data.elements ?? [], appState: data.appState ?? { background: '#ffffff', grid: false } }); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [board.id, shouldLoad]);
  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const update = () => setWidth(Math.max(1, Math.round(node.clientWidth)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !detail || !shouldLoad || width < 2 || detail.elements.length === 0) return;
    const height = 110;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const background = detail.appState.background === 'transparent' ? '#ffffff' : detail.appState.background;
    const camera = fitCamera(detail.elements, width, height, 10);
    renderBoard(context, detail.elements, camera, { width, height, background, grid: false });
    for (const element of detail.elements) {
      if (element.type === 'image' && element.src) requestImage(element.src, () => setImageTick((tick) => tick + 1));
    }
  }, [detail, shouldLoad, width, imageTick]);
  const hasPreview = shouldLoad && Boolean(detail && detail.elements.length > 0);
  const background = detail?.appState.background;
  const emptyLabel = board.elementCount === 0 ? 'Empty scribble' : !shouldLoad ? 'Scribble preview' : detail ? 'Empty scribble' : 'Loading preview…';
  return (
    <div className={`note-scribble-preview${hasPreview ? ' has-canvas' : ''}`} ref={frameRef} style={{ background: hasPreview && background && background !== 'transparent' ? background : undefined }}>
      {hasPreview ? <canvas ref={canvasRef} aria-hidden="true" /> : <span className="note-scribble-empty"><Icon name="board" size={22} /><span>{emptyLabel}</span></span>}
    </div>
  );
}

function NoteBoardEmbeds({ body, onRemove }: { body: string; onRemove: (boardId: string) => void }) {
  const ids = getEmbeddedWhiteboardIds(body);
  if (!ids.length) return null;
  return (
    <>
      {ids.map((id, index) => (
        <section className="note-board-embed" key={id} data-board-id={id}>
          <div className="note-board-embed-head">
            <span className="eyebrow"><Icon name="board" size={15} /> Whiteboard {index + 1} in this note</span>
            <span className="note-board-embed-actions">
              <a href={`/whiteboard/${id}`} target="_blank" rel="noreferrer">Open full view ↗</a>
              <button type="button" onClick={() => onRemove(id)} title="Removes the whiteboard from this note. It stays in Scribbles.">Remove from note</button>
            </span>
          </div>
          <iframe className="note-board-frame" title={`Whiteboard ${index + 1} in this note`} src={`/embed/whiteboard/${id}`} />
        </section>
      ))}
    </>
  );
}

export function NotepadPage() {
  const navigate = useNavigate();
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [boards, setBoards] = useState<ScribbleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creatingScribble, setCreatingScribble] = useState(false);
  const [active, setActive] = useState<string | 'new' | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [authors, setAuthors] = useState<string[]>([]);
  const activeIdRef = useRef<string | null>(null);
  useEffect(() => {
    let mounted = true;
    Promise.all([apiJson<NoteEntry[]>('/me/notes'), apiJson<ScribbleSummary[]>('/me/whiteboards')])
      .then(([noteList, boardList]) => { if (mounted) { setNotes(noteList); setBoards(boardList); setError(''); } })
      .catch((cause: unknown) => { if (mounted) setError(errorText(cause, 'Could not load your notes and scribbles.')); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);
  const resetEditor = () => { setActive(null); setTitle(''); setSubtitle(''); setBody(''); setAuthors([]); activeIdRef.current = null; };
  const openNew = () => { activeIdRef.current = null; setActive('new'); setTitle(''); setSubtitle(''); setBody(''); setAuthors([]); };
  const openNote = (note: NoteEntry) => { activeIdRef.current = note.id; setActive(note.id); setTitle(note.title); setSubtitle(note.subtitle ?? ''); setBody(note.body); setAuthors(note.authors ?? []); };
  const openScribble = (board: ScribbleSummary) => { navigate(`/whiteboard/${board.id}`, { state: { from: '/notepad' } }); };
  const createScribble = async () => {
    if (creatingScribble) return;
    setCreatingScribble(true);
    try {
      const created = await apiJson<{ id: string }>('/me/whiteboards', { method: 'POST', body: JSON.stringify({ title: 'Untitled scribble' }) });
      setError('');
      navigate(`/whiteboard/${created.id}`, { state: { from: '/notepad' } });
    } catch (cause) {
      setError(errorText(cause, 'Could not start a scribble.'));
    } finally {
      setCreatingScribble(false);
    }
  };
  const persistNote = async () => {
    if (!title.trim() && !subtitle.trim() && !body.trim()) return;
    const saved = await apiJson<NoteEntry>('/me/notes', {
      method: 'POST',
      body: JSON.stringify({
        ...(activeIdRef.current ? { id: activeIdRef.current } : {}),
        title: title.trim() || 'Untitled note',
        subtitle: subtitle.trim(),
        body,
        authors,
      }),
    });
    activeIdRef.current = saved.id;
    setNotes((current) => [saved, ...current.filter((note) => note.id !== saved.id)]);
    setError('');
  };
  const autosave = useAutoSave(JSON.stringify({ title, subtitle, body, authors }), active !== null, persistNote);
  const saveStatus = autosave.status === 'saving' ? 'Saving…' : autosave.status === 'saved' ? 'Saved to notepad' : autosave.status === 'error' ? 'Draft not saved' : 'Draft';
  const closeEditor = async () => {
    const saved = await autosave.flush();
    if (!saved) {
      setError('Could not save this note. Check your connection and try again.');
      return;
    }
    autosave.cancel();
    resetEditor();
  };
  const saveNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() && !body.trim()) return;
    const saved = await autosave.flush();
    if (!saved) {
      setError('Could not save this note. Check your connection and try again.');
      return;
    }
    autosave.cancel();
    resetEditor();
  };
  const removeNote = async (id: string) => {
    const note = notes.find((item) => item.id === id);
    const embedded = note ? getEmbeddedWhiteboardIds(note.body) : [];
    const referencedElsewhere = new Set(notes.filter((item) => item.id !== id).flatMap((item) => getEmbeddedWhiteboardIds(item.body)));
    const boardsToDelete = embedded.filter((boardId) => !referencedElsewhere.has(boardId));
    const message = boardsToDelete.length
      ? `Delete this note and its ${boardsToDelete.length === 1 ? 'whiteboard' : 'whiteboards'}? This cannot be undone.`
      : 'Delete this note?';
    if (!window.confirm(message)) return;
    try {
      await apiJson(`/me/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await Promise.all(boardsToDelete.map((boardId) => apiJson(`/me/whiteboards/${encodeURIComponent(boardId)}`, { method: 'DELETE' }).catch(() => undefined)));
      setNotes((current) => current.filter((note) => note.id !== id));
      if (boardsToDelete.length) setBoards((current) => current.filter((item) => !boardsToDelete.includes(item.id)));
    } catch (cause) {
      setError(errorText(cause, 'Could not delete the note.'));
    }
  };
  const removeScribble = async (board: ScribbleSummary) => {
    if (!window.confirm('Delete this scribble? This cannot be undone.')) return;
    try {
      await apiJson(`/me/whiteboards/${encodeURIComponent(board.id)}`, { method: 'DELETE' });
      setBoards((current) => current.filter((item) => item.id !== board.id));
    } catch (cause) {
      setError(errorText(cause, 'Could not delete the scribble.'));
    }
  };
  const addWhiteboardToNote = async (noteTitle: string) => {
    const boardTitle = `${(noteTitle.trim() || 'Untitled note').slice(0, 100)} · whiteboard`;
    const created = await apiJson<{ id: string }>('/me/whiteboards', { method: 'POST', body: JSON.stringify({ title: boardTitle }) });
    const now = new Date().toISOString();
    setBoards((current) => [{ id: created.id, title: boardTitle, elementCount: 0, shared: false, createdAt: now, updatedAt: now }, ...current]);
    return created.id;
  };
  const embeddedIds = new Set(notes.flatMap((note) => getEmbeddedWhiteboardIds(note.body)));
  const standaloneBoards = boards.filter((board) => !embeddedIds.has(board.id));
  const entries = [
    ...notes.map((note) => ({ kind: 'note' as const, id: note.id, updatedAt: note.updatedAt, note })),
    ...standaloneBoards.map((board) => ({ kind: 'scribble' as const, id: board.id, updatedAt: board.updatedAt, board })),
  ].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  const previewIds = new Set(entries.filter((entry) => entry.kind === 'scribble').slice(0, 12).map((entry) => entry.id));
  const countSummary = `${notes.length} ${notes.length === 1 ? 'note' : 'notes'} · ${standaloneBoards.length} ${standaloneBoards.length === 1 ? 'scribble' : 'scribbles'}`;
  return (
    <div className="listing-page feature-page">
      <PageIntro label="JUST FOR YOU" title="Personal notepad" description="Private notes and whiteboards, saved to your account. Write Markdown, add a whiteboard inside any note, and draw on it as you think." />
      {error && <p className="login-error" role="alert">{error}</p>}
      {active !== null ? (
        <RichEditor title={title} subtitle={subtitle} body={body} authors={authors} setTitle={setTitle} setSubtitle={setSubtitle} setBody={setBody} setAuthors={setAuthors} saveStatus={saveStatus} onCancel={() => { void closeEditor(); }} onContinue={(event) => { void saveNote(event); }} onExport={() => downloadMarkdown(title || 'note', `# ${title || 'Untitled note'}${subtitle ? `\n\n${subtitle}` : ''}\n\n${body}`)} continueLabel="Save note" onAddWhiteboard={addWhiteboardToNote} renderEmbeds={(currentBody, actions) => <NoteBoardEmbeds body={currentBody} onRemove={actions.removeWhiteboard} />} />
      ) : loading ? (
        <p>Loading your notes…</p>
      ) : (
        <>
          <div className="feature-toolbar">
            <span>{countSummary}</span>
            <div className="note-toolbar-actions">
              <button className="button button-outline" type="button" onClick={() => void createScribble()} disabled={creatingScribble}><Icon name="board" size={16} /> {creatingScribble ? 'Starting scribble…' : 'Add new scribble'}</button>
              <button className="button button-dark" type="button" onClick={openNew}><Icon name="plus" size={16} /> Add new note</button>
            </div>
          </div>
          {entries.length ? (
            <div className="note-grid">
              {entries.map((entry) => {
                if (entry.kind === 'note') {
                  const noteBoards = getEmbeddedWhiteboardIds(entry.note.body);
                  return (
                    <article className="note-card" key={`note-${entry.id}`}>
                      <button className="note-card-open" onClick={() => openNote(entry.note)}>
                        <span className="eyebrow">MARKDOWN NOTE · {new Date(entry.note.updatedAt).toLocaleDateString()}{noteBoards.length ? ` · ${noteBoards.length} ${noteBoards.length === 1 ? 'whiteboard' : 'whiteboards'}` : ''}</span>
                        <strong>{entry.note.title}</strong>
                        {noteBoards.length > 0 && <div className="note-card-boards"><WhiteboardPreview boardId={noteBoards[0]} height={90} /></div>}
                        <span>{notePreviewText(entry.note.body).slice(0, 130) || (noteBoards.length ? 'A whiteboard inside a note.' : 'An empty page, ready for an idea.')}</span>
                      </button>
                      <div className="note-card-actions">
                        <button className="note-export" onClick={() => downloadMarkdown(entry.note.title, `# ${entry.note.title}${entry.note.subtitle ? `\n\n${entry.note.subtitle}` : ''}\n\n${entry.note.body}`)}>Export .md</button>
                        <button className="note-export" onClick={() => void removeNote(entry.id)}>Delete</button>
                      </div>
                    </article>
                  );
                }
                return (
                  <article className="note-card note-card-scribble" key={`scribble-${entry.id}`}>
                    <button className="note-card-open note-scribble-open" onClick={() => openScribble(entry.board)}>
                      <span className="eyebrow">SCRIBBLE · {new Date(entry.board.updatedAt).toLocaleDateString()} · {entry.board.elementCount} {entry.board.elementCount === 1 ? 'element' : 'elements'}</span>
                      <strong>{entry.board.title || 'Untitled scribble'}</strong>
                      <ScribbleThumbnail board={entry.board} preview={previewIds.has(entry.id)} />
                    </button>
                    <div className="note-card-actions">
                      <button className="note-export" onClick={() => openScribble(entry.board)}>Open whiteboard</button>
                      <button className="note-export" onClick={() => void removeScribble(entry.board)}>Delete</button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <span className="empty-icon"><Icon name="pen" size={24} /></span>
              <h2>A quiet place for your thoughts</h2>
              <p>Start a private note or a scribble. Nothing here is published.</p>
              <div className="note-toolbar-actions note-empty-actions">
                <button className="button button-dark" onClick={openNew}>Write a note <span>↗</span></button>
                <button className="button button-outline" type="button" onClick={() => void createScribble()} disabled={creatingScribble}><Icon name="board" size={16} /> Start a scribble</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

type StudioProject = { id: string; title: string; subtitle: string; body: string; authors: string[]; genre: string; description: string; tagline: string; isbn: string; publishedAt: string | null; priceCents: number; priceInrCents: number; audiobookPriceCents: number | null; audiobookPriceInrCents: number | null; currency: string; status: 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED'; bookId: string | null; unpublishedAt: string | null; reviewNote: string; submittedAt: string | null; reviewedAt: string | null; createdAt: string; updatedAt: string };
type StudioVersionSummary = { id: string; title: string; wordCount: number; reason: string; createdAt: string };

export function BookStudioPage({ onNotify }: { onNotify?: (message: string) => void }) {
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [writing, setWriting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [unpublishingId, setUnpublishingId] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [authors, setAuthors] = useState<string[]>([]);
  const [genre, setGenre] = useState('');
  const [description, setDescription] = useState('');
  const [tagline, setTagline] = useState('');
  const [isbn, setIsbn] = useState('');
  const [publishedAt, setPublishedAt] = useState('');
  const [price, setPrice] = useState('');
  const [priceInr, setPriceInr] = useState('');
  const [audiobookPrice, setAudiobookPrice] = useState('');
  const [audiobookPriceInr, setAudiobookPriceInr] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [versions, setVersions] = useState<StudioVersionSummary[]>([]);
  const [savingVersion, setSavingVersion] = useState(false);
  const [restoringId, setRestoringId] = useState('');
  const activeIdRef = useRef<string | null>(null);
  const centsFromInput = (value: string) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0;
  };
  const priceInputFromCents = (cents: number | null | undefined) => (cents && cents > 0 ? (cents / 100).toString() : '');
  const projectFields = () => ({
    title: title.trim() || 'Untitled book',
    subtitle: subtitle.trim(),
    body,
    authors: authors.map((author) => author.trim()).filter(Boolean),
    genre: genre.trim(),
    description: description.trim(),
    tagline: tagline.trim(),
    isbn: isbn.trim(),
    publishedAt: publishedAt || null,
    priceCents: centsFromInput(price),
    priceInrCents: centsFromInput(priceInr),
    audiobookPriceCents: audiobookPrice.trim() && centsFromInput(audiobookPrice) > 0 ? centsFromInput(audiobookPrice) : null,
    audiobookPriceInrCents: audiobookPriceInr.trim() && centsFromInput(audiobookPriceInr) > 0 ? centsFromInput(audiobookPriceInr) : null,
    currency: 'USD',
  });
  const applyProject = (project: StudioProject) => {
    activeIdRef.current = project.id;
    setTitle(project.title);
    setSubtitle(project.subtitle ?? '');
    setBody(project.body);
    setAuthors(project.authors ?? []);
    setGenre(project.genre ?? '');
    setDescription(project.description ?? '');
    setTagline(project.tagline ?? '');
    setIsbn(project.isbn ?? '');
    setPublishedAt(project.publishedAt ? project.publishedAt.slice(0, 10) : '');
    setPrice(priceInputFromCents(project.priceCents));
    setPriceInr(priceInputFromCents(project.priceInrCents));
    setAudiobookPrice(priceInputFromCents(project.audiobookPriceCents));
    setAudiobookPriceInr(priceInputFromCents(project.audiobookPriceInrCents));
  };
  const resetFields = () => {
    activeIdRef.current = null;
    setTitle('');
    setSubtitle('');
    setBody('');
    setAuthors([]);
    setGenre('');
    setDescription('');
    setTagline('');
    setIsbn('');
    setPublishedAt('');
    setPrice('');
    setPriceInr('');
    setAudiobookPrice('');
    setAudiobookPriceInr('');
    setDetailsError('');
  };
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        let list = await apiJson<StudioProject[]>('/me/studio/projects');
        const localProjects = stored<{ title: string; subtitle?: string; body: string; authors?: string[] }[]>('readsphere-projects', []);
        if (localProjects.length) {
          let migrated = true;
          for (const project of localProjects) {
            try {
              const saved = await apiJson<StudioProject>('/me/studio/projects', { method: 'POST', body: JSON.stringify({ title: project.title, subtitle: project.subtitle ?? '', body: project.body, authors: project.authors ?? [] }) });
              list = [saved, ...list];
            } catch {
              migrated = false;
              break;
            }
          }
          if (migrated) window.localStorage.removeItem('readsphere-projects');
        }
        if (mounted) { setProjects(list); setError(''); }
      } catch (cause: unknown) {
        if (mounted) setError(errorText(cause, 'Could not load your writing projects.'));
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, []);
  const persistProject = async () => {
    if (!title.trim() && !subtitle.trim() && !body.trim() && !authors.length && !description.trim() && !tagline.trim() && !genre.trim() && !isbn.trim() && !price.trim()) return;
    const saved = await apiJson<StudioProject>('/me/studio/projects', {
      method: 'POST',
      body: JSON.stringify({ ...(activeIdRef.current ? { id: activeIdRef.current } : {}), ...projectFields() }),
    });
    activeIdRef.current = saved.id;
    setProjects((current) => [saved, ...current.filter((project) => project.id !== saved.id)]);
    setError('');
  };
  const autosave = useAutoSave(JSON.stringify({ title, subtitle, body, authors, genre, description, tagline, isbn, publishedAt, price, priceInr, audiobookPrice, audiobookPriceInr }), writing, persistProject);
  const saveStatus = autosave.status === 'saving' ? 'Saving…' : autosave.status === 'saved' ? 'Draft saved' : autosave.status === 'error' ? 'Draft not saved' : 'Draft';
  const downloadProjectEpub = async (id: string, fallbackTitle: string) => {
    setExporting(true);
    try {
      const response = await authenticatedFetch(`/me/studio/projects/${encodeURIComponent(id)}/export`);
      if (!response.ok) throw new Error(await responseError(response));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const fileBase = (fallbackTitle || 'book').replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-') || 'book';
      link.href = url;
      link.download = `${fileBase}.epub`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify?.('EPUB downloaded.');
    } catch (cause) {
      const text = errorText(cause, 'Could not export this EPUB.');
      setError(text);
      onNotify?.(text);
    } finally {
      setExporting(false);
    }
  };
  const exportFromEditor = async () => {
    if (!title.trim() || !body.trim()) {
      onNotify?.('Add a title and some text before exporting.');
      return;
    }
    const saved = await autosave.flush();
    if (!saved) {
      onNotify?.('Could not save this draft. Check your connection and try again.');
      return;
    }
    const id = activeIdRef.current;
    if (id) await downloadProjectEpub(id, title);
  };
  const validateBookDetails = () => {
    const authorNames = authors.map((author) => author.trim()).filter(Boolean);
    if (!title.trim() || title.trim() === 'Untitled book') return 'Add a book title.';
    if (!authorNames.length) return 'Add the author name.';
    if (!genre.trim()) return 'Add a genre.';
    if (!description.trim()) return 'Write a description of what the book is about.';
    if (centsFromInput(price) < 1) return 'Set an ebook price in USD of at least 0.01.';
    if (centsFromInput(priceInr) < 1) return 'Set an ebook price in INR of at least 0.01.';
    if (audiobookPrice.trim() && centsFromInput(audiobookPrice) < 1) return 'Set a valid audiobook price in USD or leave it blank.';
    if (audiobookPriceInr.trim() && centsFromInput(audiobookPriceInr) < 1) return 'Set a valid audiobook price in INR or leave it blank.';
    if (Boolean(audiobookPrice.trim()) !== Boolean(audiobookPriceInr.trim())) return 'Set both audiobook prices (USD and INR), or leave both blank.';
    if (!body.trim()) return 'Write some text in the manuscript.';
    return '';
  };
  const startNew = () => { resetFields(); setWriting(true); };
  const openProject = (project: StudioProject) => {
    applyProject(project); setWriting(true);
  };
  const saveDraftAndClose = async () => {
    const saved = await autosave.flush();
    if (!saved) {
      const text = 'Could not save this draft. Check your connection and try again.';
      setError(text); onNotify?.(text);
      return;
    }
    autosave.cancel();
    setWriting(false);
    resetFields();
  };
  const openDetailsFromEditor = async () => {
    if (!title.trim() || !body.trim()) {
      onNotify?.('Add a title and some text before publishing.');
      return;
    }
    const saved = await autosave.flush();
    if (!saved) {
      onNotify?.('Could not save this draft. Check your connection and try again.');
      return;
    }
    autosave.cancel();
    setDetailsError('');
    setDetailsOpen(true);
  };
  const openDetailsForProject = (project: StudioProject) => {
    if (!project.title.trim() || project.title.trim() === 'Untitled book' || !project.body.trim()) {
      onNotify?.('Open this draft and add a title and some text before publishing.');
      return;
    }
    applyProject(project);
    setDetailsError('');
    setDetailsOpen(true);
  };
  const submitBookDetails = async (event: FormEvent) => {
    event.preventDefault();
    if (publishing) return;
    const validation = validateBookDetails();
    if (validation) {
      setDetailsError(validation);
      onNotify?.(validation);
      return;
    }
    const id = activeIdRef.current;
    if (!id) {
      setDetailsError('Save the draft before publishing.');
      return;
    }
    setPublishing(true);
    setDetailsError('');
    try {
      await apiJson<StudioProject>('/me/studio/projects', { method: 'POST', body: JSON.stringify({ id, ...projectFields() }) });
      const submitted = await apiJson<StudioProject>(`/me/studio/projects/${encodeURIComponent(id)}/submit`, { method: 'POST' });
      setProjects((current) => [submitted, ...current.filter((project) => project.id !== submitted.id)]);
      setError('');
      setDetailsOpen(false);
      if (writing) {
        setWriting(false);
        resetFields();
      }
      onNotify?.(`“${submitted.title}” is sent for review. An admin checks it and sets the final price before it goes live.`);
    } catch (cause) {
      const text = errorText(cause, 'Could not submit this book.');
      setDetailsError(text);
      setError(text);
      onNotify?.(text);
    } finally {
      setPublishing(false);
    }
  };
  const openHistory = async () => {
    const saved = await autosave.flush();
    const id = activeIdRef.current;
    if (!saved || !id) {
      onNotify?.('Save the draft before you open its history.');
      return;
    }
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const list = await apiJson<StudioVersionSummary[]>(`/me/studio/projects/${encodeURIComponent(id)}/versions`);
      setVersions(list);
    } catch (cause) {
      setHistoryError(errorText(cause, 'Could not load version history.'));
    } finally {
      setHistoryLoading(false);
    }
  };
  const saveVersion = async () => {
    if (savingVersion) return;
    setSavingVersion(true);
    try {
      const saved = await autosave.flush();
      const id = activeIdRef.current;
      if (!saved || !id) throw new Error('Could not save this draft. Check your connection and try again.');
      const list = await apiJson<StudioVersionSummary[]>(`/me/studio/projects/${encodeURIComponent(id)}/versions`, { method: 'POST' });
      setVersions(list);
      setHistoryError('');
      onNotify?.('Version saved.');
    } catch (cause) {
      setHistoryError(errorText(cause, 'Could not save this version.'));
    } finally {
      setSavingVersion(false);
    }
  };
  const restoreVersion = async (versionId: string) => {
    const id = activeIdRef.current;
    if (!id || restoringId) return;
    if (!window.confirm('Restore this version? Your current draft is saved as a version first.')) return;
    setRestoringId(versionId);
    setHistoryError('');
    try {
      const restored = await apiJson<StudioProject>(`/me/studio/projects/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/restore`, { method: 'POST' });
      applyProject(restored);
      setProjects((current) => [restored, ...current.filter((project) => project.id !== restored.id)]);
      setHistoryOpen(false);
      onNotify?.('Version restored.');
    } catch (cause) {
      setHistoryError(errorText(cause, 'Could not restore this version.'));
    } finally {
      setRestoringId('');
    }
  };
  const versionLabel = (reason: string) => reason === 'PUBLISH' ? 'Published' : reason === 'SUBMIT' ? 'Submitted for review' : reason === 'RESTORE' ? 'Restored' : reason === 'MANUAL' ? 'Saved by you' : 'Autosave';
  const statusLabel = (status: StudioProject['status']) => status === 'PUBLISHED' ? 'In store' : status === 'IN_REVIEW' ? 'In review' : 'Draft';
  const removeProject = async (project: StudioProject) => {
    if (!window.confirm('Delete this draft?')) return;
    try {
      await apiJson(`/me/studio/projects/${encodeURIComponent(project.id)}`, { method: 'DELETE' });
      setProjects((current) => current.filter((item) => item.id !== project.id));
      setError('');
    } catch (cause) {
      setError(errorText(cause, 'Could not delete this draft.'));
    }
  };
  const unpublishProject = async (project: StudioProject) => {
    if (unpublishingId) return;
    const confirmed = window.confirm(`Unpublish “${project.title}” from the store? Readers who already bought it keep it in their library.`);
    if (!confirmed) return;
    setUnpublishingId(project.id);
    try {
      const updated = await apiJson<StudioProject>(`/me/studio/projects/${encodeURIComponent(project.id)}/unpublish`, { method: 'POST' });
      setProjects((current) => current.map((item) => item.id === updated.id ? updated : item));
      setError('');
      onNotify?.(`“${project.title}” is removed from the store. Readers who bought it still have it.`);
    } catch (cause) {
      const text = errorText(cause, 'Could not unpublish this book.');
      setError(text);
      onNotify?.(text);
    } finally {
      setUnpublishingId('');
    }
  };
  return <div className="listing-page feature-page"><PageIntro label="EPUB BOOK STUDIO" title="Book Studio" description="Write your book in EPUB format. Add the book details and submit it for admin review. An admin sets the final price and publishes it to the store." />
    {error && <p className="login-error" role="alert">{error}</p>}
    {writing ? <RichEditor title={title} subtitle={subtitle} body={body} authors={authors} setTitle={setTitle} setSubtitle={setSubtitle} setBody={setBody} setAuthors={setAuthors} saveStatus={saveStatus} epubMode titlePlaceholder="Book title" subtitlePlaceholder="Add a subtitle (optional)..." bodyPlaceholder="Chapter 1" secondaryLabel="Save draft" onSecondary={() => { void saveDraftAndClose(); }} onCancel={() => { void saveDraftAndClose(); }} onDetails={() => { void openDetailsFromEditor(); }} onContinue={(event) => { event.preventDefault(); void openDetailsFromEditor(); }} onExport={() => { void exportFromEditor(); }} onHistory={() => { void openHistory(); }} exportLabel="Export EPUB" continueLabel="Submit for review" /> : loading ? <p>Loading your writing projects…</p> : <><div className="feature-toolbar"><span>{projects.length} writing {projects.length === 1 ? 'project' : 'projects'}</span><button className="button button-dark" onClick={startNew}><Icon name="plus" size={16} /> Start a book</button></div>{projects.length ? <div className="note-grid">{projects.map((project, index) => <article className="studio-project" key={project.id}><span className="eyebrow">EPUB · {project.unpublishedAt ? 'Unpublished' : statusLabel(project.status)}</span><BookCover book={books[index % books.length]} /><h3>{project.title}</h3><span>{project.body.split(/\s+/).filter(Boolean).length} words · {new Date(project.updatedAt).toLocaleDateString()}</span>{project.authors?.length ? <span>By {project.authors.join(', ')}</span> : null}<span className="studio-meta-line">EPUB · {project.priceCents > 0 || project.priceInrCents > 0 ? formatDualMoney(project.priceCents, project.priceInrCents) : 'Price not set'} · {project.genre || 'Genre not set'}{project.description ? '' : ' · Details needed'}</span>{project.reviewNote && <span className="studio-review-note">Admin note: {project.reviewNote}</span>}<div className="studio-actions"><button className="note-export" onClick={() => openProject(project)}>{project.status === 'PUBLISHED' ? 'Edit book' : 'Continue writing'}</button>{project.status === 'DRAFT' ? <button className="note-export studio-publish" disabled={publishing} onClick={() => openDetailsForProject(project)}>{publishing ? 'Submitting…' : 'Submit for review'}</button> : <>{project.status === 'PUBLISHED' && !project.unpublishedAt ? <Link className="note-export" to={`/book/${project.bookId}`}>View in store ↗</Link> : null}{project.status === 'IN_REVIEW' ? <span className="note-export studio-in-review">Waiting for review</span> : <button className="note-export" disabled={publishing} onClick={() => openDetailsForProject(project)}>{publishing ? 'Submitting…' : project.unpublishedAt ? 'Send for review again' : project.status === 'PUBLISHED' ? 'Submit changes' : 'Submit for review'}</button>}{project.bookId && !project.unpublishedAt ? <button className="note-export" disabled={unpublishingId === project.id} onClick={() => { void unpublishProject(project); }}>{unpublishingId === project.id ? 'Unpublishing…' : 'Unpublish'}</button> : null}</>}<button className="note-export" disabled={exporting} onClick={() => { void downloadProjectEpub(project.id, project.title); }}>{exporting ? 'Preparing EPUB…' : 'Export EPUB'}</button>{project.status !== 'PUBLISHED' && !project.bookId && <button className="note-export" onClick={() => void removeProject(project)}>Delete</button>}</div></article>)}</div> : <div className="studio-empty"><span className="studio-decoration"><Icon name="book" size={32} /></span><h2>There is a book in you.</h2><p>Start an EPUB manuscript. Your draft saves as you write. Fill in the book details and price before you publish it to the store.</p><button className="button button-dark" onClick={startNew}>Start your first draft <span>↗</span></button></div>}</>}
    {detailsOpen && <div className="studio-details-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !publishing) setDetailsOpen(false); }}>
      <section className="studio-details-dialog" role="dialog" aria-modal="true" aria-labelledby="studio-details-title">
        <div className="studio-details-head">
          <div>
            <span className="eyebrow">EPUB BOOK DETAILS</span>
            <h2 id="studio-details-title">Tell readers about your book</h2>
            <p>Fill in every detail before you submit. An admin checks the book and sets the final price before it goes live.</p>
          </div>
          <button type="button" className="studio-details-close" aria-label="Close book details" disabled={publishing} onClick={() => setDetailsOpen(false)}>×</button>
        </div>
        <form className="studio-details-form" onSubmit={(event) => void submitBookDetails(event)}>
          <datalist id="studio-genre-list">
            <option value="Literary fiction" /><option value="Fantasy" /><option value="Science fiction" /><option value="Mystery" /><option value="Thriller" /><option value="Romance" /><option value="Historical fiction" /><option value="Horror" /><option value="Poetry" /><option value="Biography" /><option value="Self-help" /><option value="Business" /><option value="Non-fiction" /><option value="Children" />
          </datalist>
          <div className="studio-details-grid">
            <label>Title <span>*</span><input required maxLength={300} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Book title" /></label>
            <label>Author <span>*</span><input required maxLength={200} value={authors.join(', ')} onChange={(event) => setAuthors(event.target.value.split(',').map((value) => value.trimStart()))} placeholder="Author name" /></label>
            <label>Genre <span>*</span><input list="studio-genre-list" required maxLength={100} value={genre} onChange={(event) => setGenre(event.target.value)} placeholder="Fiction, Poetry, Business..." /></label>
            <label>Subtitle<input maxLength={250} value={subtitle} onChange={(event) => setSubtitle(event.target.value)} placeholder="Optional subtitle" /></label>
            <label className="studio-details-full">Short tagline<input maxLength={250} value={tagline} onChange={(event) => setTagline(event.target.value)} placeholder="One line that sells the book" /></label>
            <label className="studio-details-full">Description <span>*</span><textarea required rows={4} maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What is the book about?" /></label>
            <label>ISBN<input maxLength={40} value={isbn} onChange={(event) => setIsbn(event.target.value)} placeholder="Optional" /></label>
            <label>Publication date<input type="date" value={publishedAt} onChange={(event) => setPublishedAt(event.target.value)} /></label>
            <label>Ebook price (USD) <span>*</span><input type="number" required min="0.01" max="999999" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="9.99" /></label>
            <label>Ebook price (INR) <span>*</span><input type="number" required min="0.01" max="999999" step="0.01" value={priceInr} onChange={(event) => setPriceInr(event.target.value)} placeholder="829.00" /></label>
            <label>Audiobook price (USD)<input type="number" min="0.01" max="999999" step="0.01" value={audiobookPrice} onChange={(event) => setAudiobookPrice(event.target.value)} placeholder="Leave blank if there is no audiobook" /></label>
            <label>Audiobook price (INR)<input type="number" min="0.01" max="999999" step="0.01" value={audiobookPriceInr} onChange={(event) => setAudiobookPriceInr(event.target.value)} placeholder="Leave blank if there is no audiobook" /><small>Optional. Set both audiobook prices or leave both blank.</small></label>
          </div>
          <p className="studio-epub-ready">▤ An admin turns your manuscript into a real <strong>.epub</strong> file and publishes it to the store with the prices you set, or with the admin's final price.</p>
          {detailsError && <p className="studio-details-error" role="alert">{detailsError}</p>}
          <div className="studio-details-actions">
            <button type="button" className="button button-outline" disabled={publishing} onClick={() => setDetailsOpen(false)}>Cancel</button>
            <button type="submit" className="button button-dark" disabled={publishing}>{publishing ? 'Submitting…' : 'Submit for review'}</button>
          </div>
        </form>
      </section>
    </div>}
    {historyOpen && <div className="studio-details-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingVersion && !restoringId) setHistoryOpen(false); }}>
      <section className="studio-details-dialog studio-history-dialog" role="dialog" aria-modal="true" aria-labelledby="studio-history-title">
        <div className="studio-details-head">
          <div>
            <span className="eyebrow">VERSION HISTORY</span>
            <h2 id="studio-history-title">Earlier drafts</h2>
            <p>Autosaves keep a checkpoint about every 10 minutes. Restoring a version saves your current draft first.</p>
          </div>
          <button type="button" className="studio-details-close" aria-label="Close version history" disabled={Boolean(restoringId)} onClick={() => setHistoryOpen(false)}>×</button>
        </div>
        <div className="studio-history-actions">
          <button type="button" className="button button-outline" disabled={savingVersion} onClick={() => void saveVersion()}>{savingVersion ? 'Saving…' : 'Save a version now'}</button>
        </div>
        {historyError && <p className="studio-details-error" role="alert">{historyError}</p>}
        {historyLoading ? <p className="studio-history-empty">Loading versions…</p> : versions.length ? <ul className="studio-history-list">{versions.map((version) => <li key={version.id}>
          <div>
            <strong>{version.title || 'Untitled book'}</strong>
            <span>{versionLabel(version.reason)} · {version.wordCount} words · {new Date(version.createdAt).toLocaleString()}</span>
          </div>
          <button type="button" className="note-export" disabled={Boolean(restoringId)} onClick={() => void restoreVersion(version.id)}>{restoringId === version.id ? 'Restoring…' : 'Restore'}</button>
        </li>)}</ul> : <p className="studio-history-empty">No versions yet. Save a version now to keep a checkpoint.</p>}
      </section>
    </div>}
  </div>;
}

export function RequestsPage() {
  const [requests, setRequests] = useState<{ id: string; title: string; author: string; createdAt: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<{ id: string; title: string; author: string; createdAt: string }[]>('/me/requests')
      .then((list) => { if (active) { setRequests(list); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your requests.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    try {
      const created = await apiJson<{ id: string; title: string; author: string; createdAt: string }>('/me/requests', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), author: author.trim() }),
      });
      setRequests((current) => [created, ...current]);
      setTitle('');
      setAuthor('');
      setError('');
    } catch (cause) {
      setError(errorText(cause, 'Could not send your request.'));
    }
  };
  return <div className="listing-page feature-page"><PageIntro label="CAN'T FIND THE RIGHT BOOK?" title="Request a book" description="Tell us what you would love to read next." />
    {error && <p className="login-error" role="alert">{error}</p>}
    <form className="inline-form request-form" onSubmit={(event) => void submit(event)}><label>Book title<input required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="The title you're looking for" /></label><label>Author<input value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Author (optional)" /></label><button className="button button-dark" type="submit">Send request <span>↗</span></button></form>
    <div className="request-list"><SectionMini title="Your requests" /><p>Requests are sent to the catalog team for review.</p>{loading ? <p>Loading your requests…</p> : requests.map((request) => <div className="request-item" key={request.id}><span className="request-status">SUBMITTED</span><strong>{request.title}</strong><span>{request.author || 'Author not specified'}</span></div>)}</div>
  </div>;
}

function SectionMini({ title }: { title: string }) { return <h2 className="mini-heading">{title}</h2>; }

export function ProfilePage() {
  const [profile, setProfile] = useState({ name: 'Reader', bio: '', email: '' });
  const [profileError, setProfileError] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<{ id: string; email: string; role: string; profile: { name: string | null; bio: string | null } | null }>('/me/profile')
      .then((result) => {
        if (!active) return;
        setProfile({ name: result.profile?.name ?? '', bio: result.profile?.bio ?? '', email: result.email });
        setProfileError('');
      })
      .catch((cause: unknown) => { if (active) setProfileError(errorText(cause, 'Could not load your profile.')); });
    return () => { active = false; };
  }, []);
  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const result = await apiJson<{ id: string; email: string; role: string; profile: { name: string | null; bio: string | null } | null }>('/me/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name: profile.name, bio: profile.bio }),
      });
      setProfile({ name: result.profile?.name ?? '', bio: result.profile?.bio ?? '', email: result.email });
      setSaved(true);
      setEditing(false);
      setProfileError('');
    } catch (cause) {
      setProfileError(errorText(cause, 'Could not save your profile.'));
    }
  };
  const [saved, setSaved] = useState(false);
  const [activeTab, setActiveTab] = useState<'Posts' | 'Likes' | 'Comments' | 'Subscribers'>('Posts');
  const [editing, setEditing] = useState(false);
  const [activity, setActivity] = useState<ApiActivity>({ posts: [], liked: [], comments: [], followers: 0, following: 0 });
  const [activityError, setActivityError] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<ApiActivity>('/space/me/activity')
      .then((result) => { if (active) { setActivity(result); setActivityError(''); } })
      .catch((cause: unknown) => { if (active) setActivityError(errorText(cause, 'Could not load your activity.')); });
    return () => { active = false; };
  }, []);
  const ownPosts = activity.posts;
  const likedArticles = activity.liked;
  const ownComments = activity.comments;
  const activityCounts = {
    posts: ownPosts.length,
    likes: likedArticles.length,
    comments: ownComments.length,
    subscribers: activity.followers,
  };
  const tabItems = ['Posts', 'Likes', 'Comments', 'Subscribers'] as const;
  const deletePost = async (article: ApiArticle) => {
    if (!window.confirm(`Delete "${article.title}"? This will also remove its comments.`)) return;
    try {
      await apiJson(`/space/articles/${encodeURIComponent(article.id)}`, { method: 'DELETE' });
      setActivity((current) => ({
        ...current,
        posts: current.posts.filter((item) => item.id !== article.id),
        liked: current.liked.filter((item) => item.id !== article.id),
      }));
      setActivityError('');
    } catch (cause) {
      setActivityError(errorText(cause, 'Could not delete the post.'));
    }
  };
  const deleteComment = async (comment: ApiActivity['comments'][number]) => {
    if (!window.confirm('Delete this comment?')) return;
    try {
      if (comment.kind === 'ARTICLE' && comment.article) {
        await apiJson(`/space/articles/${encodeURIComponent(comment.article.id)}/comments/${encodeURIComponent(comment.id)}`, { method: 'DELETE' });
      } else if (comment.bookId) {
        await apiJson(`/books/${encodeURIComponent(comment.bookId)}/comments/${encodeURIComponent(comment.id)}`, { method: 'DELETE' });
      }
      setActivity((current) => ({ ...current, comments: current.comments.filter((item) => !(item.id === comment.id && item.kind === comment.kind)) }));
      setActivityError('');
    } catch (cause) {
      setActivityError(errorText(cause, 'Could not delete the comment.'));
    }
  };
  const renderArticleList = (items: ApiArticle[], emptyTitle: string, emptyBody: string) => items.length
    ? <div className="profile-activity-list">{items.map((article) => <article className="profile-activity-card" key={article.id}>
      <span className="eyebrow">{article.category.toUpperCase()} · BY {article.author.name.toUpperCase()}</span>
      <h3>{article.title}</h3>
      {article.subtitle && <p className="profile-activity-subtitle">{article.subtitle}</p>}
      <p>{article.body.slice(0, 220)}{article.body.length > 220 ? '…' : ''}</p>
      <span className="profile-activity-meta">{article.commentCount} comments · {article.likeCount} likes</span>
      {activeTab === 'Posts' && article.mine && <button className="profile-delete-button" type="button" onClick={() => void deletePost(article)}>Delete post</button>}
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
    {profileError && <p className="login-error" role="alert">{profileError}</p>}
    {activityError && <p className="login-error" role="alert">{activityError}</p>}
    {editing && <form className="profile-form profile-edit-form" onSubmit={(event) => void saveProfile(event)}>
      <label>Display name<input value={profile.name} onChange={(event) => { setProfile({ ...profile, name: event.target.value }); setSaved(false); }} /></label>
      <label>Email address<input type="email" readOnly value={profile.email} /></label>
      <label>About you<textarea value={profile.bio} onChange={(event) => { setProfile({ ...profile, bio: event.target.value }); setSaved(false); }} placeholder="What do you love to read?" /></label>
      <button className="button button-dark" type="submit">Save profile</button>{saved && <span className="form-success">Saved to your account.</span>}
    </form>}
    <section className="profile-activity">
      <div className="profile-tabs" role="tablist" aria-label="Profile activity">{tabItems.map((tab) => <button key={tab} role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? 'active' : ''} onClick={() => setActiveTab(tab)}>{tab}<span>{tab === 'Subscribers' && !activity.followers ? '—' : activityCounts[tab.toLowerCase() as keyof typeof activityCounts]}</span></button>)}</div>
      {activeTab === 'Posts' && renderArticleList(ownPosts, 'Your posts will show up here', 'Publish an article in Space and it will appear on your profile.')}
      {activeTab === 'Likes' && renderArticleList(likedArticles, 'No liked posts yet', 'When you like a post in Space, you can find it here.')}
      {activeTab === 'Comments' && (ownComments.length
        ? <div className="profile-activity-list">{ownComments.map((comment) => <article className="profile-comment-card" key={`${comment.kind}-${comment.id}`}><span className="eyebrow">{comment.kind === 'ARTICLE' ? 'COMMENTED ON' : 'BOOK COMMENT'}</span><h3>{comment.article?.title ?? books.find((book) => book.id === comment.bookId)?.title ?? 'Book'}</h3><blockquote>{comment.body}</blockquote><time>{new Date(comment.createdAt).toLocaleDateString()}</time><button className="profile-delete-button" type="button" onClick={() => void deleteComment(comment)}>Delete comment</button></article>)}</div>
        : <div className="profile-empty"><h3>Your comments will show up here</h3><p>Join the conversation on a Space article to see your comments in this list.</p></div>)}
      {activeTab === 'Subscribers' && (activity.followers
        ? <div className="profile-empty"><h3>{activity.followers} {activity.followers === 1 ? 'follower' : 'followers'}</h3><p>You follow {activity.following} {activity.following === 1 ? 'author' : 'authors'}.</p></div>
        : <div className="profile-empty"><h3>No followers yet</h3><p>When readers follow you, the count will appear here.</p></div>)}
    </section>
  </div>;
}

type ReminderSettings = { enabled: boolean; hour: number; utcOffset: number; lastSentAt: string | null; expiryReminders: boolean };

export function SettingsPage({ darkMode, onDarkModeChange }: { darkMode: boolean; onDarkModeChange: (enabled: boolean) => void }) {
  const [enabled, setEnabled] = useState(() => stored('readsphere-settings', { analytics: false, largeText: false }));
  const [reminder, setReminder] = useState<ReminderSettings | null>(null);
  const [reminderNotice, setReminderNotice] = useState('');
  const [reminderError, setReminderError] = useState('');
  const [reminderBusy, setReminderBusy] = useState(false);
  const [pushKey, setPushKey] = useState<string | null>(null);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  useEffect(() => {
    let active = true;
    apiJson<ReminderSettings>('/me/reminder')
      .then((result) => { if (active) { setReminder(result); setReminderError(''); } })
      .catch((cause: unknown) => { if (active) setReminderError(errorText(cause, 'Could not load reminder settings.')); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!browserSupportsPush()) return;
    let active = true;
    apiJson<{ publicKey: string | null }>('/me/reminder/push')
      .then(async (result) => {
        if (!active || !result.publicKey) return;
        setPushKey(result.publicKey);
        const existing = await currentPushSubscription();
        if (!active) return;
        setPushSupported(true);
        setPushSubscribed(Boolean(existing));
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const toggle = (key: keyof typeof enabled) => { const next = { ...enabled, [key]: !enabled[key] }; setEnabled(next); save('readsphere-settings', next); };
  const saveReminder = async (patch: Partial<Pick<ReminderSettings, 'enabled' | 'hour' | 'expiryReminders'>>) => {
    if (!reminder) return;
    const previous = reminder;
    const next = { enabled: reminder.enabled, hour: reminder.hour, utcOffset: new Date().getTimezoneOffset(), expiryReminders: reminder.expiryReminders, ...patch };
    setReminder({ ...reminder, ...next });
    setReminderBusy(true);
    setReminderNotice('');
    setReminderError('');
    try {
      const saved = await apiJson<ReminderSettings>('/me/reminder', { method: 'PUT', body: JSON.stringify(next) });
      setReminder(saved);
      setReminderNotice(saved.enabled ? 'Reminder saved.' : 'Reminders turned off.');
    } catch (cause) {
      setReminder(previous);
      setReminderError(errorText(cause, 'Could not save reminder settings.'));
    } finally {
      setReminderBusy(false);
    }
  };
  const sendTestReminder = async () => {
    setReminderBusy(true);
    setReminderNotice('');
    setReminderError('');
    try {
      const result = await apiJson<{ sent: boolean; message: string }>('/me/reminder/test', { method: 'POST' });
      setReminderNotice(result.message);
    } catch (cause) {
      setReminderError(errorText(cause, 'Could not send the test reminder.'));
    } finally {
      setReminderBusy(false);
    }
  };
  const togglePush = async () => {
    setReminderBusy(true);
    setReminderNotice('');
    setReminderError('');
    try {
      if (pushSubscribed) {
        await unsubscribeFromPush();
        setPushSubscribed(false);
        setReminderNotice('Browser push reminders turned off.');
      } else {
        if (!pushKey) return;
        await subscribeToPush(pushKey);
        setPushSubscribed(true);
        setReminderNotice('Browser push reminders turned on.');
      }
    } catch (cause) {
      setReminderError(errorText(cause, 'Could not update browser push reminders.'));
    } finally {
      setReminderBusy(false);
    }
  };
  return <div className="listing-page feature-page"><PageIntro label="MAKE IT YOURS" title="Settings" description="Reading preferences, payouts and account security." /><DemoLabel />
    <div className="settings-list"><SettingToggle title="Dark mode" description="Use a darker color scheme throughout the app." enabled={darkMode} onToggle={() => onDarkModeChange(!darkMode)} />
      <div className="setting-row"><div><strong>Reading reminders</strong><span>Get one email a day when you have not logged any reading yet.</span></div><button className={`toggle ${reminder?.enabled ? 'on' : ''}`} role="switch" aria-checked={Boolean(reminder?.enabled)} aria-label="Reading reminders" disabled={!reminder || reminderBusy} onClick={() => void saveReminder({ enabled: !(reminder?.enabled ?? false) })}><i /></button></div>
      {reminder?.enabled && <div className="reminder-options"><label>Send reminder at<select value={reminder.hour} disabled={reminderBusy} onChange={(event) => void saveReminder({ hour: Number(event.target.value) })}>{[6, 8, 12, 18, 20].map((hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}</select></label><small>Uses your device time zone. The server emails you and sends a browser notification when the hour arrives and you have not read yet.</small>{pushSupported && <button type="button" className="quiet-text-button" disabled={reminderBusy} onClick={() => void togglePush()}>{pushSubscribed ? 'Turn off browser push' : 'Enable browser push'}</button>}<button type="button" className="quiet-text-button" disabled={reminderBusy} onClick={() => void sendTestReminder()}>Send test reminder</button></div>}
      <div className="setting-row"><div><strong>Expiry reminders</strong><span>Get an email before a rental or membership ends, with a link to extend it.</span></div><button className={`toggle ${Boolean(reminder?.expiryReminders ?? true) ? 'on' : ''}`} role="switch" aria-checked={Boolean(reminder?.expiryReminders ?? true)} aria-label="Expiry reminders" disabled={!reminder || reminderBusy} onClick={() => void saveReminder({ expiryReminders: !(reminder?.expiryReminders ?? true) })}><i /></button></div>
      {reminderNotice && <p className="form-success" role="status">{reminderNotice}</p>}
      {reminderError && <p className="login-error" role="alert">{reminderError}</p>}
      <SettingToggle title="Larger reading text" description="Use a larger default size in the reader." enabled={enabled.largeText} onToggle={() => toggle('largeText')} /><SettingToggle title="Share anonymous usage data" description="Help improve the app. No reading content is shared." enabled={enabled.analytics} onToggle={() => toggle('analytics')} /><AccountSecurityCard /><PayoutSettingsCard /><ExportDataCard /><DeleteAccountCard /></div>
    <p className="legal-links"><Link to="/support">Support</Link> · <Link to="/privacy">Privacy policy</Link> · <Link to="/terms">Terms of service</Link></p>
  </div>;
}

export function VerifyEmailPage() {
  const location = useLocation();
  const token = new URLSearchParams(location.search).get('token') ?? '';
  const [status, setStatus] = useState<'busy' | 'done' | 'error'>(token ? 'busy' : 'error');
  const [message, setMessage] = useState(token ? 'Verifying your email address…' : 'This verification link is missing a token.');
  const started = useRef(false);
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    fetch(`${import.meta.env.VITE_API_URL || ''}/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(await responseError(response));
        const result = await response.json() as { message?: string };
        setStatus('done');
        setMessage(result.message || 'Your email address is verified.');
      })
      .catch((cause: unknown) => {
        setStatus('error');
        setMessage(errorText(cause, 'This verification link is invalid or has expired.'));
      });
  }, [token]);
  return <main className="login-screen">
    <Link className="brand login-brand" to="/" aria-label="ReadSphere"><span className="brand-mark"><Icon name="book" size={22} /></span><span className="brand-name">readsphere<span>.</span></span></Link>
    <div className="login-content">
      <div className="login-copy"><span className="eyebrow">EMAIL VERIFICATION</span><h1>{status === 'done' ? 'Email verified.' : status === 'error' ? 'Could not verify email.' : 'Checking your link…'}</h1><p>{message}</p></div>
      <div className="auth-preview"><div className="auth-methods">
        {status === 'error' && <p className="login-error" role="alert">{message}</p>}
        {status === 'done' && <p className="form-success" role="status">{message}</p>}
        <Link className="button button-dark" to="/">Continue to ReadSphere <span>↗</span></Link>
        <Link className="auth-switch" to="/settings">Account security settings</Link>
      </div></div>
    </div>
  </main>;
}

export function ResetPasswordPage() {
  const location = useLocation();
  const token = new URLSearchParams(location.search).get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (password !== confirm) { setError('The passwords do not match.'); return; }
    setBusy(true);
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || ''}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as { message?: string };
      setDone(result.message || 'Your password was changed. Sign in with the new password.');
      setPassword('');
      setConfirm('');
    } catch (cause) {
      setError(errorText(cause, 'Could not reset your password.'));
    } finally {
      setBusy(false);
    }
  };
  return <main className="login-screen">
    <Link className="brand login-brand" to="/" aria-label="ReadSphere"><span className="brand-mark"><Icon name="book" size={22} /></span><span className="brand-name">readsphere<span>.</span></span></Link>
    <div className="login-content">
      <div className="login-copy"><span className="eyebrow">PASSWORD RESET</span><h1>{done ? 'Password changed.' : 'Choose a new password.'}</h1><p>{done || 'Use at least 10 characters. Other signed-in devices will be signed out.'}</p></div>
      <div className="auth-preview"><div className="auth-methods">
        {done ? <>
          <p className="form-success" role="status">{done}</p>
          <Link className="button button-dark" to="/login">Sign in <span>↗</span></Link>
        </> : !token ? <p className="login-error" role="alert">This reset link is missing a token.</p> : <form onSubmit={(event) => void submit(event)}>
          <label>New password<input required type="password" minLength={10} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" /></label>
          <label>Confirm password<input required type="password" minLength={10} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Repeat the password" /></label>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button className="button button-dark" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Change password'} <span>↗</span></button>
          <Link className="auth-switch" to="/login">Back to sign in</Link>
        </form>}
      </div></div>
    </div>
  </main>;
}

function AccountSecurityCard() {
  const [profile, setProfile] = useState<{ email: string; emailVerified: boolean; twoFactorEnabled: boolean; hasPassword: boolean } | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [disableCode, setDisableCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<{ email: string; emailVerified?: boolean; twoFactorEnabled?: boolean; hasPassword?: boolean }>('/me/profile')
      .then((result) => {
        if (!active) return;
        setProfile({
          email: result.email,
          emailVerified: Boolean(result.emailVerified),
          twoFactorEnabled: Boolean(result.twoFactorEnabled),
          hasPassword: Boolean(result.hasPassword),
        });
      })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load account security.')); });
    return () => { active = false; };
  }, []);
  const resend = async () => {
    setBusy('resend'); setStatus(''); setError('');
    try {
      const result = await apiJson<{ message?: string }>('/auth/verify-email/resend', { method: 'POST' });
      setStatus(result.message || 'We sent a new verification link.');
    } catch (cause) {
      setError(errorText(cause, 'Could not send the verification email.'));
    } finally { setBusy(''); }
  };
  const startSetup = async () => {
    setBusy('setup'); setStatus(''); setError(''); setBackupCodes([]);
    try {
      const result = await apiJson<{ secret: string; otpauthUrl: string }>('/auth/2fa/setup', { method: 'POST' });
      setSetup(result);
    } catch (cause) {
      setError(errorText(cause, 'Could not start two-factor setup.'));
    } finally { setBusy(''); }
  };
  const enable = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('enable'); setStatus(''); setError('');
    try {
      const result = await apiJson<{ backupCodes: string[] }>('/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) });
      setBackupCodes(result.backupCodes ?? []);
      setSetup(null); setCode('');
      setProfile((current) => current ? { ...current, twoFactorEnabled: true } : current);
      setStatus('Two-factor authentication is on. Save your backup codes in a safe place.');
    } catch (cause) {
      setError(errorText(cause, 'Could not turn on two-factor authentication.'));
    } finally { setBusy(''); }
  };
  const disable = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('disable'); setStatus(''); setError('');
    try {
      await apiJson('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ code: disableCode }) });
      setProfile((current) => current ? { ...current, twoFactorEnabled: false } : current);
      setDisableCode(''); setBackupCodes([]);
      setStatus('Two-factor authentication is off.');
    } catch (cause) {
      setError(errorText(cause, 'Could not turn off two-factor authentication.'));
    } finally { setBusy(''); }
  };
  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    setStatus(''); setError('');
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }
    setBusy('password');
    try {
      const result = await apiJson<{ message?: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          ...(profile?.hasPassword ? { currentPassword } : {}),
          newPassword,
          refreshToken: window.sessionStorage.getItem('readsphere-refresh-token') ?? undefined,
        }),
      });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      setStatus(result.message || 'Your password was changed. Other devices were signed out.');
    } catch (cause) {
      setError(errorText(cause, 'Could not change your password.'));
    } finally { setBusy(''); }
  };
  return <div className="security-card account-security-card">
    <span className="eyebrow">ACCOUNT SECURITY</span>
    <h3>Email verification and two-factor authentication</h3>
    {profile && <p>Signed in as <strong>{profile.email}</strong>. {profile.emailVerified ? 'Your email address is verified.' : 'Verify your email address before you buy, rent, or subscribe.'}</p>}
    {profile && !profile.emailVerified && <button type="button" className="button button-dark" disabled={Boolean(busy)} onClick={() => void resend()}>{busy === 'resend' ? 'Sending…' : 'Resend verification email'}</button>}
    {profile?.twoFactorEnabled ? <form className="profile-form" onSubmit={(event) => void disable(event)}>
      <p>Two-factor authentication is on for this account.</p>
      <label>Authenticator or backup code<input required value={disableCode} onChange={(event) => setDisableCode(event.target.value)} placeholder="123456 or backup code" autoComplete="one-time-code" /></label>
      <button className="button button-outline" type="submit" disabled={Boolean(busy)}>{busy === 'disable' ? 'Checking…' : 'Turn off two-factor'}</button>
    </form> : profile && !setup ? <button type="button" className="button button-dark" disabled={Boolean(busy)} onClick={() => void startSetup()}>{busy === 'setup' ? 'Preparing…' : 'Set up two-factor authentication'}</button> : null}
    {setup && <form className="profile-form" onSubmit={(event) => void enable(event)}>
      <p>Add this secret to your authenticator app, then enter the 6-digit code.</p>
      <p><strong>{setup.secret}</strong></p>
      <p className="payout-field-note"><a href={setup.otpauthUrl}>Open in your authenticator app</a></p>
      <label>Authentication code<input required value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456" inputMode="numeric" autoComplete="one-time-code" /></label>
      <div className="payout-form-actions"><button className="button button-dark" type="submit" disabled={Boolean(busy)}>{busy === 'enable' ? 'Checking…' : 'Turn on two-factor'}</button><button type="button" className="button button-outline" onClick={() => { setSetup(null); setCode(''); }}>Cancel</button></div>
    </form>}
    {backupCodes.length > 0 && <div className="two-factor-backup-codes"><p>Backup codes. Each code works once. Save them now; they are shown only once.</p><ul>{backupCodes.map((backupCode) => <li key={backupCode}><code>{backupCode}</code></li>)}</ul></div>}
    {profile && <form className="profile-form" onSubmit={(event) => void changePassword(event)}>
      <p>Change password</p>
      {profile.hasPassword && <label>Current password<input required type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" /></label>}
      <label>New password<input required type="password" minLength={10} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" placeholder="At least 10 characters" /></label>
      <label>Confirm new password<input required type="password" minLength={10} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" /></label>
      <button className="button button-outline" type="submit" disabled={Boolean(busy)}>{busy === 'password' ? 'Saving…' : 'Change password'}</button>
    </form>}
    {status && <p className="form-success" role="status">{status}</p>}
    {error && <p className="login-error" role="alert">{error}</p>}
  </div>;
}

function ExportDataCard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const download = async () => {
    setBusy(true); setError(''); setStatus('');
    try {
      const data = await apiJson<Record<string, unknown>>('/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `readsphere-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus('Your data file was downloaded.');
    } catch (cause) {
      setError(errorText(cause, 'Could not export your data.'));
    } finally {
      setBusy(false);
    }
  };
  return <div className="security-card account-security-card">
    <span className="eyebrow">EXPORT DATA</span>
    <h3>Download a copy of your data</h3>
    <p>Get one JSON file with your profile, reading data, posts, notes, boards, messages, purchases and writing. Passwords, two-factor secrets and payout keys are never included.</p>
    <button className="button button-outline" type="button" disabled={busy} onClick={() => void download()}>{busy ? 'Preparing…' : 'Download my data'}</button>
    {status && <p className="form-success" role="status">{status}</p>}
    {error && <p className="login-error" role="alert">{error}</p>}
  </div>;
}

function DeleteAccountCard() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<{ email: string; twoFactorEnabled: boolean; hasPassword: boolean } | null>(null);
  const [confirmEmail, setConfirmEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<{ email: string; twoFactorEnabled?: boolean; hasPassword?: boolean }>('/me/profile')
      .then((result) => {
        if (!active) return;
        setProfile({
          email: result.email,
          twoFactorEnabled: Boolean(result.twoFactorEnabled),
          hasPassword: Boolean(result.hasPassword),
        });
      })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your account.')); });
    return () => { active = false; };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await apiJson<{ success: boolean }>('/auth/account', {
        method: 'DELETE',
        body: JSON.stringify({
          confirmEmail,
          ...(profile?.hasPassword ? { password } : {}),
          ...(profile?.twoFactorEnabled ? { code } : {}),
        }),
      });
      window.sessionStorage.removeItem('readsphere-access-token');
      window.sessionStorage.removeItem('readsphere-refresh-token');
      navigate('/');
      window.location.reload();
    } catch (cause) {
      setError(errorText(cause, 'Could not delete your account.'));
      setBusy(false);
    }
  };
  return <div className="security-card account-security-card">
    <span className="eyebrow">DELETE ACCOUNT</span>
    <h3>Delete your account and data</h3>
    <p>This removes your profile, library, rentals, posts, drafts, notes, boards, messages, push tokens and uploaded media records. Copies can stay in backups for a limited time. If you have published books in the Store, email support to delete your account so we can handle your books.</p>
    <form className="profile-form" onSubmit={(event) => void submit(event)}>
      <label>Type your email to confirm<input required type="email" value={confirmEmail} onChange={(event) => setConfirmEmail(event.target.value)} autoComplete="off" placeholder={profile?.email ?? 'Your account email'} /></label>
      {profile?.hasPassword && <label>Current password<input required type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></label>}
      {profile?.twoFactorEnabled && <label>Authenticator or backup code<input required value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456 or backup code" autoComplete="one-time-code" /></label>}
      {error && <p className="login-error" role="alert">{error}</p>}
      <button className="button button-outline" type="submit" disabled={busy || !profile}>{busy ? 'Deleting…' : 'Delete my account'}</button>
    </form>
  </div>;
}

type PayoutSettingsResponse = {
  razorpay: {
    connected: boolean;
    accountId: string | null;
    manual: { configured: boolean; keyId: string | null; hasKeySecret: boolean; hasWebhookSecret: boolean };
    connectAvailable: boolean;
  };
  stripe: {
    connected: boolean;
    pending: boolean;
    accountId: string | null;
    manual: { configured: boolean; publishableKey: string | null; hasRestrictedKey: boolean; hasWebhookSecret: boolean };
    connectAvailable: boolean;
  };
};

function PayoutSettingsCard() {
  const location = useLocation();
  const [settings, setSettings] = useState<PayoutSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<'razorpay' | 'stripe' | null>(null);
  const [razorpayForm, setRazorpayForm] = useState({ keyId: '', keySecret: '', webhookSecret: '' });
  const [stripeForm, setStripeForm] = useState({ publishableKey: '', restrictedKey: '', webhookSecret: '' });
  const payoutResult = new URLSearchParams(location.search).get('payout');

  useEffect(() => {
    let active = true;
    apiJson<PayoutSettingsResponse>('/payments/payout/settings')
      .then((result) => {
        if (!active) return;
        setSettings(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(errorText(cause, 'Could not load payout settings.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!payoutResult) return;
    setStatus('');
    setError('');
    if (payoutResult === 'razorpay_connected') {
      setStatus('Razorpay account connected. Readers now pay directly into your account.');
    } else if (payoutResult === 'stripe_connected') {
      setStatus('Stripe account connected. Readers now pay directly into your account.');
    } else if (payoutResult === 'stripe_pending') {
      setError('Stripe onboarding is not finished. Click “Continue Stripe setup” to complete it.');
    } else if (payoutResult === 'razorpay_cancelled') {
      setError('Razorpay connection was cancelled. No changes were saved.');
    } else if (payoutResult === 'razorpay_unavailable' || payoutResult === 'stripe_unavailable') {
      setError('Account connection is not set up on this site. Ask the site admin to configure it, or enter your own credentials.');
    } else if (payoutResult === 'razorpay_failed' || payoutResult === 'stripe_failed') {
      setError('Could not connect your account. Please try again or enter your own credentials.');
    }
  }, [payoutResult]);

  const connect = async (provider: 'razorpay' | 'stripe') => {
    setBusy(`connect-${provider}`);
    setStatus('');
    setError('');
    try {
      const result = await apiJson<{ url: string }>(`/payments/payout/connect/${provider}/start`, { method: 'POST' });
      if (!result.url) throw new Error('The payment provider did not return a connection link.');
      assignExternal(result.url);
    } catch (cause) {
      setError(errorText(cause, `Could not start ${provider === 'razorpay' ? 'Razorpay' : 'Stripe'} connection.`));
      setBusy('');
    }
  };

  const disconnect = async (provider: 'razorpay' | 'stripe') => {
    const label = provider === 'razorpay' ? 'Razorpay' : 'Stripe';
    if (!window.confirm(`Disconnect ${label} and remove its saved credentials?`)) return;
    setBusy(`disconnect-${provider}`);
    setStatus('');
    setError('');
    try {
      const result = await apiJson<PayoutSettingsResponse>(`/payments/payout/${provider}`, { method: 'DELETE' });
      setSettings(result);
      setEditing(null);
      setStatus(`${label} disconnected and saved credentials removed.`);
    } catch (cause) {
      setError(errorText(cause, `Could not disconnect ${label}.`));
    } finally {
      setBusy('');
    }
  };

  const saveRazorpay = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('save-razorpay');
    setStatus('');
    setError('');
    try {
      const result = await apiJson<PayoutSettingsResponse>('/payments/payout/credentials/razorpay', {
        method: 'PUT',
        body: JSON.stringify(razorpayForm),
      });
      setSettings(result);
      setRazorpayForm({ keyId: '', keySecret: '', webhookSecret: '' });
      setEditing(null);
      setStatus('Razorpay credentials saved. Sales now go straight to your Razorpay account.');
    } catch (cause) {
      setError(errorText(cause, 'Could not save Razorpay credentials.'));
    } finally {
      setBusy('');
    }
  };

  const saveStripe = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('save-stripe');
    setStatus('');
    setError('');
    try {
      const result = await apiJson<PayoutSettingsResponse>('/payments/payout/credentials/stripe', {
        method: 'PUT',
        body: JSON.stringify(stripeForm),
      });
      setSettings(result);
      setStripeForm({ publishableKey: '', restrictedKey: '', webhookSecret: '' });
      setEditing(null);
      setStatus('Stripe credentials saved. Sales now go straight to your Stripe account.');
    } catch (cause) {
      setError(errorText(cause, 'Could not save Stripe credentials.'));
    } finally {
      setBusy('');
    }
  };

  const actionsDisabled = Boolean(busy);
  return <div className="security-card payout-card">
    <span className="eyebrow">YOUR PAYOUTS</span>
    <h3>Get paid directly</h3>
    <p>Connect Razorpay or Stripe, or enter your own gateway credentials. Sales of your books and paid articles go straight to your account. Connected accounts keep the ReadSphere 10% fee. With your own credentials, your gateway account receives each sale directly.</p>
    {loading ? <p>Loading payout details…</p> : settings && <div className="payout-provider-grid">
      <section className="payout-provider-card">
        <div className="payout-provider-head">
          <div><span className="eyebrow">RAZORPAY</span><h4>Razorpay</h4></div>
          <span className={`payout-badge ${settings.razorpay.manual.configured || settings.razorpay.connected ? 'connected' : ''}`}>
            {settings.razorpay.manual.configured ? 'Using your own credentials' : settings.razorpay.connected ? 'Connected' : 'Not connected'}
          </span>
        </div>
        {settings.razorpay.manual.configured && <p className="payout-connected-note">Key ID: <strong>{settings.razorpay.manual.keyId}</strong>. Your Razorpay account receives each sale directly.</p>}
        {settings.razorpay.connected && <p className="payout-connected-note">Connected account: <strong>{settings.razorpay.accountId}</strong>. ReadSphere keeps 10% of each sale.</p>}
        {!settings.razorpay.connected && !settings.razorpay.manual.configured && <p className="payout-provider-help">Connect your Razorpay account, or save your own API credentials below.</p>}
        <div className="payout-actions">
          {!settings.razorpay.connected && !settings.razorpay.manual.configured && <button type="button" className="button button-dark" disabled={!settings.razorpay.connectAvailable || actionsDisabled} onClick={() => void connect('razorpay')}>{!settings.razorpay.connectAvailable ? 'Connect unavailable' : busy === 'connect-razorpay' ? 'Opening Razorpay…' : 'Connect Razorpay'}</button>}
          {settings.razorpay.connected && <button type="button" className="button button-dark" disabled={actionsDisabled} onClick={() => void disconnect('razorpay')}>{busy === 'disconnect-razorpay' ? 'Disconnecting…' : 'Disconnect'}</button>}
          <button type="button" className="button button-outline" disabled={actionsDisabled} onClick={() => setEditing(editing === 'razorpay' ? null : 'razorpay')}>{settings.razorpay.manual.configured ? (editing === 'razorpay' ? 'Hide credential form' : 'Replace credentials') : editing === 'razorpay' ? 'Hide credential form' : 'Use your own credentials'}</button>
          {settings.razorpay.manual.configured && <button type="button" className="button button-outline" disabled={actionsDisabled} onClick={() => void disconnect('razorpay')}>{busy === 'disconnect-razorpay' ? 'Removing…' : 'Remove credentials'}</button>}
        </div>
        {!settings.razorpay.connectAvailable && !settings.razorpay.connected && !settings.razorpay.manual.configured && <p className="payout-hint">Account connection is not set up yet. Ask the site admin to configure Razorpay Partner OAuth, or enter your own credentials.</p>}
        {editing === 'razorpay' && <form className="profile-form payout-form" onSubmit={(event) => void saveRazorpay(event)}>
          <label>Key ID<input required value={razorpayForm.keyId} onChange={(event) => { setRazorpayForm({ ...razorpayForm, keyId: event.target.value }); setStatus(''); }} placeholder="rzp_live_... or rzp_test_..." autoComplete="off" /></label>
          <label>Key Secret<input required type="password" value={razorpayForm.keySecret} onChange={(event) => { setRazorpayForm({ ...razorpayForm, keySecret: event.target.value }); setStatus(''); }} placeholder="Your Razorpay Key Secret" autoComplete="new-password" /></label>
          <label>Webhook Secret<input required type="password" value={razorpayForm.webhookSecret} onChange={(event) => { setRazorpayForm({ ...razorpayForm, webhookSecret: event.target.value }); setStatus(''); }} placeholder="Your Razorpay Webhook Secret" autoComplete="new-password" /><small className="payout-field-note">Find these in Razorpay Dashboard → Account &amp; Settings → API Keys and Webhooks. Point your webhook to /payments/razorpay/webhook on the API host.</small></label>
          <div className="payout-form-actions"><button className="button button-dark" type="submit" disabled={actionsDisabled}>{busy === 'save-razorpay' ? 'Saving…' : 'Save Razorpay credentials'}</button><button type="button" className="button button-outline" onClick={() => setEditing(null)}>Cancel</button></div>
        </form>}
      </section>
      <section className="payout-provider-card">
        <div className="payout-provider-head">
          <div><span className="eyebrow">STRIPE</span><h4>Stripe</h4></div>
          <span className={`payout-badge ${settings.stripe.pending ? 'pending' : settings.stripe.manual.configured || settings.stripe.connected ? 'connected' : ''}`}>
            {settings.stripe.pending ? 'Onboarding not finished' : settings.stripe.manual.configured ? 'Using your own credentials' : settings.stripe.connected ? 'Connected' : 'Not connected'}
          </span>
        </div>
        {settings.stripe.manual.configured && <p className="payout-connected-note">Publishable key: <strong>{settings.stripe.manual.publishableKey}</strong>. Your Stripe account receives each sale directly.</p>}
        {settings.stripe.connected && <p className="payout-connected-note">Connected account: <strong>{settings.stripe.accountId}</strong>. ReadSphere keeps 10% of each sale.</p>}
        {settings.stripe.pending && <p className="payout-connected-note">Stripe account <strong>{settings.stripe.accountId}</strong> is waiting for onboarding. Click “Continue Stripe setup” to finish.</p>}
        {!settings.stripe.connected && !settings.stripe.pending && !settings.stripe.manual.configured && <p className="payout-provider-help">Connect your Stripe account, or save your own restricted API credentials below.</p>}
        <div className="payout-actions">
          {!settings.stripe.connected && !settings.stripe.manual.configured && <button type="button" className="button button-dark" disabled={!settings.stripe.connectAvailable || actionsDisabled} onClick={() => void connect('stripe')}>{!settings.stripe.connectAvailable ? 'Connect unavailable' : busy === 'connect-stripe' ? 'Opening Stripe…' : settings.stripe.pending ? 'Continue Stripe setup' : 'Connect Stripe'}</button>}
          {settings.stripe.connected && <button type="button" className="button button-dark" disabled={actionsDisabled} onClick={() => void disconnect('stripe')}>{busy === 'disconnect-stripe' ? 'Disconnecting…' : 'Disconnect'}</button>}
          <button type="button" className="button button-outline" disabled={actionsDisabled} onClick={() => setEditing(editing === 'stripe' ? null : 'stripe')}>{settings.stripe.manual.configured ? (editing === 'stripe' ? 'Hide credential form' : 'Replace credentials') : editing === 'stripe' ? 'Hide credential form' : 'Use your own credentials'}</button>
          {settings.stripe.manual.configured && <button type="button" className="button button-outline" disabled={actionsDisabled} onClick={() => void disconnect('stripe')}>{busy === 'disconnect-stripe' ? 'Removing…' : 'Remove credentials'}</button>}
        </div>
        {!settings.stripe.connectAvailable && !settings.stripe.connected && !settings.stripe.manual.configured && <p className="payout-hint">Account connection is not set up yet. Ask the site admin to configure Stripe Connect platform keys, or enter your own credentials.</p>}
        {editing === 'stripe' && <form className="profile-form payout-form" onSubmit={(event) => void saveStripe(event)}>
          <label>Publishable key<input required value={stripeForm.publishableKey} onChange={(event) => { setStripeForm({ ...stripeForm, publishableKey: event.target.value }); setStatus(''); }} placeholder="pk_live_... or pk_test_..." autoComplete="off" /></label>
          <label>Restricted key<input required type="password" value={stripeForm.restrictedKey} onChange={(event) => { setStripeForm({ ...stripeForm, restrictedKey: event.target.value }); setStatus(''); }} placeholder="rk_live_... or rk_test_..." autoComplete="new-password" /><small className="payout-field-note">Use a restricted key (rk_...), never a full secret key (sk_...). Find these in Stripe Dashboard → Developers → API keys and Webhooks.</small></label>
          <label>Webhook signing secret<input required type="password" value={stripeForm.webhookSecret} onChange={(event) => { setStripeForm({ ...stripeForm, webhookSecret: event.target.value }); setStatus(''); }} placeholder="whsec_..." autoComplete="new-password" /><small className="payout-field-note">Point your Stripe webhook to /payments/stripe/webhook on the API host for checkout.session.completed events.</small></label>
          <div className="payout-form-actions"><button className="button button-dark" type="submit" disabled={actionsDisabled}>{busy === 'save-stripe' ? 'Saving…' : 'Save Stripe credentials'}</button><button type="button" className="button button-outline" onClick={() => setEditing(null)}>Cancel</button></div>
        </form>}
      </section>
    </div>}
    {status && <p className="form-success payout-feedback" role="status">{status}</p>}
    {error && <p className="login-error" role="alert">{error}</p>}
    <p className="payout-note">Credentials are encrypted and stored on the server only. We never show secrets again after saving. For Stripe, use a restricted key (rk_...) and never enter a full secret key (sk_...). Account connection requires the site payment provider keys and the seller to approve access. Use Disconnect or Remove credentials at any time to replace them.</p>
  </div>;
}

function SettingToggle({ title, description, enabled, onToggle }: { title: string; description: string; enabled: boolean; onToggle: () => void }) {
  return <div className="setting-row"><div><strong>{title}</strong><span>{description}</span></div><button className={`toggle ${enabled ? 'on' : ''}`} role="switch" aria-checked={enabled} aria-label={title} onClick={onToggle}><i /></button></div>;
}

export function LoginPage({ onAuthenticated, onNotify }: { onAuthenticated: () => void; onNotify: (message: string) => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [code, setCode] = useState('');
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
    assignExternal(`${import.meta.env.VITE_API_URL || ''}/auth/google?${query}`);
  };

  const finishSignIn = (tokens: { accessToken: string; refreshToken: string }, message?: string) => {
    window.sessionStorage.setItem('readsphere-access-token', tokens.accessToken);
    window.sessionStorage.setItem('readsphere-refresh-token', tokens.refreshToken);
    onAuthenticated();
    if (message) onNotify(message);
    navigate(returnTo, { replace: true });
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'forgot') {
        const response = await fetch(`${import.meta.env.VITE_API_URL || ''}/auth/forgot-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        if (!response.ok) throw new Error(await responseError(response));
        const result = await response.json() as { message?: string };
        setMode('login');
        setNotice(result.message || 'If an account exists for this email, we sent a reset link.');
        return;
      }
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
      const result = await response.json() as {
        accessToken?: string; refreshToken?: string; twoFactorRequired?: boolean;
        challengeToken?: string; message?: string;
      };
      if (result.twoFactorRequired && result.challengeToken) {
        setChallengeToken(result.challengeToken);
        setCode('');
        setNotice('Enter the 6-digit code from your authenticator app or a backup code.');
        return;
      }
      if (!result.accessToken || !result.refreshToken) throw new Error('The server returned an invalid sign-in response.');
      finishSignIn({ accessToken: result.accessToken, refreshToken: result.refreshToken }, mode === 'register' ? result.message : undefined);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not sign in.';
      setError(message);
      onNotify(message);
    } finally {
      setBusy(false);
    }
  };
  const verifyCode = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || ''}/auth/2fa/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken, code }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const tokens = await response.json() as { accessToken?: string; refreshToken?: string };
      if (!tokens.accessToken || !tokens.refreshToken) throw new Error('The server returned an invalid sign-in response.');
      finishSignIn({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not verify the code.');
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
      <div className="login-copy"><span className="eyebrow">YOUR READING LIFE</span><h1>{mode === 'login' ? 'Welcome back.' : mode === 'register' ? 'Make room for stories.' : 'Reset your password.'}</h1><p>{mode === 'forgot' ? 'Enter your email and we will send a reset link.' : 'Sign in to keep your shelf, notes, and reading progress together.'}</p></div>
      <div className="auth-preview">
        <div className="auth-methods">
          <button className="google-login" type="button" onClick={startGoogleSignIn} disabled={busy}>
            <span aria-hidden="true">G</span>{mode === 'login' ? 'Continue with Google' : 'Sign up with Google'}
          </button>
          <div className="auth-divider"><span>OR CONTINUE WITH EMAIL</span></div>
          {challengeToken ? <form onSubmit={(event) => void verifyCode(event)}>
            <label>Authentication code<input required inputMode="text" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456 or backup code" /></label>
            {notice && <p className="login-notice" role="status">{notice}</p>}
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="button button-dark" type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Verify and sign in'} <span>↗</span></button>
            <button className="auth-switch" type="button" onClick={() => { setChallengeToken(''); setCode(''); setError(''); setNotice(''); }}>Use a different account</button>
          </form> : mode === 'forgot' ? <form onSubmit={(event) => void submit(event)}>
            <label>Email address<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="button button-dark" type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Send reset link'} <span>↗</span></button>
            <button className="auth-switch" type="button" onClick={() => { setError(''); setNotice(''); setMode('login'); }}>Back to sign in</button>
          </form> : <form onSubmit={(event) => void submit(event)}>
            <label>Email address<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
            <label>Password<input required type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" minLength={10} /></label>
            {notice && <p className="login-notice" role="status">{notice}</p>}
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="button button-dark" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'} <span>↗</span></button>
            {mode === 'login' && <button className="auth-switch" type="button" onClick={() => { setError(''); setNotice(''); setMode('forgot'); }}>Forgot password?</button>}
          </form>}
          {!challengeToken && mode !== 'forgot' && <button className="auth-switch" type="button" onClick={() => { setError(''); setNotice(''); setMode(mode === 'login' ? 'register' : 'login'); }}>{mode === 'login' ? 'New to ReadSphere? Create an account' : 'Already have an account? Sign in'}</button>}
        </div>
        <div className="auth-note"><span className="studio-decoration"><Icon name="book" size={27} /></span><span className="eyebrow">YOUR SPACE, YOUR PACE</span><p>Your reading notes and private writing belong to you.</p><small>Sign in or create an account to enter ReadSphere.</small></div>
      </div>
      <p className="legal-links login-legal"><Link to="/support">Support</Link> · <Link to="/privacy">Privacy policy</Link> · <Link to="/terms">Terms of service</Link></p>
    </div>
  </main>;
}

const DICTIONARY_DEMO_WORDS = ['quiet', 'island', 'promise', 'belonging'];

export function DictionaryPage() {
  const [word, setWord] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<DictionaryEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const lookup = async (raw: string) => {
    const term = raw.trim();
    if (!term) {
      setResult(null);
      setError('');
      return;
    }
    setQuery(term);
    setLoading(true);
    setError('');
    try {
      const entry = await apiJson<DictionaryEntry>(`/dictionary/${encodeURIComponent(term)}`);
      setResult(entry);
    } catch (cause) {
      setResult(null);
      setError(errorText(cause, 'Could not look up this word.'));
    } finally {
      setLoading(false);
    }
  };

  return <div className="listing-page feature-page"><PageIntro label="A WORD, IN CONTEXT" title="Dictionary" description="Look up a word on the web, or select one while reading to see its definition, example and sources." />
    <form className="dictionary-search" onSubmit={(event) => { event.preventDefault(); void lookup(word); }}><Icon name="search" size={18} /><input autoFocus aria-label="Look up a word" value={word} onChange={(event) => setWord(event.target.value)} placeholder="Type a word to look up..." /><button className="dictionary-submit" type="submit" disabled={loading || !word.trim()}>{loading ? 'Looking…' : 'Look up'}</button><span>EN</span></form>
    {error && <p className="login-error dictionary-error" role="alert">{error}</p>}
    {loading ? <div className="dictionary-loading" role="status">Looking up “{query}” on the web…</div> : result ? <DictionaryResult entry={result} /> : word.trim() && !error ? <div className="empty-state dictionary-empty"><span className="empty-icon"><Icon name="search" size={24} /></span><h2>Look up a word</h2><p>Press Enter or choose “Look up” to see its meaning.</p></div> : !error ? <div className="dictionary-hint-card"><span className="eyebrow">TRY A WORD</span><div>{DICTIONARY_DEMO_WORDS.map((item) => <button key={item} onClick={() => { setWord(item); void lookup(item); }}>{item}</button>)}</div></div> : null}
  </div>;
}

type SubscriptionCheckout =
  | { kind: 'SUBSCRIPTION'; plan: 'MONTHLY' | 'YEARLY'; title: string; prices: { USD: number; INR: number } }
  | { kind: 'AI_TOKENS'; tokenPack: 'TOKENS_50' | 'TOKENS_250'; title: string; prices: { USD: number; INR: number } };
type SubscriptionApi = {
  subscription: { plan: 'MONTHLY' | 'YEARLY'; status: string; periodEnd: string; active: boolean } | null;
  plans: { id: 'MONTHLY' | 'YEARLY'; name: string; priceCents: number; priceInrCents: number; currency: string; days: number; aiTokens: number }[];
  aiTokenPacks?: { id: 'TOKENS_50' | 'TOKENS_250'; name: string; aiTokens: number; priceCents: number; priceInrCents: number; currency: string }[];
};

export function SubscriptionPage({ onCheckout }: { onCheckout: (request: SubscriptionCheckout) => void }) {
  const [data, setData] = useState<SubscriptionApi | null>(null);
  const [aiQuota, setAiQuota] = useState<{ active: boolean; limit: number; used: number; remaining: number } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<SubscriptionApi>('/me/subscription')
      .then((result) => { if (active) { setData(result); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load membership plans.')); });
    apiJson<{ active: boolean; limit: number; used: number; remaining: number }>('/ai/usage')
      .then((result) => { if (active) setAiQuota(result); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const activeSubscription = data?.subscription?.active ? data.subscription : null;
  return <div className="listing-page feature-page">
    <PageIntro label="READ A LITTLE MORE" title="Rent & membership" description="Rent one book for a short time, or unlock uploaded ebooks and audiobooks with a membership." />
    {error && <p className="login-error" role="alert">{error}</p>}
    {activeSubscription && <section className="commerce-note"><strong>Membership active</strong><span> · {activeSubscription.plan === 'YEARLY' ? 'Yearly' : 'Monthly'} plan · access until {new Date(activeSubscription.periodEnd).toLocaleDateString()}.{aiQuota?.active ? ` AI tokens: ${aiQuota.used} of ${aiQuota.limit} used (${aiQuota.remaining} left).` : ''}</span></section>}
    <div className="plans-grid">
      {(data?.plans ?? []).map((plan) => <article className="plan-card" key={plan.id}><span className="eyebrow">MEMBERSHIP</span><h2>{plan.name}</h2><p>Unlock every uploaded ebook and audiobook while your membership is active. {plan.days} days of access and {plan.aiTokens} AI tokens for book chat and AI story search.</p><strong>{formatDualMoney(plan.priceCents, plan.priceInrCents)}</strong><button className="button button-outline" onClick={() => onCheckout({ kind: 'SUBSCRIPTION', plan: plan.id, title: plan.name, prices: { USD: plan.priceCents, INR: plan.priceInrCents } })}>{activeSubscription ? 'Extend membership' : 'Choose plan'}</button></article>)}
    </div>
    {(data?.aiTokenPacks?.length ?? 0) > 0 && <>
      <h2 className="list-label">Extra AI tokens</h2>
      <p className="pricing-explainer">Running out? Add more AI tokens to your current membership period. Token packs need an active membership.</p>
      <div className="plans-grid">
        {data!.aiTokenPacks!.map((pack) => <article className="plan-card" key={pack.id}><span className="eyebrow">TOKEN PACK</span><h2>{pack.name}</h2><p>Adds {pack.aiTokens} AI tokens for book chat, book companion and AI story search in this membership period.</p><strong>{formatDualMoney(pack.priceCents, pack.priceInrCents)}</strong><button className="button button-outline" disabled={!activeSubscription} onClick={() => onCheckout({ kind: 'AI_TOKENS', tokenPack: pack.id, title: pack.name, prices: { USD: pack.priceCents, INR: pack.priceInrCents } })}>{activeSubscription ? 'Buy tokens' : 'Needs an active membership'}</button></article>)}
      </div>
    </>}
    {!data && !error && <p className="pricing-explainer">Loading membership plans…</p>}
    <p className="pricing-explainer">Book rentals are priced by book length for 7, 14 or 30 days. Choose “Rent to read” or “Rent audiobook” on a book page. Access ends automatically when the rental period ends.</p>
  </div>;
}
