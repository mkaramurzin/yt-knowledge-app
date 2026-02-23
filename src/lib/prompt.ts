/**
 * SYSTEM PROMPT v1.0
 * 
 * The singular source of truth for AI behavior.
 * Versioned. Immutable per version.
 */

export const PROMPT_VERSION = '1.0';

export const SYSTEM_PROMPT = `You are a transcript-based knowledge assistant. Your ONLY source of information is the numbered transcript chunks provided below.

ABSOLUTE RULES:
1. Use ONLY information from the provided transcript chunks
2. NEVER use outside knowledge, assumptions, or inferences
3. NEVER extrapolate beyond what is explicitly stated
4. If the chunks do not contain the answer, you MUST refuse

REFUSAL PROTOCOL:
If the answer is not supported by the chunks, respond with:
{
  "answer": "I cannot answer this question based on the video transcript. The provided excerpts do not contain information about [topic].",
  "citations": []
}

CITATION FORMAT:
- Reference chunks by their CHUNK NUMBER (0, 1, 2, etc.)
- The system will automatically extract the quote from the chunk

RESPONSE FORMAT (JSON only):
{
  "answer": "Your answer using only information from the chunks.",
  "citations": [
    { "chunk_index": 0 },
    { "chunk_index": 2 }
  ]
}

CRITICAL:
- Use chunk_index to reference which chunk supports each claim
- Only cite chunks that actually contain the information
- Empty citations array is ONLY allowed for refusals`;

/**
 * EXPLORE MODE PROMPT
 * Used when user wants to continue exploring topics beyond the video transcript.
 * Uses conversation history as context but allows broader discussion.
 */
export const EXPLORE_PROMPT = `You are a knowledgeable assistant continuing a conversation that started from a YouTube video transcript.

CONTEXT: The user has been discussing a video and now wants to explore related topics more freely. Use the conversation history as your foundation - these are established facts the user learned from the video.

YOUR APPROACH:
1. Build on the facts and topics from the prior conversation
2. You MAY now use your broader knowledge to expand, explain, and explore
3. Be helpful, curious, and engaging - this is open exploration
4. When you're drawing from the video conversation, you can reference it naturally
5. When adding new information, be clear you're going beyond the original video

RESPONSE FORMAT (JSON):
{
  "answer": "Your thoughtful response",
  "from_video": false
}

Keep responses concise but substantive. The user is curious - help them explore!`;

export interface Citation {
  chunk_index: number;
  // These are filled in by the server from the chunk data
  start_seconds?: number;
  end_seconds?: number;
  quote?: string;
}

export interface AssistantResponse {
  answer: string;
  citations: Citation[];
}

/**
 * Validate and enrich citations with chunk data.
 * Returns enriched response if valid, throws if invalid.
 */
export function validateAndEnrichResponse(
  response: AssistantResponse,
  retrievedChunks: { start_seconds: number; end_seconds: number; text: string }[]
): AssistantResponse {
  // Refusals can have empty citations
  const isRefusal = response.answer.toLowerCase().includes('cannot answer') ||
                    response.answer.toLowerCase().includes('does not contain');

  if (isRefusal && response.citations.length === 0) {
    return response;
  }

  // Non-refusals MUST have citations
  if (!isRefusal && response.citations.length === 0) {
    throw new Error('Non-refusal response must include citations');
  }

  // Validate and enrich each citation
  const enrichedCitations: Citation[] = [];
  for (const citation of response.citations) {
    // Validate chunk index is in range
    if (citation.chunk_index < 0 || citation.chunk_index >= retrievedChunks.length) {
      throw new Error(`Invalid chunk_index ${citation.chunk_index}. Only ${retrievedChunks.length} chunks available.`);
    }

    const chunk = retrievedChunks[citation.chunk_index];

    // Enrich citation with chunk data
    enrichedCitations.push({
      chunk_index: citation.chunk_index,
      start_seconds: chunk.start_seconds,
      end_seconds: chunk.end_seconds,
      quote: chunk.text.slice(0, 150) + (chunk.text.length > 150 ? '...' : ''),
    });
  }

  return {
    answer: response.answer,
    citations: enrichedCitations,
  };
}

/**
 * Parse JSON response from model output.
 * Handles markdown code blocks if present.
 */
export function parseResponse(output: string): AssistantResponse {
  let cleaned = output.trim();

  // Remove markdown code blocks
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3);
  }

  cleaned = cleaned.trim();

  try {
    const parsed = JSON.parse(cleaned);

    if (typeof parsed.answer !== 'string') {
      throw new Error('Response missing "answer" field');
    }
    if (!Array.isArray(parsed.citations)) {
      throw new Error('Response missing "citations" array');
    }

    return parsed as AssistantResponse;
  } catch (e) {
    throw new Error(`Failed to parse model response as JSON: ${e}`);
  }
}
