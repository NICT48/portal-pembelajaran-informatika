import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ClassRoom, Material, Profile, Semester } from '../lib/types'
import { createMaterial, deleteMaterial, signedUrl, updateClassMeetingProgress, updateMaterial } from '../lib/api'
import { downloadCsvFile, fmt, formatDateTime, toTimestamp } from '../lib/format'
import { Empty, Field, Modal, PageHead } from '../components/UI'
import { ConfirmDialog } from '../components/Toast'
import { useToast } from '../components/toastContext'
import ClassSelector from '../components/ClassSelector'
import ReadingStatusBadge from '../components/ReadingStatusBadge'
import {
  getMaterialStudentReadingDetails,
  getTeacherReadingSummary,
  type ReadingProgress,
  type ReadingStatus,
  type StudentReadingDetail,
  type TeacherReadingSummary,
} from '../lib/readingProgress'

const MaterialPdfReader = lazy(() => import('../components/MaterialPdfReader'))
const MaterialVideoPlayer = lazy(() => import('../components/MaterialVideoPlayer'))

import {
  DEFAULT_ACADEMIC_YEAR,
  DEFAULT_SEMESTER,
  NEW_CHAPTER_VALUE,
  evaluateMaterialAccess,
  formatMeetingBadge,
  formatSemesterLabel,
  getMaterialAcademicYear,
  getMaterialMeetingNumber,
  getMaterialSemester,
  STUDENT_FILTER_TABS,
  URL_CACHE_TTL_MS,
  extractYouTubeId,
  getMaterialFormatLabel,
  getYouTubeThumbUrl,
  parseChapterLabel,
  type ChapterGroup,
  type OverlayType,
  type PendingUrlMap,
  type UrlCacheMap,
} from './materials/materialHelpers'
import ReadingSummaryModal from './materials/ReadingSummaryModal'

