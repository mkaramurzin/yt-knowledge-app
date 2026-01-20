-- Analytics Schema for YT Knowledge App
-- Run this in Supabase SQL Editor (after main schema)

-- Query analytics table
CREATE TABLE IF NOT EXISTS query_analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id TEXT NOT NULL,
  query TEXT NOT NULL,
  
  -- Retrieval metrics
  chunks_retrieved INTEGER NOT NULL,
  avg_similarity_score FLOAT,
  top_similarity_score FLOAT,
  
  -- Response metrics
  is_refusal BOOLEAN NOT NULL DEFAULT FALSE,
  citation_count INTEGER NOT NULL DEFAULT 0,
  response_length INTEGER,
  
  -- Feedback (null = no feedback yet)
  feedback TEXT CHECK (feedback IN ('positive', 'negative')),
  feedback_at TIMESTAMPTZ,
  
  -- Metadata
  prompt_version TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for analytics queries
CREATE INDEX IF NOT EXISTS idx_analytics_video_id ON query_analytics(video_id);
CREATE INDEX IF NOT EXISTS idx_analytics_created_at ON query_analytics(created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_is_refusal ON query_analytics(is_refusal);
CREATE INDEX IF NOT EXISTS idx_analytics_feedback ON query_analytics(feedback);

-- RLS
ALTER TABLE query_analytics ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on query_analytics" ON query_analytics FOR ALL USING (true) WITH CHECK (true);
