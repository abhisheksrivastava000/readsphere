import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Icon } from './Icon';
import { apiJson, authenticatedFetch, responseError } from '../utils/apiClient';
import '../stories.css';

type StoryKind = 'TEXT' | 'IMAGE' | 'AUDIO' | 'VIDEO';
type StoryMode = StoryKind;

type StoryItem = {
  id: string;
  userId: string;
  userName: string;
  avatarUrl: string | null;
  kind: StoryKind;
  text: string;
  mediaUrl: string | null;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string;
  expiresAt: string;
  mine: boolean;
};

type StoryGroup = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  mine: boolean;
  stories: StoryItem[];
};

const STORY_DURATION_MS = 5000;
const STORY_MODES: { id: StoryMode; label: string }[] = [
  { id: 'TEXT', label: 'Text' },
  { id: 'IMAGE', label: 'Image' },
  { id: 'AUDIO', label: 'Audio' },
  { id: 'VIDEO', label: 'Video' },
];
const STORY_ACCEPT: Record<StoryMode, string> = {
  TEXT: '',
  IMAGE: 'image/png,image/jpeg,image/gif,image/webp,image/avif',
  AUDIO: 'audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/m4a,audio/ogg,audio/wav,audio/x-wav,audio/webm',
  VIDEO: 'video/mp4,video/webm,video/quicktime,video/ogg',
};
const STORY_HINT: Record<StoryMode, string> = {
  TEXT: 'Write up to 500 characters. Your text story sits on a warm gradient.',
  IMAGE: 'PNG, JPEG, GIF, WebP or AVIF · up to 10 MB',
  AUDIO: 'MP3, M4A, OGG, WAV or WebM · up to 25 MB',
  VIDEO: 'MP4, WebM, MOV or OGG · up to 25 MB',
};

function initial(name: string) {
  return (name.trim().charAt(0) || 'R').toUpperCase();
}

function timeAgo(value: string) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

function tintFor(name: string) {
  const palette = ['#d8b4fe', '#fecaca', '#fed7aa', '#bbf7d0', '#bfdbfe', '#fde68a'];
  const code = name.split('').reduce((total, char) => total + char.charCodeAt(0), 0);
  return palette[code % palette.length];
}

