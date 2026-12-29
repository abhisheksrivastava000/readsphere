// Open payment and account provider pages outside embedded mobile web frames.
export function assignExternal(url: string) {
  if (typeof window !== 'undefined' && window.self !== window.top) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  window.location.assign(url);
}
