import { formatAudioTime, type AudioChapter } from '../utils/bookNarration';

export type NarrationPlayerProps = {
  title: string;
  playing: boolean;
  currentTime: number;
  duration: number;
  rate: number;
  chapters?: AudioChapter[];
  onToggle: () => void;
  onSeek: (time: number) => void;
  onSkip: (seconds: number) => void;
  onRate: () => void;
  onClose: () => void;
};

export function NarrationPlayer({ title, playing, currentTime, duration, rate, chapters, onToggle, onSeek, onSkip, onRate, onClose }: NarrationPlayerProps) {
  const markers = chapters ?? [];
  const chapterIndex = markers.reduce((index, chapter, position) => (chapter.start <= currentTime + 0.25 ? position : index), markers.length ? 0 : -1);
  const currentChapter = markers[chapterIndex];
  const jumpChapter = (direction: -1 | 1) => {
    if (!markers.length) return;
    if (direction < 0) {
      if (currentChapter && currentTime - currentChapter.start > 3) onSeek(currentChapter.start);
      else onSeek(markers[Math.max(0, chapterIndex - 1)].start);
    } else if (chapterIndex + 1 < markers.length) {
      onSeek(markers[chapterIndex + 1].start);
    }
  };
  return (
    <div className="narration-player" role="region" aria-label="Narration player">
      <button type="button" className="narration-play" aria-label={playing ? 'Pause' : 'Play'} onClick={onToggle}>{playing ? '❚❚' : '▶'}</button>
      <span className="narration-title">{title}{currentChapter && markers.length > 1 ? <span className="narration-chapter"> · {currentChapter.label}</span> : null}</span>
      <div className="narration-controls">
        {markers.length > 1 && <button type="button" className="narration-skip" onClick={() => jumpChapter(-1)} aria-label="Previous chapter">⏮</button>}
        <button type="button" className="narration-skip" onClick={() => onSkip(-15)} aria-label="Back 15 seconds">−15s</button>
        <input className="narration-seek" type="range" min={0} max={duration || 0} step={0.1} value={Math.min(currentTime, duration || 0)} aria-label="Audio position" onChange={(event) => onSeek(Number(event.target.value))} />
        <span className="narration-time">{formatAudioTime(currentTime)} / {formatAudioTime(duration)}</span>
        <button type="button" className="narration-skip" onClick={() => onSkip(15)} aria-label="Forward 15 seconds">+15s</button>
        {markers.length > 1 && <button type="button" className="narration-skip" onClick={() => jumpChapter(1)} aria-label="Next chapter" disabled={chapterIndex + 1 >= markers.length}>⏭</button>}
        <button type="button" className="narration-rate" onClick={onRate} aria-label="Playback speed">{rate}×</button>
        <button type="button" className="narration-close" onClick={onClose} aria-label="Close player">✕</button>
      </div>
    </div>
  );
}
