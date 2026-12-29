import { formatAudioTime } from '../utils/bookNarration';

export type NarrationPlayerProps = {
  title: string;
  playing: boolean;
  currentTime: number;
  duration: number;
  rate: number;
  onToggle: () => void;
  onSeek: (time: number) => void;
  onSkip: (seconds: number) => void;
  onRate: () => void;
  onClose: () => void;
};

export function NarrationPlayer({ title, playing, currentTime, duration, rate, onToggle, onSeek, onSkip, onRate, onClose }: NarrationPlayerProps) {
  return (
    <div className="narration-player" role="region" aria-label="Narration player">
      <button type="button" className="narration-play" aria-label={playing ? 'Pause' : 'Play'} onClick={onToggle}>{playing ? '❚❚' : '▶'}</button>
      <span className="narration-title">{title}</span>
      <div className="narration-controls">
        <button type="button" className="narration-skip" onClick={() => onSkip(-15)} aria-label="Back 15 seconds">−15s</button>
        <input className="narration-seek" type="range" min={0} max={duration || 0} step={0.1} value={Math.min(currentTime, duration || 0)} aria-label="Audio position" onChange={(event) => onSeek(Number(event.target.value))} />
        <span className="narration-time">{formatAudioTime(currentTime)} / {formatAudioTime(duration)}</span>
        <button type="button" className="narration-skip" onClick={() => onSkip(15)} aria-label="Forward 15 seconds">+15s</button>
        <button type="button" className="narration-rate" onClick={onRate} aria-label="Playback speed">{rate}×</button>
        <button type="button" className="narration-close" onClick={onClose} aria-label="Close player">✕</button>
      </div>
    </div>
  );
}
