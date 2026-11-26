import { supabase } from './supabase'

export type ReadingStatus = 'not_started' | 'reading' | 'completed'

export interface ReadingProgress {
  id: string
  material_id: string
  student_id: string
  current_page: number
  total_pages: number | null
  progress_percent: number
  status: ReadingStatus
  started_at: string | null
  last_read_at: string | null
  completed_at: string | null
}

export async function getMyReadingProgress() {
  const { data, error } = await supabase
    .from('material_reading_progress')
    .select('*')
  if (error) throw error
  return (data || []) as ReadingProgress[]
}

export async function saveReadingProgress(
  materialId: string,
  currentPage: number,
  totalPages: number,
  forceComplete = false
) {
  const { data, error } = await supabase.rpc('update_material_reading_progress', {
    p_material_id: materialId,
    p_current_page: currentPage,
    p_total_pages: totalPages,
    p_force_complete: forceComplete,
  })
  if (error) throw error
  return data as ReadingProgress
}

export async function getTeacherReadingSummary() {
  const { data, error } = await supabase
    .from('material_reading_summary')
    .select('*')
    .order('class_name')
  if (error) throw error
  return data || []
}
