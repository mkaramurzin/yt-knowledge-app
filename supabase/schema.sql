-- YouTube Knowledge App Schema
-- Run this in Supabase SQL Editor

-- Videos table
CREATE TABLE IF NOT EXISTS videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  channel TEXT,
  thumbnail_url TEXT,
  duration_seconds INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Chat messages table
CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id TEXT NOT NULL REFERENCES videos(video_id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  feedback TEXT CHECK (feedback IN ('positive', 'negative')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Video outlines table (for timeline intelligence)
CREATE TABLE IF NOT EXISTS video_outlines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id TEXT NOT NULL REFERENCES videos(video_id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  start_seconds INTEGER NOT NULL,
  end_seconds INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_chat_messages_video_id ON chat_messages(video_id);
CREATE INDEX IF NOT EXISTS idx_video_outlines_video_id ON video_outlines(video_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_created_at ON chat_messages(created_at);

-- Members table (a persona backed by 1-5 indexed videos)
CREATE TABLE IF NOT EXISTS members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  weight FLOAT DEFAULT 1.0,
  muted BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Junction: which videos belong to which member (max 5 enforced in app)
CREATE TABLE IF NOT EXISTS member_videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL REFERENCES videos(video_id) ON DELETE CASCADE,
  UNIQUE(member_id, video_id)
);

-- Councils table (a panel of 1-3 members)
CREATE TABLE IF NOT EXISTS councils (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Junction: which members belong to which council (max 3 enforced in app)
CREATE TABLE IF NOT EXISTS council_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  council_id UUID NOT NULL REFERENCES councils(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  UNIQUE(council_id, member_id)
);

-- Council chat messages
CREATE TABLE IF NOT EXISTS council_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  council_id UUID NOT NULL REFERENCES councils(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  feedback TEXT CHECK (feedback IN ('positive', 'negative')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_member_videos_member ON member_videos(member_id);
CREATE INDEX IF NOT EXISTS idx_council_members_council ON council_members(council_id);
CREATE INDEX IF NOT EXISTS idx_council_messages_council ON council_messages(council_id);

-- Enable Row Level Security (open for now, will scope later)
ALTER TABLE videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_outlines ENABLE ROW LEVEL SECURITY;

-- Open policies (for MVP - tighten later with auth)
CREATE POLICY "Allow all on videos" ON videos FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on chat_messages" ON chat_messages FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on video_outlines" ON video_outlines FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE councils ENABLE ROW LEVEL SECURITY;
ALTER TABLE council_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE council_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all on members" ON members FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on member_videos" ON member_videos FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on councils" ON councils FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on council_members" ON council_members FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on council_messages" ON council_messages FOR ALL USING (true) WITH CHECK (true);
