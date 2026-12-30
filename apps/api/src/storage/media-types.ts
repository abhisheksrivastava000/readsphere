export type ImageType = { mimeType: string; extension: string };
export type MediaKind = 'AUDIO' | 'VIDEO';
export type MediaType = {
  kind: MediaKind;
  ext: string;
  container: 'mp3' | 'ftyp' | 'ogg' | 'wav' | 'ebml';
  mimeType: string;
};

const MEDIA_TYPES: Record<string, MediaType> = {
  'audio/mpeg': { kind: 'AUDIO', ext: 'mp3', container: 'mp3', mimeType: 'audio/mpeg' },
  'audio/mp3': { kind: 'AUDIO', ext: 'mp3', container: 'mp3', mimeType: 'audio/mpeg' },
  'audio/mp4': { kind: 'AUDIO', ext: 'm4a', container: 'ftyp', mimeType: 'audio/mp4' },
  'audio/x-m4a': { kind: 'AUDIO', ext: 'm4a', container: 'ftyp', mimeType: 'audio/mp4' },
  'audio/m4a': { kind: 'AUDIO', ext: 'm4a', container: 'ftyp', mimeType: 'audio/mp4' },
  'audio/ogg': { kind: 'AUDIO', ext: 'ogg', container: 'ogg', mimeType: 'audio/ogg' },
  'audio/wav': { kind: 'AUDIO', ext: 'wav', container: 'wav', mimeType: 'audio/wav' },
  'audio/x-wav': { kind: 'AUDIO', ext: 'wav', container: 'wav', mimeType: 'audio/wav' },
  'audio/wave': { kind: 'AUDIO', ext: 'wav', container: 'wav', mimeType: 'audio/wav' },
  'audio/webm': { kind: 'AUDIO', ext: 'webm', container: 'ebml', mimeType: 'audio/webm' },
  'video/mp4': { kind: 'VIDEO', ext: 'mp4', container: 'ftyp', mimeType: 'video/mp4' },
  'video/webm': { kind: 'VIDEO', ext: 'webm', container: 'ebml', mimeType: 'video/webm' },
  'video/quicktime': { kind: 'VIDEO', ext: 'mov', container: 'ftyp', mimeType: 'video/quicktime' },
  'video/ogg': { kind: 'VIDEO', ext: 'ogv', container: 'ogg', mimeType: 'video/ogg' },
};

function hasMediaSignature(buffer: Buffer, container: MediaType['container']) {
  if (buffer.length < 12) return false;
  if (container === 'mp3') {
    return buffer.subarray(0, 3).toString() === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
  }
  if (container === 'ftyp') {
    return buffer.subarray(4, 8).toString() === 'ftyp';
  }
  if (container === 'ogg') {
    return buffer.subarray(0, 4).toString() === 'OggS';
  }
  if (container === 'wav') {
    return buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WAVE';
  }
  return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
}

export function detectMediaType(mimeType: string | undefined, buffer: Buffer): MediaType | null {
  const mime = (mimeType || '').split(';')[0].trim().toLowerCase();
  const media = MEDIA_TYPES[mime];
  if (!media || !hasMediaSignature(buffer, media.container)) return null;
  return media;
}

export function detectImageType(buffer: Buffer): ImageType | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  const head = buffer.subarray(0, 12).toString('latin1');
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) {
    return { mimeType: 'image/gif', extension: 'gif' };
  }
  if (buffer.length >= 12 && head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  if (buffer.length >= 12 && head.slice(4, 8) === 'ftyp' && (head.slice(8, 12) === 'avif' || head.slice(8, 12) === 'avis')) {
    return { mimeType: 'image/avif', extension: 'avif' };
  }
  return null;
}
