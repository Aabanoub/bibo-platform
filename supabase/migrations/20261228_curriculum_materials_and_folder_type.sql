-- ============================================================================
-- Migration: Curriculum Materials Storage + Explicit Exam/Regular Folder Type
-- ============================================================================

ALTER TABLE public.task_folders
  ADD COLUMN IF NOT EXISTS folder_type TEXT NOT NULL DEFAULT 'exam'
  CHECK (folder_type IN ('exam', 'regular'));

CREATE TABLE IF NOT EXISTS public.curriculum_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  folder_id UUID NOT NULL REFERENCES public.task_folders(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'image', 'text')),
  mime_type TEXT NOT NULL,
  file_size INT NOT NULL DEFAULT 0,
  storage_path TEXT,
  extracted_text TEXT NOT NULL DEFAULT '',
  topics TEXT[] NOT NULL DEFAULT '{}'::text[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_curriculum_materials_user_folder
  ON public.curriculum_materials (user_id, folder_id, created_at DESC);

ALTER TABLE public.curriculum_materials ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'curriculum_materials' AND policyname = 'Users manage own curriculum materials'
  ) THEN
    CREATE POLICY "Users manage own curriculum materials"
      ON public.curriculum_materials
      FOR ALL
      USING ((select auth.uid()) = user_id)
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;
END $$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'curriculum-files',
  'curriculum-files',
  false,
  10485760,
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'text/plain'
  ]
)
ON CONFLICT (id) DO NOTHING;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Users read own curriculum files'
  ) THEN
    CREATE POLICY "Users read own curriculum files"
      ON storage.objects FOR SELECT
      USING (
        bucket_id = 'curriculum-files'
        AND (storage.foldername(name))[1] = (select auth.uid())::text
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Users upload own curriculum files'
  ) THEN
    CREATE POLICY "Users upload own curriculum files"
      ON storage.objects FOR INSERT
      WITH CHECK (
        bucket_id = 'curriculum-files'
        AND (storage.foldername(name))[1] = (select auth.uid())::text
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Users delete own curriculum files'
  ) THEN
    CREATE POLICY "Users delete own curriculum files"
      ON storage.objects FOR DELETE
      USING (
        bucket_id = 'curriculum-files'
        AND (storage.foldername(name))[1] = (select auth.uid())::text
      );
  END IF;
END $$;
