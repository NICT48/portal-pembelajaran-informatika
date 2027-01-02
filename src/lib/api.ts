import { supabase } from './supabase'
import { sortClassesByGrade } from './format'
import type {
  Assignment,
  ClassRoom,
  Material,
  Profile,
  Semester,
  Submission,
  SubmissionMode,
  SubmissionType,
} from './types'

const safe = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '_')

export async function getProfile(id: string) {
  const { data, error } = await supabase
    .from('profiles')
    .select('*,classes(*,grade_levels(*))')
    .eq('id', id)
    .single()
  if (error) throw error
  return data as Profile
}

export async function listClasses() {
  const { data, error } = await supabase
    .from('classes')
    .select('*,grade_levels(*)')
    .order('code')
  if (error) throw error
  return sortClassesByGrade((data || []) as ClassRoom[])
}

export async function listStudents() {
  const { data, error } = await supabase
    .from('profiles')
    .select('*,classes(*,grade_levels(*))')
    .eq('role', 'student')
    .order('full_name')
  if (error) throw error
  return data as Profile[]
}

export async function updateStudent(id: string, values: Partial<Profile>) {
  const { error } = await supabase.from('profiles').update(values).eq('id', id)
  if (error) throw error
}

export async function createClass(values: Partial<ClassRoom>) {
  const { error } = await supabase.from('classes').insert(values)
  if (error) throw error
}

export async function updateClassMeetingProgress(
  classId: string,
  values: {
    active_semester?: Semester
    active_academic_year?: string
    active_meeting?: number
  }
) {
  const { error } = await supabase.from('classes').update(values).eq('id', classId)
  if (error) throw error
}

export async function listMaterials() {
  const { data, error } = await supabase
    .from('materials')
    .select('*,material_targets(class_id,classes(*,grade_levels(*)))')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as Material[]
}

export async function createMaterial(args: {
  title: string
  chapter: string
  description: string
  classIds: string[]
  file?: File | null
  videoUrl?: string | null
  semester?: Semester
  academicYear?: string
  meetingNumber?: number
  unlockOverride?: boolean
  teacherId: string
}) {
  const cleanVideoUrl = (args.videoUrl || '').trim() || null
  if (!args.file && !cleanVideoUrl) {
    throw new Error('Pilih berkas PDF atau masukkan tautan video YouTube.')
  }
  if (args.file) {
    if (args.file.type !== 'application/pdf' || !args.file.name.toLowerCase().endsWith('.pdf')) {
      throw new Error('Berkas harus PDF.')
    }
    if (args.file.size > 10 * 1024 * 1024) {
      throw new Error('Pada versi gratis, PDF dibatasi 10 MB.')
    }
  }
  const { data: m, error: e } = await supabase
    .from('materials')
    .insert({
      title: args.title,
      chapter: args.chapter,
      description: args.description,
      video_url: cleanVideoUrl,
      semester: args.semester || 'genap',
      academic_year: (args.academicYear || '2026/2027').trim() || '2026/2027',
      meeting_number: Math.min(30, Math.max(1, Math.floor(args.meetingNumber || 1))),
      unlock_override: Boolean(args.unlockOverride),
      teacher_id: args.teacherId,
    })
    .select()
    .single()
  if (e) throw e

  if (args.file) {
    const path = `${m.id}/${crypto.randomUUID()}-${safe(args.file.name)}`
    const up = await supabase.storage
      .from('materials')
      .upload(path, args.file, { contentType: 'application/pdf' })
    if (up.error) {
      await supabase.from('materials').delete().eq('id', m.id)
      throw up.error
    }

    const { error: u } = await supabase
      .from('materials')
      .update({ file_path: path, file_name: args.file.name, file_size: args.file.size })
      .eq('id', m.id)
    if (u) throw u
  }

  const { error: t } = await supabase
    .from('material_targets')
    .insert(args.classIds.map((class_id) => ({ material_id: m.id, class_id })))
  if (t) throw t
}

