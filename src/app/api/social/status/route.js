import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { socialAuthStatus, maybeRefreshFacebook, hydrateStore } from '@/lib/socialAuth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const mask = (s) => (s ? s.slice(0, 6) + '…' : '');
  // Hydrate BEFORE reading status. socialAuthStatus() is synchronous and reads the
  // module cache, which on a cold instance is empty until an async token function
  // populates it from durable storage. Without this await the endpoint reported
  // "tiktok configured=false" for an account that WAS connected - measured, not
  // theoretical: the token was in the private Blob store with a valid refresh token
  // while this route claimed there was nothing there. That is the exact failure
  // mode the durable store exists to remove, reintroduced one layer up.
  await hydrateStore().catch(() => {});
  maybeRefreshFacebook().catch(() => {});
  const oauth = socialAuthStatus();
  return NextResponse.json({
    oauth,
    facebook: {
      configured: !!(CONFIG.fbPageId && CONFIG.fbPageToken) || oauth.connected.facebook,
      pageId: CONFIG.fbPageId || oauth.accounts.facebook.pageId || '',
      pageName: oauth.accounts.facebook.pageName || '',
      pageTokenMasked: mask(CONFIG.fbPageToken),
      userToken: !!CONFIG.fbUserToken || oauth.connected.facebook,
      oauth: oauth.connected.facebook,
      connectedAt: oauth.accounts.facebook.connectedAt || 0,
    },
    instagram: {
      configured: !!(CONFIG.instagramAccountId && CONFIG.instagramToken) || !!oauth.accounts.instagram.accountId,
      accountId: CONFIG.instagramAccountId || oauth.accounts.instagram.accountId || '',
      tokenMasked: mask(CONFIG.instagramToken),
      oauth: !!oauth.accounts.instagram.accountId,
    },
    messenger: {
      configured: !!(CONFIG.fbPageId && CONFIG.fbPageToken) || oauth.connected.messenger,
      pageId: CONFIG.fbPageId || oauth.accounts.messenger.pageId || '',
      pageName: oauth.accounts.facebook.pageName || '',
      tokenMasked: mask(CONFIG.fbPageToken),
      oauth: oauth.connected.messenger,
    },
    whatsapp: {
      configured: !!(CONFIG.waToken || CONFIG.fbUserToken || CONFIG.fbPageToken) && !!CONFIG.waPhoneNumberId,
      phoneNumberId: CONFIG.waPhoneNumberId || '',
      phoneNumber: CONFIG.waPhoneNumber || '',
      businessAccountId: CONFIG.waBusinessAccountId || '',
      tokenMasked: mask(CONFIG.waToken || CONFIG.fbUserToken || CONFIG.fbPageToken),
      oauth: false,
    },
    x: {
      configured: !!CONFIG.xToken || oauth.connected.x,
      tokenMasked: mask(CONFIG.xToken),
      username: oauth.accounts.x.username || '',
      oauth: oauth.connected.x,
    },
    youtube: {
      configured: !!CONFIG.youtubeChannelId,
      channelId: CONFIG.youtubeChannelId || '',
      oauth: false,
    },
    linkedin: {
      configured: !!(CONFIG.linkedinToken && CONFIG.linkedinAuthor) || oauth.connected.linkedin,
      author: CONFIG.linkedinAuthor || oauth.accounts.linkedin.author || '',
      name: oauth.accounts.linkedin.name || '',
      tokenMasked: mask(CONFIG.linkedinToken),
      oauth: oauth.connected.linkedin,
    },
    reddit: {
      configured: oauth.appConfigured.reddit || oauth.connected.reddit,
      username: oauth.accounts.reddit.username || '',
      clientId: CONFIG.redditClientId ? CONFIG.redditClientId.slice(0, 8) + '…' : '',
      oauth: oauth.connected.reddit,
    },
    tiktok: {
      configured: !!CONFIG.tiktokAccessToken || oauth.connected.tiktok,
      hasToken: !!CONFIG.tiktokAccessToken || oauth.connected.tiktok,
      hasRefreshToken: !!CONFIG.tiktokRefreshToken,
      displayName: oauth.accounts.tiktok.displayName || '',
      oauth: oauth.connected.tiktok,
    },
    threads: {
      configured: !!CONFIG.threadsAccessToken || oauth.connected.threads,
      username: oauth.accounts.threads.username || '',
      displayName: oauth.accounts.threads.displayName || '',
      oauth: oauth.connected.threads,
    },
  });
}