export function StoriesRail({ onNotify, variant = 'web' }: { onNotify: (message: string) => void; variant?: 'web' | 'mobile' }) {
  const [groups, setGroups] = useState<StoryGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [composerOpen, setComposerOpen] = useState(false);
  const [storyMode, setStoryMode] = useState<StoryMode>('TEXT');
  const [storyText, setStoryText] = useState('');
  const [storyFile, setStoryFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [storyUploading, setStoryUploading] = useState(false);
  const [storyError, setStoryError] = useState('');
  const storyFileRef = useRef<HTMLInputElement>(null);

  const [viewer, setViewer] = useState<{ groupId: string; storyId: string } | null>(null);
  const [progress, setProgress] = useState(0);

  const fetchStories = async () => {
    try {
      const data = await apiJson<StoryGroup[]>('/stories');
      const list = Array.isArray(data) ? data : [];
      setGroups(list);
      setLoadError('');
      return list;
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load stories.');
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiJson<StoryGroup[]>('/stories')
      .then((data) => {
        if (!active) return;
        setGroups(Array.isArray(data) ? data : []);
        setLoadError('');
      })
      .catch((cause: unknown) => {
        if (active) setLoadError(cause instanceof Error ? cause.message : 'Could not load stories.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  useEffect(() => {
    if (!storyFile) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(storyFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [storyFile]);

  const viewerGroup = viewer ? groups.find((group) => group.userId === viewer.groupId) : undefined;
  const viewerStoryIndex = viewerGroup && viewer ? viewerGroup.stories.findIndex((story) => story.id === viewer.storyId) : -1;
  const viewerStory = viewerGroup && viewerStoryIndex >= 0 ? viewerGroup.stories[viewerStoryIndex] : undefined;

  const nextStory = () => {
    if (!viewerGroup || viewerStoryIndex < 0) {
      setViewer(null);
      return;
    }
    if (viewerStoryIndex + 1 < viewerGroup.stories.length) {
      setViewer({ groupId: viewerGroup.userId, storyId: viewerGroup.stories[viewerStoryIndex + 1].id });
      return;
    }
    const groupIndex = groups.findIndex((group) => group.userId === viewerGroup.userId);
    const nextGroup = groups[groupIndex + 1];
    if (nextGroup?.stories.length) {
      setViewer({ groupId: nextGroup.userId, storyId: nextGroup.stories[0].id });
      return;
    }
    setViewer(null);
  };

  const prevStory = () => {
    if (!viewerGroup || viewerStoryIndex < 0) return;
    if (viewerStoryIndex > 0) {
      setViewer({ groupId: viewerGroup.userId, storyId: viewerGroup.stories[viewerStoryIndex - 1].id });
      return;
    }
    const groupIndex = groups.findIndex((group) => group.userId === viewerGroup.userId);
    const previousGroup = groups[groupIndex - 1];
    if (previousGroup?.stories.length) {
      setViewer({ groupId: previousGroup.userId, storyId: previousGroup.stories[previousGroup.stories.length - 1].id });
    }
  };

  const nextRef = useRef(nextStory);
  const prevRef = useRef(prevStory);
  nextRef.current = nextStory;
  prevRef.current = prevStory;

  useEffect(() => {
    if (!viewerStory) return;
    setProgress(0);
    if (viewerStory.kind !== 'TEXT' && viewerStory.kind !== 'IMAGE') return;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const value = Math.min(1, (Date.now() - start) / STORY_DURATION_MS);
      setProgress(value);
      if (value >= 1) {
        window.clearInterval(timer);
        nextRef.current();
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [viewerStory?.id, viewerStory?.kind]);

  useEffect(() => {
    if (!viewer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setViewer(null);
      else if (event.key === 'ArrowRight') nextRef.current();
      else if (event.key === 'ArrowLeft') prevRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [Boolean(viewer)]);

  const openComposer = () => {
    setStoryMode('TEXT');
    setStoryText('');
    setStoryFile(null);
    setStoryError('');
    setComposerOpen(true);
  };

  const closeComposer = () => {
    if (storyUploading) return;
    setComposerOpen(false);
    setStoryError('');
  };

  const pickMode = (mode: StoryMode) => {
    setStoryMode(mode);
    setStoryText('');
    setStoryFile(null);
    setStoryError('');
    if (storyFileRef.current) storyFileRef.current.value = '';
  };

  const onPickFile = (event: ChangeEvent<HTMLInputElement>) => {
    setStoryFile(event.target.files?.[0] ?? null);
    setStoryError('');
  };

  const submitStory = async (event: FormEvent) => {
    event.preventDefault();
    if (storyMode === 'TEXT' && !storyText.trim()) {
      setStoryError('Write something for your story.');
      return;
    }
    if (storyMode !== 'TEXT' && !storyFile) {
      setStoryError('Choose a file for your story.');
      return;
    }
    setStoryUploading(true);
    setStoryError('');
    try {
      const form = new FormData();
      if (storyText.trim()) form.append('text', storyText.trim());
      if (storyMode !== 'TEXT' && storyFile) form.append('file', storyFile);
      const response = await authenticatedFetch('/stories', { method: 'POST', body: form });
      if (!response.ok) throw new Error(await responseError(response));
      const created = await response.json() as StoryItem;
      setComposerOpen(false);
      setStoryText('');
      setStoryFile(null);
      setStoryMode('TEXT');
      if (storyFileRef.current) storyFileRef.current.value = '';
      const refreshed = await fetchStories();
      onNotify('Story shared. It disappears in 24 hours.');
      if (refreshed) {
        const own = refreshed.find((group) => group.mine);
        if (own) setViewer({ groupId: own.userId, storyId: created.id });
      }
    } catch (cause) {
      setStoryError(cause instanceof Error ? cause.message : 'Could not share your story.');
    } finally {
      setStoryUploading(false);
    }
  };

  const deleteViewerStory = async () => {
    if (!viewerStory || !viewerGroup) return;
    if (!window.confirm('Delete this story? This cannot be undone.')) return;
    const remaining = viewerGroup.stories.filter((story) => story.id !== viewerStory.id);
    try {
      await apiJson(`/stories/${encodeURIComponent(viewerStory.id)}`, { method: 'DELETE' });
      if (!remaining.length) setViewer(null);
      else {
        const next = remaining[Math.min(viewerStoryIndex, remaining.length - 1)];
        setViewer({ groupId: viewerGroup.userId, storyId: next.id });
      }
      await fetchStories();
      onNotify('Story deleted.');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not delete the story.');
    }
  };

  return (
    <section className={`stories-rail stories-${variant}`} aria-label="Stories">
      <div className="stories-track">
        <button type="button" className="story-bubble story-add-bubble" onClick={openComposer}>
          <span className="story-avatar story-add-avatar"><Icon name="plus" size={22} /></span>
          <span className="story-name">Add story</span>
        </button>
        {loading && groups.length === 0 && (
          <>
            <span className="story-bubble story-skeleton" aria-hidden="true"><span className="story-avatar" /><span className="story-name" /></span>
            <span className="story-bubble story-skeleton" aria-hidden="true"><span className="story-avatar" /><span className="story-name" /></span>
          </>
        )}
        {groups.map((group) => (
          <button
            type="button"
            key={group.userId}
            className="story-bubble"
            onClick={() => setViewer({ groupId: group.userId, storyId: group.stories[0].id })}
          >
            <span className="story-avatar story-avatar-ring">
              {group.avatarUrl ? <img src={group.avatarUrl} alt="" /> : <span style={{ background: tintFor(group.name) }}>{initial(group.name)}</span>}
            </span>
            <span className="story-name">{group.mine ? 'Your story' : group.name}</span>
          </button>
        ))}
      </div>
      {loadError && (
        <div className="stories-error" role="alert">
          <span>{loadError}</span>
          <button type="button" onClick={() => setReloadTick((tick) => tick + 1)}>Try again</button>
        </div>
      )}

      {composerOpen && (
        <div className="story-modal-backdrop" onClick={closeComposer}>
          <form className="story-composer" role="dialog" aria-modal="true" aria-label="Add to your story" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void submitStory(event)}>
            <div className="story-composer-head">
              <strong>Add to your story</strong>
              <button type="button" className="story-icon-button" onClick={closeComposer} aria-label="Close"><Icon name="close" size={19} /></button>
            </div>
            <div className="story-mode-tabs" role="tablist" aria-label="Story type">
              {STORY_MODES.map((mode) => (
                <button type="button" key={mode.id} role="tab" aria-selected={storyMode === mode.id} className={storyMode === mode.id ? 'active' : ''} onClick={() => pickMode(mode.id)}>
                  {mode.label}
                </button>
              ))}
            </div>
            {storyMode === 'TEXT' ? (
              <textarea
                className="story-text-input story-text-input-gradient"
                value={storyText}
                maxLength={500}
                rows={5}
                autoFocus
                placeholder="Share a moment…"
                aria-label="Story text"
                onChange={(event) => setStoryText(event.target.value)}
              />
            ) : (
              <>
                <label className="story-file-pick">
                  {storyMode === 'IMAGE' ? 'Choose an image' : storyMode === 'AUDIO' ? 'Choose an audio file' : 'Choose a video file'}
                  <input key={storyMode} ref={storyFileRef} type="file" accept={STORY_ACCEPT[storyMode]} onChange={onPickFile} />
                  <small>{STORY_HINT[storyMode]}{storyFile ? ` · ${storyFile.name}` : ''}</small>
                </label>
                {previewUrl && (
                  <div className="story-preview">
                    {storyMode === 'IMAGE' && <img src={previewUrl} alt="Story preview" />}
                    {storyMode === 'VIDEO' && <video src={previewUrl} controls playsInline />}
                    {storyMode === 'AUDIO' && <audio src={previewUrl} controls />}
                  </div>
                )}
                <textarea
                  className="story-text-input"
                  value={storyText}
                  maxLength={500}
                  rows={2}
                  placeholder="Add a caption (optional)"
                  aria-label="Story caption"
                  onChange={(event) => setStoryText(event.target.value)}
                />
              </>
            )}
            {storyMode === 'TEXT' && <small className="story-mode-hint">{STORY_HINT.TEXT}</small>}
            {storyError && <p className="story-error" role="alert">{storyError}</p>}
            <div className="story-composer-foot">
              <span>{storyText.length}/500</span>
              <button type="submit" className="story-share-button" disabled={storyUploading || (storyMode === 'TEXT' ? !storyText.trim() : !storyFile)}>
                {storyUploading ? 'Sharing…' : 'Share story'}
              </button>
            </div>
          </form>
        </div>
      )}

      {viewerStory && viewerGroup && (
        <div className="story-viewer" role="dialog" aria-modal="true" aria-label={`Story from ${viewerGroup.mine ? 'you' : viewerGroup.name}`}>
          <div className={`story-viewer-backdrop ${viewerStory.kind === 'TEXT' || viewerStory.kind === 'AUDIO' ? 'is-gradient' : ''}`} />
          <div className="story-progress" aria-hidden="true">
            {viewerGroup.stories.map((story, index) => (
              <span key={story.id} className="story-progress-seg">
                <i style={{ width: index < viewerStoryIndex ? '100%' : index === viewerStoryIndex ? `${Math.round(progress * 100)}%` : '0%' }} />
              </span>
            ))}
          </div>
          <div className="story-viewer-head">
            <div className="story-viewer-user">
              <span className="story-viewer-avatar">
                {viewerStory.avatarUrl ? <img src={viewerStory.avatarUrl} alt="" /> : <span style={{ background: tintFor(viewerGroup.name) }}>{initial(viewerGroup.name)}</span>}
              </span>
              <div>
                <strong>{viewerGroup.mine ? 'Your story' : viewerGroup.name}</strong>
                <small>{timeAgo(viewerStory.createdAt)}</small>
              </div>
            </div>
            {viewerStory.mine && <button type="button" className="story-viewer-delete" onClick={() => void deleteViewerStory()}>Delete</button>}
            <button type="button" className="story-viewer-close" onClick={() => setViewer(null)} aria-label="Close story"><Icon name="close" size={22} /></button>
          </div>
          <button type="button" className="story-nav story-nav-prev" onClick={prevStory} aria-label="Previous story" />
          <button type="button" className="story-nav story-nav-next" onClick={nextStory} aria-label="Next story" />
          <div className="story-viewer-body">
            {viewerStory.kind === 'TEXT' && (
              <div className="story-text-card"><p>{viewerStory.text}</p></div>
            )}
            {viewerStory.kind === 'IMAGE' && viewerStory.mediaUrl && (
              <div className="story-media-frame">
                <img className="story-image-content" src={viewerStory.mediaUrl} alt={viewerStory.text || 'Story image'} />
                {viewerStory.text && <p className="story-caption">{viewerStory.text}</p>}
              </div>
            )}
            {viewerStory.kind === 'VIDEO' && viewerStory.mediaUrl && (
              <div className="story-media-frame">
                <video
                  key={viewerStory.id}
                  className="story-video-content"
                  src={viewerStory.mediaUrl}
                  autoPlay
                  playsInline
                  controls
                  onTimeUpdate={(event) => {
                    const video = event.currentTarget;
                    if (Number.isFinite(video.duration) && video.duration > 0) setProgress(Math.min(1, video.currentTime / video.duration));
                  }}
                  onEnded={nextStory}
                />
                {viewerStory.text && <p className="story-caption">{viewerStory.text}</p>}
              </div>
            )}
            {viewerStory.kind === 'AUDIO' && viewerStory.mediaUrl && (
              <div className="story-audio-card">
                <span className="story-audio-disc"><Icon name="headphones" size={42} /></span>
                {viewerStory.text && <p>{viewerStory.text}</p>}
                <audio
                  key={viewerStory.id}
                  src={viewerStory.mediaUrl}
                  autoPlay
                  controls
                  onTimeUpdate={(event) => {
                    const audio = event.currentTarget;
                    if (Number.isFinite(audio.duration) && audio.duration > 0) setProgress(Math.min(1, audio.currentTime / audio.duration));
                  }}
                  onEnded={nextStory}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
