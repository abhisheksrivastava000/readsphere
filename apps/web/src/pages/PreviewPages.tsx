import { useEffect, useRef, useState, type FormEvent, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { books } from '../data/books';
import BookCover from '../components/BookCover';
import { Icon } from '../components/Icon';

type ArticleMedia = { kind: 'image' | 'audio' | 'video'; name: string; url: string };
type Article = { title: string; subtitle?: string; author: string; category: string; body: string; media?: ArticleMedia[] };
type PassageEntry = { text: string; bookId: string; bookTitle: string; author: string; chapter: string; color: string; createdAt: string };
const starterArticles: Article[] = [
  { title: 'The art of beginning again', author: 'Mina Lee', category: 'On living', body: 'There is a kind of courage in returning to the page. Not because the page remembers what you meant to do, but because it offers you the space to begin again.' },
  { title: 'A small guide to paying attention', author: 'Ari Flores', category: 'Creative practice', body: 'Attention is a form of generosity. We give it to the things we hope to understand, and sometimes the things we notice change the shape of the day.' },
  { title: 'What the garden taught me about waiting', author: 'Nina Okafor', category: 'Notes from home', body: 'Nothing in the garden arrives on our schedule. The best we can do is tend the soil, make room for light, and learn what patience looks like in green.' },
];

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

function RichEditor({
  title,
  subtitle,
  body,
  setTitle,
  setSubtitle,
  setBody,
  onCancel,
  onContinue,
  continueLabel,
  authorName = 'abhishek srivastava',
}: {
  title: string;
  subtitle: string;
  body: string;
  setTitle: (value: string) => void;
  setSubtitle: (value: string) => void;
  setBody: (value: string) => void;
  onCancel: () => void;
  onContinue: (event: FormEvent) => void;
  continueLabel: string;
  authorName?: string;
}) {
  const [previewing, setPreviewing] = useState(false);
  const textArea = useRef<HTMLTextAreaElement>(null);

  const insertMarkdown = (before: string, after = '', fallback = '') => {
    const textarea = textArea.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = body.slice(start, end) || fallback;
    const next = `${body.slice(0, start)}${before}${selected}${after}${body.slice(end)}`;
    setBody(next);
    window.requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const applyStyle = (style: string) => {
    if (style === 'Paragraph') insertMarkdown('', '', '');
    if (style === 'Heading 1') insertMarkdown('# ', '', 'Heading');
    if (style === 'Heading 2') insertMarkdown('## ', '', 'Heading');
    if (style === 'Quote') insertMarkdown('> ', '', 'Quote');
  };

  return (
    <form className="rich-editor-shell" onSubmit={onContinue}>
      <header className="rich-editor-header">
        <button type="button" className="rich-editor-back" aria-label="Close editor" onClick={onCancel}>
          <span>‹</span>
        </button>
        <div className="rich-editor-save"><span /> Saved</div>
        <div className="rich-editor-actions">
          <button type="button" className={`rich-preview-button ${previewing ? 'active' : ''}`} onClick={() => setPreviewing((current) => !current)}>Preview</button>
          <button type="submit" className="rich-continue-button">{continueLabel}</button>
        </div>
      </header>

      <div className="rich-editor-toolbar" role="toolbar" aria-label="Markdown formatting">
        <div className="toolbar-cluster toolbar-history">
          <button type="button" className="toolbar-icon" aria-label="Undo" onClick={() => document.execCommand('undo')}>↶</button>
          <button type="button" className="toolbar-icon" aria-label="Redo" onClick={() => document.execCommand('redo')}>↷</button>
          <span className="toolbar-divider" />
        </div>

        <select className="toolbar-select toolbar-style" aria-label="Text style" defaultValue="Style" onChange={(event) => applyStyle(event.target.value)}>
          <option disabled>Style</option>
          <option>Paragraph</option>
          <option>Heading 1</option>
          <option>Heading 2</option>
          <option>Quote</option>
        </select>
        <span className="toolbar-divider" />
        <div className="toolbar-cluster toolbar-format">
          <button type="button" onClick={() => insertMarkdown('**', '**', 'bold text')} aria-label="Bold"><strong>B</strong></button>
          <button type="button" onClick={() => insertMarkdown('*', '*', 'italic text')} aria-label="Italic"><em>I</em></button>
          <button type="button" onClick={() => insertMarkdown('~~', '~~', 'strikethrough')} aria-label="Strikethrough"><s>S</s></button>
          <button type="button" onClick={() => insertMarkdown('`', '`', 'code')} aria-label="Code">&lt;/&gt;</button>
          <button type="button" onClick={() => insertMarkdown('~~', '~~', 'underline')} aria-label="Underline"><u>T</u></button>
          <button type="button" onClick={() => insertMarkdown('~~', '~~', 'highlight')} aria-label="Highlight"><span className="highlight-letter">A</span></button>
          <button type="button" onClick={() => insertMarkdown('<u>', '</u>', 'underlined')} aria-label="Text color"><span className="color-letter">A</span></button>
        </div>
        <span className="toolbar-divider" />
        <div className="toolbar-cluster toolbar-media">
          <button type="button" onClick={() => insertMarkdown('[', '](https://)', 'link')} aria-label="Link">↗</button>
          <button type="button" onClick={() => insertMarkdown('![', '](image-url)', 'image')} aria-label="Image">▧</button>
          <button type="button" onClick={() => insertMarkdown('[Audio: ', ']()', 'audio')} aria-label="Audio">⌁</button>
          <button type="button" onClick={() => insertMarkdown('<video>', '</video>', 'video')} aria-label="Video">▢</button>
          <button type="button" onClick={() => insertMarkdown('<!-- ', ' -->', 'comment')} aria-label="Comment">▣</button>
        </div>
        <span className="toolbar-divider" />
        <div className="toolbar-cluster toolbar-lists">
          <button type="button" onClick={() => insertMarkdown('- ', '', 'List item')} aria-label="Bulleted list">≡</button>
          <button type="button" onClick={() => insertMarkdown('1. ', '', 'List item')} aria-label="Numbered list">☷</button>
          <button type="button" onClick={() => insertMarkdown('- [ ] ', '', 'Task')} aria-label="Checklist">☑</button>
          <button type="button" aria-label="More list options">⌄</button>
        </div>
        <span className="toolbar-divider" />
        <button type="button" className="toolbar-select toolbar-button" onClick={() => insertMarkdown('[', '](button-url)', 'Button')}>Button <span>⌄</span></button>
        <button type="button" className="toolbar-select toolbar-template" onClick={() => setBody(`${body}\n\n## Section title\n\nStart writing...`)}>Template <span>⌄</span></button>
        <button type="button" className="toolbar-select toolbar-more">More <span>⌄</span></button>
      </div>

      <main className="rich-editor-canvas">
        {previewing ? (
          <article className="rich-editor-preview">
            <h1>{title || 'Untitled'}</h1>
            {subtitle && <p className="rich-editor-preview-subtitle">{subtitle}</p>}
            <div className="rich-editor-preview-author">{authorName}</div>
            <div className="rich-editor-preview-body">{body || 'Start writing...'}</div>
          </article>
        ) : (
          <div className="rich-editor-document">
            <button type="button" className="rich-editor-section">
              <span className="folder-icon">▱</span>
              Email header / footer
            </button>
            <input className="rich-editor-title" aria-label="Article title" placeholder="Title" value={title} onChange={(event) => setTitle(event.target.value)} />
            <input className="rich-editor-subtitle" aria-label="Article subtitle" placeholder="Add a subtitle..." value={subtitle} onChange={(event) => setSubtitle(event.target.value)} />
            <div className="rich-editor-author">
              <span>{authorName}</span>
              <button type="button" aria-label="Remove author">×</button>
              <button type="button" className="author-add" aria-label="Add author">+</button>
            </div>
            <textarea ref={textArea} className="rich-editor-body" aria-label="Article body" placeholder="Start writing..." value={body} onChange={(event) => setBody(event.target.value)} />
          </div>
        )}
      </main>

      <footer className="rich-editor-footer">
        <div className="rich-editor-footer-left">
          <button type="button" aria-label="Version history">↶</button>
          <button type="button" aria-label="Editor information">ⓘ</button>
        </div>
        <button type="button" className="rich-editor-settings"><span>⚙</span> Settings</button>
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
  const [notes, setNotes] = useState<{ title: string; body: string; updated: string }[]>(() => stored('readsphere-notes', []));
  const [active, setActive] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const openNew = () => { setActive(-1); setTitle(''); setBody(''); };
  const openNote = (index: number) => { setActive(index); setTitle(notes[index].title); setBody(notes[index].body); };
  const saveNote = () => {
    if (!title.trim() && !body.trim()) return;
    const entry = { title: title.trim() || 'Untitled note', body, updated: new Date().toLocaleDateString() };
    const next = [...notes];
    if (active === null || active === -1) next.unshift(entry); else next[active] = entry;
    setNotes(next); save('readsphere-notes', next); setActive(null);
  };
  return <div className="listing-page feature-page"><PageIntro label="JUST FOR YOU" title="Personal notepad" description="Private drafts and ideas, saved as simple Markdown on this device." /><DemoLabel />
    {active !== null ? <section className="writing-editor"><input className="editor-title" aria-label="Note title" placeholder="A title for this note" value={title} onChange={(event) => setTitle(event.target.value)} /><div className="markdown-hint">Markdown supported · **bold** · *italic* · # heading</div><textarea aria-label="Note body" placeholder="Start writing. This space is yours..." value={body} onChange={(event) => setBody(event.target.value)} /><div className="editor-footer"><button className="button button-outline" onClick={() => downloadMarkdown(title || 'note', `# ${title || 'Untitled note'}\n\n${body}`)}>Export .md</button><button className="button button-outline" onClick={() => setActive(null)}>Cancel</button><button className="button button-dark" onClick={saveNote}>Save note</button></div></section> : <><div className="feature-toolbar"><span>{notes.length} private {notes.length === 1 ? 'note' : 'notes'}</span><button className="button button-dark" onClick={openNew}><Icon name="plus" size={16} /> New note</button></div>{notes.length ? <div className="note-grid">{notes.map((note, index) => <article className="note-card" key={`${note.title}-${index}`}><button className="note-card-open" onClick={() => openNote(index)}><span className="eyebrow">MARKDOWN NOTE · {note.updated}</span><strong>{note.title}</strong><span>{note.body.slice(0, 130) || 'An empty page, ready for an idea.'}</span></button><button className="note-export" onClick={() => downloadMarkdown(note.title, `# ${note.title}\n\n${note.body}`)}>Export .md</button></article>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="pen" size={24} /></span><h2>A quiet place for your thoughts</h2><p>Start a private note. Nothing here is published.</p><button className="button button-dark" onClick={openNew}>Write a note <span>↗</span></button></div>}</>}
  </div>;
}

export function BookStudioPage() {
  const [projects, setProjects] = useState<{ title: string; body: string }[]>(() => stored('readsphere-projects', []));
  const [writing, setWriting] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const create = (event: FormEvent) => {
    event.preventDefault();
    const next = [{ title: title.trim() || 'Untitled book', body }, ...projects];
    setProjects(next); save('readsphere-projects', next); setWriting(false); setTitle(''); setBody('');
  };
  return <div className="listing-page feature-page"><PageIntro label="YOUR WRITING DESK" title="Book Studio" description="Start a manuscript, draft in Markdown, and keep your ideas in one place." /><DemoLabel />
    {writing ? <form className="writing-editor" onSubmit={create}><input className="editor-title" aria-label="Book title" placeholder="Your book's working title" value={title} onChange={(event) => setTitle(event.target.value)} /><div className="markdown-hint">Chapter one · Markdown · Autosave coming later</div><textarea aria-label="Book manuscript" placeholder="# Chapter one&#10;&#10;Every story starts somewhere..." value={body} onChange={(event) => setBody(event.target.value)} /><div className="editor-footer"><button type="button" className="button button-outline" onClick={() => downloadMarkdown(title || 'manuscript', `# ${title || 'Untitled book'}\n\n${body}`)}>Export .md</button><button type="button" className="button button-outline" onClick={() => setWriting(false)}>Cancel</button><button className="button button-dark" type="submit">Save draft</button></div></form> : <><div className="feature-toolbar"><span>{projects.length} writing {projects.length === 1 ? 'project' : 'projects'}</span><button className="button button-dark" onClick={() => setWriting(true)}><Icon name="plus" size={16} /> Start a book</button></div>{projects.length ? <div className="note-grid">{projects.map((project, index) => <article className="studio-project" key={`${project.title}-${index}`}><span className="eyebrow">MANUSCRIPT · DRAFT</span><BookCover book={books[index % books.length]} /><h3>{project.title}</h3><span>{project.body.split(/\s+/).filter(Boolean).length} words</span><button className="note-export" onClick={() => downloadMarkdown(project.title, `# ${project.title}\n\n${project.body}`)}>Export .md</button></article>)}</div> : <div className="studio-empty"><span className="studio-decoration"><Icon name="book" size={32} /></span><h2>There is a book in you.</h2><p>Make a new project and write at your own pace. Publishing and EPUB export will come in a later edition.</p><button className="button button-dark" onClick={() => setWriting(true)}>Start your first draft <span>↗</span></button></div>}</>}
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
  const [saved, setSaved] = useState(false);
  return <div className="listing-page feature-page"><PageIntro label="YOUR ACCOUNT" title="Profile" description="A little about you, and how other readers see you." /><DemoLabel />
    <form className="profile-form" onSubmit={(event) => { event.preventDefault(); save('readsphere-profile', profile); setSaved(true); }}><div className="profile-avatar">R</div><label>Display name<input value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} /></label><label>Email address<input type="email" placeholder="Sign-in is not connected" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} /></label><label>About you<textarea value={profile.bio} onChange={(event) => setProfile({ ...profile, bio: event.target.value })} placeholder="What do you love to read?" /></label><button className="button button-dark" type="submit">Save profile</button>{saved && <span className="form-success">Saved on this device.</span>}</form>
  </div>;
}

export function SettingsPage() {
  const [enabled, setEnabled] = useState(() => stored('readsphere-settings', { reminders: true, analytics: false, largeText: false }));
  const [twoFactorOpen, setTwoFactorOpen] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const toggle = (key: keyof typeof enabled) => { const next = { ...enabled, [key]: !enabled[key] }; setEnabled(next); save('readsphere-settings', next); };
  return <div className="listing-page feature-page"><PageIntro label="MAKE IT YOURS" title="Settings" description="Reading preferences and account security." /><DemoLabel />
    <div className="settings-list"><SettingToggle title="Reading reminders" description="A gentle nudge to make time for a few pages." enabled={enabled.reminders} onToggle={() => toggle('reminders')} /><SettingToggle title="Larger reading text" description="Use a larger default size in the reader." enabled={enabled.largeText} onToggle={() => toggle('largeText')} /><SettingToggle title="Share anonymous usage data" description="Help improve the app. No reading content is shared." enabled={enabled.analytics} onToggle={() => toggle('analytics')} /><div className="security-card"><span className="eyebrow">ACCOUNT SECURITY</span><h3>Two-factor authentication</h3><p>Use an authenticator app as a second step at sign-in. Real TOTP enrollment and backup codes require the authentication service.</p><button className="button button-outline" onClick={() => setTwoFactorOpen(!twoFactorOpen)}>{twoFactorOpen ? 'Close setup preview' : 'Set up 2FA'}</button>{twoFactorOpen && <div className="two-factor-preview"><div className="qr-placeholder"><Icon name="settings" size={27} /><span>QR setup unavailable</span></div><div><strong>Connect an authenticator app</strong><p>A production flow will generate a unique secret, verify a time-based code, and offer single-use backup codes. No secret or code is generated in this preview.</p><label>6-digit verification code<input inputMode="numeric" maxLength={6} value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, ''))} placeholder="000000" /></label><button className="button button-dark" disabled={verificationCode.length !== 6}>Verification requires authentication service</button></div></div>}</div></div>
  </div>;
}

