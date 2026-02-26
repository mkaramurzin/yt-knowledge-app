import { NextRequest, NextResponse } from 'next/server';
import { openai } from '@/lib/openai';

const SERPER_API_KEY = process.env.SERPER_API_KEY;

interface SerperResult {
  title: string;
  link: string;
  snippet: string;
}

async function searchGoogle(query: string): Promise<SerperResult[]> {
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': SERPER_API_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, num: 5 }),
  });

  if (!res.ok) throw new Error('Search failed');

  const data = await res.json();
  return (data.organic || []).slice(0, 5).map((r: SerperResult) => ({
    title: r.title,
    link: r.link,
    snippet: r.snippet,
  }));
}

export async function POST(req: NextRequest) {
  try {
    if (!SERPER_API_KEY) {
      return NextResponse.json({ error: 'SERPER_API_KEY not configured' }, { status: 500 });
    }

    const { answer, member_name } = await req.json();

    if (!answer) {
      return NextResponse.json({ error: 'Missing answer to fact-check' }, { status: 400 });
    }

    // Step 1: Extract a search query from the answer
    const queryCompletion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'Extract a concise Google search query (max 10 words) to fact-check the key claims in this text. Return ONLY the query, nothing else.' },
        { role: 'user', content: answer },
      ],
      temperature: 0,
      max_tokens: 50,
    });

    const searchQuery = queryCompletion.choices[0].message.content?.trim() || answer.slice(0, 100);

    // Step 2: Search Google
    const results = await searchGoogle(searchQuery);

    if (results.length === 0) {
      return NextResponse.json({
        verdict: 'unverifiable',
        explanation: 'No relevant search results found to verify these claims.',
        sources: [],
        search_query: searchQuery,
      });
    }

    // Step 3: Evaluate claims against search results
    const sourcesContext = results
      .map((r, i) => `[${i + 1}] "${r.title}"\n${r.snippet}\nURL: ${r.link}`)
      .join('\n\n');

    const evalCompletion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: `You are a fact-checker. Compare the CLAIM against the SEARCH RESULTS and provide a verdict.

RESPONSE FORMAT (JSON):
{
  "verdict": "supported" | "partially_supported" | "unsupported" | "unverifiable",
  "explanation": "Brief 1-2 sentence explanation of what checks out and what doesn't."
}

Be concise and direct. Only mark "supported" if search results clearly confirm the key claims.`,
        },
        {
          role: 'user',
          content: `CLAIM (from ${member_name || 'a source'}):\n${answer}\n\nSEARCH RESULTS:\n${sourcesContext}`,
        },
      ],
      temperature: 0,
      max_tokens: 200,
      response_format: { type: 'json_object' },
    });

    const rawOutput = evalCompletion.choices[0].message.content || '';
    let evaluation: { verdict: string; explanation: string };

    try {
      evaluation = JSON.parse(rawOutput);
    } catch {
      evaluation = { verdict: 'unverifiable', explanation: 'Could not parse evaluation.' };
    }

    return NextResponse.json({
      verdict: evaluation.verdict,
      explanation: evaluation.explanation,
      sources: results.map((r) => ({ title: r.title, url: r.link })),
      search_query: searchQuery,
    });
  } catch (error) {
    console.error('[Fact Check] Error:', error);
    const msg = error instanceof Error ? error.message : 'Fact check failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
