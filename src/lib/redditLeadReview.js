const PC_REQUEST = /\b(?:looking for|in the market for|buying|want(?:ing)? to (?:buy|get|build)|need(?: help (?:choosing|buying|building))?|recommend(?:ation[s]?)?|help (?:me |with )?(?:choos\w*|pick\w*|buy\w*|build\w*)|first|which|what)\b.{0,45}\b(?:pc|desktop|workstation|prebuilt|computer|gaming rig)\b/i;

export function isRedditPcRequest(text) {
  return PC_REQUEST.test(String(text || '').replace(/\s+/g, ' '));
}

export function redditThread(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:' || !/^(?:(?:www|old|new)\.)?reddit\.com$/i.test(url.hostname)) return null;
    const match = /^\/r\/([a-z0-9_]+)\/comments\/([a-z0-9]+)(?:\/|$)/i.exec(url.pathname);
    if (!match) return null;
    const [, subreddit, id] = match.map((part) => part.toLowerCase());
    return { id, subreddit, url: 'https://www.reddit.com/r/' + subreddit + '/comments/' + id + '/' };
  } catch {
    return null;
  }
}

export function similarRedditReply(left, right) {
  const words = (text) => String(text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  const a = words(left);
  const b = words(right);
  if (!a.length || !b.length) return false;
  if (a.join(' ') === b.join(' ')) return true;
  const phrases = (terms) => new Set(terms.slice(2).map((word, index) => [terms[index], terms[index + 1], word].join(' ')));
  const x = phrases(a);
  const y = phrases(b);
  const overlap = [...x].filter((phrase) => y.has(phrase)).length;
  return overlap >= 4 && overlap / Math.min(x.size, y.size) >= 0.55;
}
