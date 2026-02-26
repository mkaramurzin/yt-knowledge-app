import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { getIndex } from '@/lib/pinecone';
import { openai, generateEmbedding } from '@/lib/openai';
import {
  SYSTEM_PROMPT,
  PROMPT_VERSION,
  parseResponse,
  validateAndEnrichResponse,
} from '@/lib/prompt';

interface RetrievedChunk {
  text: string;
  start_seconds: number;
  end_seconds: number;
  start_ts: string;
  end_ts: string;
  score: number;
  video_id: string;
}

interface MemberResult {
  member_id: string;
  member_name: string;
  answer: string;
  citations: { chunk_index: number; start_seconds?: number; end_seconds?: number; quote?: string; video_id?: string }[];
  refusal: boolean;
}

// Query a single member's videos and generate a response
async function queryMember(
  memberId: string,
  memberName: string,
  videoIds: string[],
  queryEmbedding: number[],
  message: string,
  councilId: string
): Promise<MemberResult> {
  const index = getIndex();

  // Query all of this member's video namespaces in parallel
  const namespaceQueries = videoIds.map((vid) =>
    index.namespace(vid).query({
      vector: queryEmbedding,
      topK: 5,
      includeMetadata: true,
    })
  );

  const results = await Promise.all(namespaceQueries);

  // Merge and sort by score, take top 5
  const allChunks: RetrievedChunk[] = [];
  for (let i = 0; i < results.length; i++) {
    const vid = videoIds[i];
    for (const match of results[i].matches || []) {
      const meta = match.metadata as {
        text: string;
        start_seconds: number;
        end_seconds: number;
        start_ts: string;
        end_ts: string;
      };
      allChunks.push({
        text: meta.text,
        start_seconds: meta.start_seconds,
        end_seconds: meta.end_seconds,
        start_ts: meta.start_ts,
        end_ts: meta.end_ts,
        score: match.score || 0,
        video_id: vid,
      });
    }
  }

  allChunks.sort((a, b) => b.score - a.score);
  const topChunks = allChunks.slice(0, 5);

  // No chunks found → explicit refusal
  if (topChunks.length === 0) {
    return {
      member_id: memberId,
      member_name: memberName,
      answer: `No relevant content found in ${memberName}'s video library.`,
      citations: [],
      refusal: true,
    };
  }

  // Build context
  const context = topChunks
    .map((c, idx) => `[Chunk ${idx}] [${c.start_ts} - ${c.end_ts}]: ${c.text}`)
    .join('\n\n');

  // Load council chat history for context
  const { data: history } = await supabase
    .from('council_messages')
    .select('role, content')
    .eq('council_id', councilId)
    .order('created_at', { ascending: true })
    .limit(20);

  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: `You are answering as "${memberName}". ${SYSTEM_PROMPT}` },
  ];

  // Add recent history (just the user questions for context)
  if (history) {
    for (const m of history) {
      if (m.role === 'user') {
        messages.push({ role: 'user', content: m.content });
      }
    }
  }

  messages.push({
    role: 'user',
    content: `TRANSCRIPT EXCERPTS (${topChunks.length} chunks, valid indices: 0-${topChunks.length - 1}):\n${context}\n\nQUESTION: ${message}`,
  });

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    messages,
    temperature: 0.2,
    max_tokens: 1500,
    response_format: { type: 'json_object' },
  });

  const rawOutput = completion.choices[0].message.content || '';

  try {
    let response = parseResponse(rawOutput);
    response = validateAndEnrichResponse(response, topChunks);

    const isRefusal =
      response.answer.toLowerCase().includes('cannot answer') ||
      response.answer.toLowerCase().includes('does not contain');

    return {
      member_id: memberId,
      member_name: memberName,
      answer: response.answer,
      citations: response.citations.map((c, i) => ({
        ...c,
        video_id: topChunks[i]?.video_id,
      })),
      refusal: isRefusal,
    };
  } catch {
    return {
      member_id: memberId,
      member_name: memberName,
      answer: `${memberName} could not provide a properly cited answer for this question.`,
      citations: [],
      refusal: true,
    };
  }
}

// POST - Query a council
export async function POST(req: NextRequest) {
  try {
    const { council_id, message } = await req.json();

    if (!council_id || !message) {
      return NextResponse.json({ error: 'Missing council_id or message' }, { status: 400 });
    }

    // Load council members
    const { data: cm } = await supabase
      .from('council_members')
      .select('member_id')
      .eq('council_id', council_id);

    if (!cm?.length) {
      return NextResponse.json({ error: 'Council has no members' }, { status: 400 });
    }

    const memberIds = cm.map((r) => r.member_id);

    // Load members (filter out muted)
    const { data: members } = await supabase
      .from('members')
      .select('*')
      .in('id', memberIds)
      .eq('muted', false);

    if (!members?.length) {
      return NextResponse.json({ error: 'All council members are muted' }, { status: 400 });
    }

    // Load video_ids for each member
    const { data: mv } = await supabase
      .from('member_videos')
      .select('member_id, video_id')
      .in('member_id', members.map((m) => m.id));

    const memberVideoMap = new Map<string, string[]>();
    for (const row of mv || []) {
      const existing = memberVideoMap.get(row.member_id) || [];
      existing.push(row.video_id);
      memberVideoMap.set(row.member_id, existing);
    }

    // Generate ONE embedding for the query
    const queryEmbedding = await generateEmbedding(message);

    // Query all members in parallel
    const memberResults = await Promise.all(
      members.map((m) =>
        queryMember(
          m.id,
          m.name,
          memberVideoMap.get(m.id) || [],
          queryEmbedding,
          message,
          council_id
        )
      )
    );

    // Save messages
    const { data: savedMsg } = await supabase
      .from('council_messages')
      .insert([
        { council_id, role: 'user', content: message },
        { council_id, role: 'assistant', content: JSON.stringify(memberResults) },
      ])
      .select();

    return NextResponse.json({
      responses: memberResults,
      message_id: savedMsg?.[1]?.id,
      prompt_version: PROMPT_VERSION,
    });
  } catch (error) {
    console.error('[Council Chat] Error:', error);
    const msg = error instanceof Error ? error.message : 'Council chat failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// GET - Load council chat history
export async function GET(req: NextRequest) {
  const councilId = req.nextUrl.searchParams.get('council_id');

  if (!councilId) {
    return NextResponse.json({ error: 'Missing council_id' }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('council_messages')
    .select('*')
    .eq('council_id', councilId)
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const messages = data?.map((m) => {
    if (m.role === 'assistant') {
      try {
        return { ...m, parsed_content: JSON.parse(m.content) as MemberResult[] };
      } catch {
        return { ...m, parsed_content: [] };
      }
    }
    return m;
  });

  return NextResponse.json({ messages });
}

// DELETE - Clear council chat history
export async function DELETE(req: NextRequest) {
  const councilId = req.nextUrl.searchParams.get('council_id');

  if (!councilId) {
    return NextResponse.json({ error: 'Missing council_id' }, { status: 400 });
  }

  const { error } = await supabase
    .from('council_messages')
    .delete()
    .eq('council_id', councilId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
