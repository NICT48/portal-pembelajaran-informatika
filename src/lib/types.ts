export type Role = 'teacher' | 'student'
export type Status = 'pending' | 'active' | 'inactive'
export type SubmissionMode = 'file' | 'link' | 'code' | 'any'
export type SubmissionType = 'file' | 'link' | 'code'
export type Semester = 'ganjil' | 'genap'

export interface GradeLevel {
  id: string
  name: string
  sort_order: number
}

export interface ClassRoom {
  id: string
  name: string
  code: string
  level_id: string
  subject: string
  description: string
  status: 'active' | 'archived'
  active_semester?: Semester
  active_academic_year?: string
  active_meeting?: number
  grade_levels?: GradeLevel | null
}

export interface Profile {
  id: string
  full_name: string
  email: string
  role: Role
  status: Status
  class_id: string | null
  created_at: string
  classes?: ClassRoom | null
}

export interface Material {
  id: string
  title: string
  chapter: string
  description: string
  file_path: string | null
  file_name: string | null
  file_size: number | null
  video_url?: string | null
  semester?: Semester
  academic_year?: string
  meeting_number?: number
  unlock_override?: boolean
  teacher_id: string
  created_at: string
  material_targets?: { class_id: string; classes?: ClassRoom }[]
}

export interface Assignment {
  id: string
  title: string
  description: string
  due_at: string
  maximum_score: number
  status: 'draft' | 'active' | 'closed' | 'archived'
  teacher_id: string
  created_at: string
  file_path?: string | null
  file_name?: string | null
  file_size?: number | null
  submission_mode?: SubmissionMode | null
  allow_late?: boolean | null
  assignment_targets?: { class_id: string; classes?: ClassRoom }[]
}

export interface Submission {
  id: string
  assignment_id: string
  student_id: string
  file_path: string
  file_name: string
  file_size: number | null
  note: string | null
  submitted_at: string
  status: 'submitted' | 'updated' | 'late' | 'graded'
  score: number | null
  feedback: string | null
  submission_type?: SubmissionType | null
  submission_url?: string | null
  submission_text?: string | null
  is_late?: boolean | null
  assignments?: Assignment
  profiles?: Profile
}
