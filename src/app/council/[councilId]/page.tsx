'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Council } from '@/lib/supabase';

interface MemberResult {
  member_id: string;
  member_name: string;
  answer: string;
  citations: { chunk_index: number; start_seconds?: number; end_seconds?: number; quote?: string; video_id?: string }[];
  refusal: boolean;
}

interface CouncilMessage {
  id: string;
  council_id: string;
  role: 'user' | 'assistant';
  content: string;
  parsed_content?: MemberResult[];
  created_at: string;
}

interface FactCheckResult {
  verdict: 'supported' | 'partially_supported' | 'unsupported' | 'unverifiable';
  explanation: string;
  sources: { title: string; url: string }[];
}

const VERDICT_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  supported: { bg: 'bg-green-500/15', text: 'text-green-400', label: 'Supported' },
  partially_supported: { bg: 'bg-amber-500/15', text: 'text-amber-400', label: 'Partially Supported' },
  unsupported: { bg: 'bg-red-500/15', text: 'text-red-400', label: 'Unsupported' },
  unverifiable: { bg: 'bg-stone-500/15', text: 'text-stone-400', label: 'Unverifiable' },
};

function formatTimestamp(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function CouncilChatPage() {
  const { councilId } = useParams<{ councilId: string }>();
  const [council, setCouncil] = useState<Council | null>(null);
  const [messages, setMessages] = useState<CouncilMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [factChecks, setFactChecks] = useState<Record<string, FactCheckResult | 'loading'>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (councilId) { fetchCouncil(); fetchMessages(); }
  }, [councilId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function fetchCouncil() {
    const res = await fetch('/api/councils');
    const data = await res.json();
    setCouncil(data.councils?.find((c: Council) => c.id === councilId) || null);
  }

  async function fetchMessages() {
    const res = await fetch(`/api/council-chat?council_id=${councilId}`);
    const data = await res.json();
    setMessages(data.messages || []);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || sending) return;
    const userMessage = input.trim();
    setInput('');
    setSending(true);

    setMessages((prev) => [...prev, {
      id: `temp-${Date.now()}`, council_id: councilId, role: 'user',
      content: userMessage, created_at: new Date().toISOString(),
    }]);

    try {
      const res = await fetch('/api/council-chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ council_id: councilId, message: userMessage }),
      });
      const data = await res.json();
      if (res.ok && data.responses) {
        setMessages((prev) => [...prev, {
          id: data.message_id || `temp-${Date.now()}-a`, council_id: councilId,
          role: 'assistant', content: JSON.stringify(data.responses),
          parsed_content: data.responses, created_at: new Date().toISOString(),
        }]);
      }
    } catch (error) { console.error('Council chat failed:', error); }
    setSending(false);
  }

  async function handleFactCheck(key: string, answer: string, memberName: string) {
    if (factChecks[key]) return;
    setFactChecks((prev) => ({ ...prev, [key]: 'loading' }));

    try {
      const res = await fetch('/api/fact-check', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer, member_name: memberName }),
      });
      const data = await res.json();
      if (res.ok) {
        setFactChecks((prev) => ({ ...prev, [key]: data }));
      } else {
        setFactChecks((prev) => { const next = { ...prev }; delete next[key]; return next; });
      }
    } catch {
      setFactChecks((prev) => { const next = { ...prev }; delete next[key]; return next; });
    }
  }

  async function clearChat() {
    if (!confirm('Clear all council chat history?')) return;
    await fetch(`/api/council-chat?council_id=${councilId}`, { method: 'DELETE' });
    setMessages([]);
    setFactChecks({});
  }

  function renderMemberResponse(result: MemberResult, msgId: string) {
    const fcKey = `${msgId}-${result.member_id}`;
    const fc = factChecks[fcKey];

    return (
      <div key={result.member_id}
        className={`rounded-xl border p-4 ${result.refusal ? 'border-stone-700 bg-stone-800/50' : 'border-violet-500/30 bg-stone-800'}`}>
        <div className="flex items-center gap-2 mb-2">
          <span className={`w-2 h-2 rounded-full ${result.refusal ? 'bg-stone-500' : 'bg-violet-400'}`} />
          <span className="text-sm font-medium text-violet-300">{result.member_name}</span>
          {result.refusal && <span className="text-xs text-stone-500 ml-auto">No evidence</span>}
        </div>
        <p className="text-stone-100 text-sm whitespace-pre-wrap">{result.answer}</p>

        {result.citations.length > 0 && (
          <div className="mt-3 pt-3 border-t border-stone-700">
            <p className="text-xs text-stone-500 mb-2">Sources:</p>
            <div className="space-y-1.5">
              {result.citations.map((c, i) => (
                <a key={i} href={`https://www.youtube.com/watch?v=${c.video_id}&t=${c.start_seconds}s`}
                  target="_blank" rel="noopener noreferrer"
                  className="block text-xs bg-stone-700/50 rounded p-2 hover:bg-stone-700 transition-colors">
                  <span className="text-violet-400">
                    [{formatTimestamp(c.start_seconds ?? 0)} - {formatTimestamp(c.end_seconds ?? 0)}]
                  </span>
                  <span className="text-stone-400 ml-2">&quot;{c.quote}&quot;</span>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Fact Check */}
        {!result.refusal && (
          <div className="mt-3 pt-3 border-t border-stone-700">
            {!fc ? (
              <button onClick={() => handleFactCheck(fcKey, result.answer, result.member_name)}
                className="text-xs px-3 py-1.5 rounded-lg bg-stone-700/50 text-stone-400 hover:text-cyan-400 hover:bg-cyan-500/10 transition-colors">
                Fact Check
              </button>
            ) : fc === 'loading' ? (
              <p className="text-xs text-stone-500 animate-pulse">Searching the web...</p>
            ) : (
              <div className={`rounded-lg p-3 ${VERDICT_STYLES[fc.verdict]?.bg || VERDICT_STYLES.unverifiable.bg}`}>
                <p className={`text-xs font-medium mb-1 ${VERDICT_STYLES[fc.verdict]?.text || VERDICT_STYLES.unverifiable.text}`}>
                  {VERDICT_STYLES[fc.verdict]?.label || 'Unknown'}
                </p>
                <p className="text-xs text-stone-300">{fc.explanation}</p>
                {fc.sources.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {fc.sources.map((s, i) => (
                      <a key={i} href={s.url} target="_blank" rel="noopener noreferrer"
                        className="block text-xs text-stone-500 hover:text-cyan-400 truncate transition-colors">
                        {s.title}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 flex flex-col">
      <header className="border-b border-stone-800 px-6 py-4 flex-shrink-0">
        <div className="max-w-5xl mx-auto flex items-center gap-4">
          <Link href="/council" className="text-stone-500 hover:text-stone-300 transition-colors">← Councils</Link>
          <h1 className="text-lg font-medium text-stone-100 truncate flex-1">{council?.name || 'Loading...'}</h1>
          <div className="flex items-center gap-3">
            <span className="text-xs text-stone-500">
              {council?.members?.filter((m) => !m.muted).length || 0} active member{(council?.members?.filter((m) => !m.muted).length || 0) !== 1 ? 's' : ''}
            </span>
            <button onClick={clearChat} className="text-xs text-stone-500 hover:text-red-400 transition-colors">Clear chat</button>
          </div>
        </div>
      </header>

      <div className="px-6 py-2 border-b border-stone-800/50">
        <div className="max-w-5xl mx-auto flex gap-3 overflow-x-auto">
          {council?.members?.map((m) => (
            <span key={m.id} className={`text-xs px-3 py-1 rounded-full whitespace-nowrap ${
              m.muted ? 'bg-stone-800 text-stone-600 line-through' : 'bg-violet-500/15 text-violet-300'
            }`}>{m.name} · {m.videos?.length || 0}v</span>
          ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col max-w-5xl mx-auto w-full">
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {messages.length === 0 && (
            <div className="text-center text-stone-600 py-10">
              <p className="mb-2">No messages yet</p>
              <p className="text-sm">Query the council — each member answers independently.</p>
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id}>
              {msg.role === 'user' ? (
                <div className="flex justify-end">
                  <div className="max-w-[70%] bg-violet-500 text-white rounded-2xl px-4 py-3">
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  </div>
                </div>
              ) : msg.parsed_content ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {msg.parsed_content.map((r) => renderMemberResponse(r, msg.id))}
                </div>
              ) : null}
            </div>
          ))}

          {sending && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {council?.members?.filter((m) => !m.muted).map((m) => (
                <div key={m.id} className="rounded-xl border border-stone-700 bg-stone-800/50 p-4 animate-pulse">
                  <span className="text-sm text-violet-300">{m.name}</span>
                  <p className="text-stone-500 text-sm mt-2">Thinking...</p>
                </div>
              ))}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        <form onSubmit={handleSend} className="p-4 border-t border-stone-800 flex-shrink-0">
          <div className="flex gap-3">
            <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask the council..."
              className="flex-1 bg-stone-900 border border-violet-500/30 rounded-xl px-4 py-3 text-stone-100 placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-violet-500/50 focus:border-violet-500" />
            <button type="submit" disabled={sending || !input.trim()}
              className="px-5 py-3 bg-violet-500 text-white font-medium rounded-xl hover:bg-violet-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
              Send
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
