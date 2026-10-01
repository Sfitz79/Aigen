'use client';

import { Fragment, isValidElement } from 'react';

function inline(text) {
  const nodes = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m;
  const push = (t, key) => {
    if (!t) return;
    if (t.startsWith('**') && t.endsWith('**')) {
      nodes.push(<strong key={key}>{t.slice(2, -2)}</strong>);
    } else if (t.startsWith('`') && t.endsWith('`')) {
      nodes.push(<code key={key} className="bg-slate-800 text-slate-100 px-1 py-0.5 rounded text-[0.9em]">{t.slice(1, -1)}</code>);
    } else if (t.startsWith('*') && t.endsWith('*')) {
      nodes.push(<em key={key}>{t.slice(1, -1)}</em>);
    } else {
      const lm = t.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (lm) {
        nodes.push(<a key={key} href={lm[2]} target="_blank" rel="noopener noreferrer" className="text-[var(--pctg-primary)] underline decoration-[var(--pctg-primary)]/40 underline-offset-2 hover:decoration-[var(--pctg-primary)]">{lm[1]}</a>);
      } else {
        nodes.push(<Fragment key={key}>{t}</Fragment>);
      }
    }
  };
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index), `t${nodes.length}`);
    push(m[0], `m${nodes.length}`);
    last = m.index + m[0].length;
  }
  push(text.slice(last), `t${nodes.length}`);
  return nodes;
}

function block(text, key) {
  const t = String(text).trimStart();
  const trim = (s) => String(s).replace(/^\s+/, '').replace(/\s+$/, '');
  if (t.startsWith('###')) return <p key={key} className="font-semibold text-slate-100 mt-3 mb-1">{inline(trim(t.slice(3)))}</p>;
  if (t.startsWith('##')) return <p key={key} className="font-semibold text-lg text-slate-100 mt-3 mb-1">{inline(trim(t.slice(2)))}</p>;
  if (t.startsWith('#')) return <p key={key} className="font-semibold text-xl text-slate-100 mt-3 mb-1">{inline(trim(t.slice(1)))}</p>;
  const bq = t.match(/^>\s?(.*)$/);
  if (bq) return <blockquote key={key} className="border-l-2 border-[var(--pctg-primary)]/40 pl-3 my-2 text-slate-300 italic">{inline(bq[1])}</blockquote>;
  const li = t.match(/^\s*[-*+]\s+(.*)$/);
  if (li) return <li key={key} className="ml-4 list-disc text-slate-200">{inline(li[1])}</li>;
  const num = t.match(/^\s*\d+[.)]\s+(.*)$/);
  if (num) return <li key={key} className="ml-6 list-decimal text-slate-200">{inline(num[1])}</li>;
  const hr = /^\s*([-*_])(\s*\1){2,}\s*$/.test(t);
  if (hr) return <hr key={key} className="my-2 border-slate-700" />;
  return <p key={key} className="text-slate-200">{inline(t)}</p>;
}

export default function Markdown({ text }) {
  const lines = String(text || '').split('\n');
  const out = [];
  let codeBuf = [];
  let codeLang = '';
  let inCode = false;
  let list = null;

  const flushCode = (exec) => {
    if (codeBuf.length) {
      out.push(
        <pre key={out.length} className="bg-slate-900 text-slate-100 rounded-lg p-3 my-2 overflow-x-auto text-xs leading-relaxed" style={exec ? { borderLeft: '1px solid #FF2D92', backgroundColor: '#3B0764' } : undefined}>
          <code>{codeBuf.join('\n')}</code>
        </pre>
      );
      codeBuf = [];
    }
    inCode = false;
    codeLang = '';
  };
  const flushList = () => {
    if (list) {
      out.push(list);
      list = null;
    }
  };

  for (const raw of lines) {
    const line = String(raw);
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)\s*$/);
    if (fence) {
      if (inCode) {
        flushCode();
      } else {
        flushList();
        inCode = true;
        codeLang = fence[2] || '';
        codeBuf = [];
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(codeLang ? `# ${codeLang}` : raw);
      continue;
    }
    const isBullet = /^\s*[-*+]\s+/.test(line);
    const isNum = /^\s*\d+[.)]\s+/.test(line);
    if (isBullet || isNum) {
      if (!list || list.type !== (isBullet ? 'ul' : 'ol')) {
        flushList();
        list = isBullet
          ? <ul key={`ul${out.length}`} className="my-2 space-y-0.5" />
          : <ol key={`ol${out.length}`} className="my-2 space-y-0.5 list-decimal ml-4" />;
      }
      list = {
        ...list,
        props: { ...list.props, children: [...(list.props.children || []), block(line, list.props.children?.length || 0)] },
      };
      continue;
    }
    flushList();
    if (!line.trim()) continue;
    out.push(block(line, out.length));
  }
  flushCode();
  flushList();

  return <div className="space-y-0 leading-relaxed">{out}</div>;
}
