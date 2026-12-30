import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { ReportButton } from '../components/ReportButton';
import { NarrationPlayer } from '../components/NarrationPlayer';
import { StoriesRail } from '../components/StoriesRail';
import { apiJson, apiUpload, authenticatedFetch, responseError } from '../utils/apiClient';
import { useAutoSave } from '../utils/useAutoSave';
import { formatDualMoney, formatMoney } from '../utils/pricing';
import { DemoLabel, MarkdownBody, PageIntro, RichEditor, defaultPostSettings, errorText, newDraftToken, type ApiArticle, type ApiComment, type PostSettings } from './PreviewPages';
import '../space.css';

type SpaceArticle = { id: string; title: string; subtitle: string; category: string; body: string; status: 'DRAFT' | 'PUBLISHED'; visibility: string; commentPermission: string; commentOrder: string; tags: string[]; draftToken: string; socialTitle: string; socialDescription: string; seoTitle: string; seoDescription: string; author: string; authorId: string; authorFollowing: boolean; liked: boolean; likeCount: number; commentCount: number; mine: boolean; locked: boolean; lockReason: 'subscription' | 'purchase' | null; hasFirewall: boolean; priceCents: number; priceInrCents: number; currency: string; createdAt: string; updatedAt: string };
type ArticleCheckoutRequest = { kind: 'ARTICLE'; articleId: string; title: string; prices: { USD: number; INR: number } };
type PayoutStatus = 'PENDING' | 'SENT' | 'DIRECT' | 'SELLER_KEYS';
function payoutStatusLabel(status: PayoutStatus) {
  if (status === 'SENT') return 'Payout sent';
  if (status === 'DIRECT') return 'Paid to your payout account';
  if (status === 'SELLER_KEYS') return 'Paid through your payment keys';
  return 'Waiting for payout';
}
type AuthorEarnings = {
  usd: { totalCents: number; grossCents: number; sales: number };
  inr: { totalCents: number; grossCents: number; sales: number };
  totalCents: number; grossCents: number; sales: number; currency: string; sharePercent: number;
  recent: { id: string; kind: string; articleId: string | null; title: string; amountCents: number; authorEarningsCents: number; currency: string; createdAt: string }[];
  payouts: {
    pendingUsdCents: number; pendingInrCents: number; sentUsdCents: number; sentInrCents: number;
    history: { id: string; kind: string; title: string; authorEarningsCents: number; currency: string; status: PayoutStatus; payoutMarkedAt: string | null; payoutNote: string | null; createdAt: string }[];
  };
};
type SpaceComment = { id: string; body: string; createdAt: string; author: string; authorId: string; mine: boolean };
type SpaceAuthor = { id: string; name: string; postCount: number; followerCount: number; following: boolean };
type ChatConversation = { id: string; name: string; following: boolean; blockedByMe?: boolean; blockedMe?: boolean; unreadCount: number; lastMessage: { body: string; createdAt: string; mine: boolean } | null };
type ReportReason = 'spam' | 'harassment' | 'abuse' | 'impersonation' | 'other';
type ChatMessage = { id: string; body: string; createdAt: string; mine: boolean };
type NarrationStatus = { status: 'NONE' | 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED'; ready: boolean; configured: boolean; audioUrl: string | null; error: string | null; jobId: string | null };
type AudioPlayerState = { articleId: string; title: string; duration: number; currentTime: number; rate: number; paused: boolean };
const AUDIO_RATES = [0.75, 1, 1.25, 1.5, 2];
const SPACE_TABS: { id: 'Read' | 'Listen' | 'Chat' | 'My writing'; label: string; icon: IconName }[] = [
  { id: 'Read', label: 'Read', icon: 'book' },
  { id: 'Listen', label: 'Listen', icon: 'headphones' },
  { id: 'Chat', label: 'Chat', icon: 'message' },
  { id: 'My writing', label: 'Write', icon: 'pen' },
];

type PostFormat = 'one-liner' | 'two-liner' | 'paragraph' | 'article';
type QuickFormat = Exclude<PostFormat, 'article'>;
type FeedFilter = 'all' | 'following' | PostFormat;

const QUICK_FORMATS: { id: QuickFormat; label: string; category: string; hint: string; maxLength: number }[] = [
  { id: 'one-liner', label: 'One-liner', category: 'One-liner', hint: 'Write one line worth keeping…', maxLength: 180 },
  { id: 'two-liner', label: 'Two-liner', category: 'Two-liner', hint: 'Write two short lines…', maxLength: 320 },
  { id: 'paragraph', label: 'Paragraph', category: 'Paragraph', hint: 'Write a short thought or passage…', maxLength: 1400 },
];

const SPACE_PROMPTS = [
  'A book that changed how you see the world.',
  'A sentence you still remember by heart.',
  'The last book you stayed up late to finish.',
  'A place you first visited in a story.',
  'A character who feels like an old friend.',
  'Something you learned from a single page.',
  'A book you want to press into a friend’s hands.',
];

const FORMAT_FILTERS: { id: PostFormat; label: string; category: string }[] = [
  { id: 'one-liner', label: 'One-liners', category: 'One-liner' },
  { id: 'two-liner', label: 'Two-liners', category: 'Two-liner' },
  { id: 'paragraph', label: 'Paragraphs', category: 'Paragraph' },
  { id: 'article', label: 'Articles', category: 'Article' },
];

const BODY_IMAGE_PATTERN = /!\[([^\]]*)\]\(((?:https?:\/\/[^\s)]+|data:image\/(?:png|jpeg|gif|webp|avif);base64,[\da-z+/]+=*))\)/i;

function toSpaceArticle(article: ApiArticle): SpaceArticle {
  return {
    id: article.id,
    title: article.title,
    subtitle: article.subtitle,
    category: article.category,
    body: article.body,
    status: article.status,
    visibility: article.visibility,
    commentPermission: article.commentPermission,
    commentOrder: article.commentOrder,
    tags: article.tags,
    draftToken: article.draftToken,
    socialTitle: article.socialTitle,
    socialDescription: article.socialDescription,
    seoTitle: article.seoTitle,
    seoDescription: article.seoDescription,
    author: article.author.name,
    authorId: article.author.id,
    authorFollowing: Boolean(article.author.following),
    liked: article.liked,
    likeCount: article.likeCount,
    commentCount: article.commentCount,
    mine: article.mine,
    locked: Boolean(article.locked),
    lockReason: article.lockReason ?? null,
    hasFirewall: Boolean(article.hasFirewall),
    priceCents: article.priceCents ?? 0,
    priceInrCents: article.priceInrCents ?? 0,
    currency: article.currency ?? 'USD',
    createdAt: article.createdAt,
    updatedAt: article.updatedAt,
  };
}

function settingsFromArticle(article: SpaceArticle): PostSettings {
  return {
    visibility: article.visibility === 'subscribers' || article.visibility === 'paid' ? article.visibility : 'everyone',
    commentPermission: article.commentPermission === 'subscribers' || article.commentPermission === 'none' ? article.commentPermission : 'everyone',
    commentOrder: article.commentOrder === 'top' || article.commentOrder === 'oldest' ? article.commentOrder : 'newest',
    tags: article.tags ?? [],
    draftToken: article.draftToken || newDraftToken(),
    socialTitle: article.socialTitle ?? '',
    socialDescription: article.socialDescription ?? '',
    seoTitle: article.seoTitle ?? '',
    seoDescription: article.seoDescription ?? '',
    priceCents: article.priceCents ?? 0,
    priceInrCents: article.priceInrCents ?? 0,
  };
}

function hasFirewallMarker(body: string) {
  return /^\s*:::freewall\s*$/im.test(body);
}

function postFormat(category: string): PostFormat {
  return FORMAT_FILTERS.find((item) => item.category.toLowerCase() === category.trim().toLowerCase())?.id ?? 'article';
}

function formatLabel(category: string) {
  const format = postFormat(category);
  if (format === 'article') return 'Article';
  return QUICK_FORMATS.find((item) => item.id === format)?.label ?? 'Post';
}

function extractBodyImage(body: string) {
  const match = BODY_IMAGE_PATTERN.exec(body);
  return match ? { alt: match[1] || 'Post image', url: match[2] } : null;
}

