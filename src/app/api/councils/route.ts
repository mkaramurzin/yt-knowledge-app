import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

const MAX_MEMBERS_PER_COUNCIL = 3;

// GET - List all councils with their members (and each member's videos)
export async function GET() {
  const { data: councils, error } = await supabase
    .from('councils')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const councilIds = councils.map((c) => c.id);
  const { data: cm } = await supabase
    .from('council_members')
    .select('council_id, member_id')
    .in('council_id', councilIds);

  const memberIds = [...new Set(cm?.map((r) => r.member_id) || [])];

  // Fetch members
  const { data: members } = memberIds.length
    ? await supabase.from('members').select('*').in('id', memberIds)
    : { data: [] };

  // Fetch member videos
  const { data: mv } = memberIds.length
    ? await supabase.from('member_videos').select('member_id, video_id').in('member_id', memberIds)
    : { data: [] };

  const videoIds = [...new Set(mv?.map((r) => r.video_id) || [])];
  const { data: videos } = videoIds.length
    ? await supabase.from('videos').select('*').in('video_id', videoIds)
    : { data: [] };

  const videoMap = new Map(videos?.map((v) => [v.video_id, v]) || []);

  // Enrich members with videos
  const memberMap = new Map(
    (members || []).map((m) => [
      m.id,
      {
        ...m,
        videos: (mv || [])
          .filter((r) => r.member_id === m.id)
          .map((r) => videoMap.get(r.video_id))
          .filter(Boolean),
      },
    ])
  );

  // Enrich councils with members
  const enriched = councils.map((c) => ({
    ...c,
    members: (cm || [])
      .filter((r) => r.council_id === c.id)
      .map((r) => memberMap.get(r.member_id))
      .filter(Boolean),
  }));

  return NextResponse.json({ councils: enriched });
}

// POST - Create a council
export async function POST(req: NextRequest) {
  try {
    const { name, member_ids } = await req.json();

    if (!name?.trim()) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }
    if (!member_ids?.length) {
      return NextResponse.json({ error: 'At least one member is required' }, { status: 400 });
    }
    if (member_ids.length > MAX_MEMBERS_PER_COUNCIL) {
      return NextResponse.json({ error: `Maximum ${MAX_MEMBERS_PER_COUNCIL} members per council` }, { status: 400 });
    }

    // Verify all members exist
    const { data: existing } = await supabase
      .from('members')
      .select('id')
      .in('id', member_ids);

    if (!existing || existing.length !== member_ids.length) {
      return NextResponse.json({ error: 'One or more members not found' }, { status: 400 });
    }

    const { data: council, error } = await supabase
      .from('councils')
      .insert({ name: name.trim() })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const links = member_ids.map((mid: string) => ({ council_id: council.id, member_id: mid }));
    const { error: linkError } = await supabase.from('council_members').insert(links);

    if (linkError) {
      await supabase.from('councils').delete().eq('id', council.id);
      return NextResponse.json({ error: linkError.message }, { status: 500 });
    }

    return NextResponse.json({ council });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}

// PATCH - Update council (name, member_ids, mute/unmute)
export async function PATCH(req: NextRequest) {
  try {
    const { id, name, member_ids, mute_member_id, unmute_member_id } = await req.json();

    if (!id) {
      return NextResponse.json({ error: 'Council id is required' }, { status: 400 });
    }

    if (name !== undefined) {
      await supabase.from('councils').update({ name: name.trim() }).eq('id', id);
    }

    // Replace member list if provided
    if (member_ids !== undefined) {
      if (!Array.isArray(member_ids) || member_ids.length === 0) {
        return NextResponse.json({ error: 'At least one member is required' }, { status: 400 });
      }
      if (member_ids.length > MAX_MEMBERS_PER_COUNCIL) {
        return NextResponse.json({ error: `Maximum ${MAX_MEMBERS_PER_COUNCIL} members per council` }, { status: 400 });
      }

      await supabase.from('council_members').delete().eq('council_id', id);
      const links = member_ids.map((mid: string) => ({ council_id: id, member_id: mid }));
      const { error } = await supabase.from('council_members').insert(links);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (mute_member_id) {
      await supabase.from('members').update({ muted: true }).eq('id', mute_member_id);
    }
    if (unmute_member_id) {
      await supabase.from('members').update({ muted: false }).eq('id', unmute_member_id);
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}

// DELETE - Delete a council
export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');

  if (!id) {
    return NextResponse.json({ error: 'Council id is required' }, { status: 400 });
  }

  const { error } = await supabase.from('councils').delete().eq('id', id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
