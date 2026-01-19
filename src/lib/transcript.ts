import { TranscriptItem } from './chunking';

interface ApifyTranscriptSegment {
  text: string;
  start: number;
  end: number;
}

interface ApifyVideoData {
  video_id: string;
  title: string;
  channel_name?: string;
  duration_seconds: number;
  transcript: ApifyTranscriptSegment[];
}

export interface VideoMetadata {
  title: string;
  channel: string;
  duration_seconds: number;
}

/**
 * Fetch transcript from YouTube via Apify (starvibe/youtube-video-transcript).
 * Returns raw transcript items (not chunked).
 */
export async function fetchTranscript(videoId: string): Promise<{
  metadata: VideoMetadata;
  items: TranscriptItem[];
}> {
  const apiKey = process.env.APIFY_API_KEY;
  if (!apiKey) throw new Error('APIFY_API_KEY not configured');

  const response = await fetch(
    `https://api.apify.com/v2/acts/starvibe~youtube-video-transcript/run-sync-get-dataset-items?token=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        youtube_url: `https://www.youtube.com/watch?v=${videoId}`,
        language: 'en',
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Apify request failed: ${response.statusText}`);
  }

  const data: ApifyVideoData[] = await response.json();
  if (!data.length) throw new Error('No video data returned from Apify');

  const video = data[0];
  const transcript = video.transcript;

  if (!transcript || transcript.length === 0) {
    throw new Error('No transcript available for this video');
  }

  // Convert to our TranscriptItem format (filter out invalid segments)
  const items: TranscriptItem[] = transcript
    .filter((s) => s.text && typeof s.start === 'number' && typeof s.end === 'number')
    .map((s) => ({
      text: s.text,
      start: s.start,
      dur: s.end - s.start, // Calculate duration from end - start
    }));

  return {
    metadata: {
      title: video.title,
      channel: video.channel_name || 'Unknown',
      duration_seconds: video.duration_seconds,
    },
    items,
  };
}