function plainText(body: string, preserveLines = false) {
  const cleaned = body
    .replace(/^\s*:::freewall\s*$/gim, ' ')
    .replace(BODY_IMAGE_PATTERN, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[>*_~`#]+/g, '');
  if (preserveLines) {
    return cleaned.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  }
  return cleaned.replace(/\s+/g, ' ').trim();
}

function readMinutes(body: string) {
  return Math.max(1, Math.round(plainText(body).split(/\s+/).filter(Boolean).length / 200));
}

function timeAgo(iso: string) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function SpacePage({ onNotify, onCheckout, refreshTick, isAdmin = false, viewerId }: { onNotify: (message: string) => void; onCheckout?: (request: ArticleCheckoutRequest) => void; refreshTick?: number; isAdmin?: boolean; viewerId?: string }) {
  const navigate = useNavigate();
  const [earnings, setEarnings] = useState<AuthorEarnings | null>(null);
  const [tab, setTab] = useState<'Read' | 'Listen' | 'Chat' | 'My writing'>('Read');
  const [articles, setArticles] = useState<SpaceArticle[]>([]);
  const [articlesLoading, setArticlesLoading] = useState(true);
  const [spaceError, setSpaceError] = useState('');
  const [selectedComments, setSelectedComments] = useState<SpaceComment[]>([]);
  const [commentDraft, setCommentDraft] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [authors, setAuthors] = useState<string[]>([]);
  const [postSettings, setPostSettings] = useState<PostSettings>(() => defaultPostSettings());
  const [playing, setPlaying] = useState<string | null>(null);
  const [selectedArticle, setSelectedArticle] = useState<SpaceArticle | null>(null);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [chatUser, setChatUser] = useState<{ id: string; name: string } | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatBlockedByMe, setChatBlockedByMe] = useState(false);
  const [chatBlockedMe, setChatBlockedMe] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ messageId?: string } | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason>('spam');
  const [reportDetail, setReportDetail] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const [quickFormat, setQuickFormat] = useState<QuickFormat>('one-liner');
  const [quickText, setQuickText] = useState('');
  const [quickImage, setQuickImage] = useState<{ name: string; url: string } | null>(null);
  const [quickImageUploading, setQuickImageUploading] = useState(false);
  const [posting, setPosting] = useState(false);
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all');
  const [writers, setWriters] = useState<SpaceAuthor[]>([]);
  const [writersError, setWritersError] = useState('');
  const narrationRef = useRef<SpeechSynthesisUtterance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const narrationRequestRef = useRef(0);
  const [audioPlayer, setAudioPlayer] = useState<AudioPlayerState | null>(null);
  const [narrationLoadingFor, setNarrationLoadingFor] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const quickImageInput = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const draftIdRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    apiJson<ApiArticle[]>('/space/articles')
      .then((list) => { if (active) { setArticles(list.map(toSpaceArticle)); setSpaceError(''); } })
      .catch((cause: unknown) => { if (active) setSpaceError(errorText(cause, 'Could not load articles.')); })
      .finally(() => { if (active) setArticlesLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!refreshTick) return;
    let active = true;
    apiJson<ApiArticle[]>('/space/articles')
      .then((list) => {
        if (!active) return;
        const mapped = list.map(toSpaceArticle);
        setArticles(mapped);
        setSelectedArticle((current) => current ? mapped.find((item) => item.id === current.id) ?? current : current);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [refreshTick]);
  useEffect(() => {
    if (tab !== 'My writing') return;
    let active = true;
    apiJson<AuthorEarnings>('/space/me/earnings')
      .then((result) => { if (active) setEarnings(result); })
      .catch(() => { if (active) setEarnings(null); });
    return () => { active = false; };
  }, [tab, refreshTick]);
  useEffect(() => {
    if (!focusTick) return;
    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    composerRef.current?.focus({ preventScroll: true });
  }, [focusTick]);
  useEffect(() => {
    let active = true;
    apiJson<SpaceAuthor[]>('/space/authors')
      .then((list) => { if (active) { setWriters(list); setWritersError(''); } })
      .catch((cause: unknown) => { if (active) setWritersError(errorText(cause, 'Could not load writers.')); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    void loadConversations();
  }, []);
  useEffect(() => {
    if (tab !== 'Chat') return;
    chatEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [tab, chatMessages, chatUser]);
  useEffect(() => {
    if (!selectedArticle) { setSelectedComments([]); return; }
    let active = true;
    apiJson<ApiComment[]>(`/space/articles/${encodeURIComponent(selectedArticle.id)}/comments`)
      .then((list) => {
        if (active) setSelectedComments(list.map((comment) => ({ id: comment.id, body: comment.body, createdAt: comment.createdAt, author: comment.author.name, authorId: comment.author.id, mine: comment.mine })));
      })
      .catch((cause: unknown) => { if (active) setSpaceError(errorText(cause, 'Could not load comments.')); });
    return () => { active = false; };
  }, [selectedArticle]);
  useEffect(() => () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    narrationRef.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
  }, []);

  const loadConversations = async () => {
    try {
      const list = await apiJson<ChatConversation[]>('/chat/conversations');
      setConversations(list);
    } catch {
      // Chat list will be retried when the Chat tab opens.
    }
  };
  const refreshFeed = async () => {
    try {
      const list = await apiJson<ApiArticle[]>('/space/articles');
      setArticles(list.map(toSpaceArticle));
    } catch {
      // Keep the current order if the refresh fails.
    }
  };

  const persistArticleDraft = async () => {
    const hasText = Boolean(title.trim() || subtitle.trim() || body.trim());
    const settingsChanged = postSettings.visibility !== 'everyone' || postSettings.commentPermission !== 'everyone' || postSettings.commentOrder !== 'newest' || postSettings.tags.length > 0 || postSettings.priceCents > 0 || postSettings.priceInrCents > 0 || Boolean(postSettings.socialTitle.trim() || postSettings.socialDescription.trim() || postSettings.seoTitle.trim() || postSettings.seoDescription.trim());
    if (!draftIdRef.current && !hasText && !settingsChanged) return;
    const payload = { title: title.trim(), subtitle: subtitle.trim(), body, category: 'Article', status: 'DRAFT' as const, ...postSettings };
    const saved = draftIdRef.current
      ? await apiJson<ApiArticle>(`/space/articles/${encodeURIComponent(draftIdRef.current)}`, { method: 'PATCH', body: JSON.stringify(payload) })
      : await apiJson<ApiArticle>('/space/articles', { method: 'POST', body: JSON.stringify(payload) });
    draftIdRef.current = saved.id;
    const mapped = toSpaceArticle(saved);
    setArticles((current) => [mapped, ...current.filter((item) => item.id !== mapped.id)]);
    setSpaceError('');
  };
  const autosave = useAutoSave(JSON.stringify({ title, subtitle, body, settings: postSettings }), drafting, persistArticleDraft);
  const articleSaveStatus = autosave.status === 'saving' ? 'Saving…' : autosave.status === 'saved' ? 'Draft saved' : autosave.status === 'error' ? 'Draft not saved' : 'Draft';

  const openArticle = (article: SpaceArticle) => {
    setSelectedArticle(article);
    setTab('Read');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const stopNarration = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    narrationRef.current = null;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.onended = null;
      audio.ontimeupdate = null;
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.onplay = null;
      audio.onpause = null;
    }
    audioRef.current = null;
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    setAudioPlayer(null);
    setPlaying(null);
  };

  const speakWithBrowser = (article: SpaceArticle) => {
    if (!('speechSynthesis' in window)) {
      onNotify('Your browser does not support audio narration.');
      return;
    }
    window.speechSynthesis.cancel();
    const text = plainText(article.body);
    const narration = new SpeechSynthesisUtterance((postFormat(article.category) === 'article' ? [article.title, article.subtitle, text] : [text]).filter(Boolean).join('. '));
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
    setPlaying(article.id);
    onNotify('Playing browser narration. Stored audio is created when narration generation is configured.');
  };

  const playStoredAudio = async (article: SpaceArticle, requestId: number) => {
    const response = await authenticatedFetch(`/narration/articles/${encodeURIComponent(article.id)}/audio`);
    if (!response.ok) throw new Error(await responseError(response));
    const blob = await response.blob();
    if (narrationRequestRef.current !== requestId) return;
    stopNarration();
    const url = URL.createObjectURL(blob);
    audioUrlRef.current = url;
    const audio = new Audio(url);
    audioRef.current = audio;
    const savedRate = Number(window.localStorage.getItem('readsphere-narration-rate')) || 1;
    const rate = AUDIO_RATES.includes(savedRate) ? savedRate : 1;
    audio.playbackRate = rate;
    const positionKey = `readsphere-narration-pos-${article.id}`;
    setAudioPlayer({ articleId: article.id, title: article.title.trim() || plainText(article.body).slice(0, 60) || 'Post narration', duration: 0, currentTime: 0, rate, paused: false });
    setPlaying(article.id);
    audio.onloadedmetadata = () => {
      const savedPosition = Number(window.localStorage.getItem(positionKey)) || 0;
      if (savedPosition > 0 && savedPosition < audio.duration - 2) audio.currentTime = savedPosition;
      setAudioPlayer((current) => current && current.articleId === article.id ? { ...current, duration: audio.duration || 0 } : current);
    };
    audio.ontimeupdate = () => {
      window.localStorage.setItem(positionKey, String(audio.currentTime));
      setAudioPlayer((current) => current && current.articleId === article.id ? { ...current, currentTime: audio.currentTime, duration: audio.duration || current.duration } : current);
    };
    audio.onplay = () => setAudioPlayer((current) => current && current.articleId === article.id ? { ...current, paused: false } : current);
    audio.onpause = () => setAudioPlayer((current) => current && current.articleId === article.id ? { ...current, paused: true } : current);
    audio.onended = () => {
      window.localStorage.removeItem(positionKey);
      if (audioRef.current === audio) stopNarration();
    };
    audio.onerror = () => {
      if (audioRef.current === audio) stopNarration();
      onNotify('Stored narration could not be played.');
    };
    try {
      await audio.play();
      onNotify('Playing stored narration.');
    } catch {
      if (audioRef.current === audio) stopNarration();
      onNotify('The browser blocked playback. Press Listen again to start.');
    }
  };

  const toggleNarration = async (article: SpaceArticle) => {
    if (playing === article.id) {
      stopNarration();
      return;
    }
    stopNarration();
    const requestId = ++narrationRequestRef.current;
    setNarrationLoadingFor(article.id);
    try {
      let status = await apiJson<NarrationStatus>(`/narration/articles/${encodeURIComponent(article.id)}`);
      if (!status.ready && status.configured) {
        status = await apiJson<NarrationStatus>(`/narration/articles/${encodeURIComponent(article.id)}`, { method: 'POST' });
        for (let attempt = 0; attempt < 20 && (status.status === 'QUEUED' || status.status === 'PROCESSING'); attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          if (narrationRequestRef.current !== requestId) return;
          status = await apiJson<NarrationStatus>(`/narration/articles/${encodeURIComponent(article.id)}`);
        }
      }
      if (narrationRequestRef.current !== requestId) return;
      if (status.ready) {
        await playStoredAudio(article, requestId);
        return;
      }
      if (status.status === 'FAILED' && status.error) onNotify(`Stored narration failed: ${status.error}`);
      speakWithBrowser(article);
    } catch {
      if (narrationRequestRef.current !== requestId) return;
      speakWithBrowser(article);
    } finally {
      if (narrationRequestRef.current === requestId) setNarrationLoadingFor(null);
    }
  };

  const toggleAudioPlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(() => onNotify('The browser blocked playback. Press play again.'));
    else audio.pause();
  };

  const seekAudio = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const next = Math.min(Math.max(0, audio.currentTime + seconds), audio.duration || Number.MAX_VALUE);
    audio.currentTime = next;
    setAudioPlayer((current) => current ? { ...current, currentTime: next } : current);
  };

  const setAudioPosition = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = seconds;
    setAudioPlayer((current) => current ? { ...current, currentTime: seconds } : current);
  };

  const cycleAudioRate = () => {
    const audio = audioRef.current;
    const currentRate = audioPlayer?.rate ?? 1;
    const nextRate = AUDIO_RATES[(AUDIO_RATES.indexOf(currentRate) + 1) % AUDIO_RATES.length];
    if (audio) audio.playbackRate = nextRate;
    window.localStorage.setItem('readsphere-narration-rate', String(nextRate));
    setAudioPlayer((current) => current ? { ...current, rate: nextRate } : current);
  };

  const openDraft = (article: SpaceArticle) => {
    draftIdRef.current = article.id;
    setTitle(article.title);
    setSubtitle(article.subtitle);
    setBody(article.body);
    setAuthors([]);
    setPostSettings(settingsFromArticle(article));
    setSelectedArticle(null);
    setTab('Read');
    setDrafting(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startNewArticle = () => {
    draftIdRef.current = null;
    setTitle(''); setSubtitle(''); setBody(''); setAuthors([]);
    setPostSettings(defaultPostSettings());
    setSelectedArticle(null);
    setTab('Read');
    setDrafting(true);
  };

  const publishArticle = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !body.trim()) {
      onNotify('Add a title and some text to publish your article.');
      return;
    }
    const needsPrice = postSettings.visibility === 'paid' || (postSettings.visibility !== 'subscribers' && hasFirewallMarker(body));
    if (needsPrice && (postSettings.priceCents < 1 || postSettings.priceInrCents < 1)) {
      onNotify('Set article prices in USD and INR in Settings before publishing this paid article.');
      return;
    }
    const draftSaved = await autosave.flush();
    if (!draftSaved) {
      onNotify('Could not save your draft. Check your connection and try again.');
      return;
    }
    autosave.cancel();
    try {
      const payload = { title: title.trim(), subtitle: subtitle.trim(), body, category: 'Article', status: 'PUBLISHED' as const, ...postSettings };
      const saved = draftIdRef.current
        ? await apiJson<ApiArticle>(`/space/articles/${encodeURIComponent(draftIdRef.current)}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : await apiJson<ApiArticle>('/space/articles', { method: 'POST', body: JSON.stringify(payload) });
      const published = toSpaceArticle(saved);
      setArticles((current) => [published, ...current.filter((item) => item.id !== published.id)]);
      draftIdRef.current = null;
      setTitle(''); setSubtitle(''); setBody(''); setAuthors([]); setPostSettings(defaultPostSettings()); setDrafting(false); setSelectedArticle(null); setFeedFilter('all'); setTab('Read');
      setSpaceError('');
      onNotify('Your article was published to Space.');
    } catch (cause) {
      onNotify(errorText(cause, 'Could not publish your article.'));
    }
  };

  const saveDraftNow = async () => {
    if (!title.trim() && !subtitle.trim() && !body.trim()) {
      onNotify('Write something to save a draft.');
      return;
    }
    const saved = await autosave.flush();
    if (!saved) {
      onNotify('Could not save your draft. Check your connection and try again.');
      return;
    }
    autosave.cancel();
    onNotify('Draft saved. Find it in My writing.');
  };

  const closeArticleEditor = async () => {
    const saved = await autosave.flush();
    if (!saved) {
      onNotify('Could not save this draft. Check your connection and try again.');
      return;
    }
    autosave.cancel();
    draftIdRef.current = null;
    setTitle(''); setSubtitle(''); setBody(''); setAuthors([]); setPostSettings(defaultPostSettings()); setDrafting(false);
  };

  const deleteFromEditor = async () => {
    autosave.cancel();
    const id = draftIdRef.current;
    draftIdRef.current = null;
    setTitle(''); setSubtitle(''); setBody(''); setAuthors([]); setPostSettings(defaultPostSettings()); setDrafting(false);
    if (!id) return;
    try {
      await apiJson(`/space/articles/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setArticles((current) => current.filter((item) => item.id !== id));
      if (selectedArticle?.id === id) setSelectedArticle(null);
      onNotify('The post was deleted.');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not delete the post.');
    }
  };

  const publishDraft = async (article: SpaceArticle) => {
    if (!article.body.trim()) {
      onNotify('Open this draft and write some text before publishing.');
      return;
    }
    try {
      const saved = toSpaceArticle(await apiJson<ApiArticle>(`/space/articles/${encodeURIComponent(article.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'PUBLISHED' }),
      }));
      setArticles((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
      setFeedFilter('all');
      setSelectedArticle(null);
      setTab('Read');
      setSpaceError('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      onNotify('Your article was published to Space.');
    } catch (cause) {
      onNotify(errorText(cause, 'Could not publish this draft.'));
    }
  };

  const addQuickImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|gif|webp|avif)$/i.test(file.type)) {
      onNotify('Use a PNG, JPEG, GIF, WebP, or AVIF image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify('Images must be 5 MB or smaller.');
      return;
    }
    setQuickImageUploading(true);
    try {
      const uploaded = await apiUpload<{ id: string; url: string }>('/space/media', file);
      setQuickImage({ name: file.name, url: uploaded.url });
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not upload this image.');
    } finally {
      setQuickImageUploading(false);
    }
  };

  const submitQuickPost = async (event?: FormEvent) => {
    event?.preventDefault();
    const option = QUICK_FORMATS.find((item) => item.id === quickFormat) ?? QUICK_FORMATS[0];
    const text = quickText.trim();
    if (!text && !quickImage) return;
    if (text.length > option.maxLength) {
      onNotify(`This ${option.label.toLowerCase()} is too long. Keep it under ${option.maxLength} characters.`);
      return;
    }
    const postBody = [text, quickImage ? `![${quickImage.name.replace(/[\])\n]/g, '')}](${quickImage.url})` : ''].filter(Boolean).join('\n\n');
    setPosting(true);
    try {
      const created = toSpaceArticle(await apiJson<ApiArticle>('/space/articles', {
        method: 'POST',
        body: JSON.stringify({ body: postBody, category: option.category, status: 'PUBLISHED' }),
      }));
      setArticles((current) => [created, ...current]);
      setQuickText('');
      setQuickImage(null);
      setFeedFilter('all');
      setSpaceError('');
      onNotify('Your post is live in Space.');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not publish your post.');
    } finally {
      setPosting(false);
    }
  };

  const toggleArticleLike = async (article: SpaceArticle) => {
    try {
      const result = await apiJson<{ liked: boolean; likeCount: number }>(`/space/articles/${encodeURIComponent(article.id)}/like`, { method: 'POST' });
      const update = (item: SpaceArticle) => item.id === article.id ? { ...item, liked: result.liked, likeCount: result.likeCount } : item;
      setArticles((current) => current.map(update));
      setSelectedArticle((current) => current && current.id === article.id ? { ...current, liked: result.liked, likeCount: result.likeCount } : current);
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not update the like.');
    }
  };

  const toggleFollow = async (authorId: string, name: string) => {
    try {
      const result = await apiJson<{ following: boolean; followerCount: number }>(`/space/authors/${encodeURIComponent(authorId)}/follow`, { method: 'POST' });
      setWriters((current) => current.map((writer) => writer.id === authorId ? { ...writer, following: result.following, followerCount: result.followerCount } : writer));
      setArticles((current) => current.map((item) => item.authorId === authorId ? { ...item, authorFollowing: result.following } : item));
      setConversations((current) => current.map((item) => item.id === authorId ? { ...item, following: result.following } : item));
      setSelectedArticle((current) => current && current.authorId === authorId ? { ...current, authorFollowing: result.following } : current);
      void refreshFeed();
      onNotify(result.following ? `You now follow ${name}.` : `You stopped following ${name}.`);
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not update the follow.');
    }
  };

  const deleteArticle = async (article: SpaceArticle) => {
    if (!window.confirm(`Delete this post?${article.commentCount ? ' Its comments will be removed too.' : ''}`)) return;
    try {
      await apiJson(`/space/articles/${encodeURIComponent(article.id)}`, { method: 'DELETE' });
      setArticles((current) => current.filter((item) => item.id !== article.id));
      if (selectedArticle?.id === article.id) setSelectedArticle(null);
      if (draftIdRef.current === article.id) draftIdRef.current = null;
      onNotify('The post was deleted.');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not delete the post.');
    }
  };

  const deleteArticleComment = async (comment: SpaceComment) => {
    if (!selectedArticle) return;
    if (!window.confirm(comment.mine ? 'Delete your comment?' : 'Delete this comment?')) return;
    try {
      await apiJson(`/space/articles/${encodeURIComponent(selectedArticle.id)}/comments/${encodeURIComponent(comment.id)}`, { method: 'DELETE' });
      setSelectedComments((current) => current.filter((item) => item.id !== comment.id));
      const drop = (item: SpaceArticle) => item.id === selectedArticle.id ? { ...item, commentCount: Math.max(0, item.commentCount - 1) } : item;
      setArticles((current) => current.map(drop));
      setSelectedArticle((current) => current && current.id === selectedArticle.id ? { ...current, commentCount: Math.max(0, current.commentCount - 1) } : current);
    } catch (cause) {
      onNotify(errorText(cause, 'Could not delete the comment.'));
    }
  };

  const deleteProfile = async (authorId: string, name: string) => {
    if (!window.confirm(`Delete ${name}'s profile and all of their posts, comments and activity? This cannot be undone.`)) return;
    try {
      await apiJson(`/admin/users/${encodeURIComponent(authorId)}`, { method: 'DELETE' });
      setArticles((current) => current.filter((item) => item.authorId !== authorId));
      setWriters((current) => current.filter((writer) => writer.id !== authorId));
      setConversations((current) => current.filter((item) => item.id !== authorId));
      setSelectedComments((current) => current.filter((comment) => comment.authorId !== authorId));
      setSelectedArticle((current) => current && current.authorId === authorId ? null : current);
      if (chatUser?.id === authorId) {
        setChatUser(null);
        setChatMessages([]);
      }
      onNotify(`${name}'s profile was deleted.`);
    } catch (cause) {
      onNotify(errorText(cause, 'Could not delete this profile.'));
    }
  };

  const submitArticleComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedArticle || !commentDraft.trim()) return;
    try {
      const created = await apiJson<ApiComment>(`/space/articles/${encodeURIComponent(selectedArticle.id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentDraft.trim() }),
      });
      setSelectedComments((current) => [...current, { id: created.id, body: created.body, createdAt: created.createdAt, author: created.author.name, authorId: created.author.id, mine: created.mine }]);
      const bump = (item: SpaceArticle) => item.id === selectedArticle.id ? { ...item, commentCount: item.commentCount + 1 } : item;
      setArticles((current) => current.map(bump));
      setSelectedArticle((current) => current && current.id === selectedArticle.id ? { ...current, commentCount: current.commentCount + 1 } : current);
      setCommentDraft('');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not post your comment.');
    }
  };

  const openChat = async (user: { id: string; name: string }) => {
    setTab('Chat');
    setSelectedArticle(null);
    setChatUser(user);
    setChatDraft('');
    setChatError('');
    setChatBlockedByMe(false);
    setChatBlockedMe(false);
    setReportTarget(null);
    setReportDetail('');
    setChatLoading(true);
    try {
      const data = await apiJson<{ user: { id: string; name: string }; messages: ChatMessage[]; blockedByMe?: boolean; blockedMe?: boolean }>(`/chat/messages/${encodeURIComponent(user.id)}`);
      setChatMessages(data.messages);
      setChatBlockedByMe(Boolean(data.blockedByMe));
      setChatBlockedMe(Boolean(data.blockedMe));
      setConversations((current) => current.map((item) => item.id === user.id ? { ...item, unreadCount: 0 } : item));
    } catch (cause) {
      setChatMessages([]);
      setChatError(errorText(cause, 'Could not load this conversation.'));
    } finally {
      setChatLoading(false);
    }
  };

  const toggleChatBlock = async () => {
    if (!chatUser) return;
    const next = !chatBlockedByMe;
    if (next && !window.confirm(`Block ${chatUser.name}? They will not be able to send you messages.`)) return;
    try {
      const result = await apiJson<{ blocked: boolean }>(`/chat/users/${encodeURIComponent(chatUser.id)}/block`, { method: next ? 'POST' : 'DELETE' });
      setChatBlockedByMe(result.blocked);
      setConversations((current) => current.map((item) => item.id === chatUser.id ? { ...item, blockedByMe: result.blocked } : item));
      setChatError('');
      onNotify(result.blocked ? `You blocked ${chatUser.name}.` : `You unblocked ${chatUser.name}.`);
    } catch (cause) {
      setChatError(errorText(cause, 'Could not update the block.'));
    }
  };

  const submitReport = async (event: FormEvent) => {
    event.preventDefault();
    if (!chatUser || !reportTarget) return;
    setReportBusy(true);
    try {
      await apiJson('/chat/reports', {
        method: 'POST',
        body: JSON.stringify({
          reportedUserId: chatUser.id,
          ...(reportTarget.messageId ? { messageId: reportTarget.messageId } : {}),
          reason: reportReason,
          detail: reportDetail.trim(),
        }),
      });
      setReportTarget(null);
      setReportDetail('');
      setReportReason('spam');
      setChatError('');
      onNotify('Report sent to the moderators.');
    } catch (cause) {
      setChatError(errorText(cause, 'Could not send the report.'));
    } finally {
      setReportBusy(false);
    }
  };

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    if (!chatUser || !chatDraft.trim()) return;
    try {
      const created = await apiJson<ChatMessage>('/chat/messages', {
        method: 'POST',
        body: JSON.stringify({ recipientId: chatUser.id, body: chatDraft.trim() }),
      });
      setChatMessages((current) => [...current, created]);
      setChatDraft('');
      setChatError('');
      void loadConversations();
    } catch (cause) {
      setChatError(errorText(cause, 'Could not send your message.'));
    }
  };

  const startPrompt = (format: QuickFormat) => {
    setTab('Read');
    setSelectedArticle(null);
    setFeedFilter('all');
    setQuickFormat(format);
    setFocusTick((tick) => tick + 1);
  };
  const dailyPrompt = SPACE_PROMPTS[Math.floor(Date.now() / 86400000) % SPACE_PROMPTS.length];

  const publishedArticles = articles.filter((article) => article.status === 'PUBLISHED');
  const myDrafts = articles.filter((article) => article.status === 'DRAFT' && article.mine);
  const myPublished = publishedArticles.filter((article) => article.mine);
  const quickOption = QUICK_FORMATS.find((item) => item.id === quickFormat) ?? QUICK_FORMATS[0];
  const filteredArticles = publishedArticles.filter((article) => {
    if (feedFilter === 'all') return true;
    if (feedFilter === 'following') return article.authorFollowing;
    return postFormat(article.category) === feedFilter;
  });
  const featured = feedFilter === 'all' ? filteredArticles[0] ?? null : null;
  const feed = featured ? filteredArticles.slice(1) : filteredArticles;
  const formatCounts = FORMAT_FILTERS.map((item) => ({ ...item, count: publishedArticles.filter((article) => postFormat(article.category) === item.id).length }));
  const followingCount = publishedArticles.filter((article) => article.authorFollowing).length;
  const totalUnread = conversations.reduce((total, item) => total + item.unreadCount, 0);

  const lockLabel = (article: SpaceArticle) => article.locked
    ? article.lockReason === 'subscription'
      ? '◫ Paid members'
      : `▢ Paid · ${formatDualMoney(article.priceCents, article.priceInrCents)}`
    : '';

  const renderAuthorRow = (article: SpaceArticle) => <div className="space-author-row">
    <span className="avatar space-avatar">{article.author.charAt(0).toUpperCase()}</span>
    <span className="space-author-copy"><strong>{article.author}</strong><small>{formatLabel(article.category)} · {timeAgo(article.createdAt)}{article.locked ? ` · ${lockLabel(article)}` : ''}</small></span>
    {!article.mine && <button type="button" className={`space-follow-mini ${article.authorFollowing ? 'following' : ''}`} onClick={() => void toggleFollow(article.authorId, article.author)}>{article.authorFollowing ? 'Following' : 'Follow'}</button>}
    {!article.mine && <button type="button" className="space-message-mini" onClick={() => void openChat({ id: article.authorId, name: article.author })}>Message</button>}
    {isAdmin && article.authorId !== viewerId && <button type="button" className="space-admin-delete" onClick={() => void deleteProfile(article.authorId, article.author)}>Delete profile</button>}
  </div>;

  const renderActions = (article: SpaceArticle) => <div className="space-post-actions">
    <button type="button" className={article.liked ? 'article-liked' : ''} aria-pressed={article.liked} onClick={() => void toggleArticleLike(article)}>{article.liked ? '♥' : '♡'} {article.likeCount}</button>
    <button type="button" onClick={() => openArticle(article)}><Icon name="message" size={14} /> {article.commentCount}</button>
    <button type="button" onClick={() => void toggleNarration(article)}>{narrationLoadingFor === article.id ? 'Preparing…' : playing === article.id ? '■ Stop' : '▶ Listen'}</button>
    {!article.mine && <ReportButton targetType="ARTICLE" targetId={article.id} label="Report" />}
    {(article.mine || isAdmin) && <button type="button" className="space-post-delete" onClick={() => void deleteArticle(article)}>{article.mine ? 'Delete' : 'Delete post'}</button>}
  </div>;

  const renderFeedCard = (article: SpaceArticle, index: number) => {
    const format = postFormat(article.category);
    const image = extractBodyImage(article.body);
    const text = plainText(article.body, format === 'two-liner');
    return <article className={`space-card space-card-${format}`} key={article.id}>
      {renderAuthorRow(article)}
      {format === 'one-liner' || format === 'two-liner'
        ? <button type="button" className={`space-card-open space-quote-block space-quote-${format} space-tone-${index % 3}`} onClick={() => openArticle(article)}>
          {image && <img src={image.url} alt={image.alt} />}
          <span className="space-quote-text">“{text}”</span>
        </button>
        : format === 'paragraph'
          ? <button type="button" className="space-card-open space-paragraph-block" onClick={() => openArticle(article)}>
            {image && <img className="space-card-image" src={image.url} alt={image.alt} />}
            <span className="space-paragraph-text">{text}</span>
            {text.length > 240 && <span className="article-open-link">Continue reading ↗</span>}
          </button>
          : <div className={`space-article-block ${image ? 'has-image' : ''}`}>
            <button type="button" className="space-article-art" onClick={() => openArticle(article)} aria-label={`Open ${article.title}`}>
              {image ? <img src={image.url} alt={image.alt} /> : <><span>{formatLabel(article.category)}</span><i>✳</i></>}
            </button>
            <div className="space-article-copy">
              <span className="eyebrow">{formatLabel(article.category).toUpperCase()} · {readMinutes(article.body)} MIN READ</span>
              <h2><button type="button" className="article-open-button" onClick={() => openArticle(article)}>{article.title}</button></h2>
              {article.subtitle && <p className="space-article-subtitle">{article.subtitle}</p>}
              <p className="space-article-excerpt">{text}</p>
              <button type="button" className="article-open-link" onClick={() => openArticle(article)}>Read article ↗</button>
            </div>
          </div>}
      {renderActions(article)}
    </article>;
  };

  const featuredFormat = featured ? postFormat(featured.category) : 'article';
  const featuredImage = featured ? extractBodyImage(featured.body) : null;
  const featuredText = featured ? plainText(featured.body, featuredFormat === 'two-liner') : '';
  const featuredIsShort = featuredFormat !== 'article';

  return <div className="listing-page feature-page space-page"><PageIntro label="READ · LISTEN · SHARE" title="Space" description="A place for one-liners, short thoughts, and full stories from the ReadSphere community." /><DemoLabel />
    {spaceError && <p className="login-error" role="alert">{spaceError}</p>}
    <div className="space-tabs" role="tablist" aria-label="Space sections">{SPACE_TABS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? 'active' : ''} onClick={() => { setTab(item.id); setSelectedArticle(null); if (item.id === 'Chat') void loadConversations(); }}><Icon name={item.icon} size={20} /><span>{item.label}</span>{item.id === 'Chat' && totalUnread > 0 && <span className="tab-count">{totalUnread}</span>}</button>)}</div>

    {tab === 'Read' && (drafting
      ? <RichEditor title={title} subtitle={subtitle} body={body} authors={authors} setTitle={setTitle} setSubtitle={setSubtitle} setBody={setBody} setAuthors={setAuthors} saveStatus={articleSaveStatus} secondaryLabel="Save draft" onSecondary={() => { void saveDraftNow(); }} onCancel={() => { void closeArticleEditor(); }} onDelete={() => { void deleteFromEditor(); }} settings={postSettings} onSettingsChange={(patch) => setPostSettings((current) => ({ ...current, ...patch }))} onContinue={(event) => { void publishArticle(event); }} continueLabel="Publish to Space" />
      : selectedArticle
        ? <article className="article-reading-view space-reading-view">
          <button type="button" className="article-back-button" onClick={() => setSelectedArticle(null)}>← Back to Space</button>
          {renderAuthorRow(selectedArticle)}
          <span className="eyebrow space-reading-eyebrow">{formatLabel(selectedArticle.category).toUpperCase()} · {readMinutes(selectedArticle.body)} MIN READ</span>
          {postFormat(selectedArticle.category) === 'article' && <h2>{selectedArticle.title}</h2>}
          {postFormat(selectedArticle.category) === 'article' && selectedArticle.subtitle && <p className="article-reading-subtitle">{selectedArticle.subtitle}</p>}
          <div className={`article-reading-body ${postFormat(selectedArticle.category) !== 'article' ? `space-reading-${postFormat(selectedArticle.category)}` : ''}`}>{selectedArticle.body ? <MarkdownBody body={selectedArticle.body} /> : selectedArticle.locked && <p className="article-preview-empty">There is no free preview for this article.</p>}</div>
          {selectedArticle.locked && <section className="article-paywall" aria-label="Paid content">
            <span className="article-paywall-badge">{selectedArticle.lockReason === 'subscription' ? '◫ Paid members only' : '▢ Firewall · Paid article'}</span>
            <h3>{selectedArticle.lockReason === 'subscription' ? 'This full article is for paid members.' : 'This article is locked.'}</h3>
            <p>{selectedArticle.lockReason === 'subscription' ? 'Join ReadSphere membership to read every members-only article.' : `Pay once to unlock the full article and support ${selectedArticle.author}. You keep access after payment.`}</p>
            {selectedArticle.lockReason === 'subscription'
              ? <button type="button" className="button button-dark" onClick={() => navigate('/membership')}>See membership plans <span>↗</span></button>
              : <><strong className="article-paywall-price">{formatDualMoney(selectedArticle.priceCents, selectedArticle.priceInrCents)}</strong><button type="button" className="button button-dark" disabled={selectedArticle.priceCents < 1 || selectedArticle.priceInrCents < 1 || !onCheckout} onClick={() => { if (!onCheckout || selectedArticle.priceCents < 1 || selectedArticle.priceInrCents < 1) { onNotify('Checkout is not ready for this article.'); return; } onCheckout({ kind: 'ARTICLE', articleId: selectedArticle.id, title: selectedArticle.title || 'ReadSphere article', prices: { USD: selectedArticle.priceCents, INR: selectedArticle.priceInrCents } }); }}>Buy this article <span>↗</span></button></>}
            <small>{selectedArticle.lockReason === 'subscription' ? 'Already a member? Sign in with the account that has the membership.' : 'The writer earns 90% of each sale.'}</small>
          </section>}
          <div className="article-reading-actions">
            <button type="button" className={`button button-outline ${selectedArticle.liked ? 'article-liked' : ''}`} aria-pressed={selectedArticle.liked} onClick={() => void toggleArticleLike(selectedArticle)}>{selectedArticle.liked ? '♥ Liked' : '♡ Like'} · {selectedArticle.likeCount}</button>
            <button type="button" className="button button-outline" disabled={selectedArticle.locked} onClick={() => { if (selectedArticle.locked) { onNotify('Unlock this article before listening.'); return; } void toggleNarration(selectedArticle); }}>{selectedArticle.locked ? 'Listen locked' : narrationLoadingFor === selectedArticle.id ? 'Preparing audio…' : playing === selectedArticle.id ? 'Stop narration' : 'Listen'}</button>
            {!selectedArticle.mine && <ReportButton targetType="ARTICLE" targetId={selectedArticle.id} label="Report post" className="button button-outline" />}
            {(selectedArticle.mine || isAdmin) && <button type="button" className="button button-outline" onClick={() => void deleteArticle(selectedArticle)}>Delete post</button>}
          </div>
          <section className="article-comments">
            <h3>Conversation <span>{selectedComments.length}</span></h3>
            {selectedComments.map((comment) => <article className="article-comment" key={comment.id}><div className="profile-subscriber-avatar">{comment.author.charAt(0).toUpperCase()}</div><div><strong>{comment.author}</strong><p>{comment.body}</p><div className="article-comment-foot"><time>{new Date(comment.createdAt).toLocaleDateString()}</time>{!comment.mine && <ReportButton targetType="COMMENT" targetId={comment.id} label="Report" className="article-comment-report" />}{(comment.mine || isAdmin) && <button type="button" className="article-comment-delete" onClick={() => void deleteArticleComment(comment)}>Delete comment</button>}</div></div></article>)}
            <form className="article-comment-form" onSubmit={(event) => void submitArticleComment(event)}><label htmlFor="article-comment-input">Add to the conversation</label><textarea id="article-comment-input" value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} placeholder="Write a thoughtful comment..." /><button className="button button-dark" type="submit" disabled={!commentDraft.trim()}>Post comment</button></form>
          </section>
          <p className="article-narration-note">Listen plays stored audio when it is ready. Otherwise it uses your browser’s voice.</p>
        </article>
        : <><StoriesRail onNotify={onNotify} /><div className="space-layout">
          <div className="space-main">
            <section className="space-composer">
              <div className="space-composer-head">
                <div><span className="eyebrow">WRITE IN SPACE</span><strong>Share a line, a thought, or a story.</strong></div>
                <div className="space-composer-actions">
                  {myDrafts.length > 0 && <button type="button" className="space-draft-link" onClick={() => { setTab('My writing'); setSelectedArticle(null); }}>{myDrafts.length} {myDrafts.length === 1 ? 'draft' : 'drafts'} saved</button>}
                  <button type="button" className="button button-outline space-article-button" onClick={startNewArticle}><Icon name="pen" size={15} /> Full article</button>
                </div>
              </div>
              <form className="space-quick-form" onSubmit={(event) => void submitQuickPost(event)}>
                <div className="space-format-tabs" role="tablist" aria-label="Post length">
                  {QUICK_FORMATS.map((option) => <button key={option.id} type="button" role="tab" aria-selected={quickFormat === option.id} className={quickFormat === option.id ? 'active' : ''} onClick={() => { setQuickFormat(option.id); composerRef.current?.focus(); }}>{option.label}</button>)}
                </div>
                <textarea ref={composerRef} aria-label={quickOption.label} value={quickText} maxLength={quickOption.maxLength} rows={quickFormat === 'one-liner' ? 1 : quickFormat === 'two-liner' ? 2 : 4} placeholder={quickOption.hint} onChange={(event) => setQuickText(event.target.value)} />
                {quickImage && <div className="space-quick-image"><img src={quickImage.url} alt={quickImage.name} /><button type="button" onClick={() => setQuickImage(null)}>Remove image</button></div>}
                <div className="space-composer-foot">
                  <span className="space-char-count">{quickText.length}/{quickOption.maxLength}</span>
                  <button type="button" className="space-attach-button" disabled={quickImageUploading} onClick={() => quickImageInput.current?.click()}><Icon name="plus" size={14} /> {quickImageUploading ? 'Uploading…' : quickImage ? 'Change image' : 'Add image'}</button>
                  <input ref={quickImageInput} className="editor-file-input" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" onChange={(event) => void addQuickImage(event)} />
                  <button type="button" className="button button-dark" disabled={posting || quickImageUploading || (!quickText.trim() && !quickImage)} onClick={() => void submitQuickPost()}>{posting ? 'Posting…' : 'Post to Space'}</button>
                </div>
              </form>
            </section>

            {articlesLoading && <p>Loading posts…</p>}

            {featured && <article className={`space-featured space-featured-${featuredFormat}`}>
              {renderAuthorRow(featured)}
              {featuredImage
                ? <button type="button" className="space-featured-image" onClick={() => openArticle(featured)}><img src={featuredImage.url} alt={featuredImage.alt} /></button>
                : <div className="space-featured-art" aria-hidden="true"><span>{formatLabel(featured.category)}</span><i>✳</i></div>}
              <div className="space-featured-copy">
                <span className="eyebrow">FEATURED · {formatLabel(featured.category).toUpperCase()} · {readMinutes(featured.body)} MIN READ</span>
                {featuredIsShort
                  ? <h2 className="space-featured-quote"><button type="button" className="article-open-button" onClick={() => openArticle(featured)}>“{featuredText}”</button></h2>
                  : <><h2><button type="button" className="article-open-button" onClick={() => openArticle(featured)}>{featured.title}</button></h2>{featured.subtitle && <p className="space-article-subtitle">{featured.subtitle}</p>}<p className="space-featured-excerpt">{featuredText}</p></>}
                {renderActions(featured)}
              </div>
            </article>}

            {feed.length > 0 && <div className="space-feed-head">
              <h2>{feedFilter === 'all' ? 'For you' : feedFilter === 'following' ? 'From writers you follow' : FORMAT_FILTERS.find((item) => item.id === feedFilter)?.label}</h2>
              <span>{feed.length} {feed.length === 1 ? 'post' : 'posts'}</span>
            </div>}

            {!articlesLoading && !filteredArticles.length && <div className="space-empty">
              <span className="empty-icon"><Icon name="pen" size={24} /></span>
              <h2>{feedFilter === 'all' ? 'Space is quiet for now' : 'Nothing here yet'}</h2>
              <p>{feedFilter === 'all' ? 'Write the first line. A one-liner is enough to begin.' : feedFilter === 'following' ? 'Follow a writer to see their posts here.' : 'Try another format, or write something new.'}</p>
            </div>}
            {feed.length > 0 && <div className="space-feed">{feed.map((article, index) => renderFeedCard(article, index))}</div>}
          </div>

          <aside className="space-rail" aria-label="Space highlights">
            <section className="space-rail-card space-rail-prompt">
              <span className="eyebrow">TODAY’S PROMPT</span>
              <h2>{dailyPrompt}</h2>
              <p>Write one line. It can be a memory, a question, or a thought you want to keep.</p>
              <div className="space-prompt-actions">
                <button type="button" className="button button-dark" onClick={() => startPrompt('one-liner')}>One-liner <span>↗</span></button>
                <button type="button" className="button button-outline" onClick={() => startPrompt('paragraph')}>Paragraph</button>
              </div>
            </section>
            <section className="space-rail-card">
              <span className="eyebrow">BROWSE</span>
              <div className="space-browse-list">
                <button type="button" className={feedFilter === 'all' ? 'active' : ''} onClick={() => { setFeedFilter('all'); setSelectedArticle(null); }}><span>For you</span><strong>{publishedArticles.length}</strong></button>
                {formatCounts.map((item) => <button key={item.id} type="button" className={feedFilter === item.id ? 'active' : ''} onClick={() => { setFeedFilter(item.id); setSelectedArticle(null); }}><span>{item.label}</span><strong>{item.count}</strong></button>)}
                <button type="button" className={feedFilter === 'following' ? 'active' : ''} onClick={() => { setFeedFilter('following'); setSelectedArticle(null); }}><span>Following</span><strong>{followingCount}</strong></button>
              </div>
            </section>
            <section className="space-rail-card">
              <span className="eyebrow">WRITERS TO FOLLOW</span>
              {writersError && <p className="space-rail-empty" role="alert">{writersError}</p>}
              {writers.map((writer) => <div className="space-writer-row" key={writer.id}>
                <span className="avatar space-avatar">{writer.name.charAt(0).toUpperCase()}</span>
                <span className="space-writer-copy"><strong>{writer.name}</strong><small>{writer.postCount} {writer.postCount === 1 ? 'post' : 'posts'} · {writer.followerCount} {writer.followerCount === 1 ? 'follower' : 'followers'}</small></span>
                <button type="button" className={`space-follow-button ${writer.following ? 'following' : ''}`} onClick={() => void toggleFollow(writer.id, writer.name)}>{writer.following ? 'Following' : 'Follow'}</button>
                {isAdmin && writer.id !== viewerId && <button type="button" className="space-admin-delete" title={`Delete ${writer.name}'s profile`} onClick={() => void deleteProfile(writer.id, writer.name)}>Delete profile</button>}
              </div>)}
              {!writersError && !writers.length && <p className="space-rail-empty">When other readers publish, their names will appear here.</p>}
            </section>
          </aside>
        </div></>)}

    {tab === 'Listen' && <><div className="listen-intro"><span className="listen-wave">♫</span><div><h2>Good words, out loud.</h2><p>Listen to stored narration, or use your browser’s voice. Open any post in Read.</p></div></div><div className="listen-list">{publishedArticles.map((article) => <article className="listen-card" key={article.id}><button type="button" className={`play-button ${playing === article.id ? 'playing' : ''}`} aria-label={`${playing === article.id ? 'Stop' : 'Play'} ${article.title}`} onClick={() => void toggleNarration(article)}>{narrationLoadingFor === article.id ? '…' : playing === article.id ? '■' : '▶'}</button><div><span className="eyebrow">{article.author.toUpperCase()} · {formatLabel(article.category).toUpperCase()}</span><button type="button" className="listen-article-link" onClick={() => openArticle(article)}>{formatLabel(article.category) === 'Article' ? article.title : plainText(article.body)}</button><span>Stored narration when ready · browser voice otherwise</span></div><span className="audio-duration">{readMinutes(article.body)} min</span></article>)}</div></>}

    {tab === 'Chat' && <div className="chat-preview"><div className="chat-disclaimer"><Icon name="message" size={19} /><span><strong>Reader chat</strong><small>Send private messages to other ReadSphere users. Follow a writer to see their new posts and articles in the Following feed.</small></span></div><div className="chat-layout"><div className="conversation-list"><span className="eyebrow">CONVERSATIONS</span>{conversations.length ? conversations.map((conversation) => <button type="button" className={`conversation-row ${chatUser?.id === conversation.id ? 'active' : ''}`} key={conversation.id} onClick={() => void openChat({ id: conversation.id, name: conversation.name })}><span className="avatar chat-avatar">{conversation.name.charAt(0).toUpperCase()}</span><span><strong>{conversation.name}</strong><small>{conversation.lastMessage ? `${conversation.lastMessage.mine ? 'You: ' : ''}${conversation.lastMessage.body}` : 'No messages yet'}</small></span>{conversation.blockedByMe && <span className="chat-restricted-tag">Blocked</span>}{conversation.unreadCount > 0 && <span className="chat-unread">{conversation.unreadCount}</span>}</button>) : <p className="space-rail-empty">No messages yet. Choose a person below to say hello.</p>}<span className="eyebrow chat-people-label">PEOPLE</span>{writers.map((writer) => <button type="button" className={`conversation-row ${chatUser?.id === writer.id ? 'active' : ''}`} key={writer.id} onClick={() => void openChat({ id: writer.id, name: writer.name })}><span className="avatar chat-avatar">{writer.name.charAt(0).toUpperCase()}</span><span><strong>{writer.name}</strong><small>{writer.postCount} {writer.postCount === 1 ? 'post' : 'posts'} · {writer.followerCount} {writer.followerCount === 1 ? 'follower' : 'followers'}</small></span></button>)}</div><div className="chat-thread">{chatUser ? <><div className="chat-thread-head"><strong>{chatUser.name}</strong><button type="button" className={`space-follow-mini ${(writers.find((writer) => writer.id === chatUser.id)?.following ?? conversations.find((item) => item.id === chatUser.id)?.following) ? 'following' : ''}`} onClick={() => void toggleFollow(chatUser.id, chatUser.name)}>{(writers.find((writer) => writer.id === chatUser.id)?.following ?? conversations.find((item) => item.id === chatUser.id)?.following) ? 'Following' : 'Follow'}</button><button type="button" className="chat-head-action" onClick={() => void toggleChatBlock()}>{chatBlockedByMe ? 'Unblock' : 'Block'}</button><button type="button" className="chat-head-action" onClick={() => { setReportTarget({}); setReportDetail(''); setChatError(''); }}>Report</button></div>{chatError && <p className="login-error" role="alert">{chatError}</p>}{chatLoading ? <p>Loading messages…</p> : <div className="chat-messages">{chatMessages.length ? chatMessages.map((item) => <div className={`chat-message-row ${item.mine ? 'mine' : 'theirs'}`} key={item.id}><p className={`chat-message ${item.mine ? 'mine' : 'theirs'}`}>{item.body}</p>{!item.mine && <button type="button" className="chat-message-report" onClick={() => { setReportTarget({ messageId: item.id }); setReportDetail(''); setChatError(''); }}>Report</button>}</div>) : <p className="chat-empty">Say hello to {chatUser.name}.</p>}</div>}<div ref={chatEndRef} />{reportTarget && <form className="chat-report-form" onSubmit={(event) => void submitReport(event)}><strong>{reportTarget.messageId ? `Report a message from ${chatUser.name}` : `Report ${chatUser.name}`}</strong><label>Reason<select value={reportReason} onChange={(event) => setReportReason(event.target.value as ReportReason)}><option value="spam">Spam</option><option value="harassment">Harassment</option><option value="abuse">Abuse</option><option value="impersonation">Impersonation</option><option value="other">Other</option></select></label><textarea aria-label="Report details" maxLength={1000} rows={2} value={reportDetail} onChange={(event) => setReportDetail(event.target.value)} placeholder="Tell the moderators what happened (optional)" /><div className="chat-report-actions"><button type="button" className="button button-outline" onClick={() => setReportTarget(null)}>Cancel</button><button type="submit" className="button button-dark" disabled={reportBusy}>{reportBusy ? 'Sending…' : 'Send report'}</button></div></form>}{chatBlockedByMe || chatBlockedMe ? <p className="chat-blocked-note">{chatBlockedByMe ? `You blocked ${chatUser.name}. Unblock them to send messages.` : 'You cannot send messages to this reader.'}</p> : <form className="chat-composer" onSubmit={(event) => void sendMessage(event)}><input aria-label="Message" value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder={`Message ${chatUser.name}...`} /><button className="button button-dark" type="submit" disabled={!chatDraft.trim()}>Send</button></form>}</> : <p className="chat-empty">Choose a person to start a conversation.</p>}</div></div></div>}

    {tab === 'My writing' && <div className="space-writing">
      <div className="space-writing-head">
        <div><span className="eyebrow">YOUR WRITING</span><h2>Drafts and published posts</h2><p>Half-written articles save here automatically. Open a draft to keep writing.</p></div>
        <button type="button" className="button button-dark" onClick={startNewArticle}><Icon name="pen" size={15} /> New article</button>
      </div>
      {earnings && <section className="space-earnings-card" aria-label="Your earnings">
        <div className="space-earnings-total"><span className="eyebrow">YOUR EARNINGS</span><strong>{formatMoney(earnings.usd.totalCents, 'USD')} · {formatMoney(earnings.inr.totalCents, 'INR')}</strong><small>{earnings.sales} paid {earnings.sales === 1 ? 'sale' : 'sales'} · {earnings.sharePercent}% writer share</small></div>
        <div className="space-earnings-recent">
          <p>Add USD and INR prices to paid articles or add a firewall while writing. Book, audiobook and rental sales from Book Studio also show here. You earn {earnings.sharePercent}% of each sale.</p>
          {earnings.recent.length > 0 ? <ul>{earnings.recent.map((sale) => <li key={sale.id}><span>{sale.title}</span><strong>+{formatMoney(sale.authorEarningsCents, sale.currency)}</strong></li>)}</ul> : <small>No paid sales yet. Sell a paid post, or publish a paid book in Book Studio.</small>}
        </div>
        <div className="space-payout-block">
          <span className="eyebrow">PAYOUT STATUS</span>
          <p>Waiting to be sent: {formatMoney(earnings.payouts.pendingUsdCents, 'USD')} · {formatMoney(earnings.payouts.pendingInrCents, 'INR')}. Sent to you: {formatMoney(earnings.payouts.sentUsdCents, 'USD')} · {formatMoney(earnings.payouts.sentInrCents, 'INR')}.</p>
          {earnings.payouts.history.length > 0 ? <details><summary>Payout history ({earnings.payouts.history.length})</summary><ul>{earnings.payouts.history.map((row) => <li key={row.id}><span>{row.title}<small>{payoutStatusLabel(row.status)}{row.payoutMarkedAt ? ` · ${new Date(row.payoutMarkedAt).toLocaleDateString()}` : ''}{row.payoutNote ? ` · ${row.payoutNote}` : ''}</small></span><strong>+{formatMoney(row.authorEarningsCents, row.currency)}</strong></li>)}</ul></details> : <small>No payout records yet.</small>}
        </div>
      </section>}
      {myDrafts.length > 0 && <section className="space-writing-section">
        <div className="space-feed-head"><h2>Drafts</h2><span>{myDrafts.length} {myDrafts.length === 1 ? 'draft' : 'drafts'}</span></div>
        <div className="space-writing-grid">{myDrafts.map((article) => <article className="space-writing-card" key={article.id}>
          <span className="eyebrow">DRAFT · {timeAgo(article.updatedAt)}</span>
          <h3>{article.title.trim() || 'Untitled draft'}</h3>
          <p>{plainText(article.body).slice(0, 180) || 'No text yet. Open this draft to start writing.'}</p>
          <div className="space-writing-actions">
            <button type="button" className="button button-dark" onClick={() => openDraft(article)}>Continue writing</button>
            <button type="button" className="button button-outline" onClick={() => void publishDraft(article)}>Publish</button>
            <button type="button" className="space-writing-delete" onClick={() => void deleteArticle(article)}>Delete</button>
          </div>
        </article>)}</div>
      </section>}
      {myPublished.length > 0 && <section className="space-writing-section">
        <div className="space-feed-head"><h2>Published</h2><span>{myPublished.length} {myPublished.length === 1 ? 'post' : 'posts'}</span></div>
        <div className="space-writing-grid">{myPublished.map((article) => <article className="space-writing-card" key={article.id}>
          <span className="eyebrow">PUBLISHED · {formatLabel(article.category).toUpperCase()} · {timeAgo(article.createdAt)}</span>
          <h3>{article.title.trim() || plainText(article.body).slice(0, 60) || 'Post'}</h3>
          <p>{plainText(article.body, postFormat(article.category) === 'two-liner').slice(0, 180)}</p>
          <div className="space-writing-actions">
            <button type="button" className="button button-outline" onClick={() => openArticle(article)}>Read</button>
            <button type="button" className="space-writing-delete" onClick={() => void deleteArticle(article)}>Delete</button>
          </div>
        </article>)}</div>
      </section>}
      {!myDrafts.length && !myPublished.length && <div className="space-empty">
        <span className="empty-icon"><Icon name="pen" size={24} /></span>
        <h2>Every good post starts somewhere</h2>
        <p>Start a full article. It saves as a draft while you write, then you can publish it to Space.</p>
        <button type="button" className="button button-dark" onClick={startNewArticle}>Start writing <span>↗</span></button>
      </div>}
    </div>}
    {audioPlayer && <NarrationPlayer title={audioPlayer.title} playing={!audioPlayer.paused} currentTime={audioPlayer.currentTime} duration={audioPlayer.duration} rate={audioPlayer.rate} onToggle={toggleAudioPlay} onSeek={setAudioPosition} onSkip={seekAudio} onRate={cycleAudioRate} onClose={stopNarration} />}
  </div>;
}

