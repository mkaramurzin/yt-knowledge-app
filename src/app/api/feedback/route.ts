import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function POST(req: NextRequest) {
  try {
    const { message_id, feedback } = await req.json();

    if (!message_id || !feedback) {
      return NextResponse.json({ error: 'Missing message_id or feedback' }, { status: 400 });
    }

    if (feedback !== 'positive' && feedback !== 'negative') {
      return NextResponse.json({ error: 'Invalid feedback value' }, { status: 400 });
    }

    // Get the message to find its video_id and query
    const { data: message } = await supabase
      .from('chat_messages')
      .select('video_id, created_at')
      .eq('id', message_id)
      .single();

    if (!message) {
      return NextResponse.json({ error: 'Message not found' }, { status: 404 });
    }

    // Update the analytics record for this query
    // Match by video_id and created_at (within 5 seconds)
    const { error } = await supabase
      .from('query_analytics')
      .update({
        feedback,
        feedback_at: new Date().toISOString(),
      })
      .eq('video_id', message.video_id)
      .gte('created_at', new Date(new Date(message.created_at).getTime() - 5000).toISOString())
      .lte('created_at', new Date(new Date(message.created_at).getTime() + 5000).toISOString());

    if (error) {
      console.error('[Feedback] Error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[Feedback] Error:', error);
    const message = error instanceof Error ? error.message : 'Feedback failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
