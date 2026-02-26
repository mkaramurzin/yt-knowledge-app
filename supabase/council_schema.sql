-- Council Layer Schema Migration
-- Run this in Supabase SQL Editor to add council tables

CREATE TABLE IF NOT EXISTS members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  weight FLOAT DEFAULT 1.0,
  muted BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS member_videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL REFERENCES videos(video_id) ON DELETE CASCADE,
  UNIQUE(member_id, video_id)
);

CREATE TABLE IF NOT EXISTS councils (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS council_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  council_id UUID NOT NULL REFERENCES councils(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  UNIQUE(council_id, member_id)
);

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