export default function MaterialsPage({
  profile,
  materials,
  classes,
  reload,
  readingProgress = [],
  onReadingProgressChanged = () => {},
}: {
  profile: Profile
  materials: Material[]
  classes: ClassRoom[]
  reload: () => void
  readingProgress?: ReadingProgress[]
  onReadingProgressChanged?: (item: ReadingProgress) => void
}) {
  const { toastSuccess, toastError } = useToast()
  const [open, setOpen] = useState(false)
  const [viewer, setViewer] = useState<{ material: Material; url: string } | null>(null)
  const [videoModal, setVideoModal] = useState<Material | null>(null)
  const [choiceModal, setChoiceModal] = useState<Material | null>(null)
  const resumeViewerAttemptedRef = useRef(false)
  const activeMaterialKey = `portal_active_material:${profile.id}`
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Material | null>(null)

  // Navigasi Bab -> Sub Bab & Filter Status untuk Peserta Didik
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null)
  const [studentSearch, setStudentSearch] = useState('')
  const [studentReadingFilter, setStudentReadingFilter] = useState<'all' | ReadingStatus>('all')

  // Filter & akordeon Bab untuk Akun Guru
  const [teacherSearch, setTeacherSearch] = useState('')
  const [teacherClassFilter, setTeacherClassFilter] = useState('all')
  const [collapsedChapters, setCollapsedChapters] = useState<Record<string, boolean>>({})

  // Filter Semester & Tahun Ajaran (Ganjil/Genap — masing-masing mulai dari P1)
  const studentClassRoom = useMemo(
    () => classes.find((c) => c.id === profile.class_id) || profile.classes || null,
    [classes, profile.class_id, profile.classes]
  )
  const [selectedSemester, setSelectedSemester] = useState<Semester>(
    () => studentClassRoom?.active_semester || DEFAULT_SEMESTER
  )
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>(
    () => studentClassRoom?.active_academic_year || DEFAULT_ACADEMIC_YEAR
  )
  const [updatingMeetingClassId, setUpdatingMeetingClassId] = useState<string | null>(null)

  // State Form Upload Materi (Guru)
  const [uploadChapterSelect, setUploadChapterSelect] = useState<string>('')
  const [uploadNewChapter, setUploadNewChapter] = useState('')
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadDescription, setUploadDescription] = useState('')
  const [uploadClassIds, setUploadClassIds] = useState<string[]>([])
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [uploadVideoUrl, setUploadVideoUrl] = useState('')
  const [uploadSemester, setUploadSemester] = useState<Semester>(DEFAULT_SEMESTER)
  const [uploadAcademicYear, setUploadAcademicYear] = useState(DEFAULT_ACADEMIC_YEAR)
  const [uploadMeetingNumber, setUploadMeetingNumber] = useState(1)
  const [uploadUnlockOverride, setUploadUnlockOverride] = useState(false)

  // State Modal Edit Sub Bab / Bab (Guru)
  const [editTarget, setEditTarget] = useState<Material | null>(null)
  const [editChapterSelect, setEditChapterSelect] = useState<string>(NEW_CHAPTER_VALUE)
  const [editNewChapter, setEditNewChapter] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editClassIds, setEditClassIds] = useState<string[]>([])
  const [editVideoUrl, setEditVideoUrl] = useState('')
  const [editSemester, setEditSemester] = useState<Semester>(DEFAULT_SEMESTER)
  const [editAcademicYear, setEditAcademicYear] = useState(DEFAULT_ACADEMIC_YEAR)
  const [editMeetingNumber, setEditMeetingNumber] = useState(1)
  const [editUnlockOverride, setEditUnlockOverride] = useState(false)
  const [editBusy, setEditBusy] = useState(false)

  const urlCacheRef = useRef<UrlCacheMap>(new Map())
  const pendingUrlRef = useRef<PendingUrlMap>(new Map())
  const activeOverlayRef = useRef<OverlayType | null>(null)
  const selectedChapterRef = useRef<string | null>(null)

  useEffect(() => {
    selectedChapterRef.current = selectedChapter
  }, [selectedChapter])

  const pushOverlayHistory = useCallback((overlay: OverlayType) => {
    if (typeof window === 'undefined') return
    if (activeOverlayRef.current === overlay) return
    window.history.pushState(
      { ...(window.history.state || {}), portalOverlay: overlay },
      ''
    )
    activeOverlayRef.current = overlay
  }, [])

  const closeOverlay = useCallback((overlay: OverlayType) => {
    if (overlay === 'viewer') {
      try { window.sessionStorage.removeItem(activeMaterialKey) } catch { /* ignore */ }
      setViewer(null)
    }
    if (overlay === 'summary') setSummaryModal(null)
    if (overlay === 'upload') setOpen(false)
    if (overlay === 'edit') setEditTarget(null)

    if (
      typeof window !== 'undefined' &&
      activeOverlayRef.current === overlay &&
      window.history.state?.portalOverlay === overlay
    ) {
      activeOverlayRef.current = null
      window.history.back()
    } else {
      activeOverlayRef.current = null
    }
  }, [activeMaterialKey])

  const openChapter = useCallback((chapterName: string) => {
    setSelectedChapter(chapterName)
    setStudentReadingFilter('all')
    if (typeof window !== 'undefined') {
      window.history.pushState(
        { ...(window.history.state || {}), portalChapter: chapterName },
        ''
      )
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [])

  const closeChapter = useCallback(() => {
    setSelectedChapter(null)
    setStudentReadingFilter('all')
    if (
      typeof window !== 'undefined' &&
      !activeOverlayRef.current &&
      window.history.state?.portalChapter
    ) {
      window.history.back()
    }
  }, [])

  useEffect(() => {
    function handlePopState(event: PopStateEvent) {
      const currentOverlay = event.state?.portalOverlay ?? null
      if (activeOverlayRef.current && currentOverlay !== activeOverlayRef.current) {
        const closing = activeOverlayRef.current
        activeOverlayRef.current = null
        if (closing === 'viewer') {
          try { window.sessionStorage.removeItem(activeMaterialKey) } catch { /* ignore */ }
          setViewer(null)
        }
        if (closing === 'summary') setSummaryModal(null)
        if (closing === 'upload') setOpen(false)
        if (closing === 'edit') setEditTarget(null)
        return
      }

      const stateChapter =
        typeof event.state?.portalChapter === 'string' ? event.state.portalChapter : null
      if (!activeOverlayRef.current && selectedChapterRef.current !== stateChapter) {
        setSelectedChapter(stateChapter)
        setStudentReadingFilter('all')
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [activeMaterialKey])

  const [summaries, setSummaries] = useState<TeacherReadingSummary[]>([])
  const [summaryModal, setSummaryModal] = useState<Material | null>(null)
  const [studentDetails, setStudentDetails] = useState<StudentReadingDetail[]>([])
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [detailsError, setDetailsError] = useState('')
  const [summaryStatusFilter, setSummaryStatusFilter] = useState<'all' | ReadingStatus>('all')

  const academicYearOptions = useMemo(() => {
    const years = new Set<string>([DEFAULT_ACADEMIC_YEAR, selectedAcademicYear])
    for (const c of classes) {
      if (c.active_academic_year?.trim()) years.add(c.active_academic_year.trim())
    }
    for (const m of semesterMaterials) {
      years.add(getMaterialAcademicYear(m))
    }
    return [...years].sort((a, b) => b.localeCompare(a))
  }, [classes, materials, selectedAcademicYear])

  // Materi pada semester & tahun ajaran terpilih (tiap semester dimulai dari Pertemuan 1)
  const semesterMaterials = useMemo(() => {
    return materials.filter(
      (m) =>
        getMaterialSemester(m) === selectedSemester &&
        getMaterialAcademicYear(m) === selectedAcademicYear
    )
  }, [materials, selectedSemester, selectedAcademicYear])

  // Kelompokkan materi semester terpilih berdasarkan Bab, urutkan berdasarkan P1, P2, P3...
  const chapterGroups = useMemo<ChapterGroup[]>(() => {
    const collator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' })
    const map = new Map<string, Material[]>()

    for (const m of materials) {
      const key = (m.chapter || '').trim() || 'Materi Umum'
      const list = map.get(key)
      if (list) list.push(m)
      else map.set(key, [m])
    }

    const groups: ChapterGroup[] = []
    for (const [name, items] of map.entries()) {
      const sortedItems = items
        .map((item) => ({ item, createdMs: toTimestamp(item.created_at) }))
        .sort((a, b) => {
          const meetingDiff =
            getMaterialMeetingNumber(a.item) - getMaterialMeetingNumber(b.item)
          if (meetingDiff !== 0) return meetingDiff
          const titleDiff = collator.compare(a.item.title || '', b.item.title || '')
          if (titleDiff !== 0) return titleDiff
          return a.createdMs - b.createdMs
        })
        .map((entry) => entry.item)

      const classMap = new Map<string, string>()
      for (const item of sortedItems) {
        for (const t of item.material_targets || []) {
          const cname = t.classes?.name || classes.find((c) => c.id === t.class_id)?.name
          if (t.class_id && cname) {
            classMap.set(t.class_id, cname)
          }
        }
      }

      const sortedClassEntries = [...classMap.entries()].sort((a, b) =>
        collator.compare(a[1], b[1])
      )

      groups.push({
        name,
        items: sortedItems,
        classIds: sortedClassEntries.map(([id]) => id),
        classNames: sortedClassEntries.map(([, cname]) => cname),
      })
    }

    return groups.sort((a, b) => {
      if (a.name === 'Materi Umum' && b.name !== 'Materi Umum') return 1
      if (b.name === 'Materi Umum' && a.name !== 'Materi Umum') return -1
      return collator.compare(a.name, b.name)
    })
  }, [semesterMaterials, classes])

  const readingProgressMap = useMemo(() => {
    const map = new Map<string, ReadingProgress>()
    for (const rp of readingProgress) {
      map.set(rp.material_id, rp)
    }
    return map
  }, [readingProgress])

  // Pastikan selectedChapter valid jika data materi berubah
  const activeChapterGroup = useMemo(() => {
    if (!selectedChapter) return null
    return chapterGroups.find((g) => g.name === selectedChapter) || null
  }, [selectedChapter, chapterGroups])

  // Daftar Bab yang terfilter otomatis berdasarkan kelas penerima pada modal Unggah Materi
  const uploadFilteredChapterGroups = useMemo<ChapterGroup[]>(() => {
    if (uploadClassIds.length === 0) return []

    return chapterGroups
      .filter((g) => g.name !== 'Materi Umum')
      .map((g) => {
        const matchingItems = g.items.filter((item) =>
          (item.material_targets || []).some((t) => uploadClassIds.includes(t.class_id))
        )
        return {
          ...g,
          items: matchingItems,
        }
      })
      .filter((g) => g.items.length > 0)
  }, [chapterGroups, uploadClassIds])

  // Sinkronkan pilihan Bab setiap kali Kelas penerima berubah
  useEffect(() => {
    if (uploadClassIds.length === 0) {
      if (uploadChapterSelect !== '') {
        setUploadChapterSelect('')
      }
      return
    }

    if (uploadChapterSelect === NEW_CHAPTER_VALUE) {
      return
    }

    const isCurrentValid = uploadFilteredChapterGroups.some(
      (g) => g.name === uploadChapterSelect
    )
    if (!isCurrentValid) {
      if (uploadFilteredChapterGroups.length > 0) {
        setUploadChapterSelect(uploadFilteredChapterGroups[0].name)
      } else {
        setUploadChapterSelect(NEW_CHAPTER_VALUE)
      }
    }
  }, [uploadClassIds, uploadFilteredChapterGroups, uploadChapterSelect])

  const getOrFetchSignedUrl = useCallback((filePath: string): Promise<string> => {
    const cached = urlCacheRef.current.get(filePath)
    if (cached && cached.expiresAt > Date.now()) {
      return Promise.resolve(cached.url)
    }

    const inFlight = pendingUrlRef.current.get(filePath)
    if (inFlight) {
      return inFlight
    }

    const request = signedUrl('materials', filePath)
      .then((url) => {
        urlCacheRef.current.set(filePath, {
          url,
          expiresAt: Date.now() + URL_CACHE_TTL_MS,
        })
        return url
      })
      .finally(() => {
        pendingUrlRef.current.delete(filePath)
      })

    pendingUrlRef.current.set(filePath, request)
    return request
  }, [])

  useEffect(() => {
    if (profile.role !== 'student') return
    import('react-pdf')
      .then(({ pdfjs }) => {
        const workerSrc = pdfjs.GlobalWorkerOptions.workerSrc
        if (typeof workerSrc === 'string' && workerSrc) {
          fetch(workerSrc).catch(() => {})
        }
      })
      .catch(() => {})
  }, [profile.role])

  useEffect(() => {
    if (profile.role !== 'student' || materials.length === 0) return
    let cancelled = false

    async function prefetchMaterials() {
      await new Promise((resolve) => window.setTimeout(resolve, 300))
      if (cancelled) return

      const sourceList = activeChapterGroup ? activeChapterGroup.items : materials
      const prioritized = [...sourceList].sort((a, b) => {
        const progA = readingProgressMap.get(a.id)?.status
        const progB = readingProgressMap.get(b.id)?.status
        const scoreA = progA === 'completed' ? 1 : 0
        const scoreB = progB === 'completed' ? 1 : 0
        return scoreA - scoreB
      })

      for (const m of prioritized.slice(0, 10)) {
        if (cancelled) break
        if (!m.file_path) continue

        const cached = urlCacheRef.current.get(m.file_path)
        if (cached && cached.expiresAt > Date.now()) continue

        await getOrFetchSignedUrl(m.file_path).catch(() => {})
        await new Promise((resolve) => window.setTimeout(resolve, 150))
      }
    }

    prefetchMaterials()
    return () => {
      cancelled = true
    }
  }, [profile.role, materials, activeChapterGroup, readingProgressMap, getOrFetchSignedUrl])

  const loadSummaries = useCallback(async () => {
    if (profile.role !== 'teacher') return
    try {
      const data = await getTeacherReadingSummary()
      setSummaries(data)
    } catch {
      // Abaikan jika view belum tersedia
    }
  }, [profile.role])

  useEffect(() => {
    loadSummaries()
  }, [loadSummaries, materials])

  async function openReadingSummary(m: Material, pushHistory = true) {
    if (pushHistory) pushOverlayHistory('summary')
    setSummaryModal(m)
    setSummaryStatusFilter('all')
    setLoadingDetails(true)
    setDetailsError('')
    try {
      const rows = await getMaterialStudentReadingDetails(m.id)
      setStudentDetails(rows)
      await loadSummaries()
    } catch (err) {
      setDetailsError(err instanceof Error ? err.message : 'Gagal memuat rekap membaca santri.')
      setStudentDetails([])
    } finally {
      setLoadingDetails(false)
    }
  }

  // Buka Modal Upload (bisa dipanggil umum atau langsung untuk Bab tertentu)
  function openUploadModal(presetChapter?: string) {
    const targetGroup = presetChapter
      ? chapterGroups.find((g) => g.name === presetChapter)
      : undefined

    if (targetGroup && targetGroup.name !== 'Materi Umum') {
      setUploadClassIds(targetGroup.classIds)
      setUploadChapterSelect(targetGroup.name)
      setUploadNewChapter('')
    } else if (presetChapter) {
      setUploadClassIds([])
      setUploadChapterSelect(NEW_CHAPTER_VALUE)
      setUploadNewChapter(presetChapter)
    } else {
      const initialClassIds =
        teacherClassFilter !== 'all'
          ? [teacherClassFilter]
          : classes.length === 1
            ? [classes[0].id]
            : []
      setUploadClassIds(initialClassIds)
      setUploadChapterSelect('')
      setUploadNewChapter('')
    }

    const suggestedMeeting =
      semesterMaterials.length > 0
        ? Math.min(30, Math.max(...semesterMaterials.map((item) => getMaterialMeetingNumber(item))) + 1)
        : 1

    setUploadTitle('')
    setUploadDescription('')
    setUploadFile(null)
    setUploadVideoUrl('')
    setUploadSemester(selectedSemester)
    setUploadAcademicYear(selectedAcademicYear)
    setUploadMeetingNumber(suggestedMeeting)
    setUploadUnlockOverride(false)
    pushOverlayHistory('upload')
    setOpen(true)
  }

  function handleUploadFileChange(file: File | null) {
    setUploadFile(file)
    if (file && !uploadTitle.trim()) {
      const cleanName = file.name.replace(/\.pdf$/i, '').trim()
      setUploadTitle(cleanName)
    }
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return

    if (uploadClassIds.length === 0) {
      toastError('Pilih minimal satu kelas penerima materi terlebih dahulu.')
      return
    }

    const finalChapter =
      uploadChapterSelect === NEW_CHAPTER_VALUE
        ? uploadNewChapter.trim()
        : uploadChapterSelect.trim()

    if (!finalChapter) {
      toastError('Silakan pilih atau tuliskan nama Bab terlebih dahulu.')
      return
    }
    if (!uploadTitle.trim()) {
      toastError('Judul sub bab / materi wajib diisi.')
      return
    }
    const trimmedVideo = uploadVideoUrl.trim()
    if (trimmedVideo && !extractYouTubeId(trimmedVideo)) {
      toastError('Tautan video YouTube tidak valid. Gunakan link youtube.com atau youtu.be.')
      return
    }
    if (!uploadFile && !trimmedVideo) {
      toastError('Pilih berkas PDF atau masukkan tautan video YouTube.')
      return
    }

    setBusy(true)
    try {
      await createMaterial({
        title: uploadTitle.trim(),
        chapter: finalChapter,
        description: uploadDescription.trim(),
        classIds: uploadClassIds,
        file: uploadFile,
        videoUrl: trimmedVideo || null,
        semester: uploadSemester,
        academicYear: uploadAcademicYear,
        meetingNumber: uploadMeetingNumber,
        unlockOverride: uploadUnlockOverride,
        teacherId: profile.id,
      })
      closeOverlay('upload')
      setCollapsedChapters((prev) => ({ ...prev, [finalChapter]: false }))
      toastSuccess(`Sub bab "${uploadTitle.trim()}" berhasil ditambahkan ke ${finalChapter}.`)
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal mengunggah materi PDF.')
    } finally {
      setBusy(false)
    }
  }

  function openEditModal(m: Material) {
    const ch = (m.chapter || '').trim()
    const exists = chapterGroups.some((g) => g.name === ch && g.name !== 'Materi Umum')
    if (exists) {
      setEditChapterSelect(ch)
      setEditNewChapter('')
    } else {
      setEditChapterSelect(NEW_CHAPTER_VALUE)
      setEditNewChapter(ch)
    }
    setEditTitle(m.title)
    setEditDescription(m.description || '')
    setEditClassIds((m.material_targets || []).map((t) => t.class_id))
    setEditVideoUrl(m.video_url || '')
    setEditSemester(getMaterialSemester(m))
    setEditAcademicYear(getMaterialAcademicYear(m))
    setEditMeetingNumber(getMaterialMeetingNumber(m))
    setEditUnlockOverride(Boolean(m.unlock_override))
    setEditTarget(m)
    pushOverlayHistory('edit')
  }

  async function handleSaveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!editTarget || editBusy) return

    const finalChapter =
      editChapterSelect === NEW_CHAPTER_VALUE
        ? editNewChapter.trim()
        : editChapterSelect.trim()

    if (!finalChapter) {
      toastError('Nama Bab wajib diisi.')
      return
    }
    if (!editTitle.trim()) {
      toastError('Judul sub bab wajib diisi.')
      return
    }
    if (editClassIds.length === 0) {
      toastError('Pilih minimal satu kelas penerima.')
      return
    }

    const trimmedEditVideo = editVideoUrl.trim()
    if (trimmedEditVideo && !extractYouTubeId(trimmedEditVideo)) {
      toastError('Tautan video YouTube tidak valid. Gunakan link youtube.com atau youtu.be.')
      return
    }
    if (!editTarget.file_path && !trimmedEditVideo) {
      toastError('Materi harus memiliki minimal berkas PDF atau tautan video YouTube.')
      return
    }

    setEditBusy(true)
    try {
      await updateMaterial({
        id: editTarget.id,
        title: editTitle.trim(),
        chapter: finalChapter,
        description: editDescription.trim(),
        classIds: editClassIds,
        videoUrl: trimmedEditVideo || null,
        semester: editSemester,
        academicYear: editAcademicYear,
        meetingNumber: editMeetingNumber,
        unlockOverride: editUnlockOverride,
      })
      closeOverlay('edit')
      toastSuccess('Perubahan Bab & sub bab berhasil disimpan.')
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan materi.')
    } finally {
      setEditBusy(false)
    }
  }

  async function view(m: Material) {
    if (!m.file_path || openingId) return

    const cached = urlCacheRef.current.get(m.file_path)
    if (cached && cached.expiresAt > Date.now()) {
      pushOverlayHistory('viewer')
      if (profile.role === 'student') {
        try { window.sessionStorage.setItem(activeMaterialKey, m.id) } catch { /* ignore */ }
      }
      setViewer({ material: m, url: cached.url })
      return
    }

    setOpeningId(m.id)
    try {
      const url = await getOrFetchSignedUrl(m.file_path)
      pushOverlayHistory('viewer')
      if (profile.role === 'student') {
        try { window.sessionStorage.setItem(activeMaterialKey, m.id) } catch { /* ignore */ }
      }
      setViewer({ material: m, url })
    } catch (err) {
      toastError(
        err instanceof Error ? err.message : 'Gagal membuka materi. Periksa koneksi internet Anda.'
      )
    } finally {
      setOpeningId(null)
    }
  }

  // Pulihkan otomatis Mode Fokus Baca PDF saat halaman di-refresh
  useEffect(() => {
    if (resumeViewerAttemptedRef.current || viewer || profile.role !== 'student' || materials.length === 0) {
      return
    }
    resumeViewerAttemptedRef.current = true
    let savedMatId: string | null = null
    try {
      savedMatId = window.sessionStorage.getItem(activeMaterialKey)
    } catch {
      return
    }
    if (!savedMatId) return
    const target = materials.find((m) => m.id === savedMatId && Boolean(m.file_path))
    if (!target) {
      try { window.sessionStorage.removeItem(activeMaterialKey) } catch { /* ignore */ }
      return
    }
    void view(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materials, viewer, profile.role, activeMaterialKey])

  const filteredDetails =
    summaryStatusFilter === 'all'
      ? studentDetails
      : studentDetails.filter((item) => item.status === summaryStatusFilter)

  const selectedMaterialSummaries = summaryModal
    ? summaries.filter((s) => s.material_id === summaryModal.id)
    : []

  function exportReadingCsv() {
    if (!summaryModal || filteredDetails.length === 0) return

    const statusLabel = (st: ReadingStatus) => {
      if (st === 'completed') return 'Selesai Membaca'
      if (st === 'reading') return 'Sedang Membaca'
      return 'Belum Dibaca'
    }

    const headers = [
      'No',
      'Nama Santri',
      'Kelas',
      'Status Membaca',
      'Progres (%)',
      'Halaman Terakhir',
      'Total Halaman',
      'Waktu',
    ]

    const rows = filteredDetails.map((row, index) => [
      index + 1,
      row.full_name,
      row.class_name,
      statusLabel(row.status),
      Math.round(row.progress_percent),
      row.current_page || 0,
      row.total_pages ?? '-',
      row.status === 'completed'
        ? formatDateTime(row.completed_at)
        : row.status === 'reading'
          ? formatDateTime(row.last_read_at)
          : '-',
    ])

    const safeTitle = summaryModal.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40)
    const dateStamp = new Date().toISOString().slice(0, 10)
    downloadCsvFile(`rekap-baca-${safeTitle}-${dateStamp}.csv`, headers, rows)
  }

  // Ringkasan metadata status per Bab untuk filter tab cepat Santri
  const enrichedChapterGroups = useMemo(() => {
    return chapterGroups.map((group, idx) => {
      const totalSub = group.items.length
      const completedSub = group.items.filter(
        (m) => readingProgressMap.get(m.id)?.status === 'completed'
      ).length
      const anyStarted = group.items.some((m) => {
        const st = readingProgressMap.get(m.id)?.status
        return st === 'reading' || st === 'completed'
      })

      const chapterStatus: ReadingStatus =
        completedSub === totalSub && totalSub > 0
          ? 'completed'
          : anyStarted
            ? 'reading'
            : 'not_started'

      const avgPct =
        totalSub > 0
          ? Math.round(
              group.items.reduce((sum, m) => {
                const rp = readingProgressMap.get(m.id)
                const val =
                  rp?.status === 'completed'
                    ? 100
                    : Math.min(100, Math.max(0, rp?.progress_percent || 0))
                return sum + val
              }, 0) / totalSub
            )
          : 0

      // Cari sub bab yang sedang dibaca terakhir untuk memudahkan lanjut baca
      let latestResume: { title: string; page: number; totalPages: number | null } | null = null
      let latestTs = 0
      for (const m of group.items) {
        const rp = readingProgressMap.get(m.id)
        if (rp && rp.status === 'reading' && rp.current_page > 0) {
          const ts = toTimestamp(rp.last_read_at) || 1
          if (ts >= latestTs) {
            latestTs = ts
            latestResume = {
              title: m.title,
              page: rp.current_page,
              totalPages: rp.total_pages,
            }
          }
        }
      }

      return {
        ...group,
        originalIndex: idx,
        totalSub,
        completedSub,
        chapterStatus,
        avgPct,
        latestResume,
      }
    })
  }, [chapterGroups, readingProgressMap])

  const filteredStudentChapterGroups = useMemo(() => {
    if (studentReadingFilter === 'all') return enrichedChapterGroups
    return enrichedChapterGroups.filter((g) => g.chapterStatus === studentReadingFilter)
  }, [enrichedChapterGroups, studentReadingFilter])

  // Hasil pencarian cepat untuk Santri pada halaman awal
  const studentMatchedMaterials = useMemo(() => {
    const kw = studentSearch.trim().toLowerCase()
    if (!kw) return []
    const allSorted = chapterGroups.flatMap((g) => g.items)
    return allSorted.filter((m) => {
      if (studentReadingFilter !== 'all') {
        const st: ReadingStatus = readingProgressMap.get(m.id)?.status ?? 'not_started'
        if (st !== studentReadingFilter) return false
      }
      const hay = `${m.chapter} ${m.title} ${m.description} ${m.file_name || ''}`.toLowerCase()
      return hay.includes(kw)
    })
  }, [studentSearch, chapterGroups, studentReadingFilter, readingProgressMap])

  // Kelompok Bab yang terfilter untuk Akun Guru
  const teacherFilteredGroups = useMemo<ChapterGroup[]>(() => {
    const kw = teacherSearch.trim().toLowerCase()
    return chapterGroups
      .map((group) => {
        const filteredItems = group.items.filter((m) => {
          if (teacherClassFilter !== 'all') {
            const hasClass = (m.material_targets || []).some(
              (t) => t.class_id === teacherClassFilter
            )
            if (!hasClass) return false
          }
          if (kw) {
            const hay = `${group.name} ${m.title} ${m.description} ${m.file_name || ''}`.toLowerCase()
            if (!hay.includes(kw)) return false
          }
          return true
        })

        return {
          ...group,
          items: filteredItems,
        }
      })
      .filter((g) => g.items.length > 0)
  }, [chapterGroups, teacherSearch, teacherClassFilter])

  const allTeacherChaptersCollapsed =
    teacherFilteredGroups.length > 0 &&
    teacherFilteredGroups.every((g) => Boolean(collapsedChapters[g.name]))

  function toggleAllTeacherChapters() {
    if (allTeacherChaptersCollapsed) {
      setCollapsedChapters({})
    } else {
      const next: Record<string, boolean> = {}
      for (const g of teacherFilteredGroups) {
        next[g.name] = true
      }
      setCollapsedChapters(next)
    }
  }

  const selectedTeacherClass = useMemo(
    () => (teacherClassFilter !== 'all' ? classes.find((c) => c.id === teacherClassFilter) || null : null),
    [classes, teacherClassFilter]
  )

  async function handleChangeClassActiveMeeting(cls: ClassRoom, nextMeeting: number) {
    const clamped = Math.min(30, Math.max(1, Math.floor(nextMeeting)))
    setUpdatingMeetingClassId(cls.id)
    try {
      await updateClassMeetingProgress(cls.id, {
        active_semester: selectedSemester,
        active_academic_year: selectedAcademicYear,
        active_meeting: clamped,
      })
      toastSuccess(
        clamped >= 30
          ? `Seluruh pertemuan ${cls.name} dibuka (${formatSemesterLabel(selectedSemester)}).`
          : `Pertemuan aktif ${cls.name} diperbarui ke ${formatMeetingBadge(clamped)}.`
      )
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal memperbarui progres pertemuan kelas.')
    } finally {
      setUpdatingMeetingClassId(null)
    }
  }

  // Helper render kartu sub-bab untuk Santri
  function renderStudentSubChapterCard(m: Material, _subIndex: number, showChapterPill = false) {
    const isOpening = openingId === m.id
    const myProg = readingProgressMap.get(m.id)
    const meetingNum = getMaterialMeetingNumber(m)
    const access = evaluateMaterialAccess(m, studentClassRoom, semesterMaterials, readingProgressMap)
    const isLocked = !access.unlocked
    const pct =
      myProg?.status === 'completed'
        ? 100
        : Math.min(100, Math.max(0, Math.round(myProg?.progress_percent || 0)))

    const pageInfo =
      myProg && myProg.current_page > 0
        ? myProg.total_pages
          ? `Hal. ${myProg.current_page} dari ${myProg.total_pages} • ${pct}%`
          : `Hal. ${myProg.current_page} • ${pct}%`
        : `${pct}%`

    const ctaLabel = isOpening
      ? 'Membuka...'
      : pct === 100
        ? '📖 Baca Ulang'
        : myProg?.status === 'reading' && myProg.current_page > 0
          ? `📖 Lanjutkan (Hal. ${myProg.current_page})`
          : '📖 Baca Materi'

    return (
      <article className={`list-item ${isLocked ? 'material-card-locked' : ''}`} key={m.id}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px',
              alignItems: 'center',
              marginBottom: '6px',
            }}
          >
            <span className="meeting-badge">{formatMeetingBadge(meetingNum)}</span>
            {m.file_path && <span className="pdf-tag">PDF</span>}
            {extractYouTubeId(m.video_url) && <span className="video-tag">VIDEO</span>}
            {showChapterPill && <span className="pill">{m.chapter || 'Materi'}</span>}
            {isLocked ? (
              <span className="lock-tag">🔒 Terkunci</span>
            ) : (
              <ReadingStatusBadge progress={myProg} />
            )}
          </div>

          <h3>{m.title}</h3>
          {m.description && <p style={{ margin: '4px 0 8px' }}>{m.description}</p>}
          {isLocked ? (
            <small className="lock-reason-text">🔒 {access.reason}</small>
          ) : (
            <small>
              {m.file_path
                ? `${m.file_name} · ${m.file_size ? fmt(Math.round(m.file_size / 1024)) + ' KB' : '-'}`
                : 'Video Pembelajaran YouTube (16:9)'}
              {m.file_path && extractYouTubeId(m.video_url) ? ' · Tersedia Video' : ''}
            </small>
          )}

          <div className="card-progress-wrap" style={{ maxWidth: '460px' }}>
            <div className="card-progress-meta">
              <span>Progres Membaca</span>
              <b>{pageInfo}</b>
            </div>
            <div className="card-progress-track">
              <span
                className={`card-progress-fill ${pct === 100 ? 'done' : ''}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="actions" style={{ marginTop: 0, paddingTop: 0, flexShrink: 0 }}>
          {isLocked ? (
            <button type="button" className="ghost" disabled title={access.reason}>
              🔒 Terkunci
            </button>
          ) : (
            <button
              className="primary"
              disabled={isOpening}
              onMouseEnter={() => {
                if (m.file_path) getOrFetchSignedUrl(m.file_path).catch(() => {})
              }}
              onClick={() => handleStudentOpenMaterial(m)}
            >
              {getMaterialFormatLabel(m) === 'PDF + Video'
                ? 'Pilih PDF / Video'
                : getMaterialFormatLabel(m) === 'Video'
                  ? '▶ Tonton Video'
                  : ctaLabel}
            </button>
          )}
        </div>
      </article>
    )
  }

  function handleStudentOpenMaterial(m: Material) {
    const access = evaluateMaterialAccess(m, studentClassRoom, semesterMaterials, readingProgressMap)
    if (!access.unlocked) {
      toastError(access.reason)
      return
    }
    const hasPdf = Boolean(m.file_path)
    const hasVideo = Boolean(extractYouTubeId(m.video_url))
    if (hasPdf && hasVideo) {
      setChoiceModal(m)
      return
    }
    if (hasVideo) {
      setVideoModal(m)
      return
    }
    if (hasPdf) {
      void view(m)
    }
  }

  // Helper render kartu sub-bab untuk Guru
  function renderTeacherSubChapterCard(m: Material, _subIndex: number) {
    const matSummaries = summaries.filter((s) => s.material_id === m.id)
    const totalCompleted = matSummaries.reduce((sum, s) => sum + s.completed_students, 0)
    const totalReading = matSummaries.reduce((sum, s) => sum + s.reading_students, 0)
    const totalTarget = matSummaries.reduce((sum, s) => sum + s.target_students, 0)
    const isOpening = openingId === m.id
    const teacherPct =
      totalTarget > 0 ? Math.min(100, Math.round((totalCompleted / totalTarget) * 100)) : 0

    const targetNames = (m.material_targets || [])
      .map((t) => t.classes?.name || classes.find((c) => c.id === t.class_id)?.name)
      .filter(Boolean)

    return (
      <article className="list-item" key={m.id}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px',
              alignItems: 'center',
              marginBottom: '6px',
            }}
          >
            <span className="meeting-badge">{formatMeetingBadge(getMaterialMeetingNumber(m))}</span>
            {m.unlock_override && <span className="pill">Terbuka Langsung</span>}
            {m.file_path && <span className="pdf-tag">PDF</span>}
            {extractYouTubeId(m.video_url) && <span className="video-tag">VIDEO</span>}
            {targetNames.map((cname) => (
              <span key={cname} className="pill">
                {cname}
              </span>
            ))}
          </div>

          <h3>{m.title}</h3>
          {m.description && <p style={{ margin: '4px 0 8px' }}>{m.description}</p>}
          <small>
            {m.file_name} · {m.file_size ? fmt(Math.round(m.file_size / 1024)) + ' KB' : '-'}
          </small>

          <div
            className="sub-panel"
            style={{ marginTop: '10px', marginBottom: 0, maxWidth: '520px' }}
          >
            <div className="card-progress-meta">
              <span style={{ fontWeight: 600, color: 'var(--accent)' }}>
                ✓ Selesai: {totalCompleted} / {totalTarget} santri
              </span>
              <b>{teacherPct}%</b>
            </div>
            <div className="card-progress-track" style={{ margin: '6px 0' }}>
              <span
                className="card-progress-fill done"
                style={{ width: `${teacherPct}%` }}
              />
            </div>
            {totalReading > 0 && (
              <div style={{ color: '#b45309', fontSize: '0.8rem' }}>
                • {totalReading} santri sedang membaca
              </div>
            )}
            {matSummaries.length > 0 && (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.78rem', marginTop: '3px' }}>
                {matSummaries
                  .map((s) => `${s.class_name} (${s.completed_students}/${s.target_students})`)
                  .join(' · ')}
              </div>
            )}
          </div>
        </div>

        <div className="actions" style={{ marginTop: 0, paddingTop: 0, flexShrink: 0 }}>
          {m.file_path && (
            <button
              disabled={isOpening}
              onMouseEnter={() => {
                if (m.file_path) getOrFetchSignedUrl(m.file_path).catch(() => {})
              }}
              onClick={() => view(m)}
            >
              {isOpening ? 'Membuka...' : '👁 Pratinjau PDF'}
            </button>
          )}
          {extractYouTubeId(m.video_url) && (
            <button type="button" onClick={() => setVideoModal(m)}>
              ▶ Video
            </button>
          )}
          <button onClick={() => openReadingSummary(m, true)}>
            Rekap Baca ({totalCompleted}/{totalTarget})
          </button>
          <button onClick={() => openEditModal(m)}>Edit</button>
          <button className="danger" onClick={() => setDeleteTarget(m)}>
            Hapus
          </button>
        </div>
      </article>
    )
  }

  const existingChapterNames = chapterGroups
    .map((g) => g.name)
    .filter((name) => name !== 'Materi Umum')

  const selectedUploadGroup =
    uploadChapterSelect && uploadChapterSelect !== NEW_CHAPTER_VALUE
      ? uploadFilteredChapterGroups.find((g) => g.name === uploadChapterSelect)
      : undefined

  // Tampilkan pembaca PDF menyatu di dalam halaman (bukan popup overlay)
  if (viewer && profile.role === 'student') {
    return (
      <Suspense
        fallback={
          <div className="reader-overlay reader-inline">
            <div
              className="reader-shell"
              style={{ padding: '32px 24px', textAlign: 'center', justifyContent: 'center' }}
            >
              <p>Menyiapkan penampil PDF...</p>
            </div>
          </div>
        }
      >
        <MaterialPdfReader
          materialId={viewer.material.id}
          title={viewer.material.title}
          url={viewer.url}
          initialProgress={readingProgressMap.get(viewer.material.id)}
          onProgressChanged={onReadingProgressChanged}
          onClose={() => closeOverlay('viewer')}
        />
      </Suspense>
    )
  }

  if (videoModal && extractYouTubeId(videoModal.video_url)) {
    return (
      <Suspense
        fallback={
          <div className="reader-overlay reader-inline">
            <div
              className="reader-shell"
              style={{ padding: '32px 24px', textAlign: 'center', justifyContent: 'center' }}
            >
              <p>Menyiapkan pemutar video...</p>
            </div>
          </div>
        }
      >
        <MaterialVideoPlayer
          materialId={videoModal.id}
          title={videoModal.title}
          videoUrl={videoModal.video_url || ''}
          hasPdf={Boolean(videoModal.file_path)}
          isStudent={profile.role === 'student'}
          initialProgress={readingProgressMap.get(videoModal.id)}
          onProgressChanged={onReadingProgressChanged}
          onSwitchToPdf={
            videoModal.file_path
              ? () => {
                  const target = videoModal
                  setVideoModal(null)
                  void view(target)
                }
              : undefined
          }
          onClose={() => setVideoModal(null)}
        />
      </Suspense>
    )
  }

  return (
    <>
      <PageHead
        title={profile.role === 'teacher' ? 'Materi per Bab' : 'Materi Pembelajaran'}
        text={
          profile.role === 'teacher'
            ? 'Kelola materi berdasarkan Bab dan Sub Bab (PDF & video YouTube), lalu pantau progres belajar santri.'
            : activeChapterGroup
              ? 'Pilih sub bab di bawah ini untuk mulai membaca modul PDF.'
              : 'Pilih Bab terlebih dahulu untuk membuka materi pembelajaran per sub bab.'
        }
        action={
          profile.role === 'teacher' ? (
            <button className="primary" onClick={() => openUploadModal()}>
              + Unggah Materi / Sub Bab
            </button>
          ) : undefined
        }
      />

      <div className="semester-tabs-bar">
        <div className="semester-tabs" role="tablist" aria-label="Pilih Semester">
          {(['ganjil', 'genap'] as Semester[]).map((sem) => {
            const active = selectedSemester === sem
            return (
              <button
                key={sem}
                type="button"
                role="tab"
                aria-selected={active}
                className={`semester-tab-btn ${active ? 'active' : ''}`}
                onClick={() => {
                  setSelectedSemester(sem)
                  setSelectedChapter(null)
                }}
              >
                {formatSemesterLabel(sem)}
              </button>
            )
          })}
        </div>

        <select
          className="semester-year-select"
          value={selectedAcademicYear}
          aria-label="Tahun Ajaran"
          onChange={(e) => {
            setSelectedAcademicYear(e.target.value)
            setSelectedChapter(null)
          }}
        >
          {academicYearOptions.map((yr) => (
            <option key={yr} value={yr}>
              TA {yr}
            </option>
          ))}
        </select>
      </div>

      {semesterMaterials.length === 0 && profile.role === 'student' ? (
        <Empty text={`Belum ada materi untuk ${formatSemesterLabel(selectedSemester)} TA ${selectedAcademicYear}.`} />
      ) : profile.role === 'student' ? (
        /* ==================== TAMPILAN PESERTA DIDIK (BAB -> SUB BAB) ==================== */
        activeChapterGroup ? (
          <div>
            {(() => {
              const chapterIdx = chapterGroups.findIndex(
                (g) => g.name === activeChapterGroup.name
              )
              const parsed = parseChapterLabel(activeChapterGroup.name, Math.max(0, chapterIdx))
              const totalSub = activeChapterGroup.items.length
              const completedSub = activeChapterGroup.items.filter(
                (m) => readingProgressMap.get(m.id)?.status === 'completed'
              ).length
              const avgPct =
                totalSub > 0
                  ? Math.round(
                      activeChapterGroup.items.reduce((sum, m) => {
                        const rp = readingProgressMap.get(m.id)
                        const val =
                          rp?.status === 'completed'
                            ? 100
                            : Math.min(100, Math.max(0, rp?.progress_percent || 0))
                        return sum + val
                      }, 0) / totalSub
                    )
                  : 0

              const subCounts: Record<'all' | ReadingStatus, number> = {
                all: totalSub,
                not_started: activeChapterGroup.items.filter(
                  (m) => (readingProgressMap.get(m.id)?.status ?? 'not_started') === 'not_started'
                ).length,
                reading: activeChapterGroup.items.filter(
                  (m) => readingProgressMap.get(m.id)?.status === 'reading'
                ).length,
                completed: completedSub,
              }

              const filteredSubChapters =
                studentReadingFilter === 'all'
                  ? activeChapterGroup.items
                  : activeChapterGroup.items.filter(
                      (m) =>
                        (readingProgressMap.get(m.id)?.status ?? 'not_started') ===
                        studentReadingFilter
                    )

              return (
                <>
                  <div className="chapter-detail-banner">
                    <div className="chapter-detail-top">
                      <button
                        type="button"
                        className="chapter-back-btn"
                        onClick={closeChapter}
                      >
                        ← Kembali ke Daftar Bab
                      </button>
                      <span
                        className={
                          completedSub === totalSub && totalSub > 0
                            ? 'status graded'
                            : completedSub > 0
                              ? 'status pending'
                              : 'status'
                        }
                      >
                        {completedSub === totalSub && totalSub > 0
                          ? '✓ Bab Selesai'
                          : `${completedSub}/${totalSub} Sub Bab Selesai`}
                      </span>
                    </div>

                    <div className="chapter-detail-info">
                      <span className="pill">{parsed.badge}</span>
                      <h2>{parsed.heading}</h2>
                      <p>
                        Menampilkan {totalSub} materi sub bab secara berurutan pada bab ini.
                      </p>
                    </div>

                    <div className="card-progress-wrap" style={{ marginTop: '14px' }}>
                      <div className="card-progress-meta">
                        <span>Progres Keseluruhan Bab</span>
                        <b>{avgPct}%</b>
                      </div>
                      <div className="card-progress-track">
                        <span
                          className={`card-progress-fill ${avgPct === 100 ? 'done' : ''}`}
                          style={{ width: `${avgPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Tab Filter Status Sub Bab */}
                  <div className="status-filter-tabs" role="tablist" aria-label="Filter status baca">
                    {STUDENT_FILTER_TABS.map((tab) => {
                      const active = studentReadingFilter === tab.key
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`status-tab-btn ${active ? 'active' : ''}`}
                          onClick={() => setStudentReadingFilter(tab.key)}
                        >
                          <span>{tab.label}</span>
                          <span className="status-tab-count">{subCounts[tab.key]}</span>
                        </button>
                      )
                    })}
                  </div>

                  {filteredSubChapters.length === 0 ? (
                    <Empty text="Tidak ada sub bab pada kategori status baca ini." />
                  ) : (
                    <div className="list">
                      {filteredSubChapters.map((m) => {
                        const originalSubIdx = activeChapterGroup.items.findIndex(
                          (item) => item.id === m.id
                        )
                        return renderStudentSubChapterCard(
                          m,
                          originalSubIdx >= 0 ? originalSubIdx : 0,
                          false
                        )
                      })}
                    </div>
                  )}
                </>
              )
            })()}
          </div>
        ) : (
          <div>
            {/* Tab Filter Cepat Status Baca Modul / Bab */}
            <div className="status-filter-tabs" role="tablist" aria-label="Filter status baca bab">
              {STUDENT_FILTER_TABS.map((tab) => {
                const count =
                  tab.key === 'all'
                    ? enrichedChapterGroups.length
                    : enrichedChapterGroups.filter((g) => g.chapterStatus === tab.key).length
                const active = studentReadingFilter === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`status-tab-btn ${active ? 'active' : ''}`}
                    onClick={() => setStudentReadingFilter(tab.key)}
                  >
                    <span>{tab.label}</span>
                    <span className="status-tab-count">{count}</span>
                  </button>
                )
              })}
            </div>

            {/* Kolom Pencarian Cepat Sub Bab / Bab */}
            <div className="chapter-search-bar">
              <input
                type="search"
                placeholder="Cari judul bab atau sub bab..."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />
              {studentSearch.trim() && (
                <button type="button" onClick={() => setStudentSearch('')}>
                  Reset
                </button>
              )}
            </div>

            {studentSearch.trim() ? (
              studentMatchedMaterials.length === 0 ? (
                <Empty text={`Tidak ada bab atau sub bab yang cocok dengan "${studentSearch}".`} />
              ) : (
                <div className="list">
                  {studentMatchedMaterials.map((m, idx) =>
                    renderStudentSubChapterCard(m, idx, true)
                  )}
                </div>
              )
            ) : filteredStudentChapterGroups.length === 0 ? (
              <Empty text="Tidak ada bab pembelajaran pada filter status baca ini." />
            ) : (
              /* Grid Pilihan Bab (Tampilan Awal Peserta Didik) */
              <div className="chapter-grid">
                {filteredStudentChapterGroups.map((group) => {
                  const parsed = parseChapterLabel(group.name, group.originalIndex)
                  const isDone = group.chapterStatus === 'completed'

                  return (
                    <button
                      type="button"
                      key={group.name}
                      className="chapter-card"
                      onClick={() => openChapter(group.name)}
                    >
                      <div className="chapter-card-top">
                        <span className="pill">{parsed.badge}</span>
                        <span
                          className={
                            isDone
                              ? 'status graded'
                              : group.chapterStatus === 'reading'
                                ? 'status pending'
                                : 'status'
                          }
                        >
                          {isDone
                            ? '✓ Selesai'
                            : group.chapterStatus === 'reading'
                              ? 'Sedang Dibaca'
                              : 'Belum Dibaca'}
                        </span>
                      </div>

                      <h3 className="chapter-card-title">{parsed.heading}</h3>

                      <div className="chapter-card-meta">
                        <span>📚 {group.totalSub} Sub Bab</span>
                        <span>•</span>
                        <span>
                          {group.completedSub}/{group.totalSub} selesai
                        </span>
                      </div>

                      {group.latestResume && (
                        <div className="chapter-resume-hint">
                          🔖 Terakhir: Hal. {group.latestResume.page}
                          {group.latestResume.totalPages ? `/${group.latestResume.totalPages}` : ''} ·{' '}
                          {group.latestResume.title}
                        </div>
                      )}

                      <div className="card-progress-wrap" style={{ width: '100%' }}>
                        <div className="card-progress-meta">
                          <span>Keterbacaan Bab</span>
                          <b>{group.avgPct}%</b>
                        </div>
                        <div className="card-progress-track">
                          <span
                            className={`card-progress-fill ${isDone ? 'done' : ''}`}
                            style={{ width: `${group.avgPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="chapter-card-footer">
                        <span>
                          {group.latestResume ? 'Lanjutkan membaca modul' : 'Lihat daftar sub bab'}
                        </span>
                        <b>{group.latestResume ? 'Lanjut Baca →' : 'Buka Sub Bab →'}</b>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )
      ) : (
        /* ==================== TAMPILAN AKUN GURU (TERKELOMPOK PER BAB) ==================== */
        <div>
          <div className="filters">
            <input
              placeholder="Cari nama Bab, sub bab, atau file PDF..."
              value={teacherSearch}
              onChange={(e) => setTeacherSearch(e.target.value)}
            />
            <select
              value={teacherClassFilter}
              onChange={(e) => setTeacherClassFilter(e.target.value)}
            >
              <option value="all">Semua Kelas ({classes.length})</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button type="button" onClick={toggleAllTeacherChapters}>
              {allTeacherChaptersCollapsed ? '▾ Buka Semua Bab' : '▸ Lipat Semua Bab'}
            </button>
          </div>

          {selectedTeacherClass && (
            <div className="class-meeting-bar">
              <div>
                <strong>Pertemuan Aktif · {selectedTeacherClass.name}</strong>
                <small>
                  {formatSemesterLabel(selectedSemester)} TA {selectedAcademicYear} · Santri dapat membuka materi hingga{' '}
                  <b>{selectedTeacherClass.active_meeting && selectedTeacherClass.active_meeting >= 30 ? 'Semua Pertemuan' : formatMeetingBadge(selectedTeacherClass.active_meeting || 1)}</b>{' '}
                  (wajib menuntaskan pertemuan sebelumnya).
                </small>
              </div>
              <div className="class-meeting-stepper">
                <button
                  type="button"
                  disabled={updatingMeetingClassId === selectedTeacherClass.id || (selectedTeacherClass.active_meeting || 1) <= 1}
                  onClick={() =>
                    handleChangeClassActiveMeeting(
                      selectedTeacherClass,
                      (selectedTeacherClass.active_meeting || 1) - 1
                    )
                  }
                  aria-label="Kurangi pertemuan aktif"
                >
                  −
                </button>
                <span className="class-meeting-current">
                  {selectedTeacherClass.active_meeting && selectedTeacherClass.active_meeting >= 30
                    ? 'Semua'
                    : formatMeetingBadge(selectedTeacherClass.active_meeting || 1)}
                </span>
                <button
                  type="button"
                  disabled={updatingMeetingClassId === selectedTeacherClass.id || (selectedTeacherClass.active_meeting || 1) >= 30}
                  onClick={() =>
                    handleChangeClassActiveMeeting(
                      selectedTeacherClass,
                      (selectedTeacherClass.active_meeting || 1) + 1
                    )
                  }
                  aria-label="Tambah pertemuan aktif"
                >
                  +
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={updatingMeetingClassId === selectedTeacherClass.id || (selectedTeacherClass.active_meeting || 1) >= 30}
                  onClick={() => handleChangeClassActiveMeeting(selectedTeacherClass, 30)}
                >
                  Buka Semua
                </button>
              </div>
            </div>
          )}

          {teacherFilteredGroups.length === 0 ? (
            <Empty text="Tidak ada Bab atau sub bab yang cocok dengan filter." />
          ) : (
            <div className="teacher-chapter-list">
              {teacherFilteredGroups.map((group, idx) => {
                const parsed = parseChapterLabel(group.name, idx)
                const isCollapsed = Boolean(collapsedChapters[group.name])

                return (
                  <section className="teacher-chapter-group" key={group.name}>
                    <div className="teacher-chapter-head">
                      <button
                        type="button"
                        className="teacher-chapter-toggle"
                        onClick={() =>
                          setCollapsedChapters((prev) => ({
                            ...prev,
                            [group.name]: !prev[group.name],
                          }))
                        }
                      >
                        <span className="chapter-chevron">{isCollapsed ? '▸' : '▾'}</span>
                        <div style={{ textAlign: 'left', minWidth: 0 }}>
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: '6px',
                              alignItems: 'center',
                              marginBottom: '4px',
                            }}
                          >
                            <span className="pill">{parsed.badge}</span>
                            <span className="status active">{group.items.length} Sub Bab</span>
                            {group.classNames.map((cname) => (
                              <span key={cname} className="status">
                                {cname}
                              </span>
                            ))}
                          </div>
                          <h3>{parsed.heading}</h3>
                        </div>
                      </button>

                      <button
                        type="button"
                        className="primary"
                        onClick={() => openUploadModal(group.name)}
                      >
                        + Tambah Sub Bab
                      </button>
                    </div>

                    {!isCollapsed && (
                      <div className="list" style={{ marginTop: '12px' }}>
                        {group.items.map((m, subIdx) =>
                          renderTeacherSubChapterCard(m, subIdx)
                        )}
                      </div>
                    )}
                  </section>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== MODAL UNGGAH MATERI / SUB BAB (GURU) ==================== */}
      {open && (
        <Modal title="Unggah Materi / Sub Bab PDF" onClose={() => closeOverlay('upload')}>
          <form onSubmit={save}>
            <ClassSelector
              label="Kelas penerima"
              classes={classes}
              selectedIds={uploadClassIds}
              onChange={setUploadClassIds}
            />

            <Field label="Pilih Bab">
              <select
                value={uploadChapterSelect}
                onChange={(e) => setUploadChapterSelect(e.target.value)}
                disabled={uploadClassIds.length === 0}
                required
              >
                {uploadClassIds.length === 0 ? (
                  <option value="">-- Pilih kelas penerima terlebih dahulu --</option>
                ) : (
                  <>
                    {uploadFilteredChapterGroups.map((grp) => (
                      <option key={grp.name} value={grp.name}>
                        {grp.name} ({grp.items.length} sub bab)
                      </option>
                    ))}
                    <option value={NEW_CHAPTER_VALUE}>+ Buat Bab Baru...</option>
                  </>
                )}
              </select>
              {uploadClassIds.length === 0 && (
                <small>
                  Centang minimal satu kelas di atas agar daftar Bab yang sesuai ditampilkan.
                </small>
              )}
            </Field>

            {uploadClassIds.length > 0 && uploadChapterSelect === NEW_CHAPTER_VALUE && (
              <Field label="Nama Bab Baru">
                <input
                  value={uploadNewChapter}
                  onChange={(e) => setUploadNewChapter(e.target.value)}
                  placeholder="Contoh: BAB 2 Teknologi Informasi dan Komunikasi"
                  autoFocus
                  required
                />
                <small>
                  Gunakan awalan konsisten seperti <b>BAB 1 ...</b>, <b>BAB 2 ...</b> agar urutan Bab otomatis rapi.
                </small>
              </Field>
            )}

            {uploadClassIds.length > 0 &&
              uploadChapterSelect !== NEW_CHAPTER_VALUE &&
              selectedUploadGroup && (
                <div className="sub-panel" style={{ marginBottom: '12px' }}>
                  <small style={{ display: 'block', fontWeight: 600, color: 'var(--text)' }}>
                    Sub bab yang sudah ada di Bab ini ({selectedUploadGroup.items.length}):
                  </small>
                  <small style={{ display: 'block', marginTop: '4px' }}>
                    {selectedUploadGroup.items.map((item) => item.title).join(' · ')}
                  </small>
                </div>
              )}

            <Field label="Berkas PDF Sub Bab (opsional jika ada video, maks. 10 MB)">
              <input
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => handleUploadFileChange(e.target.files?.[0] || null)}
              />
            </Field>

            <Field label="Tautan Video YouTube 16:9 (opsional)">
              <input
                type="url"
                value={uploadVideoUrl}
                onChange={(e) => setUploadVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... atau https://youtu.be/..."
              />
              {uploadVideoUrl.trim() && (
                extractYouTubeId(uploadVideoUrl) ? (
                  <div className="yt-preview-box">
                    <img
                      src={getYouTubeThumbUrl(extractYouTubeId(uploadVideoUrl)!)}
                      alt="Pratinjau video YouTube"
                    />
                    <span className="kkm-badge pass">✓ Tautan video valid</span>
                  </div>
                ) : (
                  <small style={{ color: '#b91c1c' }}>
                    Format tautan belum dikenali sebagai video YouTube.
                  </small>
                )
              )}
            </Field>

            <div className="form-row-grid">
              <Field label="Semester">
                <select
                  value={uploadSemester}
                  onChange={(e) => setUploadSemester(e.target.value as Semester)}
                >
                  <option value="ganjil">Ganjil</option>
                  <option value="genap">Genap</option>
                </select>
              </Field>
              <Field label="Tahun Ajaran">
                <input
                  value={uploadAcademicYear}
                  onChange={(e) => setUploadAcademicYear(e.target.value)}
                  placeholder="2026/2027"
                  required
                />
              </Field>
              <Field label="Pertemuan ke-">
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={uploadMeetingNumber}
                  onChange={(e) => setUploadMeetingNumber(Math.min(30, Math.max(1, Number(e.target.value) || 1)))}
                  required
                />
              </Field>
            </div>

            <label className="checkbox-inline-row">
              <input
                type="checkbox"
                checked={uploadUnlockOverride}
                onChange={(e) => setUploadUnlockOverride(e.target.checked)}
              />
              <span>Buka langsung untuk siswa (lewati gembok progres pertemuan)</span>
            </label>

            <Field label="Judul Sub Bab / Materi">
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Contoh: 03_C_Representasi_Data atau C. Representasi Data"
                required
              />
              <small>
                Otomatis terisi dari nama file PDF saat dipilih dan dapat Anda ubah sesuai urutan sub bab.
              </small>
            </Field>

            <Field label="Deskripsi Singkat Sub Bab (opsional)">
              <textarea
                rows={2}
                value={uploadDescription}
                onChange={(e) => setUploadDescription(e.target.value)}
                placeholder="Ringkasan poin pembahasan pada sub bab ini..."
              />
            </Field>

            <button className="primary full" disabled={busy}>
              {busy ? 'Mengunggah PDF...' : 'Unggah Sub Bab'}
            </button>
          </form>
        </Modal>
      )}

      {/* ==================== MODAL EDIT BAB & SUB BAB (GURU) ==================== */}
      {editTarget && profile.role === 'teacher' && (
        <Modal title="Edit Bab & Sub Bab Materi" onClose={() => closeOverlay('edit')}>
          <form onSubmit={handleSaveEdit}>
            <Field label="Bab Materi">
              <select
                value={editChapterSelect}
                onChange={(e) => setEditChapterSelect(e.target.value)}
              >
                {existingChapterNames.map((chName) => (
                  <option key={chName} value={chName}>
                    {chName}
                  </option>
                ))}
                <option value={NEW_CHAPTER_VALUE}>+ Tulis / Buat Nama Bab Baru...</option>
              </select>
            </Field>

            {editChapterSelect === NEW_CHAPTER_VALUE && (
              <Field label="Nama Bab">
                <input
                  value={editNewChapter}
                  onChange={(e) => setEditNewChapter(e.target.value)}
                  placeholder="Contoh: BAB 1 Berpikir Komputasional"
                  required
                />
              </Field>
            )}

            <Field label="Judul Sub Bab / Materi">
              <input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </Field>

            <ClassSelector
              label="Kelas penerima"
              classes={classes}
              selectedIds={editClassIds}
              onChange={setEditClassIds}
            />

            <Field label="Tautan Video YouTube 16:9 (opsional)">
              <input
                type="url"
                value={editVideoUrl}
                onChange={(e) => setEditVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... atau https://youtu.be/..."
              />
              {editVideoUrl.trim() && (
                extractYouTubeId(editVideoUrl) ? (
                  <div className="yt-preview-box">
                    <img
                      src={getYouTubeThumbUrl(extractYouTubeId(editVideoUrl)!)}
                      alt="Pratinjau video YouTube"
                    />
                    <span className="kkm-badge pass">✓ Tautan video valid</span>
                  </div>
                ) : (
                  <small style={{ color: '#b91c1c' }}>
                    Format tautan belum dikenali sebagai video YouTube.
                  </small>
                )
              )}
            </Field>

            <div className="form-row-grid">
              <Field label="Semester">
                <select
                  value={editSemester}
                  onChange={(e) => setEditSemester(e.target.value as Semester)}
                >
                  <option value="ganjil">Ganjil</option>
                  <option value="genap">Genap</option>
                </select>
              </Field>
              <Field label="Tahun Ajaran">
                <input
                  value={editAcademicYear}
                  onChange={(e) => setEditAcademicYear(e.target.value)}
                  placeholder="2026/2027"
                  required
                />
              </Field>
              <Field label="Pertemuan ke-">
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={editMeetingNumber}
                  onChange={(e) => setEditMeetingNumber(Math.min(30, Math.max(1, Number(e.target.value) || 1)))}
                  required
                />
              </Field>
            </div>

            <label className="checkbox-inline-row">
              <input
                type="checkbox"
                checked={editUnlockOverride}
                onChange={(e) => setEditUnlockOverride(e.target.checked)}
              />
              <span>Buka langsung untuk siswa (lewati gembok progres pertemuan)</span>
            </label>

            <Field label="Deskripsi Singkat Sub Bab">
              <textarea
                rows={2}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </Field>

            <button className="primary full" disabled={editBusy}>
              {editBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </form>
        </Modal>
      )}


      {/* ==================== MODAL REKAP MEMBACA (GURU) ==================== */}
      {summaryModal && profile.role === 'teacher' && (
        <ReadingSummaryModal
          material={summaryModal}
          summaries={selectedMaterialSummaries}
          studentDetails={studentDetails}
          filteredDetails={filteredDetails}
          statusFilter={summaryStatusFilter}
          loadingDetails={loadingDetails}
          detailsError={detailsError}
          onChangeStatusFilter={setSummaryStatusFilter}
          onExportCsv={exportReadingCsv}
          onRefresh={() => openReadingSummary(summaryModal, false)}
          onClose={() => closeOverlay('summary')}
        />
      )}

      {viewer && profile.role !== 'student' && (
        <Modal title={viewer.material.title} onClose={() => closeOverlay('viewer')}>
          <iframe className="pdf-viewer" src={viewer.url} />
          <a className="primary inline" href={viewer.url} target="_blank" rel="noopener noreferrer">
            Buka di tab baru
          </a>
        </Modal>
      )}

      {/* ==================== MODAL PILIHAN FORMAT (SANTRI: PDF vs VIDEO) ==================== */}
      {choiceModal && (
        <Modal title={choiceModal.title} onClose={() => setChoiceModal(null)}>
          <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: '13.5px' }}>
            Pilih cara belajar yang Anda inginkan untuk materi ini:
          </p>
          <div className="media-choice-grid">
            <button
              type="button"
              className="media-choice-card"
              onClick={() => {
                const target = choiceModal
                setChoiceModal(null)
                void view(target)
              }}
            >
              <span className="media-choice-icon" aria-hidden="true">📘</span>
              <b>Buka Buku PDF</b>
              <small>Baca modul lengkap dalam mode fokus</small>
            </button>
            <button
              type="button"
              className="media-choice-card video"
              onClick={() => {
                const target = choiceModal
                setChoiceModal(null)
                setVideoModal(target)
              }}
            >
              <span className="media-choice-icon" aria-hidden="true">▶</span>
              <b>Tonton Video</b>
              <small>Putar penjelasan YouTube langsung di portal</small>
            </button>
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Materi Sub Bab"
        message={`Hapus permanen sub bab "${deleteTarget?.title || ''}"?`}
        confirmText="Hapus Materi"
        danger
        onConfirm={async () => {
          const target = deleteTarget
          setDeleteTarget(null)
          if (!target) return
          try {
            await deleteMaterial(target)
            toastSuccess('Materi sub bab berhasil dihapus.')
            reload()
          } catch (err) {
            toastError(err instanceof Error ? err.message : 'Gagal menghapus materi.')
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  )
}
