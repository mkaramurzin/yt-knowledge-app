/**
 * CHUNKING MODULE v1.0
 * 
 * Deterministic transcript chunking.
 * Same input → same output. Always.
 */

export interface TranscriptItem {
  text: string;
  start: number;
  dur: number;
}

export interface Chunk {
  video_id: string;
  chunk_index: number;
  text: string;
  start_seconds: number;
  end_seconds: number;
  start_ts: string;
  end_ts: string;
  id: string;
}

// Format seconds to mm:ss or hh:mm:ss
function formatTimestamp(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;

  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

// Configuration
const CHUNK_DURATION_SECONDS = 60;

/**
 * Deterministic chunking function.
 * Groups transcript items into ~60 second chunks.
 */
export function chunkTranscript(
  videoId: string,
  items: TranscriptItem[]
): Chunk[] {
  if (!items || items.length === 0) {
    throw new Error('Cannot chunk empty transcript');
  }

  // Sort by start time to ensure determinism
  const sorted = [...items].sort((a, b) => a.start - b.start);

  const chunks: Chunk[] = [];
  let currentItems: TranscriptItem[] = [];
  let chunkStartTime = sorted[0].start;

  for (const item of sorted) {
    currentItems.push(item);
    const itemEnd = item.start + item.dur;
    const elapsed = itemEnd - chunkStartTime;

    if (elapsed >= CHUNK_DURATION_SECONDS) {
      const chunk = buildChunk(videoId, chunks.length, currentItems, chunkStartTime);
      chunks.push(chunk);
      currentItems = [];
      chunkStartTime = itemEnd;
    }
  }

  // Final chunk (if any remaining)
  if (currentItems.length > 0) {
    const chunk = buildChunk(videoId, chunks.length, currentItems, chunkStartTime);
    chunks.push(chunk);
  }

  // Validation
  validateChunks(chunks, sorted);

  return chunks;
}

function buildChunk(
  videoId: string,
  index: number,
  items: TranscriptItem[],
  startTime: number
): Chunk {
  const text = items.map((i) => i.text.trim()).join(' ').trim();
  const lastItem = items[items.length - 1];
  const endTime = lastItem.start + lastItem.dur;

  const startSeconds = Math.floor(startTime);
  const endSeconds = Math.floor(endTime);

  if (text.length === 0) {
    throw new Error(`Empty chunk at index ${index}`);
  }

  if (startSeconds >= endSeconds) {
    throw new Error(`Invalid chunk timing: start=${startSeconds} >= end=${endSeconds}`);
  }

  return {
    video_id: videoId,
    chunk_index: index,
    text,
    start_seconds: startSeconds,
    end_seconds: endSeconds,
    start_ts: formatTimestamp(startSeconds),
    end_ts: formatTimestamp(endSeconds),
    id: `${videoId}:${index}:${startSeconds}:${endSeconds}`,
  };
}

function validateChunks(chunks: Chunk[], originalItems: TranscriptItem[]): void {
  if (chunks.length === 0) {
    throw new Error('Chunking produced zero chunks');
  }

  // Check ordering
  for (let i = 1; i < chunks.length; i++) {
    if (chunks[i].chunk_index !== i) {
      throw new Error(`Chunk index mismatch at position ${i}`);
    }
    if (chunks[i].start_seconds < chunks[i - 1].end_seconds) {
      throw new Error(`Chunks overlap at index ${i}`);
    }
  }

  // Check coverage (last chunk should end near transcript end)
  const lastItem = originalItems[originalItems.length - 1];
  const transcriptEnd = Math.floor(lastItem.start + lastItem.dur);
  const chunksEnd = chunks[chunks.length - 1].end_seconds;

  if (Math.abs(transcriptEnd - chunksEnd) > 5) {
    throw new Error(`Chunks don't cover full transcript: ends at ${chunksEnd}, expected ~${transcriptEnd}`);
  }

  // No empty chunks
  for (const chunk of chunks) {
    if (!chunk.text || chunk.text.trim().length === 0) {
      throw new Error(`Empty chunk found at index ${chunk.chunk_index}`);
    }
  }
}
