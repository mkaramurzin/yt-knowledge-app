import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { getIndex } from '@/lib/pinecone';
import { openai, generateEmbedding } from '@/lib/openai';
import {
  SYSTEM_PROMPT,
  EXPLORE_PROMPT,
  PROMPT_VERSION,
  parseResponse,
  validateAndEnrichResponse,
  AssistantResponse,
} from '@/lib/prompt';

interface RetrievedChunk {
  text: string;
  start_seconds: number;
  end_seconds: number;
  start_ts: string;
  end_ts: string;
  score: number;
}

export async function POST(req: NextRequest) {
  try {
    const { video_id, message, mode = 'rag' } = await req.json();

    if (!video_id || !message) {
      return NextResponse.json({ error: 'Missing video_id or message' }, { status: 400 });
    }

    // EXPLORE MODE: Open-ended conversation using chat history as context
    if (mode === 'explore') {
      return handleExploreMode(video_id, message);
    }

    // 1. Load chat history
    const { data: history } = await supabase
      .from('chat_messages')
      .select('role, content')
      .eq('video_id', video_id)
      .order('created_at', { ascending: true });

    // 2. Embed query and search Pinecone
    const queryEmbedding = await generateEmbedding(message);
    const index = getIndex();
    const results = await index.namespace(video_id).query({
      vector: queryEmbedding,
      topK: 5,
      includeMetadata: true,
    });

    // Calculate retrieval metrics
    const scores = results.matches?.map((m) => m.score || 0) || [];
    const avgScore = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const topScore = scores.length > 0 ? Math.max(...scores) : 0;

    // 3. HARD RULE: If 0 chunks retrieved, REFUSE
    if (!results.matches || results.matches.length === 0) {
      const refusalResponse: AssistantResponse = {
        answer: 'I cannot answer this question. No relevant content was found in the video transcript.',
        citations: [],
      };

      // Save messages
      const { data: savedMsg } = await supabase.from('chat_messages').insert([
        { video_id, role: 'user', content: message },
        { video_id, role: 'assistant', content: JSON.stringify(refusalResponse) },
      ]).select();

      // Log analytics
      await supabase.from('query_analytics').insert({
        video_id,
        query: message,
        chunks_retrieved: 0,
        avg_similarity_score: 0,
        top_similarity_score: 0,
        is_refusal: true,
        citation_count: 0,
        response_length: refusalResponse.answer.length,
        prompt_version: PROMPT_VERSION,
      });

      return NextResponse.json({
        response: refusalResponse,
        message_id: savedMsg?.[1]?.id,
        prompt_version: PROMPT_VERSION,
      });
    }

    // 4. Build context from retrieved chunks
    const retrievedChunks: RetrievedChunk[] = results.matches.map((match) => {
      const meta = match.metadata as {
        text: string;
        start_seconds: number;
        end_seconds: number;
        start_ts: string;
        end_ts: string;
      };
      return {
        text: meta.text,
        start_seconds: meta.start_seconds,
        end_seconds: meta.end_seconds,
        start_ts: meta.start_ts,
        end_ts: meta.end_ts,
        score: match.score || 0,
      };
    });

    const context = retrievedChunks
      .map((c, idx) => `[Chunk ${idx}] [${c.start_ts} - ${c.end_ts}]: ${c.text}`)
      .join('\n\n');

    // 5. Build messages array
    const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: SYSTEM_PROMPT },
    ];

    // Add history
    if (history) {
      for (const m of history) {
        if (m.role === 'assistant') {
          try {
            const parsed = JSON.parse(m.content) as AssistantResponse;
            messages.push({ role: 'assistant', content: parsed.answer });
          } catch {
            messages.push({ role: 'assistant', content: m.content });
          }
        } else {
          messages.push({ role: 'user', content: m.content });
        }
      }
    }

    messages.push({
      role: 'user',
      content: `TRANSCRIPT EXCERPTS (${retrievedChunks.length} chunks, valid indices: 0-${retrievedChunks.length - 1}):\n${context}\n\nQUESTION: ${message}`,
    });

    // 6. Generate response
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages,
      temperature: 0.2,
      max_tokens: 1500,
      response_format: { type: 'json_object' },
    });

    const rawOutput = completion.choices[0].message.content || '';

    // 7. Parse and validate response
    let response: AssistantResponse;
    let isRefusal = false;

    try {
      response = parseResponse(rawOutput);
      response = validateAndEnrichResponse(response, retrievedChunks);
      isRefusal = response.answer.toLowerCase().includes('cannot answer') ||
                  response.answer.toLowerCase().includes('does not contain');
    } catch (validationError) {
      console.error('[Chat] Validation failed:', validationError);
      response = {
        answer: 'I cannot provide a properly cited answer for this question based on the transcript.',
        citations: [],
      };
      isRefusal = true;
    }

    // 8. Save messages
    const { data: savedMsg } = await supabase.from('chat_messages').insert([
      { video_id, role: 'user', content: message },
      { video_id, role: 'assistant', content: JSON.stringify(response) },
    ]).select();

    // 9. Log analytics
    await supabase.from('query_analytics').insert({
      video_id,
      query: message,
      chunks_retrieved: retrievedChunks.length,
      avg_similarity_score: avgScore,
      top_similarity_score: topScore,
      is_refusal: isRefusal,
      citation_count: response.citations.length,
      response_length: response.answer.length,
      prompt_version: PROMPT_VERSION,
    });

    return NextResponse.json({
      response,
      message_id: savedMsg?.[1]?.id,
      prompt_version: PROMPT_VERSION,
      debug: { avg_score: avgScore, top_score: topScore },
    });
  } catch (error) {
    console.error('[Chat] Error:', error);
    const message = error instanceof Error ? error.message : 'Chat failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// EXPLORE MODE HANDLER
async function handleExploreMode(video_id: string, message: string) {
  // Load full chat history as context
  const { data: history } = await supabase
    .from('chat_messages')
    .select('role, content')
    .eq('video_id', video_id)
    .order('created_at', { ascending: true });

  // Build conversation context from history
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: EXPLORE_PROMPT },
  ];

  // Add history - extract just the answer text for cleaner context
  if (history) {
    for (const m of history) {
      if (m.role === 'assistant') {
        try {
          const parsed = JSON.parse(m.content) as AssistantResponse;
          messages.push({ role: 'assistant', content: parsed.answer });
        } catch {
          messages.push({ role: 'assistant', content: m.content });
        }
      } else {
        messages.push({ role: 'user', content: m.content });
      }
    }
  }

  messages.push({ role: 'user', content: message });

  // Generate response
  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages,
    temperature: 0.7, // More creative for exploration
    max_tokens: 2000,
    response_format: { type: 'json_object' },
  });

  const rawOutput = completion.choices[0].message.content || '';

  let response: { answer: string; from_video: boolean };
  try {
    response = JSON.parse(rawOutput);
  } catch {
    response = { answer: rawOutput, from_video: false };
  }

  // Save messages (store in same format for consistency)
  const { data: savedMsg } = await supabase.from('chat_messages').insert([
    { video_id, role: 'user', content: message },
    { video_id, role: 'assistant', content: JSON.stringify({ answer: response.answer, citations: [] }) },
  ]).select();

  return NextResponse.json({
    response: { answer: response.answer, citations: [], from_video: response.from_video },
    message_id: savedMsg?.[1]?.id,
    mode: 'explore',
  });
}

// GET - Load chat history
export async function GET(req: NextRequest) {
  const videoId = req.nextUrl.searchParams.get('video_id');

  if (!videoId) {
    return NextResponse.json({ error: 'Missing video_id' }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('video_id', videoId)
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const messages = data?.map((m) => {
    if (m.role === 'assistant') {
      try {
        const parsed = JSON.parse(m.content) as AssistantResponse;
        return { ...m, parsed_content: parsed };
      } catch {
        return { ...m, parsed_content: { answer: m.content, citations: [] } };
      }
    }
    return m;
  });

  return NextResponse.json({ messages, prompt_version: PROMPT_VERSION });
}

// DELETE - Clear chat history
export async function DELETE(req: NextRequest) {
  const videoId = req.nextUrl.searchParams.get('video_id');

  if (!videoId) {
    return NextResponse.json({ error: 'Missing video_id' }, { status: 400 });
  }

  const { error } = await supabase
    .from('chat_messages')
    .delete()
    .eq('video_id', videoId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
