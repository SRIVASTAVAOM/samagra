-- =====================================================================
-- 031: Students — Admission documents and enquiry link
--
-- * student_documents: optional files attached at admission (birth
--   certificate, TC, Aadhaar, photo, ...). Stored in the database (BYTEA,
--   max 5 MB each, checked by the API) because no external file storage is
--   configured for this deployment.
-- * admission_enquiries.admitted_student_id: the student created from an
--   enquiry, so one enquiry cannot be admitted twice.
-- =====================================================================

CREATE TABLE IF NOT EXISTS student_documents (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id     UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id    UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  doc_type      VARCHAR(40) NOT NULL,
  file_name     VARCHAR(200) NOT NULL,
  mime_type     VARCHAR(100) NOT NULL,
  size_bytes    INTEGER NOT NULL,
  content       BYTEA NOT NULL,
  uploaded_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_student_documents_student ON student_documents (student_id);

ALTER TABLE admission_enquiries
  ADD COLUMN IF NOT EXISTS admitted_student_id UUID REFERENCES student_profiles(id) ON DELETE SET NULL;