type PublicDraft = { title: string; subtitle: string; body: string; status: 'DRAFT' | 'PUBLISHED'; updatedAt: string; author: { name: string } };

export function PublicDraftPage() {
  const { token = '' } = useParams();
  const [draft, setDraft] = useState<PublicDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    apiJson<PublicDraft>(`/space/drafts/${encodeURIComponent(token)}`)
      .then((result) => { if (active) { setDraft(result); setError(''); } })
      .catch((cause: unknown) => { if (active) { setDraft(null); setError(errorText(cause, 'This draft link is not valid.')); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);
  return <div className="listing-page feature-page space-page">
    <PageIntro label={draft?.status === 'PUBLISHED' ? 'SPACE POST' : 'SECRET DRAFT LINK'} title={draft ? (draft.title.trim() || 'Untitled draft') : loading ? 'Loading draft…' : 'Draft not found'} description={draft?.status === 'PUBLISHED' ? 'This post is published on Space.' : 'This is an unpublished draft. Anyone with this link can read it.'} />
    {error && <p className="login-error" role="alert">{error}</p>}
    {loading && <p>Loading draft…</p>}
    {draft && <article className="article-reading-view space-reading-view">
      <span className="eyebrow space-reading-eyebrow">{draft.status === 'PUBLISHED' ? 'PUBLISHED' : 'UNPUBLISHED DRAFT'} · {draft.author.name.toUpperCase()}</span>
      {draft.subtitle && <p className="article-reading-subtitle">{draft.subtitle}</p>}
      <div className="article-reading-body"><MarkdownBody body={draft.body || 'This draft has no text yet.'} /></div>
    </article>}
  </div>;
}
