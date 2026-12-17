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
  loading,
  classMap,
  onClose,
}: {
  quiz: Quiz
  attempts: QuizAttempt[]
  loading: boolean
  classMap: Map<string, string>
  onClose: () => void
}) {
  return (
    <Modal title={`Rekap Nilai — ${quiz.title}`} onClose={onClose}>
      {loading ? (
        <p>Memuat hasil pengerjaan santri...</p>
      ) : attempts.length === 0 ? (
        <Empty text="Belum ada santri yang mengerjakan kuis ini." />
      ) : (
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
            <small style={{ color: '#475569' }}>
              Peserta: <b>{attempts.length} santri</b> · Rata-rata:{' '}
              <b>
                {(attempts.reduce((sum, a) => sum + a.score, 0) / attempts.length).toFixed(1)}
              </b>
            </small>
            <button type="button" onClick={() => downloadAttemptsCsv(quiz, attempts, classMap)}>
              📥 Unduh Nilai (.CSV)
            </button>
          </div>
          <div className="table-wrap" style={{ maxHeight: '380px', overflowY: 'auto' }}>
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
                        className={`status ${a.score >= quiz.passing_score ? 'graded' : 'pending'}`}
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
      <div className={`quiz-score-banner ${attempt.score >= quiz.passing_score ? 'pass' : 'remedial'}`}>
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
