'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Video } from '@/lib/supabase';
import { formatDuration } from '@/lib/youtube';

export default function Dashboard() {
  const [videos, setVideos] = useState<Video[]>([]);
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ingesting, setIngesting] = useState(false);

  useEffect(() => {
    fetchVideos();
  }, []);

  async function fetchVideos() {
    setLoading(true);
    try {
      const res = await fetch('/api/videos');
      const data = await res.json();
      setVideos(data.videos || []);
    } catch {
      console.error('Failed to fetch videos');
    }
    setLoading(false);
  }

  async function handleIngest(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;

    setIngesting(true);
    setError('');

    try {
      const res = await fetch('/api/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Ingestion failed');
      } else {
        setUrl('');
        fetchVideos();
      }
    } catch {
      setError('Network error');
    }

    setIngesting(false);
  }

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100">
      {/* Header */}
      <header className="border-b border-stone-800 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <h1 className="text-xl font-semibold tracking-tight text-amber-400">
            Knowledge Base
          </h1>
          <div className="flex items-center gap-4">
            <Link
              href="/council"
              className="text-xs px-3 py-1.5 rounded-full bg-violet-500/15 text-violet-400 hover:bg-violet-500/25 transition-colors"
            >
              Council
            </Link>
            <span className="text-xs text-stone-500">
              {videos.length} video{videos.length !== 1 ? 's' : ''} indexed
            </span>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-8">
        {/* Ingest Form */}
        <form onSubmit={handleIngest} className="mb-10">
          <div className="flex gap-3">
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste YouTube URL..."
              className="flex-1 bg-stone-900 border border-stone-700 rounded-lg px-4 py-3 text-stone-100 placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500"
            />
            <button
              type="submit"
              disabled={ingesting || !url.trim()}
              className="px-6 py-3 bg-amber-500 text-stone-950 font-medium rounded-lg hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {ingesting ? 'Processing...' : 'Add Video'}
            </button>
          </div>
          {error && <p className="mt-2 text-red-400 text-sm">{error}</p>}
          {ingesting && (
            <p className="mt-2 text-stone-400 text-sm">
              Fetching transcript and generating embeddings... This may take a minute.
            </p>
          )}
        </form>

        {/* Video Grid */}
        {loading ? (
          <div className="text-center text-stone-500 py-20">Loading...</div>
        ) : videos.length === 0 ? (
          <div className="text-center py-20">
            <p className="text-stone-500 mb-2">No videos yet</p>
            <p className="text-stone-600 text-sm">
              Paste a YouTube URL above to create your first knowledge space
          </p>
        </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {videos.map((video) => (
              <Link
                key={video.id}
                href={`/v/${video.video_id}`}
                className="group bg-stone-900 rounded-xl overflow-hidden border border-stone-800 hover:border-amber-500/50 transition-all hover:shadow-lg hover:shadow-amber-500/5"
              >
                <div className="aspect-video relative bg-stone-800">
                  {video.thumbnail_url && (
                    <img
                      src={video.thumbnail_url}
                      alt={video.title}
                      className="w-full h-full object-cover"
                    />
                  )}
                  {video.duration_seconds && (
                    <span className="absolute bottom-2 right-2 bg-black/80 text-white text-xs px-1.5 py-0.5 rounded">
                      {formatDuration(video.duration_seconds)}
                    </span>
                  )}
                </div>
                <div className="p-4">
                  <h3 className="font-medium text-stone-100 line-clamp-2 group-hover:text-amber-400 transition-colors">
                    {video.title}
                  </h3>
                  {video.channel && (
                    <p className="text-sm text-stone-500 mt-1">{video.channel}</p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
        </div>
      </main>
  );
}