export async function updateMaterial(args: {
  id: string
  title: string
  chapter: string
  description: string
  classIds: string[]
  videoUrl?: string | null
  semester?: Semester
  academicYear?: string
  meetingNumber?: number
  unlockOverride?: boolean
}) {
  const payload: {
    title: string
    chapter: string
    description: string
    video_url?: string | null
    semester?: Semester
    academic_year?: string
    meeting_number?: number
    unlock_override?: boolean
  } = {
    title: args.title,
    chapter: args.chapter,
    description: args.description,
  }
  if (args.videoUrl !== undefined) {
    payload.video_url = (args.videoUrl || '').trim() || null
  }
  if (args.semester !== undefined) {
    payload.semester = args.semester
  }
  if (args.academicYear !== undefined) {
    payload.academic_year = args.academicYear.trim() || '2026/2027'
  }
  if (args.meetingNumber !== undefined) {
    payload.meeting_number = Math.min(30, Math.max(1, Math.floor(args.meetingNumber)))
  }
  if (args.unlockOverride !== undefined) {
    payload.unlock_override = Boolean(args.unlockOverride)
  }
  const { error } = await supabase
    .from('materials')
    .update(payload)
    .eq('id', args.id)
  if (error) throw error

  const { error: delErr } = await supabase
    .from('material_targets')
    .delete()
    .eq('material_id', args.id)
  if (delErr) throw delErr

  if (args.classIds.length > 0) {
    const { error: insErr } = await supabase
      .from('material_targets')
      .insert(args.classIds.map((class_id) => ({ material_id: args.id, class_id })))
    if (insErr) throw insErr
  }
}

export async function deleteMaterial(m: Material) {
  if (m.file_path) await supabase.storage.from('materials').remove([m.file_path])
  const { error } = await supabase.from('materials').delete().eq('id', m.id)
  if (error) throw error
}

export async function signedUrl(bucket: string, path: string) {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 900)
  if (error) throw error
  return data.signedUrl
}

export async function listAssignments() {
  const { data, error } = await supabase
    .from('assignments')
    .select('*,assignment_targets(class_id,classes(*,grade_levels(*)))')
    .order('due_at')
  if (error) throw error
  return data as Assignment[]
}

export async function createAssignment(args: {
  title: string
  description: string
  due_at: string
  maximum_score: number
  classIds: string[]
  teacherId: string
  submission_mode?: SubmissionMode
  allow_late?: boolean
  file_path?: string | null
  file_name?: string | null
  file_size?: number | null
}) {
  const payload: Record<string, unknown> = {
    title: args.title,
    description: args.description,
    due_at: args.due_at,
    maximum_score: args.maximum_score,
    status: 'active',
    teacher_id: args.teacherId,
    submission_mode: args.submission_mode || 'file',
    allow_late: args.allow_late ?? true,
  }
  if (args.file_path) {
    payload.file_path = args.file_path
    payload.file_name = args.file_name ?? null
    payload.file_size = args.file_size ?? null
  }

  const { data: a, error: e } = await supabase
    .from('assignments')
    .insert(payload)
    .select()
    .single()
  if (e) throw e

  const { error: t } = await supabase
    .from('assignment_targets')
    .insert(args.classIds.map((class_id) => ({ assignment_id: a.id, class_id })))
  if (t) {
    await supabase.from('assignments').delete().eq('id', a.id)
    throw t
  }
}

export async function deleteAssignment(id: string) {
  // 1. Bersihkan berkas fisik jawaban santri di bucket submissions sebelum hapus tugas
  const { data: subs } = await supabase
    .from('submissions')
    .select('file_path')
    .eq('assignment_id', id)

  const filePaths = (subs || [])
    .map((row) => (row as { file_path?: string | null }).file_path?.trim() || '')
    .filter((p) => p.length > 0)

  if (filePaths.length > 0) {
    for (let i = 0; i < filePaths.length; i += 100) {
      const batch = filePaths.slice(i, i + 100)
      try {
        await supabase.storage.from('submissions').remove(batch)
      } catch {
        // Abaikan error Storage agar penghapusan tugas tidak tersangkut
      }
    }
  }

  // 2. Hapus tugas (cascade menghapus baris submissions terkait di DB)
  const { error } = await supabase.from('assignments').delete().eq('id', id)
  if (error) throw error
}

export async function listSubmissions() {
  const { data, error } = await supabase
    .from('submissions')
    .select('*,assignments(*),profiles(*)')
    .order('submitted_at', { ascending: false })
  if (error) throw error
  return data as Submission[]
}

function isMissingRpcError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false
  return (
    err.code === 'PGRST202' ||
    err.code === '42883' ||
    /could not find the function|does not exist/i.test(err.message || '')
  )
}