function SettingToggle({ title, description, enabled, onToggle }: { title: string; description: string; enabled: boolean; onToggle: () => void }) {
  return <div className="setting-row"><div><strong>{title}</strong><span>{description}</span></div><button className={`toggle ${enabled ? 'on' : ''}`} role="switch" aria-checked={enabled} aria-label={title} onClick={onToggle}><i /></button></div>;
}

export function LoginPage({ onNotify }: { onNotify: (message: string) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onNotify('Email authentication is not connected. No account was created and no credentials were sent.');
    setPassword('');
  };
  return <div className="listing-page feature-page"><PageIntro label="YOUR READING LIFE" title={mode === 'login' ? 'Welcome back.' : 'Make room for stories.'} description="Sign in to keep your shelf, notes, and reading progress together." />
    <div className="auth-preview"><div className="auth-methods"><button className="google-login" onClick={() => onNotify('Google sign-in is not connected in this preview.')}>G <span>Continue with Google</span></button><div className="auth-divider"><span>OR WITH EMAIL</span></div><form onSubmit={submit}><label>Email address<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label><label>Password<input required type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" minLength={10} /></label><button className="button button-dark" type="submit">{mode === 'login' ? 'Sign in' : 'Create account'} <span>↗</span></button></form><button className="auth-switch" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'New to ReadSphere? Create an account' : 'Already have an account? Sign in'}</button></div><div className="auth-note"><span className="studio-decoration"><Icon name="book" size={27} /></span><span className="eyebrow">YOUR SPACE, YOUR PACE</span><p>Your reading notes and private writing belong to you.</p><small>Sign-in and account creation are displayed for product design. Authentication is not connected, and credentials are not transmitted.</small></div></div>
  </div>;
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
  const [drafting, setDrafting] = useState(false);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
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
    const article = { title: title.trim(), subtitle: subtitle.trim(), author: 'You', category: 'Your writing', body, media };
    const next = [article, ...articles];
    setArticles(next); save('readsphere-articles', next.map(({ title: articleTitle, subtitle: articleSubtitle, author, category, body: articleBody }) => ({ title: articleTitle, subtitle: articleSubtitle, author, category, body: articleBody }))); setTitle(''); setSubtitle(''); setBody(''); setMedia([]); setDrafting(false); setSelectedArticle(article); setTab('Read'); onNotify('Your article was published in this local preview.');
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
      <div className="article-reading-actions"><button className="button button-outline" onClick={() => toggleNarration(selectedArticle)}>{playing === selectedArticle.title ? 'Stop narration' : 'Listen to article'}</button></div>
      <div className="article-reading-body">{selectedArticle.body.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
      {selectedArticle.media?.map((item, index) => item.kind === 'image'
        ? <img className="article-reading-media" key={`${item.name}-${index}`} src={item.url} alt={item.name} />
        : item.kind === 'video'
          ? <video className="article-reading-media" key={`${item.name}-${index}`} src={item.url} controls aria-label={`Video: ${item.name}`} />
          : <audio className="article-reading-audio" key={`${item.name}-${index}`} src={item.url} controls aria-label={`Audio: ${item.name}`} />)}
      <p className="article-narration-note">Listen uses your browser’s voice. Generated audiobook editions are not connected in this preview.</p>
    </article> : <><div className="feature-toolbar"><span>Stories for curious minds</span><button className="button button-dark" onClick={() => setDrafting(true)}><Icon name="plus" size={16} /> Write an article</button></div>{drafting && <RichEditor title={title} subtitle={subtitle} body={body} setTitle={setTitle} setSubtitle={setSubtitle} setBody={setBody} onCancel={() => { setDrafting(false); setMedia([]); }} onContinue={submitArticle} continueLabel="Continue" />}<div className="article-list">{articles.map((article, index) => <article className="article-card" key={`${article.title}-${index}`}><div className={`article-art article-art-${index % 3}`}>{article.media?.[0]?.kind === 'image' ? <img src={article.media[0].url} alt={article.media[0].name} /> : <><span>{article.category}</span><i>✳</i></>}</div><div className="article-copy"><span className="eyebrow">{article.category.toUpperCase()} · 4 MIN READ</span><h2><button className="article-open-button" onClick={() => setSelectedArticle(article)}>{article.title}</button></h2><p>{article.body}</p><button className="article-open-link" onClick={() => setSelectedArticle(article)}>Read article ↗</button><div className="article-byline"><span className="avatar article-avatar">{article.author[0]}</span><span>{article.author}</span><button onClick={() => onNotify('Article comments are text-only in the product design. Comments are not connected in this preview.')}>Comment</button></div><button className="listen-inline" onClick={() => toggleNarration(article)}>{playing === article.title ? '■ Stop narration' : '▶ Listen to article'}</button></div></article>)}</div></>)}
    {tab === 'Listen' && <><div className="listen-intro"><span className="listen-wave">♫</span><div><h2>Good words, out loud.</h2><p>Listen with your browser’s voice or open the full article in Read.</p></div></div><div className="listen-list">{articles.map((article, index) => <article className="listen-card" key={`${article.title}-${index}`}><button className={`play-button ${playing === article.title ? 'playing' : ''}`} aria-label={`${playing === article.title ? 'Stop' : 'Play'} ${article.title}`} onClick={() => toggleNarration(article)}>{playing === article.title ? '■' : '▶'}</button><div><span className="eyebrow">{article.author.toUpperCase()} · ARTICLE</span><button className="listen-article-link" onClick={() => { setSelectedArticle(article); setTab('Read'); }}>{article.title}</button><span>Browser narration · No audio file generated</span></div><span className="audio-duration">Article</span></article>)}</div></>}
    {tab === 'Chat' && <div className="chat-preview"><div className="chat-disclaimer"><Icon name="message" size={19} /><span><strong>Reader chat preview</strong><small>Private messaging needs accounts, blocking, reporting, and moderation. This local demo is not sent to anyone.</small></span></div><div className="conversation-list"><span className="eyebrow">SAMPLE CONVERSATIONS</span>{['Mina Lee · Writer', 'Ari Flores · Essayist', 'Nina Okafor · Reader'].map((person, index) => <button className="conversation-row" key={person} onClick={() => setMessage(`Hello ${person.split(' ')[0]}! `)}><span className={`avatar chat-avatar chat-avatar-${index}`}>{person[0]}</span><span><strong>{person.split(' · ')[0]}</strong><small>{person.split(' · ')[1]} · sample profile</small></span><span className="conversation-arrow">↗</span></button>)}</div><div className="chat-messages">{messages.map((text, index) => <p className="chat-message" key={`${text}-${index}`}>{text}</p>)}</div><form className="chat-composer" onSubmit={sendMessage}><input aria-label="Demo message" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Write a local demo message..." /><button className="button button-dark" type="submit">Send</button></form></div>}
    {tab === 'My writing' && <div className="writing-home"><span className="studio-decoration"><Icon name="pen" size={30} /></span><h2>Every good article starts somewhere.</h2><p>Draft a Markdown article, then share it in the Read section. This preview keeps it in your browser only.</p><button className="button button-dark" onClick={() => { setTab('Read'); setDrafting(true); }}>Start writing <span>↗</span></button></div>}
  </div>;
}
