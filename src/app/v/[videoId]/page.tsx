'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Video } from '@/lib/supabase';
import { Citation } from '@/lib/prompt';

interface ParsedMessage {
  id: string;
  video_id: string;
  role: 'user' | 'assistant';
  content: string;
  parsed_content?: {
    answer: string;
    citations: Citation[];
  };
  created_at: string;
  feedback?: 'positive' | 'negative' | null;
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

export default function VideoPage() {
  const { videoId } = useParams<{ videoId: string }>();
  const [video, setVideo] = useState<Video | null>(null);
  const [messages, setMessages] = useState<ParsedMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [feedbackGiven, setFeedbackGiven] = useState<Record<string, 'positive' | 'negative'>>({});
  const [mode, setMode] = useState<'rag' | 'explore'>('rag');
  const [factChecks, setFactChecks] = useState<Record<string, FactCheckResult | 'loading'>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (videoId) {
      fetchVideo();
      fetchMessages();
    }
  }, [videoId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function fetchVideo() {
    const res = await fetch('/api/videos');
    const data = await res.json();
    const found = data.videos?.find((v: Video) => v.video_id === videoId);
    setVideo(found || null);
  }

  async function fetchMessages() {
    const res = await fetch(`/api/chat?video_id=${videoId}`);
    const data = await res.json();
    const msgs = data.messages || [];
    setMessages(msgs);
    
    // Restore feedback state from fetched messages
    const existingFeedback: Record<string, 'positive' | 'negative'> = {};
    for (const msg of msgs) {
      if (msg.feedback) {
        existingFeedback[msg.id] = msg.feedback;
      }
    }
    setFeedbackGiven(existingFeedback);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || sending) return;

    const userMessage = input.trim();
    setInput('');
    setSending(true);

    const tempUserMsg: ParsedMessage = {
      id: `temp-${Date.now()}`,
      video_id: videoId,
      role: 'user',
      content: userMessage,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ video_id: videoId, message: userMessage, mode }),
      });

      const data = await res.json();

      if (res.ok && data.response) {
        const assistantMsg: ParsedMessage = {
          id: data.message_id || `temp-${Date.now()}-assistant`,
          video_id: videoId,
          role: 'assistant',
          content: JSON.stringify(data.response),
          parsed_content: data.response,
          created_at: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg]);
      }
    } catch (error) {
      console.error('Failed to send message:', error);
    }

    setSending(false);
  }

  async function handleFeedback(messageId: string, feedback: 'positive' | 'negative') {
    if (feedbackGiven[messageId]) return;

    setFeedbackGiven((prev) => ({ ...prev, [messageId]: feedback }));

    try {
      await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message_id: messageId, feedback }),
      });
    } catch (error) {
      console.error('Failed to submit feedback:', error);
    }
  }

  async function clearChat() {
    if (!confirm('Clear all chat history for this video?')) return;
    await fetch(`/api/chat?video_id=${videoId}`, { method: 'DELETE' });
    setMessages([]);
    setFeedbackGiven({});
    setFactChecks({});
  }

  async function handleFactCheck(messageId: string, answer: string) {
    if (factChecks[messageId]) return;
    setFactChecks((prev) => ({ ...prev, [messageId]: 'loading' }));
    try {
      const res = await fetch('/api/fact-check', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer, member_name: video?.title || 'video' }),
      });
      const data = await res.json();
      if (res.ok) {
        setFactChecks((prev) => ({ ...prev, [messageId]: data }));
      } else {
        setFactChecks((prev) => { const next = { ...prev }; delete next[messageId]; return next; });
      }
    } catch {
      setFactChecks((prev) => { const next = { ...prev }; delete next[messageId]; return next; });
    }
  }

  function renderFactCheck(messageId: string, answer: string) {
    const fc = factChecks[messageId];
    if (!fc) {
      return (
        <button onClick={() => handleFactCheck(messageId, answer)}
          className="text-xs px-3 py-1.5 rounded-lg bg-stone-700/50 text-stone-400 hover:text-cyan-400 hover:bg-cyan-500/10 transition-colors">
          Fact Check
        </button>
      );
    }
    if (fc === 'loading') {
      return <p className="text-xs text-stone-500 animate-pulse">Searching the web...</p>;
    }
    const style = VERDICT_STYLES[fc.verdict] || VERDICT_STYLES.unverifiable;
    return (
      <div className={`rounded-lg p-3 ${style.bg}`}>
        <p className={`text-xs font-medium mb-1 ${style.text}`}>{style.label}</p>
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
    );
  }

  function renderCitations(citations: Citation[]) {
    if (!citations || citations.length === 0) return null;

    return (
      <div className="mt-3 pt-3 border-t border-stone-700">
        <p className="text-xs text-stone-500 mb-2">Sources:</p>
        <div className="space-y-2">
          {citations.map((c, i) => (
            <a
              key={i}
              href={`https://www.youtube.com/watch?v=${videoId}&t=${c.start_seconds}s`}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-xs bg-stone-700/50 rounded p-2 hover:bg-stone-700 transition-colors"
            >
              <span className="text-amber-400">
                [{formatTimestamp(c.start_seconds ?? 0)} - {formatTimestamp(c.end_seconds ?? 0)}]
              </span>
              <span className="text-stone-400 ml-2">&quot;{c.quote}&quot;</span>
            </a>
          ))}
        </div>
      </div>
    );
  }

  function renderFeedbackButtons(messageId: string) {
    const given = feedbackGiven[messageId];

    return (
      <div className="flex gap-2">
        <button
          onClick={() => handleFeedback(messageId, 'positive')}
          disabled={!!given}
          className={`text-xs px-2 py-1 rounded transition-colors ${
            given === 'positive'
              ? 'bg-green-500/20 text-green-400'
              : given
                ? 'text-stone-600 cursor-not-allowed'
                : 'text-stone-500 hover:text-green-400 hover:bg-green-500/10'
          }`}
        >
          👍 {given === 'positive' ? 'Thanks!' : 'Helpful'}
        </button>
        <button
          onClick={() => handleFeedback(messageId, 'negative')}
          disabled={!!given}
          className={`text-xs px-2 py-1 rounded transition-colors ${
            given === 'negative'
              ? 'bg-red-500/20 text-red-400'
              : given
                ? 'text-stone-600 cursor-not-allowed'
                : 'text-stone-500 hover:text-red-400 hover:bg-red-500/10'
          }`}
        >
          👎 {given === 'negative' ? 'Noted' : 'Not helpful'}
        </button>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 flex flex-col">
      <header className="border-b border-stone-800 px-6 py-4 flex-shrink-0">
        <div className="max-w-4xl mx-auto flex items-center gap-4">
          <Link
            href="/"
            className="text-stone-500 hover:text-stone-300 transition-colors"
          >
            ← Back
          </Link>
          <h1 className="text-lg font-medium text-stone-100 truncate flex-1">
            {video?.title || 'Loading...'}
          </h1>
          <button
            onClick={clearChat}
            className="text-xs text-stone-500 hover:text-red-400 transition-colors"
          >
            Clear chat
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col max-w-4xl mx-auto w-full">
        <div className="px-6 py-3 border-b border-stone-800/50">
          {mode === 'rag' ? (
            <div className="flex items-center justify-between">
              <p className="text-xs text-stone-500">
                🎯 <span className="text-amber-400/80">RAG Mode</span> — Answers strictly from transcript. All claims cited.
              </p>
              {messages.length >= 2 && (
                <button
                  onClick={() => setMode('explore')}
                  className="text-xs px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500/30 transition-colors"
                >
                  🚀 Explore Further
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <p className="text-xs text-stone-500">
                🌌 <span className="text-indigo-400">Explore Mode</span> — Open discussion. Using conversation as context.
              </p>
              <button
                onClick={() => setMode('rag')}
                className="text-xs px-3 py-1 rounded-full bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 transition-colors"
              >
                🎯 Back to RAG
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {messages.length === 0 && (
            <div className="text-center text-stone-600 py-10">
              <p className="mb-2">No messages yet</p>
              <p className="text-sm">Ask a question about the video...</p>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                  msg.role === 'user'
                    ? 'bg-amber-500 text-stone-950'
                    : 'bg-stone-800 text-stone-100'
                }`}
              >
                {msg.role === 'assistant' && msg.parsed_content ? (
                  <>
                    <p className="whitespace-pre-wrap">{msg.parsed_content.answer}</p>
                    {renderCitations(msg.parsed_content.citations)}
                    <div className="flex items-start gap-3 mt-2 pt-2 border-t border-stone-700/50">
                      <div className="flex-1">{renderFeedbackButtons(msg.id)}</div>
                      <div className="flex-1">{renderFactCheck(msg.id, msg.parsed_content.answer)}</div>
                    </div>
                  </>
                ) : (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-stone-800 text-stone-400 rounded-2xl px-4 py-3">
                Thinking...
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        <form
          onSubmit={handleSend}
          className="p-4 border-t border-stone-800 flex-shrink-0"
        >
          <div className="flex gap-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={mode === 'rag' ? 'Ask about the video...' : 'Explore any related topic...'}
              className={`flex-1 bg-stone-900 border rounded-xl px-4 py-3 text-stone-100 placeholder:text-stone-500 focus:outline-none focus:ring-2 transition-colors ${
                mode === 'rag'
                  ? 'border-stone-700 focus:ring-amber-500/50 focus:border-amber-500'
                  : 'border-indigo-500/30 focus:ring-indigo-500/50 focus:border-indigo-500'
              }`}
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className={`px-5 py-3 font-medium rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
                mode === 'rag'
                  ? 'bg-amber-500 text-stone-950 hover:bg-amber-400'
                  : 'bg-indigo-500 text-white hover:bg-indigo-400'
              }`}
            >
              Send
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