export async function submitWork(args: {
  assignment: Assignment
  studentId: string
  submissionType: SubmissionType
  file?: File
  submissionUrl?: string
  submissionText?: string
  existingFilePath?: string | null
  existingSubmissionId?: string | null
  isLate?: boolean
  note: string
}) {
  let uploadedPath = ''
  let fileName = ''
  let fileSize = 0

  if (args.submissionType === 'file') {
    const file = args.file
    if (!file) throw new Error('Silakan pilih berkas jawaban terlebih dahulu.')
    if (file.size > 2 * 1024 * 1024) throw new Error('Pada versi gratis, tugas dibatasi 2 MB.')
    const allowed = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'webp', 'zip']
    const ext = file.name.split('.').pop()?.toLowerCase() || ''
    if (!allowed.includes(ext)) throw new Error('Format berkas tidak didukung.')

    uploadedPath = `${args.assignment.id}/${args.studentId}/${crypto.randomUUID()}-${safe(file.name)}`
    const up = await supabase.storage
      .from('submissions')
      .upload(uploadedPath, file, { contentType: file.type || 'application/octet-stream' })
    if (up.error) throw up.error
    fileName = file.name
    fileSize = file.size
  } else if (args.submissionType === 'code') {
    const lineCount = (args.submissionText || '').split(/\r?\n/).length
    fileName = `Jawaban Teks/Kode (${lineCount} baris)`
  }

  const rpcRes = await supabase.rpc('submit_assignment_v2', {
    p_assignment_id: args.assignment.id,
    p_submission_type: args.submissionType,
    p_file_path: uploadedPath,
    p_file_name: fileName,
    p_file_size: fileSize,
    p_submission_url: args.submissionUrl || null,
    p_submission_text: args.submissionText || null,
    p_note: args.note,
  })

  if (!rpcRes.error) {
    const oldPath = (rpcRes.data as { old_path?: string | null } | null)?.old_path
    if (oldPath && oldPath !== uploadedPath) {
      await supabase.storage.from('submissions').remove([oldPath]).catch(() => {})
    }
    return
  }

  if (!isMissingRpcError(rpcRes.error)) {
    if (uploadedPath) await supabase.storage.from('submissions').remove([uploadedPath]).catch(() => {})
    throw rpcRes.error
  }

  // Fallback untuk database yang belum menjalankan migrasi 05_complete_schema_and_security.sql
  if (args.submissionType === 'file') {
    const legacy = await supabase.rpc('submit_assignment', {
      p_assignment_id: args.assignment.id,
      p_file_path: uploadedPath,
      p_file_name: fileName,
      p_file_size: fileSize,
      p_note: args.note,
    })
    if (legacy.error) {
      if (uploadedPath) await supabase.storage.from('submissions').remove([uploadedPath]).catch(() => {})
      throw legacy.error
    }
    const oldPath = (legacy.data as { old_path?: string | null } | null)?.old_path
    if (oldPath) await supabase.storage.from('submissions').remove([oldPath]).catch(() => {})

    await supabase
      .from('submissions')
      .update({
        submission_type: 'file',
        submission_url: null,
        submission_text: null,
        is_late: Boolean(args.isLate),
      })
      .eq('assignment_id', args.assignment.id)
      .eq('student_id', args.studentId)
    return
  }

  if (args.existingFilePath) {
    await supabase.storage.from('submissions').remove([args.existingFilePath]).catch(() => {})
  }

  const nowIso = new Date().toISOString()
  const payload = {
    assignment_id: args.assignment.id,
    student_id: args.studentId,
    file_path: '',
    file_name: args.submissionType === 'link' ? args.submissionUrl || '' : fileName,
    file_size: 0,
    note: args.note || null,
    submission_type: args.submissionType,
    submission_url: args.submissionType === 'link' ? args.submissionUrl || null : null,
    submission_text: args.submissionType === 'code' ? args.submissionText || null : null,
    is_late: Boolean(args.isLate),
    status: args.isLate ? 'late' : args.existingSubmissionId ? 'updated' : 'submitted',
    score: null,
    feedback: null,
    graded_at: null,
    submitted_at: nowIso,
  }

  if (args.existingSubmissionId) {
    const { error: updErr } = await supabase
      .from('submissions')
      .update(payload)
      .eq('id', args.existingSubmissionId)
    if (updErr) throw updErr
  } else {
    const { error: insErr } = await supabase.from('submissions').insert(payload)
    if (insErr) throw insErr
  }
}

export async function gradeSubmission(id: string, score: number, feedback: string) {
  const { error } = await supabase.rpc('grade_submission', {
    p_submission_id: id,
    p_score: score,
    p_feedback: feedback,
  })
  if (error) throw error
}

