import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseKey);

// Types
export interface Video {
  id: string;
  video_id: string;
  title: string;
  channel: string | null;
  thumbnail_url: string | null;
  duration_seconds: number | null;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  video_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export interface VideoOutline {
  id: string;
  video_id: string;
  title: string;
  start_seconds: number;
  end_seconds: number;
  created_at: string;
}

export interface Member {
  id: string;
  name: string;
  weight: number;
  muted: boolean;
  created_at: string;
  videos?: Video[];
}

export interface Council {
  id: string;
  name: string;
  created_at: string;
  members?: Member[];
}
