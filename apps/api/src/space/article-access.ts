const FIREWALL_LINE = /^[ \t]*:::freewall[ \t]*$/im;

export function hasFirewall(body: string) {
  return FIREWALL_LINE.test(body);
}

/** Text before the firewall marker is free to show as the preview. */
export function firewallPreview(body: string) {
  const match = FIREWALL_LINE.exec(body);
  if (!match) return body;
  return body.slice(0, match.index).trimEnd();
}

export function articleRequiresPayment(
  article: { visibility: string; body: string },
) {
  if (article.visibility === 'subscribers') return 'subscription' as const;
  if (article.visibility === 'paid') return 'purchase' as const;
  if (hasFirewall(article.body)) return 'purchase' as const;
  return null;
}
