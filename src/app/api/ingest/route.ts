import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { getIndex } from '@/lib/pinecone';
import { generateEmbedding } from '@/lib/openai';
import { extractVideoId, getThumbnailUrl } from '@/lib/youtube';
import { fetchTranscript } from '@/lib/transcript';
import { chunkTranscript, Chunk } from '@/lib/chunking';

export async function POST(req: NextRequest) {
  try {
    const { url } = await req.json();

    // 1. Extract video ID
    const videoId = extractVideoId(url);
    if (!videoId) {
      return NextResponse.json({ error: 'Invalid YouTube URL' }, { status: 400 });
    }

    // 2. Check if video already exists
    const { data: existing } = await supabase
      .from('videos')
      .select('video_id')
      .eq('video_id', videoId)
      .single();

    if (existing) {
      return NextResponse.json({ error: 'Video already ingested' }, { status: 409 });
    }

    // 3. Fetch transcript
    const { metadata, items } = await fetchTranscript(videoId);

    // 4. Deterministic chunking
    const chunks = chunkTranscript(videoId, items);
    const expectedCount = chunks.length;

    console.log(`[Ingest] Video: ${videoId}, Chunks: ${expectedCount}`);

    // 5. Generate embeddings (ensure no null values for Pinecone)
    const vectors = await Promise.all(
      chunks.map(async (chunk: Chunk) => ({
        id: chunk.id,
        values: await generateEmbedding(chunk.text),
        metadata: {
          video_id: chunk.video_id,
          chunk_index: chunk.chunk_index,
          text: chunk.text,
          start_seconds: chunk.start_seconds ?? 0,
          end_seconds: chunk.end_seconds ?? 0,
          start_ts: chunk.start_ts ?? '0:00',
          end_ts: chunk.end_ts ?? '0:00',
        },
      }))
    );

    // 6. Upsert to Pinecone (namespace = video_id)
    const index = getIndex();
    const namespace = index.namespace(videoId);

    // Batch upsert (Pinecone recommends max 100 vectors per batch)
    const batchSize = 100;
    let upsertedCount = 0;

    for (let i = 0; i < vectors.length; i += batchSize) {
      const batch = vectors.slice(i, i + batchSize);
      await namespace.upsert(batch);
      upsertedCount += batch.length;
    }

    // 7. VERIFICATION: Check upsert count matches
    if (upsertedCount !== expectedCount) {
      throw new Error(
        `Upsert mismatch: expected ${expectedCount}, upserted ${upsertedCount}`
      );
    }

    // 8. VERIFICATION: Sample check - verify vectors exist with correct metadata
    const sampleIds = [chunks[0].id, chunks[Math.floor(chunks.length / 2)].id];
    const fetchResult = await namespace.fetch(sampleIds);

    for (const id of sampleIds) {
      const record = fetchResult.records[id];
      if (!record) {
        throw new Error(`Verification failed: vector ${id} not found in Pinecone`);
      }
      if (record.metadata?.video_id !== videoId) {
        throw new Error(`Verification failed: metadata mismatch for ${id}`);
      }
    }

    // 9. VERIFICATION: Test query returns results
    const testEmbedding = await generateEmbedding('test query');
    const queryResult = await namespace.query({
      vector: testEmbedding,
      topK: 1,
      includeMetadata: true,
    });

    if (!queryResult.matches || queryResult.matches.length === 0) {
      throw new Error('Verification failed: test query returned no results');
    }

    // 10. Save video metadata to Supabase
    const { error: insertError } = await supabase.from('videos').insert({
      video_id: videoId,
      title: metadata.title,
      channel: metadata.channel,
      thumbnail_url: getThumbnailUrl(videoId),
      duration_seconds: metadata.duration_seconds,
    });

    if (insertError) throw insertError;

    console.log(`[Ingest] Success: ${videoId} - ${expectedCount} chunks indexed`);

    return NextResponse.json({
      success: true,
      video_id: videoId,
      title: metadata.title,
      chunks_processed: expectedCount,
      verified: true,
    });
  } catch (error) {
    console.error('[Ingest] Error:', error);
    const message = error instanceof Error ? error.message : 'Ingestion failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
