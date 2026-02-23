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

    // Update feedback directly on the chat message
    const { error } = await supabase
      .from('chat_messages')
      .update({ feedback })
      .eq('id', message_id);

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
