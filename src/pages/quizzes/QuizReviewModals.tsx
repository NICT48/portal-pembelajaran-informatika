import { useMemo, useState } from 'react'
import type { Quiz, QuizAttempt, QuizQuestion } from '../../lib/quizzes'
import { date } from '../../lib/format'
import { Empty, Modal } from '../../components/UI'
import { OPTION_LETTERS, downloadAttemptsCsv } from './quizHelpers'

export function QuizPreviewModal({
  quiz,
  questions,
  loading,
  onClose,
}: {
  quiz: Quiz
  questions: QuizQuestion[]
  loading: boolean
  onClose: () => void
}) {
  return (
    <Modal title={`Pratinjau Soal — ${quiz.title}`} onClose={onClose}>
      {loading ? (
        <p>Memuat butir soal...</p>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            maxHeight: '460px',
            overflowY: 'auto',
          }}
        >
          {questions.map((q, idx) => (
            <div key={q.id} className="sub-panel" style={{ marginBottom: 0 }}>
              <b>
                {idx + 1}. {q.question_text}
              </b>
              <ul style={{ margin: '8px 0 0', paddingLeft: '18px' }}>
                {q.options.map((opt, oIdx) => (
                  <li
                    key={oIdx}
                    style={{
                      fontWeight: oIdx === q.correct_index ? 700 : 400,
                      color: oIdx === q.correct_index ? '#0f766e' : undefined,
                    }}
                  >
                    {OPTION_LETTERS[oIdx]}. {opt} {oIdx === q.correct_index ? '✓ (Kunci)' : ''}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

export function QuizResultsModal({
  quiz,
  attempts,
  questions,
  loading,
  classMap,
  onClose,
}: {
  quiz: Quiz
  attempts: QuizAttempt[]
  questions: QuizQuestion[]
  loading: boolean
  classMap: Map<string, string>
  onClose: () => void
}) {
  const [tab, setTab] = useState<'scores' | 'analysis'>('scores')

  const itemStats = useMemo(() => {
    if (attempts.length === 0 || questions.length === 0) return []
    const raw = questions.map((q, idx) => {
      let correct = 0
      let wrong = 0
      for (const a of attempts) {
        if (a.answers?.[q.id] === q.correct_index) {
          correct += 1
        } else {
          wrong += 1
        }
      }
      const total = attempts.length
      const pct = Math.round((correct / total) * 100)
      return {
        id: q.id,
        number: idx + 1,
        text: q.question_text,
        correct,
        wrong,
        total,
        pct,
      }
    })

    // Tandai 3 soal dengan jumlah salah terbanyak (> 0)
    const topWrongIds = new Set(
      [...raw]
        .filter((item) => item.wrong > 0)
        .sort((a, b) => b.wrong - a.wrong || a.pct - b.pct)
        .slice(0, 3)
        .map((item) => item.id)
    )

    return raw.map((item) => ({
      ...item,
      isMostMissed: topWrongIds.has(item.id),
    }))
  }, [attempts, questions])

  return (
    <Modal title={`Rekap Nilai — ${quiz.title}`} onClose={onClose}>
      {loading ? (
        <p>Memuat hasil pengerjaan santri...</p>
      ) : attempts.length === 0 ? (
        <Empty text="Belum ada santri yang mengerjakan kuis ini." />
      ) : (
        <>
          <div className="tabs" style={{ marginBottom: '12px' }}>
            <button
              type="button"
              className={tab === 'scores' ? 'active' : ''}
              onClick={() => setTab('scores')}
            >
              Skor Santri ({attempts.length})
            </button>
            <button
              type="button"
              className={tab === 'analysis' ? 'active' : ''}
              onClick={() => setTab('analysis')}
            >
              Analisis Butir Soal ({questions.length})
            </button>
          </div>

          {tab === 'scores' ? (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginBottom: '12px',
                }}
              >
                <small style={{ color: 'var(--text-muted)' }}>
                  Peserta: <b>{attempts.length} santri</b> · Rata-rata:{' '}
                  <b>
                    {(attempts.reduce((sum, a) => sum + a.score, 0) / attempts.length).toFixed(1)}
                  </b>
                </small>
                <button
                  type="button"
                  onClick={() => downloadAttemptsCsv(quiz, attempts, classMap)}
                >
                  📥 Unduh Nilai (.CSV)
                </button>
              </div>
              <div className="table-wrap" style={{ maxHeight: '360px', overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Nama Santri</th>
                      <th>Benar</th>
                      <th>Skor</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attempts.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <b>{a.profiles?.full_name || '-'}</b>
                        </td>
                        <td>
                          {a.correct_count}/{a.total_questions}
                        </td>
                        <td>
                          <b>{a.score}</b>
                        </td>
                        <td>
                          <span
                            className={`status ${
                              a.score >= quiz.passing_score ? 'graded' : 'pending'
                            }`}
                          >
                            {a.score >= quiz.passing_score ? 'Lulus' : 'Remedial'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : itemStats.length === 0 ? (
            <Empty text="Data butir soal belum tersedia untuk dianalisis." />
          ) : (
            <div className="item-analysis">
              {itemStats.some((s) => s.isMostMissed) && (
                <p className="item-analysis-hint">
                  Soal bertanda <b>Perlu Diulas</b> adalah hingga 3 nomor yang paling sering dijawab
                  salah oleh kelas.
                </p>
              )}
              {itemStats.map((item) => {
                const tone = item.pct >= 75 ? 'good' : item.pct >= 50 ? 'mid' : 'low'
                return (
                  <div
                    key={item.id}
                    className={`item-analysis-row ${item.isMostMissed ? 'most-missed' : ''}`}
                  >
                    <div className="item-analysis-head">
                      <div>
                        <b>No. {item.number}</b>
                        {item.isMostMissed && (
                          <span className="kkm-badge fail" style={{ marginLeft: '8px' }}>
                            Perlu Diulas
                          </span>
                        )}
                      </div>
                      <span className="item-analysis-pct">
                        <b>{item.pct}% benar</b> ({item.correct}/{item.total})
                      </span>
                    </div>
                    <p className="item-analysis-text">{item.text}</p>
                    <div className="mini-progress">
                      <span className={tone} style={{ width: `${item.pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

export function StudentQuizReviewModal({
  quiz,
  attempt,
  questions,
  onClose,
}: {
  quiz: Quiz
  attempt: QuizAttempt
  questions: QuizQuestion[]
  onClose: () => void
}) {
  return (
    <Modal title={`Hasil Kuis — ${quiz.title}`} onClose={onClose}>
      <div
        className={`quiz-score-banner ${attempt.score >= quiz.passing_score ? 'pass' : 'remedial'}`}
      >
        <small>Skor Akhir Anda</small>
        <h2>{attempt.score}</h2>
        <p>
          Benar <b>{attempt.correct_count}</b> dari <b>{attempt.total_questions}</b> soal ·{' '}
          <b>
            {attempt.score >= quiz.passing_score
              ? 'Lulus KKM ✓'
              : `Belum Mencapai KKM (${quiz.passing_score})`}
          </b>
        </p>
      </div>

      {questions.length === 0 ? (
        <Empty
          text={
            quiz.due_at && Date.now() <= new Date(quiz.due_at).getTime()
              ? `Pembahasan dan kunci jawaban baru dapat dilihat setelah tenggat waktu kuis berakhir pada ${date(quiz.due_at)}.`
              : 'Detail soal pembahasan belum tersedia.'
          }
        />
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            maxHeight: '340px',
            overflowY: 'auto',
          }}
        >
          {questions.map((q, idx) => {
            const chosen = attempt.answers[q.id]
            const isRight = chosen === q.correct_index
            return (
              <div key={q.id} className={`quiz-review-item ${isRight ? 'right' : 'wrong'}`}>
                <b>
                  {idx + 1}. {q.question_text}
                </b>
                <p style={{ margin: '4px 0 0' }}>
                  Jawaban Anda:{' '}
                  <b>
                    {typeof chosen === 'number'
                      ? `${OPTION_LETTERS[chosen]}. ${q.options[chosen]}`
                      : 'Tidak dijawab'}
                  </b>{' '}
                  {isRight ? '✓' : '✗'}
                </p>
                {!isRight && (
                  <p style={{ margin: '2px 0 0', fontWeight: 600 }}>
                    Kunci Jawaban:{' '}
                    <b>
                      {OPTION_LETTERS[q.correct_index]}. {q.options[q.correct_index]}
                    </b>
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
