import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

const MAX_VIDEOS_PER_MEMBER = 5;

// GET - List all members with their videos
export async function GET() {
  const { data: members, error } = await supabase
    .from('members')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Fetch videos for each member
  const memberIds = members.map((m) => m.id);
  const { data: memberVideos } = await supabase
    .from('member_videos')
    .select('member_id, video_id')
    .in('member_id', memberIds);

  const videoIds = [...new Set(memberVideos?.map((mv) => mv.video_id) || [])];
  const { data: videos } = await supabase
    .from('videos')
    .select('*')
    .in('video_id', videoIds);

  const videoMap = new Map(videos?.map((v) => [v.video_id, v]) || []);

  const enriched = members.map((m) => ({
    ...m,
    videos: (memberVideos || [])
      .filter((mv) => mv.member_id === m.id)
      .map((mv) => videoMap.get(mv.video_id))
      .filter(Boolean),
  }));

  return NextResponse.json({ members: enriched });
}

// POST - Create a member
export async function POST(req: NextRequest) {
  try {
    const { name, video_ids } = await req.json();

    if (!name?.trim()) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }
    if (!video_ids?.length) {
      return NextResponse.json({ error: 'At least one video is required' }, { status: 400 });
    }
    if (video_ids.length > MAX_VIDEOS_PER_MEMBER) {
      return NextResponse.json({ error: `Maximum ${MAX_VIDEOS_PER_MEMBER} videos per member` }, { status: 400 });
    }

    // Verify all videos exist
    const { data: existing } = await supabase
      .from('videos')
      .select('video_id')
      .in('video_id', video_ids);

    if (!existing || existing.length !== video_ids.length) {
      return NextResponse.json({ error: 'One or more videos are not indexed' }, { status: 400 });
    }

    // Create member
    const { data: member, error } = await supabase
      .from('members')
      .insert({ name: name.trim() })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Link videos
    const links = video_ids.map((vid: string) => ({ member_id: member.id, video_id: vid }));
    const { error: linkError } = await supabase.from('member_videos').insert(links);

    if (linkError) {
      await supabase.from('members').delete().eq('id', member.id);
      return NextResponse.json({ error: linkError.message }, { status: 500 });
    }

    return NextResponse.json({ member: { ...member, videos: existing } });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}

// PATCH - Update a member (name, weight, muted, video_ids)
export async function PATCH(req: NextRequest) {
  try {
    const { id, name, weight, muted, video_ids } = await req.json();

    if (!id) {
      return NextResponse.json({ error: 'Member id is required' }, { status: 400 });
    }

    // Update scalar fields
    const updates: Record<string, unknown> = {};
    if (name !== undefined) updates.name = name.trim();
    if (weight !== undefined) updates.weight = weight;
    if (muted !== undefined) updates.muted = muted;

    if (Object.keys(updates).length > 0) {
      const { error } = await supabase.from('members').update(updates).eq('id', id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Replace videos if provided
    if (video_ids !== undefined) {
      if (!Array.isArray(video_ids) || video_ids.length === 0) {
        return NextResponse.json({ error: 'At least one video is required' }, { status: 400 });
      }
      if (video_ids.length > MAX_VIDEOS_PER_MEMBER) {
        return NextResponse.json({ error: `Maximum ${MAX_VIDEOS_PER_MEMBER} videos per member` }, { status: 400 });
      }

      const { data: existing } = await supabase.from('videos').select('video_id').in('video_id', video_ids);
      if (!existing || existing.length !== video_ids.length) {
        return NextResponse.json({ error: 'One or more videos are not indexed' }, { status: 400 });
      }

      await supabase.from('member_videos').delete().eq('member_id', id);
      const links = video_ids.map((vid: string) => ({ member_id: id, video_id: vid }));
      const { error: linkError } = await supabase.from('member_videos').insert(links);
      if (linkError) return NextResponse.json({ error: linkError.message }, { status: 500 });
    }

    const { data } = await supabase.from('members').select('*').eq('id', id).single();
    return NextResponse.json({ member: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}

// DELETE - Delete a member
export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');

  if (!id) {
    return NextResponse.json({ error: 'Member id is required' }, { status: 400 });
  }

  const { error } = await supabase.from('members').delete().eq('id', id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
