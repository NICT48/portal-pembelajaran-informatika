import { supabase } from './supabase'

export type Announcement = {
  id: string
  title: string
  content: string
  class_id: string | null
  pinned: boolean
  created_by: string
  created_at: string
  classes?: { name: string } | null
  profiles?: { full_name: string } | null
}

export type ClassLeaderboardRow = {
  student_id: string
  full_name: string
  completed_materials: number
  submitted_assignments: number
  average_score: number
}

export async function listAnnouncements(): Promise<Announcement[]> {
  const { data, error } = await supabase
    .from('announcements')
    .select('*, classes(name), profiles(full_name)')
    .order('pinned', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(20)

  if (error) throw error
  return (data || []) as Announcement[]
}

export async function createAnnouncement(input: {
  title: string
  content: string
  class_id: string | null
  pinned: boolean
  created_by: string
}) {
  const { error } = await supabase.from('announcements').insert({
    title: input.title,
    content: input.content,
    class_id: input.class_id || null,
    pinned: input.pinned,
    created_by: input.created_by,
  })
  if (error) throw error
}

export async function togglePinAnnouncement(id: string, pinned: boolean) {
  const { error } = await supabase
    .from('announcements')
    .update({ pinned })
    .eq('id', id)
  if (error) throw error
}

export async function deleteAnnouncement(id: string) {
  const { error } = await supabase.from('announcements').delete().eq('id', id)
  if (error) throw error
}

export async function getClassLeaderboard(): Promise<ClassLeaderboardRow[]> {
  const { data, error } = await supabase.rpc('get_class_leaderboard')
  if (error) return []
  return (data || []) as ClassLeaderboardRow[]
}

