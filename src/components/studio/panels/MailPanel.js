'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Mail, Send, RefreshCw, ShieldCheck, Zap, Inbox } from 'lucide-react';
import { PanelLabel, CopyBtn } from '../StudioUi.js';

function Card({ children, className = '' }) {
  return <section className={`rounded-xl border border-slate-800 bg-slate-900/50 p-4 ${className}`}>{children}</section>;
}

function StatusChip({ ok, label }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded-full font-medium uppercase tracking-wide ${ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-400'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-slate-500'}`} />
      {label}
    </span>
  );
}

export default function MailPanel() {
  const [cfg, setCfg] = useState(null);
  const [status, setStatus] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState(null);
  const [sending, setSending] = useState(false);
  const [sendMsg, setSendMsg] = useState(null);
  const [compose, setCompose] = useState({ to: '', subject: '', body: '' });
  const [sentIds, setSentIds] = useState({});

  const load = useCallback(async () => {
    const [cfgRes, stRes] = await Promise.all([
      fetch('/api/config').then((r) => r.json()).catch(() => ({})),
      fetch('/api/mail/status').then((r) => r.json()).catch(() => ({})),
    ]);
    setCfg(cfgRes);
    setStatus(stRes);
    setForm({
      mailImapHost: cfgRes.mailImapHost || '',
      mailImapPort: cfgRes.mailImapPort || '993',
      mailSmtpHost: cfgRes.mailSmtpHost || '',
      mailSmtpPort: cfgRes.mailSmtpPort || '587',
      mailUser: cfgRes.mailUserMasked ? '' : (cfgRes.mailUserMasked || ''),
      mailPass: '',
      mailFrom: cfgRes.mailFrom || (cfgRes.mailUserMasked ? '' : ''),
      mailFromName: cfgRes.mailFromName || 'PCTechGuy Online',
      mailSecure: cfgRes.mailSecure || '',
      mailScanSinceDays: cfgRes.mailScanSinceDays || '7',
      mailAutoReply: String(cfgRes.mailAutoReply || '0'),
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveConfig = async () => {
    setSaving(true);
    setSendMsg(null);
    const body = {
      mailImapHost: form.mailImapHost.trim(),
      mailImapPort: form.mailImapPort.trim(),
      mailSmtpHost: form.mailSmtpHost.trim(),
      mailSmtpPort: form.mailSmtpPort.trim(),
      mailFromName: form.mailFromName.trim(),
      mailSecure: form.mailSecure,
      mailScanSinceDays: form.mailScanSinceDays.trim(),
      mailAutoReply: form.mailAutoReply,
    };
    if (form.mailUser.trim()) body.mailUser = form.mailUser.trim();
    if (form.mailPass) body.mailPass = form.mailPass;
    if (form.mailFrom.trim()) body.mailFrom = form.mailFrom.trim();
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      setSendMsg({ status: 'ok', text: 'Mailbox settings saved.' });
      await load();
    } catch (error) {
      setSendMsg({ status: 'error', text: error.message });
    } finally {
      setSaving(false);
    }
  };

  const scanInbox = async () => {
    setScanning(true);
    setScanMsg(null);
    try {
      const res = await fetch('/api/mail/scan', { method: 'POST' });
      const data = await res.json();
      setScanMsg(data);
      await load();
    } catch (error) {
      setScanMsg({ error: String(error.message || error) });
    } finally {
      setScanning(false);
    }
  };

  const sendOutboxItem = async (id) => {
    setSending(true);
    setSendMsg(null);
    try {
      const res = await fetch('/api/mail/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outboxId: id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Send failed');
      setSentIds((p) => ({ ...p, [id]: true }));
      setSendMsg({ status: 'ok', text: 'Email sent.' });
      await load();
    } catch (error) {
      setSendMsg({ status: 'error', text: String(error.message || error) });
    } finally {
      setSending(false);
    }
  };

  const sendComposed = async () => {
    if (!compose.to.trim() || !compose.subject.trim() || !compose.body.trim()) return;
    setSending(true);
    setSendMsg(null);
    try {
      const res = await fetch('/api/mail/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: compose.to, subject: compose.subject, text: compose.body }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Send failed');
      setSendMsg({ status: 'ok', text: 'Email sent.' });
      setCompose({ to: '', subject: '', body: '' });
    } catch (error) {
      setSendMsg({ status: 'error', text: String(error.message || error) });
    } finally {
      setSending(false);
    }
  };

  const f = (k) => (<input key={k}
    value={form[k] || ''}
    onChange={(e) => setForm((p) => ({ ...p, [k]: e.target.value }))}
    className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs"
  />);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <PanelLabel info="Connect any IMAP/SMTP mailbox. The Genie scans unread mail for UK PC buying intent, files it as leads and can reply automatically using the same on-brand engine as WhatsApp.">
          <Mail className="w-3.5 h-3.5" /> Mail — inbox &amp; auto-reply
        </PanelLabel>
        <RefreshCw onClick={load} className="w-4 h-4 text-slate-500 hover:text-[var(--pctg-primary)] cursor-pointer" />
      </div>

      <div className="flex flex-wrap gap-2">
        <StatusChip ok={status?.configured} label={status?.configured ? 'Connected' : 'Not configured'} />
        {status?.configured && <span className="text-[11px] text-slate-400 font-mono">{status.imapHost} · {status.user}@{status.imapHost}</span>}
        <StatusChip ok={status?.autoReply} label={status?.autoReply ? 'Auto-reply ON' : 'Auto-reply off (review first)'} />
        {status?.lastScanAt && <span className="text-[11px] text-slate-500">Last scan: {new Date(status.lastScanAt).toLocaleString('en-GB')}</span>}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <h3 className="text-sm font-semibold text-slate-200 mb-3 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-[var(--pctg-primary)]" /> Account &amp; sending</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">IMAP host</label>
              {f('mailImapHost')}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">IMAP port</label>
              {f('mailImapPort')}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">SMTP host</label>
              {f('mailSmtpHost')}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">SMTP port</label>
              {f('mailSmtpPort')}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Username</label>
              {f('mailUser')}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Password{cfg?.mailPassSet ? ' (set)' : ''}</label>
              <input value={form.mailPass || ''} type="password" onChange={(e) => setForm((p) => ({ ...p, mailPass: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">From name</label>
              {f('mailFromName')}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Reply from (email)</label>
              {f('mailFrom')}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Scan last N days</label>
              {f('mailScanSinceDays')}
            </div>
            <div className="col-span-2 flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={form.mailAutoReply === '1'} onChange={(e) => setForm((p) => ({ ...p, mailAutoReply: e.target.checked ? '1' : '0' }))} className="accent-[var(--pctg-primary)]" />
                Auto-reply to buyer-intent emails
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={form.mailSecure === '1'} onChange={(e) => setForm((p) => ({ ...p, mailSecure: e.target.checked ? '1' : '' }))} className="accent-[var(--pctg-primary)]" />
                Force TLS (self-signed ok)
              </label>
            </div>
          </div>
          <div className="flex items-center gap-3 mt-4">
            <button onClick={saveConfig} disabled={saving} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-50">
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />} Save mailbox
            </button>
            {status?.configured && (
              <button onClick={scanInbox} disabled={scanning} className="px-4 py-2 bg-sky-700/80 hover:bg-sky-600 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-50">
                {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Inbox className="w-3.5 h-3.5" />} Scan inbox now
              </button>
            )}
          </div>
          {status?.connectionError && <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 mt-3 break-all">Connection: {status.connectionError}</p>}
          {sendMsg && (
            <p className={`text-[11px] rounded-lg p-2 mt-3 ${sendMsg.status === 'ok' ? 'text-emerald-300 bg-emerald-500/10 border border-emerald-500/30' : 'text-rose-300 bg-rose-500/10 border border-rose-500/30'}`}>
              {sendMsg.text}
            </p>
          )}
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-slate-200 mb-3 flex items-center gap-2"><Zap className="w-4 h-4 text-[var(--pctg-primary)]" /> Quick compose</h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">To</label>
              {['to'].map((k) => <input key={k} value={compose.to} onChange={(e) => setCompose((p) => ({ ...p, to: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />)}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Subject</label>
              {['subject'].map((k) => <input key={k} value={compose.subject} onChange={(e) => setCompose((p) => ({ ...p, subject: e.target.value }))} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs" />)}
            </div>
            <div>
              <label className="block text-xs text-slate-400 uppercase tracking-wider mb-1">Message</label>
              <textarea value={compose.body} onChange={(e) => setCompose((p) => ({ ...p, body: e.target.value }))} rows={6} className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] font-mono text-xs resize-y" />
            </div>
            <button onClick={sendComposed} disabled={sending || !compose.to.trim() || !compose.subject.trim() || !compose.body.trim() || !status?.configured} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-50">
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Send email
            </button>
            <p className="text-[10px] text-slate-400">Use "GBP" (no £ symbol) so emails never mojibake. The Genie never sends without a subject + body.</p>
          </div>
        </Card>
      </div>

      {scanMsg && (
        <Card>
          <h3 className="text-sm font-semibold text-slate-200 mb-2 flex items-center gap-2"><Inbox className="w-4 h-4 text-[var(--pctg-primary)]" /> Last scan</h3>
          {scanMsg.error
            ? <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{scanMsg.error}</p>
            : (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-300">
                <span>Scanned: <b>{scanMsg.scanned}</b></span>
                <span>Filed: <b className="text-emerald-300">{scanMsg.filed}</b></span>
                <span>Auto-replied: <b className="text-emerald-300">{scanMsg.replied}</b></span>
                <span>Awaiting review: <b className="text-amber-300">{scanMsg.staged}</b></span>
                <span>Skipped (no intent / non-PC): <b>{scanMsg.clean}</b></span>
                <span>Already seen: <b>{scanMsg.skippedDupes}</b></span>
                {scanMsg.note && <span className="text-slate-500">{scanMsg.note}</span>}
              </div>
            )}
        </Card>
      )}

      <Card>
        <h3 className="text-sm font-semibold text-slate-200 mb-3">Staged email replies <span className="text-[10px] text-slate-500 font-normal">(auto-send only when auto-reply is on; otherwise review + send)</span></h3>
        {(!status?.emailItems || status.emailItems.length === 0) ? (
          <p className="text-xs text-slate-400">No email-channel items in the outbox yet.{status?.configured ? '' : ' Connect a mailbox above first.'}</p>
        ) : (
          <div className="space-y-2">
            {status.emailItems.map((it) => (
              <div key={it.id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium uppercase tracking-wide ${it.status === 'sent' ? 'bg-emerald-500/20 text-emerald-300' : it.status === 'error' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'}`}>{it.status}</span>
                  <span className="text-[11px] font-mono text-slate-300 truncate max-w-[16rem]">{it.to}</span>
                  <span className="text-[11px] text-slate-400 truncate flex-1">{it.subject}</span>
                  {it.status !== 'sent' && !sentIds[it.id] && (
                    <button onClick={() => sendOutboxItem(it.id)} disabled={sending || !status.configured} className="text-[11px] px-2.5 py-1 bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-white rounded-md flex items-center gap-1 disabled:opacity-50">
                      {sending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />} Send
                    </button>
                  )}
                  {sentIds[it.id] && <span className="text-[11px] text-emerald-300">Sent</span>}
                  <span className="text-[10px] text-slate-400">score {it.score}</span>
                </div>
                {it.status === 'error' && it.error && <p className="text-[11px] text-rose-300 mt-1 break-all">{it.error}</p>}
                <p className="text-[11px] text-slate-400 mt-1.5 whitespace-pre-wrap line-clamp-3">{it.messagePreview}…</p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}