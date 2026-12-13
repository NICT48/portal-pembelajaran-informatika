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

export interface TeacherReadingSummary {
  material_id: string
  title: string
  class_id: string
  class_name: string
  completed_students: number
  reading_students: number
  target_students: number
}

export interface StudentReadingDetail {
  student_id: string
  full_name: string
  class_id: string
  class_name: string
  status: ReadingStatus
  current_page: number
  total_pages: number | null
  progress_percent: number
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

export async function getTeacherReadingSummary(): Promise<TeacherReadingSummary[]> {
  const { data, error } = await supabase
    .from('material_reading_summary')
    .select('*')
    .order('class_name')
  if (error) throw error

  return (data || []).map((row) => ({
    material_id: String(row.material_id),
    title: String(row.title ?? ''),
    class_id: String(row.class_id),
    class_name: String(row.class_name ?? ''),
    completed_students: Number(row.completed_students || 0),
    reading_students: Number(row.reading_students || 0),
    target_students: Number(row.target_students || 0),
  }))
}

export async function getMaterialStudentReadingDetails(
  materialId: string
): Promise<StudentReadingDetail[]> {
  const { data: summaryRows, error: summaryError } = await supabase
    .from('material_reading_summary')
    .select('class_id, class_name')
    .eq('material_id', materialId)
    .order('class_name')

  if (summaryError) throw summaryError
  if (!summaryRows || summaryRows.length === 0) return []

  const classMap = new Map<string, string>()
  for (const row of summaryRows) {
    classMap.set(String(row.class_id), String(row.class_name ?? '-'))
  }
  const classIds = Array.from(classMap.keys())

  const [studentsRes, progressRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name, class_id')
      .eq('role', 'student')
      .eq('status', 'active')
      .in('class_id', classIds)
      .order('full_name'),
    supabase
      .from('material_reading_progress')
      .select('*')
      .eq('material_id', materialId),
  ])

  if (studentsRes.error) throw studentsRes.error
  if (progressRes.error) throw progressRes.error

  const progressMap = new Map<string, ReadingProgress>()
  for (const item of (progressRes.data || []) as ReadingProgress[]) {
    progressMap.set(item.student_id, item)
  }

  const details: StudentReadingDetail[] = (studentsRes.data || []).map((student) => {
    const studentId = String(student.id)
    const classId = String(student.class_id ?? '')
    const prog = progressMap.get(studentId)

    return {
      student_id: studentId,
      full_name: String(student.full_name ?? 'Tanpa Nama'),
      class_id: classId,
      class_name: classMap.get(classId) ?? '-',
      status: prog?.status ?? 'not_started',
      current_page: Number(prog?.current_page ?? 0),
      total_pages: prog?.total_pages ?? null,
      progress_percent: Number(prog?.progress_percent ?? 0),
      last_read_at: prog?.last_read_at ?? null,
      completed_at: prog?.completed_at ?? null,
    }
  })

  details.sort((a, b) => {
    const classCmp = a.class_name.localeCompare(b.class_name, 'id')
    if (classCmp !== 0) return classCmp
    return a.full_name.localeCompare(b.full_name, 'id')
  })

  return details
}

