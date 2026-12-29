import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { apiJson, authenticatedFetch, responseError } from '../utils/apiClient';
import { PageIntro, errorText } from './PreviewPages';
import '../podcasts.css';

type PodcastSummary = {
  id: string;
  title: string;
  description: string;
  ownerId: string;
  ownerName: string;
  mine: boolean;
  episodeCount: number;
  createdAt: string;
  updatedAt: string;
};

type PodcastEpisode = {
  id: string;
  title: string;
  description: string;
  kind: 'AUDIO' | 'VIDEO';
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  streamUrl: string;
};

type PodcastDetail = PodcastSummary & { episodes: PodcastEpisode[] };

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function PodcastsPage() {
  const [podcasts, setPodcasts] = useState<PodcastSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [selected, setSelected] = useState<PodcastDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [episodeTitle, setEpisodeTitle] = useState('');
  const [episodeDescription, setEpisodeDescription] = useState('');
  const [episodeFile, setEpisodeFile] = useState<File | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadPodcasts = async () => {
    try {
      const list = await apiJson<PodcastSummary[]>('/podcasts');
      setPodcasts(list);
      setListError('');
    } catch (cause) {
      setListError(errorText(cause, 'Could not load podcasts.'));
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    void loadPodcasts();
  }, []);

  const openPodcast = async (id: string) => {
    setNotice('');
    setDetailError('');
    setUploadError('');
    setDetailLoading(true);
    try {
      const detail = await apiJson<PodcastDetail>(`/podcasts/${encodeURIComponent(id)}`);
      setSelected(detail);
    } catch (cause) {
      setSelected(null);
      setDetailError(errorText(cause, 'Could not load this podcast.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const createPodcast = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    setNotice('');
    if (!newTitle.trim()) {
      setFormError('Add a podcast title.');
      return;
    }
    setCreateBusy(true);
    try {
      const created = await apiJson<PodcastDetail>('/podcasts', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle.trim(), description: newDescription.trim() }),
      });
      setPodcasts((current) => [{ ...created, episodeCount: 0 }, ...current]);
      setSelected(created);
      setNewTitle('');
      setNewDescription('');
      setCreating(false);
      setNotice('Podcast created. Upload the first episode below.');
    } catch (cause) {
      setFormError(errorText(cause, 'Could not create the podcast.'));
    } finally {
      setCreateBusy(false);
    }
  };

  const deletePodcast = async (podcast: PodcastDetail) => {
    if (!window.confirm(`Delete "${podcast.title}" and all of its episodes? This cannot be undone.`)) return;
    try {
      await apiJson(`/podcasts/${encodeURIComponent(podcast.id)}`, { method: 'DELETE' });
      setPodcasts((current) => current.filter((item) => item.id !== podcast.id));
      setSelected((current) => current?.id === podcast.id ? null : current);
      setNotice('Podcast deleted.');
    } catch (cause) {
      setDetailError(errorText(cause, 'Could not delete the podcast.'));
    }
  };

  const uploadEpisode = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setUploadError('');
    setNotice('');
    if (!episodeTitle.trim()) {
      setUploadError('Add an episode title.');
      return;
    }
    if (!episodeFile) {
      setUploadError('Choose an audio or video file (up to 25 MB).');
      return;
    }
    setUploadBusy(true);
    try {
      const form = new FormData();
      form.append('title', episodeTitle.trim());
      form.append('description', episodeDescription.trim());
      form.append('file', episodeFile);
      const response = await authenticatedFetch(`/podcasts/${encodeURIComponent(selected.id)}/episodes`, {
        method: 'POST',
        body: form,
      });
      if (!response.ok) throw new Error(await responseError(response));
      const episode = await response.json() as PodcastEpisode;
      setSelected((current) => current && current.id === selected.id
        ? { ...current, episodeCount: current.episodeCount + 1, episodes: [episode, ...current.episodes] }
        : current);
      setPodcasts((current) => current.map((item) => item.id === selected.id ? { ...item, episodeCount: item.episodeCount + 1 } : item));
      setEpisodeTitle('');
      setEpisodeDescription('');
      setEpisodeFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotice(`Episode uploaded as ${episode.kind === 'AUDIO' ? 'audio' : 'video'}.`);
    } catch (cause) {
      setUploadError(errorText(cause, 'Could not upload the episode.'));
    } finally {
      setUploadBusy(false);
    }
  };

  const deleteEpisode = async (episode: PodcastEpisode) => {
    if (!selected) return;
    if (!window.confirm(`Delete the episode "${episode.title}"? This cannot be undone.`)) return;
    try {
      await apiJson(`/podcasts/${encodeURIComponent(selected.id)}/episodes/${encodeURIComponent(episode.id)}`, { method: 'DELETE' });
      setSelected((current) => current && current.id === selected.id
        ? { ...current, episodeCount: Math.max(0, current.episodeCount - 1), episodes: current.episodes.filter((item) => item.id !== episode.id) }
        : current);
      setPodcasts((current) => current.map((item) => item.id === selected.id ? { ...item, episodeCount: Math.max(0, item.episodeCount - 1) } : item));
      setNotice('Episode deleted.');
    } catch (cause) {
      setUploadError(errorText(cause, 'Could not delete the episode.'));
    }
  };

  return <div className="listing-page feature-page podcasts-page">
    <PageIntro label="LISTEN & WATCH" title="Podcasts" description="Audio shows and video podcasts from ReadSphere readers, writers and teachers." />
    {notice && <p className="form-success" role="status">{notice}</p>}
    {listError && <p className="login-error" role="alert">{listError}</p>}
    <div className="podcast-layout">
      <aside className="podcast-side">
        <button type="button" className="button button-dark podcast-new-button" onClick={() => { setCreating((open) => !open); setFormError(''); }}><Icon name="plus" size={16} /> {creating ? 'Close form' : 'Start a podcast'}</button>
        {creating && <form className="podcast-form" onSubmit={(event) => void createPodcast(event)}>
          <label>Podcast title<input maxLength={120} value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="The Reading Room" /></label>
          <label>Description<textarea maxLength={2000} rows={3} value={newDescription} onChange={(event) => setNewDescription(event.target.value)} placeholder="What is your show about?" /></label>
          {formError && <p className="login-error" role="alert">{formError}</p>}
          <button type="submit" className="button button-dark" disabled={createBusy}>{createBusy ? 'Creating…' : 'Create podcast'}</button>
        </form>}
        {listLoading && <p>Loading podcasts…</p>}
        {!listLoading && !podcasts.length && <p className="podcast-empty-note">No podcasts yet. Start the first one.</p>}
        <div className="podcast-list">
          {podcasts.map((podcast) => <button type="button" key={podcast.id} className={`podcast-list-row ${selected?.id === podcast.id ? 'active' : ''}`} onClick={() => void openPodcast(podcast.id)}>
            <span className="podcast-list-mark"><Icon name="headphones" size={18} /></span>
            <span className="podcast-list-copy"><strong>{podcast.title}</strong><small>{podcast.ownerName} · {podcast.episodeCount} {podcast.episodeCount === 1 ? 'episode' : 'episodes'}{podcast.mine ? ' · Yours' : ''}</small></span>
          </button>)}
        </div>
      </aside>

      <section className="podcast-main">
        {detailLoading && <p>Loading podcast…</p>}
        {detailError && <p className="login-error" role="alert">{detailError}</p>}
        {!selected && !detailLoading && <div className="podcast-empty">
          <span className="empty-icon"><Icon name="headphones" size={24} /></span>
          <h2>Pick a show, or make your own</h2>
          <p>Open a podcast to play its audio and video episodes. Start a podcast to upload your first episode.</p>
        </div>}
        {selected && !detailLoading && <>
          <header className="podcast-head">
            <div>
              <span className="eyebrow">{selected.mine ? 'YOUR PODCAST' : `BY ${selected.ownerName.toUpperCase()}`} · {selected.episodeCount} {selected.episodeCount === 1 ? 'EPISODE' : 'EPISODES'}</span>
              <h2>{selected.title}</h2>
              {selected.description && <p>{selected.description}</p>}
            </div>
            {selected.mine && <button type="button" className="podcast-delete-button" onClick={() => void deletePodcast(selected)}>Delete podcast</button>}
          </header>

          {selected.mine && <form className="podcast-form podcast-upload-form" onSubmit={(event) => void uploadEpisode(event)}>
            <span className="eyebrow">UPLOAD AN EPISODE</span>
            <div className="podcast-upload-row">
              <label>Episode title<input maxLength={160} value={episodeTitle} onChange={(event) => setEpisodeTitle(event.target.value)} placeholder="Episode 1: First pages" /></label>
              <label>Description<textarea maxLength={2000} rows={2} value={episodeDescription} onChange={(event) => setEpisodeDescription(event.target.value)} placeholder="A short note about this episode (optional)" /></label>
            </div>
            <label>Audio or video file
              <input ref={fileInputRef} type="file" accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/m4a,audio/ogg,audio/wav,audio/x-wav,audio/webm,video/mp4,video/webm,video/quicktime,video/ogg" onChange={(event) => setEpisodeFile(event.target.files?.[0] ?? null)} />
              <small>MP3, M4A, OGG, WAV, WebM, MP4 or MOV · up to 25 MB{episodeFile ? ` · ${episodeFile.name} (${formatBytes(episodeFile.size)})` : ''}</small>
            </label>
            {uploadError && <p className="login-error" role="alert">{uploadError}</p>}
            <button type="submit" className="button button-dark" disabled={uploadBusy}>{uploadBusy ? 'Uploading…' : 'Upload episode'}</button>
          </form>}

          {uploadError && !selected.mine && <p className="login-error" role="alert">{uploadError}</p>}

          {selected.episodes.length ? <div className="podcast-episode-list">{selected.episodes.map((episode) => <article className="podcast-episode" key={episode.id}>
            <div className="podcast-episode-head">
              <div>
                <span className="eyebrow">{episode.kind === 'VIDEO' ? 'VIDEO EPISODE' : 'AUDIO EPISODE'} · {new Date(episode.createdAt).toLocaleDateString()}{episode.sizeBytes ? ` · ${formatBytes(episode.sizeBytes)}` : ''}</span>
                <h3>{episode.title}</h3>
                {episode.description && <p>{episode.description}</p>}
              </div>
              {selected.mine && <button type="button" className="podcast-delete-button" onClick={() => void deleteEpisode(episode)}>Delete</button>}
            </div>
            {episode.kind === 'VIDEO'
              ? <video className="podcast-video" controls preload="metadata" src={episode.streamUrl} />
              : <audio className="podcast-audio" controls preload="metadata" src={episode.streamUrl} />}
          </article>)}</div> : <p className="podcast-empty-note">No episodes yet.{selected.mine ? ' Upload the first one above.' : ''}</p>}
        </>}
      </section>
    </div>
  </div>;
}
