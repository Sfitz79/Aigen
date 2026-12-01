import { createMuseMessengerWebhook } from '@/lib/museMessenger';

export const dynamic = 'force-dynamic';
const webhook = createMuseMessengerWebhook();
export const GET = webhook.GET;
export const POST = webhook.POST;
