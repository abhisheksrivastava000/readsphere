import { Response } from 'express';

type MediaResponseOptions = {
  mimeType: string;
  cacheControl: string;
  range?: string;
};

// Sends a public media file and answers single byte-range requests (206) so
// audio and video players can seek without downloading the whole file.
export function sendMediaWithRange(res: Response, buffer: Buffer, options: MediaResponseOptions) {
  const total = buffer.length;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', options.mimeType);
  res.setHeader('Cache-Control', options.cacheControl);
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const match = options.range ? /^bytes=(\d*)-(\d*)$/.exec(options.range.trim()) : null;
  if (match && (match[1] || match[2])) {
    const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
    let end = match[1] && match[2] ? Number(match[2]) : total - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
      res.status(416);
      res.setHeader('Content-Range', `bytes */${total}`);
      res.send();
      return;
    }
    end = Math.min(end, total - 1);
    const chunk = buffer.subarray(start, end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(chunk.length));
    res.send(chunk);
    return;
  }

  res.setHeader('Content-Length', String(total));
  res.send(buffer);
}
