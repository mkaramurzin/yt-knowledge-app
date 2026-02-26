'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Video, Member, Council } from '@/lib/supabase';

function CheckboxList<T extends object>({ items, selected, onToggle, max, labelKey, idKey }: {
  items: T[];
  selected: string[];
  onToggle: (id: string) => void;
  max: number;
  labelKey: keyof T;
  idKey: keyof T;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
      {items.map((item) => {
        const id = String(item[idKey]);
        const checked = selected.includes(id);
        return (
          <label
            key={id}
            className={`flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-colors text-sm ${
              checked ? 'bg-violet-500/20 text-violet-300' : 'bg-stone-800 text-stone-400 hover:bg-stone-700'
            }`}
          >
            <input type="checkbox" checked={checked} onChange={() => onToggle(id)} className="sr-only" />
            <span className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center ${
              checked ? 'bg-violet-500 border-violet-500' : 'border-stone-600'
            }`}>
              {checked && <span className="text-white text-xs">✓</span>}
            </span>
            <span className="truncate">{String(item[labelKey])}</span>
          </label>
        );
      })}
      {selected.length >= max && (
        <p className="text-xs text-amber-400/70 col-span-full">Max {max} selected</p>
      )}
    </div>
  );
}

export default function CouncilDashboard() {
  const [videos, setVideos] = useState<Video[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [councils, setCouncils] = useState<Council[]>([]);
  const [loading, setLoading] = useState(true);

  const [memberName, setMemberName] = useState('');
  const [selectedVideos, setSelectedVideos] = useState<string[]>([]);
  const [memberError, setMemberError] = useState('');

  const [councilName, setCouncilName] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [councilError, setCouncilError] = useState('');

  // Edit state
  const [editMemberId, setEditMemberId] = useState<string | null>(null);
  const [editVideoIds, setEditVideoIds] = useState<string[]>([]);
  const [editCouncilId, setEditCouncilId] = useState<string | null>(null);
  const [editMemberIds, setEditMemberIds] = useState<string[]>([]);

  useEffect(() => {
    Promise.all([fetchVideos(), fetchMembers(), fetchCouncils()]).then(() => setLoading(false));
  }, []);

  async function fetchVideos() {
    const res = await fetch('/api/videos');
    const data = await res.json();
    setVideos(data.videos || []);
  }
  async function fetchMembers() {
    const res = await fetch('/api/members');
    const data = await res.json();
    setMembers(data.members || []);
  }
  async function fetchCouncils() {
    const res = await fetch('/api/councils');
    const data = await res.json();
    setCouncils(data.councils || []);
  }

  function toggleIn(list: string[], id: string, max: number): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : list.length < max ? [...list, id] : list;
  }

  // Create
  async function createMember(e: React.FormEvent) {
    e.preventDefault();
    setMemberError('');
    if (!memberName.trim() || selectedVideos.length === 0) return;
    const res = await fetch('/api/members', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: memberName.trim(), video_ids: selectedVideos }),
    });
    if (!res.ok) { setMemberError((await res.json()).error); return; }
    setMemberName(''); setSelectedVideos([]); fetchMembers();
  }

  async function createCouncil(e: React.FormEvent) {
    e.preventDefault();
    setCouncilError('');
    if (!councilName.trim() || selectedMembers.length === 0) return;
    const res = await fetch('/api/councils', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: councilName.trim(), member_ids: selectedMembers }),
    });
    if (!res.ok) { setCouncilError((await res.json()).error); return; }
    setCouncilName(''); setSelectedMembers([]); fetchCouncils();
  }

  // Edit
  function startEditMember(m: Member) {
    setEditMemberId(m.id);
    setEditVideoIds(m.videos?.map((v) => v.video_id) || []);
  }

  async function saveEditMember() {
    if (!editMemberId || editVideoIds.length === 0) return;
    await fetch('/api/members', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: editMemberId, video_ids: editVideoIds }),
    });
    setEditMemberId(null);
    fetchMembers();
    fetchCouncils();
  }

  function startEditCouncil(c: Council) {
    setEditCouncilId(c.id);
    setEditMemberIds(c.members?.map((m) => m.id) || []);
  }

  async function saveEditCouncil() {
    if (!editCouncilId || editMemberIds.length === 0) return;
    await fetch('/api/councils', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: editCouncilId, member_ids: editMemberIds }),
    });
    setEditCouncilId(null);
    fetchCouncils();
  }

  // Delete
  async function deleteMember(id: string) {
    if (!confirm('Delete this member?')) return;
    await fetch(`/api/members?id=${id}`, { method: 'DELETE' });
    fetchMembers(); fetchCouncils();
  }
  async function deleteCouncil(id: string) {
    if (!confirm('Delete this council?')) return;
    await fetch(`/api/councils?id=${id}`, { method: 'DELETE' });
    fetchCouncils();
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-stone-950 text-stone-100 flex items-center justify-center">
        <p className="text-stone-500">Loading...</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-950 text-stone-100">
      <header className="border-b border-stone-800 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center gap-4">
          <Link href="/" className="text-stone-500 hover:text-stone-300 transition-colors">← Videos</Link>
          <h1 className="text-xl font-semibold tracking-tight text-violet-400">Council</h1>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-8 space-y-12">
        {/* MEMBERS */}
        <section>
          <h2 className="text-lg font-medium text-stone-300 mb-4">Members</h2>

          <form onSubmit={createMember} className="bg-stone-900 border border-stone-800 rounded-xl p-5 mb-5">
            <input value={memberName} onChange={(e) => setMemberName(e.target.value)} placeholder="Member name..."
              className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-stone-100 placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-violet-500/50 mb-3" />
            <p className="text-xs text-stone-500 mb-2">Select videos (max 5):</p>
            <CheckboxList items={videos} selected={selectedVideos} onToggle={(id) => setSelectedVideos((p) => toggleIn(p, id, 5))} max={5} labelKey="title" idKey="video_id" />
            {memberError && <p className="text-red-400 text-sm mt-2">{memberError}</p>}
            <button type="submit" disabled={!memberName.trim() || selectedVideos.length === 0}
              className="mt-3 px-5 py-2 bg-violet-500 text-white font-medium rounded-lg hover:bg-violet-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
              Create Member
            </button>
          </form>

          {members.length === 0 ? (
            <p className="text-stone-600 text-sm">No members yet. Create one above.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {members.map((m) => (
                <div key={m.id} className="bg-stone-900 border border-stone-800 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-medium text-stone-100">{m.name}</h3>
                    <div className="flex gap-2">
                      {editMemberId === m.id ? (
                        <>
                          <button onClick={saveEditMember} className="text-xs text-violet-400 hover:text-violet-300">Save</button>
                          <button onClick={() => setEditMemberId(null)} className="text-xs text-stone-500 hover:text-stone-300">Cancel</button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => startEditMember(m)} className="text-xs text-stone-500 hover:text-violet-400">Edit</button>
                          <button onClick={() => deleteMember(m.id)} className="text-xs text-stone-600 hover:text-red-400">Delete</button>
                        </>
                      )}
                    </div>
                  </div>

                  {editMemberId === m.id ? (
                    <>
                      <p className="text-xs text-stone-500 mb-2">Videos (max 5):</p>
                      <CheckboxList items={videos} selected={editVideoIds} onToggle={(id) => setEditVideoIds((p) => toggleIn(p, id, 5))} max={5} labelKey="title" idKey="video_id" />
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-stone-500 mb-1">{m.videos?.length || 0} video{(m.videos?.length || 0) !== 1 ? 's' : ''}</p>
                      <div className="space-y-1">
                        {m.videos?.map((v) => (
                          <p key={v.video_id} className="text-xs text-stone-400 truncate">• {v.title}</p>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* COUNCILS */}
        <section>
          <h2 className="text-lg font-medium text-stone-300 mb-4">Councils</h2>

          {members.length === 0 ? (
            <p className="text-stone-600 text-sm">Create members first, then assemble a council.</p>
          ) : (
            <form onSubmit={createCouncil} className="bg-stone-900 border border-stone-800 rounded-xl p-5 mb-5">
              <input value={councilName} onChange={(e) => setCouncilName(e.target.value)} placeholder="Council name..."
                className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-stone-100 placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-violet-500/50 mb-3" />
              <p className="text-xs text-stone-500 mb-2">Select members (max 3):</p>
              <div className="space-y-2 mb-3">
                {members.map((m) => {
                  const checked = selectedMembers.includes(m.id);
                  return (
                    <label key={m.id} className={`flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-colors text-sm ${
                      checked ? 'bg-violet-500/20 text-violet-300' : 'bg-stone-800 text-stone-400 hover:bg-stone-700'
                    }`}>
                      <input type="checkbox" checked={checked} onChange={() => setSelectedMembers((p) => toggleIn(p, m.id, 3))} className="sr-only" />
                      <span className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center ${
                        checked ? 'bg-violet-500 border-violet-500' : 'border-stone-600'}`}>
                        {checked && <span className="text-white text-xs">✓</span>}
                      </span>
                      <span>{m.name}</span>
                      <span className="text-stone-600 text-xs ml-auto">{m.videos?.length || 0} videos</span>
                    </label>
                  );
                })}
              </div>
              {councilError && <p className="text-red-400 text-sm mb-2">{councilError}</p>}
              <button type="submit" disabled={!councilName.trim() || selectedMembers.length === 0}
                className="px-5 py-2 bg-violet-500 text-white font-medium rounded-lg hover:bg-violet-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                Create Council
              </button>
            </form>
          )}

          {councils.length === 0 ? (
            <p className="text-stone-600 text-sm">No councils yet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {councils.map((c) => (
                <div key={c.id} className="bg-stone-900 border border-stone-800 rounded-xl overflow-hidden">
                  <div className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <Link href={`/council/${c.id}`} className="font-medium text-stone-100 hover:text-violet-400 transition-colors">{c.name}</Link>
                      <div className="flex gap-2">
                        {editCouncilId === c.id ? (
                          <>
                            <button onClick={saveEditCouncil} className="text-xs text-violet-400 hover:text-violet-300">Save</button>
                            <button onClick={() => setEditCouncilId(null)} className="text-xs text-stone-500 hover:text-stone-300">Cancel</button>
                          </>
                        ) : (
                          <>
                            <button onClick={() => startEditCouncil(c)} className="text-xs text-stone-500 hover:text-violet-400">Edit</button>
                            <button onClick={() => deleteCouncil(c.id)} className="text-xs text-stone-600 hover:text-red-400">Delete</button>
                          </>
                        )}
                      </div>
                    </div>

                    {editCouncilId === c.id ? (
                      <>
                        <p className="text-xs text-stone-500 mb-2">Members (max 3):</p>
                        <div className="space-y-2">
                          {members.map((m) => {
                            const checked = editMemberIds.includes(m.id);
                            return (
                              <label key={m.id} className={`flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-colors text-sm ${
                                checked ? 'bg-violet-500/20 text-violet-300' : 'bg-stone-800 text-stone-400 hover:bg-stone-700'
                              }`}>
                                <input type="checkbox" checked={checked} onChange={() => setEditMemberIds((p) => toggleIn(p, m.id, 3))} className="sr-only" />
                                <span className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center ${
                                  checked ? 'bg-violet-500 border-violet-500' : 'border-stone-600'}`}>
                                  {checked && <span className="text-white text-xs">✓</span>}
                                </span>
                                <span>{m.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="text-xs text-stone-500 mt-1">{c.members?.length || 0} member{(c.members?.length || 0) !== 1 ? 's' : ''}</p>
                        <div className="mt-2 space-y-1">
                          {c.members?.map((m) => (
                            <p key={m.id} className="text-xs text-stone-400">• {m.name}</p>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
