-- ============================================================================
-- AynurMath — Tam Supabase (PostgreSQL) Sxemi + Bütün Browser RPC Funksiyaları
-- Bu skripti Supabase → SQL Editor bölməsinə yapışdırıb Run edin.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. ENUM TİPLƏRİ
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('teacher', 'parent', 'student');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE grace_unit AS ENUM (
    'salise', 'saniye', 'deqiqe', 'saat', 'gun',
    'hefte', 'ay', 'il', 'esr', 'minillik'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM ('paid', 'pending', 'due', 'overdue', 'none');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_method AS ENUM ('m10', 'card', 'cash');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_submission_status AS ENUM ('pending', 'approved', 'rejected', 'marked_paid');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE exam_share_mode AS ENUM ('all', 'individual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE exam_audience AS ENUM ('parent_only', 'parent_and_student');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE notification_type AS ENUM (
    'payment_due', 'payment_approved', 'payment_rejected',
    'account_locked', 'exam', 'schedule', 'message', 'system'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE message_kind AS ENUM ('text', 'sticker', 'voice');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 2. CƏDVƏLLƏR
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY DEFAULT ('usr_' || encode(gen_random_bytes(8), 'hex')),
  role user_role NOT NULL,
  username TEXT NOT NULL CHECK (char_length(username) BETWEEN 2 AND 32 AND username !~ '\s'),
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '' CHECK (phone = '' OR phone ~ '^\d{2}-\d{3}-\d{2}-\d{2}$'),
  avatar_url TEXT NOT NULL DEFAULT '/assets/aistudio/image_b5ffa73d_afc500d2.jpg',
  password_salt TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  first_login_available BOOLEAN NOT NULL DEFAULT TRUE,

  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_username_changed BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_email_added BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_phone_added BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_password_changed BOOLEAN NOT NULL DEFAULT FALSE,

  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  lock_reason TEXT NOT NULL DEFAULT '',
  locked_at TIMESTAMPTZ NULL,

  custom_price NUMERIC(10, 2) NULL CHECK (custom_price IS NULL OR custom_price >= 0),
  custom_due_day INTEGER NULL CHECK (custom_due_day IS NULL OR custom_due_day BETWEEN 1 AND 31),
  custom_due_date DATE NULL,
  payment_status payment_status NOT NULL DEFAULT 'none',
  last_paid_at TIMESTAMPTZ NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON public.users (LOWER(username));
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON public.users (LOWER(email)) WHERE email <> '';
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users (role);
CREATE INDEX IF NOT EXISTS idx_users_phone ON public.users (phone) WHERE phone <> '';

CREATE TABLE IF NOT EXISTS public.parent_students (
  parent_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (parent_id, student_id),
  CHECK (parent_id <> student_id)
);

CREATE INDEX IF NOT EXISTS idx_parent_students_student ON public.parent_students (student_id);

CREATE TABLE IF NOT EXISTS public.sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  keep_signed_in BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON public.sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON public.sessions (expires_at);

CREATE TABLE IF NOT EXISTS public.otp_codes (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  keep_signed_in BOOLEAN NOT NULL DEFAULT TRUE,
  time_label TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_otp_codes_user ON public.otp_codes (user_id);
CREATE INDEX IF NOT EXISTS idx_otp_codes_expires ON public.otp_codes (expires_at);

CREATE TABLE IF NOT EXISTS public.app_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  m10_number TEXT NOT NULL DEFAULT '60-579-65-91',
  card_number TEXT NOT NULL DEFAULT '4169 7388 1234 5678',
  teacher_phone TEXT NOT NULL DEFAULT '60-579-65-91',
  wchat_handle TEXT NOT NULL DEFAULT 'MV_TOFİQ',
  standard_price NUMERIC(10, 2) NOT NULL DEFAULT 80 CHECK (standard_price >= 0),
  standard_due_day INTEGER NOT NULL DEFAULT 1 CHECK (standard_due_day BETWEEN 1 AND 31),
  standard_due_date DATE NOT NULL DEFAULT CURRENT_DATE,
  grace_amount NUMERIC(10, 2) NOT NULL DEFAULT 3 CHECK (grace_amount >= 0),
  grace_unit grace_unit NOT NULL DEFAULT 'gun',
  day_label_mode TEXT NOT NULL DEFAULT 'names' CHECK (day_label_mode IN ('names', 'numbers')),
  standard_lesson_duration_min INTEGER NULL CHECK (standard_lesson_duration_min IS NULL OR standard_lesson_duration_min BETWEEN 5 AND 600),
  first_login_reset_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.study_groups (
  id TEXT PRIMARY KEY DEFAULT ('grp_' || encode(gen_random_bytes(6), 'hex')),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NULL CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 5 AND 600),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.group_students (
  group_id TEXT NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, student_id)
);

CREATE TABLE IF NOT EXISTS public.group_parents (
  group_id TEXT NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
  parent_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, parent_id)
);

CREATE TABLE IF NOT EXISTS public.schedules (
  id TEXT PRIMARY KEY DEFAULT ('sch_' || encode(gen_random_bytes(6), 'hex')),
  group_id TEXT NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
  day_of_week TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  room TEXT NOT NULL DEFAULT '',
  is_extra BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Safe migrations for existing Supabase projects
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS otp_send_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS otp_send_window_start TIMESTAMPTZ NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS class_grade TEXT NOT NULL DEFAULT '';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS day_label_mode TEXT NOT NULL DEFAULT 'names';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS standard_lesson_duration_min INTEGER NULL;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS reference_day_key TEXT NULL;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS reference_day_set_at TIMESTAMPTZ NULL;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS auto_reset_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS auto_reset_day TEXT NULL;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS auto_reset_time TEXT NULL;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS last_auto_reset_at TIMESTAMPTZ NULL;
ALTER TABLE public.study_groups ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NULL;
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS is_extra BOOLEAN NOT NULL DEFAULT FALSE;

-- Convert legacy TIME columns on schedules to TEXT (HH:MM) so duration/schedule inserts never fail
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'schedules'
      AND column_name = 'start_time' AND data_type <> 'text'
  ) THEN
    ALTER TABLE public.schedules
      ALTER COLUMN start_time TYPE TEXT USING left(start_time::text, 5);
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'schedules'
      AND column_name = 'end_time' AND data_type <> 'text'
  ) THEN
    ALTER TABLE public.schedules
      ALTER COLUMN end_time TYPE TEXT USING left(end_time::text, 5);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.lesson_completions (
  schedule_id TEXT PRIMARY KEY REFERENCES public.schedules(id) ON DELETE CASCADE,
  completed_at TIMESTAMPTZ NULL DEFAULT now(),
  student_ratings JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_schedules_group ON public.schedules (group_id);

CREATE TABLE IF NOT EXISTS public.schedule_students (
  schedule_id TEXT NOT NULL REFERENCES public.schedules(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  PRIMARY KEY (schedule_id, student_id)
);

CREATE TABLE IF NOT EXISTS public.exams (
  id TEXT PRIMARY KEY DEFAULT ('exm_' || encode(gen_random_bytes(6), 'hex')),
  title TEXT NOT NULL,
  group_id TEXT NULL REFERENCES public.study_groups(id) ON DELETE SET NULL,
  total_questions INTEGER NOT NULL CHECK (total_questions > 0),
  share_mode exam_share_mode NOT NULL DEFAULT 'individual',
  audience exam_audience NOT NULL DEFAULT 'parent_and_student',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS public.exam_results (
  id BIGSERIAL PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id TEXT NULL REFERENCES public.users(id) ON DELETE SET NULL,
  student_name TEXT NOT NULL,
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  score_text TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_exam_results_exam ON public.exam_results (exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_results_student ON public.exam_results (student_id);

CREATE TABLE IF NOT EXISTS public.payments (
  id TEXT PRIMARY KEY DEFAULT ('pay_' || encode(gen_random_bytes(6), 'hex')),
  parent_id TEXT NULL REFERENCES public.users(id) ON DELETE SET NULL,
  parent_username TEXT NOT NULL,
  parent_full_name TEXT NOT NULL,
  student_full_name TEXT NOT NULL,
  method payment_method NOT NULL,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  last_four_digits TEXT NOT NULL DEFAULT '' CHECK (last_four_digits = '' OR last_four_digits ~ '^\d{4}$'),
  status payment_submission_status NOT NULL DEFAULT 'pending',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_parent ON public.payments (parent_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments (status);

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY DEFAULT ('ntf_' || encode(gen_random_bytes(6), 'hex')),
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  type notification_type NOT NULL DEFAULT 'system',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications (user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id TEXT PRIMARY KEY DEFAULT ('msg_' || encode(gen_random_bytes(6), 'hex')),
  conversation_user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  sender_id TEXT NULL REFERENCES public.users(id) ON DELETE SET NULL,
  sender_role user_role NOT NULL,
  sender_name TEXT NOT NULL,
  kind message_kind NOT NULL DEFAULT 'text',
  text TEXT NOT NULL DEFAULT '',
  sticker_id TEXT NULL,
  audio_url TEXT NULL,
  audio_duration_sec NUMERIC(8, 2) NULL,
  read_by_teacher BOOLEAN NOT NULL DEFAULT FALSE,
  read_by_user BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_conv ON public.chat_messages (conversation_user_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 3. KÖMƏKÇİ FUNKSİYALAR VƏ TRIGGER-LƏR
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_settings_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_max_three_students()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_parent_role user_role;
  v_student_role user_role;
  v_count INTEGER;
BEGIN
  SELECT role INTO v_parent_role FROM public.users WHERE id = NEW.parent_id;
  SELECT role INTO v_student_role FROM public.users WHERE id = NEW.student_id;
  IF v_parent_role IS DISTINCT FROM 'parent' THEN
    RAISE EXCEPTION 'parent_id yalnız valideyn hesabı ola bilər.';
  END IF;
  IF v_student_role IS DISTINCT FROM 'student' THEN
    RAISE EXCEPTION 'student_id yalnız şagird hesabı ola bilər.';
  END IF;
  SELECT COUNT(*) INTO v_count
  FROM public.parent_students
  WHERE parent_id = NEW.parent_id AND student_id <> NEW.student_id;
  IF v_count >= 3 THEN
    RAISE EXCEPTION 'Bir valideyn hesabına maksimum 3 şagird bağlamaq olar.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_parent_students_limit ON public.parent_students;
CREATE TRIGGER trg_parent_students_limit
  BEFORE INSERT OR UPDATE ON public.parent_students
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_three_students();

CREATE OR REPLACE FUNCTION public.sync_user_denormalized_names()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_new_display TEXT;
BEGIN
  IF NEW.username IS DISTINCT FROM OLD.username OR NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    v_new_display := COALESCE(NULLIF(NEW.full_name, ''), NEW.username);
    UPDATE public.payments
    SET
      parent_username = NEW.username,
      parent_full_name = CASE
        WHEN parent_full_name = '' OR parent_full_name = OLD.full_name OR parent_full_name = OLD.username
        THEN v_new_display ELSE parent_full_name
      END
    WHERE parent_id = NEW.id;
    UPDATE public.exam_results SET student_name = v_new_display WHERE student_id = NEW.id;
    UPDATE public.chat_messages SET sender_name = v_new_display WHERE sender_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_sync_names ON public.users;
CREATE TRIGGER trg_users_sync_names
  AFTER UPDATE OF username, full_name ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_user_denormalized_names();

CREATE OR REPLACE FUNCTION public.grace_period_to_interval(p_amount NUMERIC, p_unit grace_unit)
RETURNS INTERVAL LANGUAGE sql IMMUTABLE AS $$
  SELECT make_interval(secs => GREATEST(0, COALESCE(p_amount, 0)) *
    CASE p_unit
      WHEN 'salise'   THEN 1.0 / 60.0
      WHEN 'saniye'   THEN 1.0
      WHEN 'deqiqe'   THEN 60.0
      WHEN 'saat'     THEN 3600.0
      WHEN 'gun'      THEN 86400.0
      WHEN 'hefte'    THEN 604800.0
      WHEN 'ay'       THEN 2592000.0
      WHEN 'il'       THEN 31536000.0
      WHEN 'esr'      THEN 3153600000.0
      WHEN 'minillik' THEN 31536000000.0
      ELSE 86400.0
    END
  );
$$;

CREATE OR REPLACE FUNCTION public.current_month_due_date(p_due_day INTEGER)
RETURNS DATE LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_first_day DATE := date_trunc('month', CURRENT_DATE)::DATE;
  v_last_day INTEGER := EXTRACT(DAY FROM (v_first_day + INTERVAL '1 month - 1 day'))::INTEGER;
  v_clamped INTEGER := GREATEST(1, LEAST(v_last_day, COALESCE(p_due_day, 1)));
BEGIN
  RETURN (v_first_day + (v_clamped - 1))::DATE;
END;
$$;

CREATE OR REPLACE FUNCTION public.format_phone_az(p_raw TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_digits TEXT := left(regexp_replace(COALESCE(p_raw, ''), '\D', '', 'g'), 9);
  v_out TEXT := '';
BEGIN
  IF length(v_digits) > 0 THEN v_out := substr(v_digits, 1, 2); END IF;
  IF length(v_digits) > 2 THEN v_out := v_out || '-' || substr(v_digits, 3, 3); END IF;
  IF length(v_digits) > 5 THEN v_out := v_out || '-' || substr(v_digits, 6, 2); END IF;
  IF length(v_digits) > 7 THEN v_out := v_out || '-' || substr(v_digits, 8, 2); END IF;
  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.hash_token_sha256(p_token TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = public, extensions AS $$
  SELECT encode(digest(COALESCE(p_token, ''), 'sha256'), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.check_password(p_password TEXT, p_stored_hash TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE SET search_path = public, extensions AS $$
  SELECT p_stored_hash IS NOT NULL AND p_stored_hash <> '' AND crypt(COALESCE(p_password, ''), p_stored_hash) = p_stored_hash;
$$;

CREATE OR REPLACE FUNCTION public.create_session_for_user(p_user_id TEXT, p_keep_signed_in BOOLEAN DEFAULT TRUE)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_token TEXT := encode(gen_random_bytes(32), 'hex');
  v_hash TEXT := public.hash_token_sha256(v_token);
  v_exp TIMESTAMPTZ := now() + INTERVAL '365 days';
BEGIN
  DELETE FROM public.sessions WHERE expires_at <= now();
  INSERT INTO public.sessions (token_hash, user_id, keep_signed_in, expires_at)
  VALUES (v_hash, p_user_id, TRUE, v_exp);
  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.require_session_user(p_token TEXT)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_user public.users%ROWTYPE;
BEGIN
  IF p_token IS NULL OR trim(p_token) = '' THEN
    RAISE EXCEPTION 'Giriş tələb olunur.';
  END IF;
  SELECT u.* INTO v_user
  FROM public.sessions s
  JOIN public.users u ON u.id = s.user_id
  WHERE s.token_hash = public.hash_token_sha256(p_token)
    AND s.expires_at > now()
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sessiya bitmişdir. Yenidən daxil olun.';
  END IF;
  RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.push_notification(
  p_user_id TEXT,
  p_title TEXT,
  p_body TEXT,
  p_type notification_type DEFAULT 'system'
)
RETURNS VOID LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO public.notifications (user_id, title, body, type)
  VALUES (p_user_id, p_title, p_body, p_type);
$$;

CREATE OR REPLACE FUNCTION public.evaluate_payment_locks()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_settings public.app_settings%ROWTYPE;
  v_grace INTERVAL;
  v_locked_count INTEGER := 0;
  v_parent RECORD;
  v_due_date DATE;
  v_grace_end TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;
  IF NOT FOUND THEN RETURN 0; END IF;
  v_grace := public.grace_period_to_interval(v_settings.grace_amount, v_settings.grace_unit);

  FOR v_parent IN SELECT * FROM public.users WHERE role = 'parent' LOOP
    v_due_date := public.current_month_due_date(COALESCE(v_parent.custom_due_day, v_settings.standard_due_day));
    v_grace_end := (v_due_date::TIMESTAMPTZ) + v_grace;

    IF v_parent.last_paid_at IS NOT NULL
       AND date_trunc('month', v_parent.last_paid_at) = date_trunc('month', now()) THEN
      CONTINUE;
    END IF;

    IF v_parent.payment_status IN ('due', 'overdue') AND now() >= v_grace_end THEN
      IF NOT v_parent.is_locked THEN
        UPDATE public.users
        SET
          payment_status = 'overdue',
          is_locked = TRUE,
          lock_reason = 'Ödəniş müddəti bitdiyi üçün hesab avtomatik bağlandı.',
          locked_at = now()
        WHERE id = v_parent.id;
        PERFORM public.push_notification(
          v_parent.id,
          'Hesab bağlandı',
          'Ödəniş müddəti bitdiyi üçün hesabınız müvəqqəti bağlandı. Zəhmət olmasa ödəniş edin.',
          'account_locked'
        );
        v_locked_count := v_locked_count + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN v_locked_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.public_user_json(u public.users)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT jsonb_build_object(
    'id', u.id,
    'role', u.role,
    'username', u.username,
    'fullName', u.full_name,
    'email', u.email,
    'phone', u.phone,
    'avatarUrl', u.avatar_url,
    'firstLoginAvailable', u.first_login_available,
    'linkedStudentIds', COALESCE((SELECT jsonb_agg(ps.student_id) FROM public.parent_students ps WHERE ps.parent_id = u.id), '[]'::jsonb),
    'linkedParentIds', COALESCE((SELECT jsonb_agg(ps.parent_id) FROM public.parent_students ps WHERE ps.student_id = u.id), '[]'::jsonb),
    'groupIds', COALESCE((
      SELECT jsonb_agg(DISTINCT gid) FROM (
        SELECT gs.group_id AS gid FROM public.group_students gs WHERE gs.student_id = u.id
        UNION
        SELECT gp.group_id AS gid FROM public.group_parents gp WHERE gp.parent_id = u.id
      ) gids
    ), '[]'::jsonb),
    'onboarding', jsonb_build_object(
      'completed', u.onboarding_completed,
      'usernameChanged', u.onboarding_username_changed,
      'emailAdded', u.onboarding_email_added,
      'phoneAdded', u.onboarding_phone_added,
      'passwordChanged', u.onboarding_password_changed
    ),
    'isLocked', u.is_locked,
    'lockReason', u.lock_reason,
    'lockedAt', u.locked_at,
    'customPrice', CASE WHEN u.custom_price IS NULL THEN NULL ELSE u.custom_price::float8 END,
    'customDueDay', u.custom_due_day,
    'customDueDate', u.custom_due_date,
    'classGrade', COALESCE(u.class_grade, ''),
    'paymentStatus', u.payment_status,
    'lastPaidAt', u.last_paid_at,
    'createdAt', u.created_at,
    'updatedAt', u.updated_at
  );
$$;

CREATE OR REPLACE FUNCTION public.build_bootstrap_json(p_user_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_user public.users%ROWTYPE;
  v_teacher public.users%ROWTYPE;
  v_settings public.app_settings%ROWTYPE;
  v_users JSONB;
  v_groups JSONB;
  v_schedules JSONB;
  v_exams JSONB;
  v_payments JSONB;
  v_notifications JSONB;
  v_messages JSONB;
  v_payment_summary JSONB := NULL;
  v_due_day INTEGER;
  v_due_date DATE;
  v_grace_end TIMESTAMPTZ;
  v_is_paid_this_month BOOLEAN;
  v_status TEXT;
  v_student_ids TEXT[];
BEGIN
  PERFORM public.evaluate_payment_locks();

  SELECT * INTO v_user FROM public.users WHERE id = p_user_id;
  SELECT * INTO v_teacher FROM public.users WHERE role = 'teacher' ORDER BY created_at ASC LIMIT 1;
  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;

  -- Users list scoped by role
  IF v_user.role = 'teacher' THEN
    SELECT COALESCE(jsonb_agg(public.public_user_json(u) ORDER BY u.created_at ASC), '[]'::jsonb)
    INTO v_users FROM public.users u;
  ELSIF v_user.role = 'parent' THEN
    SELECT COALESCE(jsonb_agg(public.public_user_json(u) ORDER BY u.created_at ASC), '[]'::jsonb)
    INTO v_users FROM public.users u
    WHERE u.id = v_user.id
       OR u.id IN (SELECT student_id FROM public.parent_students WHERE parent_id = v_user.id);
  ELSE
    SELECT COALESCE(jsonb_agg(public.public_user_json(u) ORDER BY u.created_at ASC), '[]'::jsonb)
    INTO v_users FROM public.users u
    WHERE u.id = v_user.id
       OR u.id IN (SELECT parent_id FROM public.parent_students WHERE student_id = v_user.id);
  END IF;

  -- Relevant student IDs for schedules/exams
  IF v_user.role = 'parent' THEN
    SELECT COALESCE(array_agg(student_id), ARRAY[]::TEXT[]) INTO v_student_ids
    FROM public.parent_students WHERE parent_id = v_user.id;
  ELSIF v_user.role = 'student' THEN
    v_student_ids := ARRAY[v_user.id];
  ELSE
    v_student_ids := ARRAY[]::TEXT[];
  END IF;

  -- Groups
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', g.id,
    'name', g.name,
    'description', g.description,
    'studentIds', COALESCE((SELECT jsonb_agg(gs.student_id) FROM public.group_students gs WHERE gs.group_id = g.id), '[]'::jsonb),
    'parentIds', COALESCE((SELECT jsonb_agg(gp.parent_id) FROM public.group_parents gp WHERE gp.group_id = g.id), '[]'::jsonb),
    'durationMinutes', g.duration_minutes,
    'createdAt', g.created_at
  ) ORDER BY g.created_at ASC), '[]'::jsonb)
  INTO v_groups FROM public.study_groups g;

  -- Schedules
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'groupId', s.group_id,
    'dayOfWeek', s.day_of_week,
    'startTime', left(s.start_time::text, 5),
    'endTime', left(s.end_time::text, 5),
    'topic', s.topic,
    'room', s.room,
    'isExtra', COALESCE(s.is_extra, FALSE),
    'studentIds', COALESCE((SELECT jsonb_agg(ss.student_id) FROM public.schedule_students ss WHERE ss.schedule_id = s.id), '[]'::jsonb),
    'createdAt', s.created_at
  ) ORDER BY s.created_at ASC), '[]'::jsonb)
  INTO v_schedules FROM public.schedules s;

  -- Exams scoped by role, audience & share_mode
  SELECT COALESCE(jsonb_agg(exam_obj ORDER BY exam_created DESC), '[]'::jsonb)
  INTO v_exams
  FROM (
    SELECT
      e.created_at AS exam_created,
      jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'groupId', COALESCE(e.group_id, ''),
        'totalQuestions', e.total_questions,
        'shareMode', e.share_mode,
        'audience', e.audience,
        'createdAt', e.created_at,
        'publishedAt', e.published_at,
        'results', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'studentId', r.student_id,
            'studentName', r.student_name,
            'correctCount', r.correct_count,
            'scoreText', r.score_text,
            'note', r.note
          ) ORDER BY r.id ASC)
          FROM public.exam_results r
          WHERE r.exam_id = e.id
            AND (
              v_user.role = 'teacher'
              OR e.share_mode = 'all'
              OR r.student_id = ANY(v_student_ids)
            )
        ), '[]'::jsonb)
      ) AS exam_obj
    FROM public.exams e
    WHERE v_user.role = 'teacher'
       OR (v_user.role = 'parent')
       OR (v_user.role = 'student' AND e.audience = 'parent_and_student')
  ) sub;

  -- Payments
  IF v_user.role = 'teacher' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', p.id, 'parentId', p.parent_id, 'parentUsername', p.parent_username,
      'parentFullName', p.parent_full_name, 'studentFullName', p.student_full_name,
      'method', p.method, 'amount', p.amount::float8, 'lastFourDigits', p.last_four_digits,
      'status', p.status, 'note', p.note, 'createdAt', p.created_at, 'reviewedAt', p.reviewed_at
    ) ORDER BY p.created_at DESC), '[]'::jsonb)
    INTO v_payments FROM public.payments p;
  ELSIF v_user.role = 'parent' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', p.id, 'parentId', p.parent_id, 'parentUsername', p.parent_username,
      'parentFullName', p.parent_full_name, 'studentFullName', p.student_full_name,
      'method', p.method, 'amount', p.amount::float8, 'lastFourDigits', p.last_four_digits,
      'status', p.status, 'note', p.note, 'createdAt', p.created_at, 'reviewedAt', p.reviewed_at
    ) ORDER BY p.created_at DESC), '[]'::jsonb)
    INTO v_payments FROM public.payments p WHERE p.parent_id = v_user.id;
  ELSE
    v_payments := '[]'::jsonb;
  END IF;

  -- Notifications
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', n.id, 'userId', n.user_id, 'title', n.title, 'body', n.body,
    'type', n.type, 'read', n.is_read, 'createdAt', n.created_at
  ) ORDER BY n.created_at DESC), '[]'::jsonb)
  INTO v_notifications FROM public.notifications n WHERE n.user_id = v_user.id;

  -- Messages
  IF v_user.role = 'teacher' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', m.id, 'conversationUserId', m.conversation_user_id, 'senderId', m.sender_id,
      'senderRole', m.sender_role, 'senderName', m.sender_name, 'kind', m.kind,
      'text', m.text, 'stickerId', m.sticker_id, 'audioUrl', m.audio_url,
      'audioDurationSec', CASE WHEN m.audio_duration_sec IS NULL THEN NULL ELSE m.audio_duration_sec::float8 END,
      'readByTeacher', m.read_by_teacher, 'readByUser', m.read_by_user, 'createdAt', m.created_at
    ) ORDER BY m.created_at ASC), '[]'::jsonb)
    INTO v_messages FROM public.chat_messages m;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', m.id, 'conversationUserId', m.conversation_user_id, 'senderId', m.sender_id,
      'senderRole', m.sender_role, 'senderName', m.sender_name, 'kind', m.kind,
      'text', m.text, 'stickerId', m.sticker_id, 'audioUrl', m.audio_url,
      'audioDurationSec', CASE WHEN m.audio_duration_sec IS NULL THEN NULL ELSE m.audio_duration_sec::float8 END,
      'readByTeacher', m.read_by_teacher, 'readByUser', m.read_by_user, 'createdAt', m.created_at
    ) ORDER BY m.created_at ASC), '[]'::jsonb)
    INTO v_messages FROM public.chat_messages m WHERE m.conversation_user_id = v_user.id;
  END IF;

  -- Payment summary (parent only)
  IF v_user.role = 'parent' THEN
    v_due_day := COALESCE(v_user.custom_due_day, v_settings.standard_due_day, 1);
    v_due_date := public.current_month_due_date(v_due_day);
    v_grace_end := (v_due_date::TIMESTAMPTZ) + public.grace_period_to_interval(v_settings.grace_amount, v_settings.grace_unit);
    v_is_paid_this_month := v_user.last_paid_at IS NOT NULL
      AND date_trunc('month', v_user.last_paid_at) = date_trunc('month', now());
    IF v_is_paid_this_month OR v_user.payment_status = 'paid' THEN
      v_status := 'paid';
    ELSIF v_user.payment_status = 'pending' THEN
      v_status := 'pending';
    ELSIF now() >= v_grace_end THEN
      v_status := 'overdue';
    ELSE
      v_status := 'due';
    END IF;

    v_payment_summary := jsonb_build_object(
      'amount', COALESCE(v_user.custom_price, v_settings.standard_price)::float8,
      'dueDay', v_due_day,
      'dueDate', v_due_date::TEXT,
      'graceEndsAt', v_grace_end,
      'status', v_status,
      'isDueNow', (v_status <> 'paid' AND CURRENT_DATE >= v_due_date),
      'isOverdue', (v_status = 'overdue'),
      'canPay', (v_status NOT IN ('paid', 'pending') AND (v_status = 'overdue' OR CURRENT_DATE >= (v_due_date - 3))),
      'windowOpensAt', (v_due_date - 3)::TEXT,
      'daysUntilDue', (v_due_date - CURRENT_DATE)::INT,
      'remainingMs', GREATEST(0, (EXTRACT(EPOCH FROM (v_grace_end - now())) * 1000)::bigint)
    );
  END IF;

  RETURN jsonb_build_object(
    'user', public.public_user_json(v_user),
    'teacher', jsonb_build_object(
      'id', COALESCE(v_teacher.id, ''),
      'username', COALESCE(v_teacher.username, 'Aynur'),
      'avatarUrl', COALESCE(v_teacher.avatar_url, '/assets/aistudio/image_b5ffa73d_afc500d2.jpg'),
      'phone', v_settings.teacher_phone,
      'wchatHandle', v_settings.wchat_handle,
      'm10Number', v_settings.m10_number,
      'cardNumber', v_settings.card_number
    ),
    'settings', jsonb_build_object(
      'm10Number', v_settings.m10_number,
      'cardNumber', v_settings.card_number,
      'teacherPhone', v_settings.teacher_phone,
      'wchatHandle', v_settings.wchat_handle,
      'standardPrice', v_settings.standard_price::float8,
      'standardDueDay', v_settings.standard_due_day,
      'standardDueDate', public.current_month_due_date(v_settings.standard_due_day)::TEXT,
      'graceAmount', v_settings.grace_amount::float8,
      'graceUnit', v_settings.grace_unit,
      'dayLabelMode', COALESCE(v_settings.day_label_mode, 'names'),
      'standardLessonDurationMin', v_settings.standard_lesson_duration_min,
      'referenceDayKey', v_settings.reference_day_key,
      'referenceDaySetAt', v_settings.reference_day_set_at,
      'autoResetEnabled', COALESCE(v_settings.auto_reset_enabled, FALSE),
      'autoResetDay', v_settings.auto_reset_day,
      'autoResetTime', v_settings.auto_reset_time,
      'lastAutoResetAt', v_settings.last_auto_reset_at,
      'firstLoginResetVersion', v_settings.first_login_reset_version,
      'updatedAt', v_settings.updated_at
    ),
    'users', v_users,
    'groups', v_groups,
    'schedules', v_schedules,
    'exams', v_exams,
    'payments', v_payments,
    'notifications', v_notifications,
    'messages', v_messages,
    'lessonCompletions', CASE
      WHEN v_user.role = 'teacher' THEN COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'scheduleId', lc.schedule_id,
          'completedAt', lc.completed_at,
          'studentRatings', COALESCE(lc.student_ratings, '{}'::jsonb),
          'notes', COALESCE(lc.notes, '{}'::jsonb)
        ))
        FROM public.lesson_completions lc
      ), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'paymentSummary', v_payment_summary
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. AUTH & İCTİMAİ RPC FUNKSİYALARI
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_login_state()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER AS $$
  SELECT jsonb_build_object('firstLoginResetVersion', COALESCE(first_login_reset_version, 1))
  FROM public.app_settings WHERE id = 1;
$$;

CREATE OR REPLACE FUNCTION public.auth_portal_role_check(p_portal TEXT, p_user_role user_role)
RETURNS VOID LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p_portal = 'parent' AND p_user_role = 'student' THEN
    RAISE EXCEPTION 'Bu hesab şagird hesabıdır. Şagird girişindən daxil olun.';
  END IF;
  IF p_portal = 'student' AND p_user_role IN ('parent', 'teacher') THEN
    RAISE EXCEPTION 'Bu hesab valideyn/müəllimə hesabıdır. Valideyn girişindən daxil olun.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_gmail_check(p_portal TEXT, p_email TEXT, p_password TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_email TEXT := lower(regexp_replace(COALESCE(p_email, ''), '\s+', '', 'g'));
  v_user public.users%ROWTYPE;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE lower(email) = v_email LIMIT 1;
  IF NOT FOUND OR NOT public.check_password(p_password, v_user.password_hash) THEN
    RAISE EXCEPTION 'Gmail və ya şifrə yanlışdır.';
  END IF;
  PERFORM public.auth_portal_role_check(p_portal, v_user.role);
  RETURN jsonb_build_object(
    'userId', v_user.id,
    'username', v_user.username,
    'fullName', COALESCE(NULLIF(v_user.full_name, ''), v_user.username),
    'avatarUrl', v_user.avatar_url,
    'role', v_user.role,
    'email', v_user.email
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_create_otp(
  p_portal TEXT,
  p_email TEXT,
  p_password TEXT,
  p_keep_signed_in BOOLEAN DEFAULT TRUE
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_email TEXT := lower(regexp_replace(COALESCE(p_email, ''), '\s+', '', 'g'));
  v_user public.users%ROWTYPE;
  v_code TEXT;
  v_exp TIMESTAMPTZ := now() + INTERVAL '5 minutes';
  v_time_label TEXT;
  v_used INTEGER;
  v_window_start TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE lower(email) = v_email LIMIT 1;
  IF NOT FOUND OR NOT public.check_password(p_password, v_user.password_hash) THEN
    RAISE EXCEPTION 'Gmail və ya şifrə yanlışdır.';
  END IF;
  PERFORM public.auth_portal_role_check(p_portal, v_user.role);

  -- Enforce max 2 OTP code sends per user per 24 hours
  v_window_start := v_user.otp_send_window_start;
  IF v_window_start IS NULL OR v_window_start + INTERVAL '24 hours' <= now() THEN
    v_used := 0;
    v_window_start := now();
  ELSE
    v_used := COALESCE(v_user.otp_send_count, 0);
  END IF;

  IF v_used >= 2 THEN
    RAISE EXCEPTION 'Gmail ünvanına maksimum 2 dəfə OTP kod göndərmək olar. Zəhmət olmasa 24 saat sonra yenidən cəhd edin və ya telefon nömrəsi ilə daxil olun.';
  END IF;

  v_used := v_used + 1;
  UPDATE public.users
  SET otp_send_count = v_used, otp_send_window_start = v_window_start
  WHERE id = v_user.id;

  v_code := lpad(((floor(random() * 900000)::int) + 100000)::text, 6, '0');
  v_time_label := to_char(v_exp AT TIME ZONE 'Asia/Baku', 'HH24:MI');

  DELETE FROM public.otp_codes WHERE user_id = v_user.id OR expires_at <= now();
  INSERT INTO public.otp_codes (user_id, email, code_hash, keep_signed_in, time_label, expires_at)
  VALUES (v_user.id, v_user.email, public.hash_token_sha256(v_code), TRUE, v_time_label, v_exp);

  RETURN jsonb_build_object(
    'userId', v_user.id,
    'username', v_user.username,
    'email', v_user.email,
    'passcode', v_code,
    'expiresAt', (EXTRACT(EPOCH FROM v_exp) * 1000)::bigint,
    'timeLabel', v_time_label,
    'otpSendsUsed', v_used,
    'otpSendsMax', 2
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_verify_otp(
  p_portal TEXT,
  p_user_id TEXT,
  p_code TEXT,
  p_keep_signed_in BOOLEAN DEFAULT TRUE
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_otp public.otp_codes%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_token TEXT;
BEGIN
  SELECT * INTO v_otp FROM public.otp_codes WHERE user_id = p_user_id ORDER BY id DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OTP kod tapılmadı. Yenidən kod göndərin.';
  END IF;
  IF v_otp.expires_at <= now() THEN
    DELETE FROM public.otp_codes WHERE id = v_otp.id;
    RAISE EXCEPTION 'OTP kodun vaxtı bitib. Yenidən kod göndərin.';
  END IF;
  IF v_otp.attempts >= 5 THEN
    DELETE FROM public.otp_codes WHERE id = v_otp.id;
    RAISE EXCEPTION 'Çox yanlış cəhd edildi. Yenidən kod göndərin.';
  END IF;
  IF v_otp.code_hash <> public.hash_token_sha256(trim(COALESCE(p_code, ''))) THEN
    UPDATE public.otp_codes SET attempts = attempts + 1 WHERE id = v_otp.id;
    RAISE EXCEPTION 'OTP kod yanlışdır.';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'İstifadəçi tapılmadı.'; END IF;
  PERFORM public.auth_portal_role_check(p_portal, v_user.role);

  DELETE FROM public.otp_codes WHERE user_id = v_user.id;
  v_token := public.create_session_for_user(v_user.id, TRUE);

  RETURN jsonb_build_object(
    'ok', TRUE,
    'token', v_token,
    'keepSignedIn', TRUE,
    'bootstrap', public.build_bootstrap_json(v_user.id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_first_login(
  p_portal TEXT,
  p_username TEXT,
  p_password TEXT,
  p_keep_signed_in BOOLEAN DEFAULT TRUE
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_username TEXT := regexp_replace(COALESCE(p_username, ''), '\s+', '', 'g');
  v_user public.users%ROWTYPE;
  v_token TEXT;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE lower(username) = lower(v_username) LIMIT 1;
  IF NOT FOUND OR NOT public.check_password(p_password, v_user.password_hash) THEN
    RAISE EXCEPTION 'Hesab adı və ya şifrə yanlışdır.';
  END IF;
  PERFORM public.auth_portal_role_check(p_portal, v_user.role);
  IF NOT v_user.first_login_available THEN
    RAISE EXCEPTION 'Bu hesab üçün 1 dəfəlik ilk giriş haqqı artıq istifadə olunub. Gmail və ya telefon nömrəsi ilə daxil olun.';
  END IF;

  UPDATE public.users SET first_login_available = FALSE WHERE id = v_user.id;
  v_token := public.create_session_for_user(v_user.id, TRUE);

  RETURN jsonb_build_object(
    'ok', TRUE,
    'token', v_token,
    'keepSignedIn', TRUE,
    'bootstrap', public.build_bootstrap_json(v_user.id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_phone_login(
  p_portal TEXT,
  p_username TEXT,
  p_password TEXT,
  p_phone TEXT,
  p_keep_signed_in BOOLEAN DEFAULT TRUE
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_username TEXT := regexp_replace(COALESCE(p_username, ''), '\s+', '', 'g');
  v_phone TEXT := public.format_phone_az(p_phone);
  v_user public.users%ROWTYPE;
  v_token TEXT;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE lower(username) = lower(v_username) LIMIT 1;
  IF NOT FOUND OR NOT public.check_password(p_password, v_user.password_hash) THEN
    RAISE EXCEPTION 'Hesab adı və ya şifrə yanlışdır.';
  END IF;
  PERFORM public.auth_portal_role_check(p_portal, v_user.role);
  IF v_user.phone = '' THEN
    RAISE EXCEPTION 'Bu hesaba hələ telefon nömrəsi əlavə edilməyib.';
  END IF;
  IF v_user.phone <> v_phone THEN
    RAISE EXCEPTION 'Telefon nömrəsi bu hesabla uyğun gəlmir.';
  END IF;

  v_token := public.create_session_for_user(v_user.id, TRUE);
  RETURN jsonb_build_object(
    'ok', TRUE,
    'token', v_token,
    'keepSignedIn', TRUE,
    'bootstrap', public.build_bootstrap_json(v_user.id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_logout(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  DELETE FROM public.sessions WHERE token_hash = public.hash_token_sha256(p_token);
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. GİRİŞ ETMİŞ İSTİFADƏÇİ RPC FUNKSİYALARI
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_bootstrap(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_user public.users%ROWTYPE := public.require_session_user(p_token);
BEGIN
  RETURN public.build_bootstrap_json(v_user.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_mark_notifications_read(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_user public.users%ROWTYPE := public.require_session_user(p_token);
BEGIN
  UPDATE public.notifications SET is_read = TRUE WHERE user_id = v_user.id;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_user.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.profile_update(p_token TEXT, p_patch JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_user public.users%ROWTYPE := public.require_session_user(p_token);
  v_val TEXT;
BEGIN
  IF p_patch ? 'username' THEN
    v_val := COALESCE(p_patch->>'username', '');
    IF v_val ~ '\s' OR char_length(v_val) < 2 OR char_length(v_val) > 32 THEN
      RAISE EXCEPTION 'İstifadəçi adı boşluqsuz və 2-32 simvol olmalıdır.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.users WHERE id <> v_user.id AND lower(username) = lower(v_val)) THEN
      RAISE EXCEPTION 'Bu istifadəçi adı artıq mövcuddur.';
    END IF;
    UPDATE public.users SET username = v_val, onboarding_username_changed = TRUE WHERE id = v_user.id;
  END IF;

  IF p_patch ? 'fullName' THEN
    UPDATE public.users SET full_name = left(trim(COALESCE(p_patch->>'fullName', '')), 64) WHERE id = v_user.id;
  END IF;

  IF p_patch ? 'email' THEN
    v_val := lower(regexp_replace(COALESCE(p_patch->>'email', ''), '\s+', '', 'g'));
    IF v_val !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
      RAISE EXCEPTION 'Düzgün Gmail ünvanı daxil edin.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.users WHERE id <> v_user.id AND lower(email) = v_val) THEN
      RAISE EXCEPTION 'Bu Gmail ünvanı artıq başqa hesaba bağlıdır.';
    END IF;
    UPDATE public.users SET email = v_val, onboarding_email_added = TRUE WHERE id = v_user.id;
  END IF;

  IF p_patch ? 'phone' THEN
    v_val := public.format_phone_az(p_patch->>'phone');
    IF v_val !~ '^\d{2}-\d{3}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION 'Telefon nömrəsi xx-xxx-xx-xx formatında olmalıdır.';
    END IF;
    UPDATE public.users SET phone = v_val, onboarding_phone_added = TRUE WHERE id = v_user.id;
  END IF;

  IF p_patch ? 'password' THEN
    v_val := COALESCE(p_patch->>'password', '');
    IF v_val ~ '\s' OR char_length(v_val) < 4 OR char_length(v_val) > 64 THEN
      RAISE EXCEPTION 'Şifrə boşluqsuz və ən azı 4 simvol olmalıdır.';
    END IF;
    UPDATE public.users
    SET password_hash = crypt(v_val, gen_salt('bf')), password_salt = 'bcrypt', onboarding_password_changed = TRUE
    WHERE id = v_user.id;
  END IF;

  UPDATE public.users
  SET onboarding_completed = (
    onboarding_username_changed AND onboarding_email_added AND onboarding_phone_added AND onboarding_password_changed
  )
  WHERE id = v_user.id;

  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_user.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.profile_set_avatar(p_token TEXT, p_avatar_url TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_user public.users%ROWTYPE := public.require_session_user(p_token);
BEGIN
  IF p_avatar_url IS NULL OR trim(p_avatar_url) = '' THEN
    RAISE EXCEPTION 'Düzgün şəkil seçin.';
  END IF;
  IF length(p_avatar_url) > 900000 THEN
    RAISE EXCEPTION 'Şəkil həcmi çox böyükdür.';
  END IF;
  UPDATE public.users SET avatar_url = p_avatar_url WHERE id = v_user.id;
  RETURN jsonb_build_object('ok', TRUE, 'avatarUrl', p_avatar_url, 'bootstrap', public.build_bootstrap_json(v_user.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.parent_link_student(p_token TEXT, p_username TEXT, p_password TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_parent public.users%ROWTYPE := public.require_session_user(p_token);
  v_student public.users%ROWTYPE;
BEGIN
  IF v_parent.role <> 'parent' THEN
    RAISE EXCEPTION 'Yalnız valideyn hesabı şagird bağlaya bilər.';
  END IF;
  IF v_parent.is_locked THEN
    RAISE EXCEPTION 'Hesab bağlıdır.';
  END IF;
  SELECT * INTO v_student FROM public.users WHERE lower(username) = lower(trim(COALESCE(p_username, ''))) LIMIT 1;
  IF NOT FOUND OR NOT public.check_password(p_password, v_student.password_hash) THEN
    RAISE EXCEPTION 'Şagirdin istifadəçi adı və ya şifrəsi yanlışdır.';
  END IF;
  IF v_student.role <> 'student' THEN
    RAISE EXCEPTION 'Bu hesab şagird hesabı deyil.';
  END IF;
  INSERT INTO public.parent_students (parent_id, student_id)
  VALUES (v_parent.id, v_student.id)
  ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_parent.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.parent_unlink_student(p_token TEXT, p_student_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_parent public.users%ROWTYPE := public.require_session_user(p_token);
BEGIN
  IF v_parent.role <> 'parent' THEN
    RAISE EXCEPTION 'İcazə verilmədi.';
  END IF;
  DELETE FROM public.parent_students WHERE parent_id = v_parent.id AND student_id = p_student_id;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_parent.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.payment_submit(
  p_token TEXT,
  p_method TEXT,
  p_parent_full_name TEXT,
  p_student_full_name TEXT,
  p_last_four TEXT DEFAULT '',
  p_note TEXT DEFAULT ''
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_parent public.users%ROWTYPE := public.require_session_user(p_token);
  v_settings public.app_settings%ROWTYPE;
  v_amount NUMERIC(10, 2);
  v_last4 TEXT := left(regexp_replace(COALESCE(p_last_four, ''), '\D', '', 'g'), 4);
  v_teacher_id TEXT;
BEGIN
  IF v_parent.role <> 'parent' THEN
    RAISE EXCEPTION 'Ödəniş bölməsi yalnız valideyn hesabları üçündür.';
  END IF;
  IF p_method NOT IN ('m10', 'card', 'cash') THEN
    RAISE EXCEPTION 'Düzgün ödəniş üsulu seçin.';
  END IF;
  IF trim(COALESCE(p_parent_full_name, '')) = '' OR trim(COALESCE(p_student_full_name, '')) = '' THEN
    RAISE EXCEPTION 'Valideyn və şagirdin tam adı mütləqdir.';
  END IF;
  IF p_method <> 'cash' AND length(v_last4) <> 4 THEN
    RAISE EXCEPTION 'Son 4 rəqəmi daxil edin.';
  END IF;
  IF p_method = 'cash' THEN v_last4 := ''; END IF;

  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;
  IF (v_parent.last_paid_at IS NOT NULL AND date_trunc('month', v_parent.last_paid_at) = date_trunc('month', now()))
     OR v_parent.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Bu ay üçün ödəniş artıq tamamlanıb.';
  END IF;
  IF v_parent.payment_status = 'pending' THEN
    RAISE EXCEPTION 'Əvvəlki ödənişiniz hazırda müəllimə təsdiqindədir.';
  END IF;
  IF v_parent.payment_status <> 'overdue'
     AND CURRENT_DATE < (public.current_month_due_date(COALESCE(v_parent.custom_due_day, v_settings.standard_due_day, 1)) - 3) THEN
    RAISE EXCEPTION 'Ödəniş yalnız ödəniş günündən 3 gün əvvəl və ödəniş günündə (ödənilənə qədər) açıq olur.';
  END IF;
  v_amount := COALESCE(v_parent.custom_price, v_settings.standard_price);

  INSERT INTO public.payments (parent_id, parent_username, parent_full_name, student_full_name, method, amount, last_four_digits, status, note)
  VALUES (v_parent.id, v_parent.username, trim(p_parent_full_name), trim(p_student_full_name), p_method::payment_method, v_amount, v_last4, 'pending', trim(COALESCE(p_note, '')));

  UPDATE public.users SET payment_status = 'pending' WHERE id = v_parent.id;

  SELECT id INTO v_teacher_id FROM public.users WHERE role = 'teacher' LIMIT 1;
  IF v_teacher_id IS NOT NULL THEN
    PERFORM public.push_notification(
      v_teacher_id,
      'Yeni ödəniş bildirişi',
      trim(p_parent_full_name) || ' (' || v_amount || ' ₼) ödəniş göndərdi.',
      'payment_due'
    );
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_parent.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.message_send(
  p_token TEXT,
  p_conversation_user_id TEXT,
  p_kind TEXT,
  p_text TEXT DEFAULT '',
  p_sticker_id TEXT DEFAULT NULL,
  p_audio_url TEXT DEFAULT NULL,
  p_audio_duration_sec NUMERIC DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_sender public.users%ROWTYPE := public.require_session_user(p_token);
  v_conv_id TEXT := CASE WHEN v_sender.role = 'teacher' THEN p_conversation_user_id ELSE v_sender.id END;
  v_teacher_id TEXT;
BEGIN
  IF p_kind NOT IN ('text', 'sticker', 'voice') THEN
    RAISE EXCEPTION 'Düzgün mesaj növü deyil.';
  END IF;
  IF v_conv_id IS NULL OR trim(v_conv_id) = '' THEN
    RAISE EXCEPTION 'Söhbət seçilməyib.';
  END IF;

  INSERT INTO public.chat_messages (
    conversation_user_id, sender_id, sender_role, sender_name, kind,
    text, sticker_id, audio_url, audio_duration_sec, read_by_teacher, read_by_user
  ) VALUES (
    v_conv_id, v_sender.id, v_sender.role, COALESCE(NULLIF(v_sender.full_name, ''), v_sender.username),
    p_kind::message_kind, left(trim(COALESCE(p_text, '')), 2000), p_sticker_id, p_audio_url, p_audio_duration_sec,
    (v_sender.role = 'teacher'), (v_sender.role <> 'teacher')
  );

  IF v_sender.role = 'teacher' THEN
    PERFORM public.push_notification(v_conv_id, 'Müəllimədən yeni mesaj', CASE WHEN p_kind = 'text' THEN left(trim(COALESCE(p_text, '')), 80) ELSE 'Yeni mesajınız var' END, 'message');
  ELSE
    SELECT id INTO v_teacher_id FROM public.users WHERE role = 'teacher' LIMIT 1;
    IF v_teacher_id IS NOT NULL THEN
      PERFORM public.push_notification(v_teacher_id, COALESCE(NULLIF(v_sender.full_name, ''), v_sender.username) || ' yazdı', CASE WHEN p_kind = 'text' THEN left(trim(COALESCE(p_text, '')), 80) ELSE 'Yeni mesaj' END, 'message');
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_sender.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.message_mark_read(p_token TEXT, p_conversation_user_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_user public.users%ROWTYPE := public.require_session_user(p_token);
BEGIN
  IF v_user.role = 'teacher' THEN
    UPDATE public.chat_messages SET read_by_teacher = TRUE WHERE conversation_user_id = p_conversation_user_id;
  ELSE
    UPDATE public.chat_messages SET read_by_user = TRUE WHERE conversation_user_id = v_user.id;
  END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. MÜƏLLİMƏ (ADMIN) RPC FUNKSİYALARI
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.require_teacher(p_token TEXT)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_user public.users%ROWTYPE := public.require_session_user(p_token);
BEGIN
  IF v_user.role <> 'teacher' THEN
    RAISE EXCEPTION 'Bu əməliyyat yalnız müəllimə hesabı üçündür.';
  END IF;
  RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_create_user(p_token TEXT, p_payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_role TEXT := COALESCE(p_payload->>'role', '');
  v_username TEXT := COALESCE(p_payload->>'username', '');
  v_password TEXT := COALESCE(p_payload->>'password', '');
  v_full_name TEXT := left(trim(COALESCE(p_payload->>'fullName', v_username)), 64);
  v_email TEXT := lower(regexp_replace(COALESCE(p_payload->>'email', ''), '\s+', '', 'g'));
  v_phone_raw TEXT := regexp_replace(COALESCE(p_payload->>'phone', ''), '\s+', '', 'g');
  v_phone TEXT := CASE WHEN v_phone_raw = '' THEN '' ELSE public.format_phone_az(v_phone_raw) END;
  v_new_id TEXT;
BEGIN
  IF v_role NOT IN ('parent', 'student') THEN
    RAISE EXCEPTION 'Hesab növü mütləq Valideyn və ya Şagird seçilməlidir.';
  END IF;
  IF v_username ~ '\s' OR char_length(v_username) < 2 OR char_length(v_username) > 32 THEN
    RAISE EXCEPTION 'Hesab adı boşluqsuz və 2-32 simvol olmalıdır.';
  END IF;
  IF v_password ~ '\s' OR char_length(v_password) < 4 OR char_length(v_password) > 64 THEN
    RAISE EXCEPTION 'Şifrə boşluqsuz və ən azı 4 simvol olmalıdır.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE lower(username) = lower(v_username)) THEN
    RAISE EXCEPTION 'Bu hesab adı artıq mövcuddur.';
  END IF;
  IF v_email <> '' AND v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'Düzgün Gmail ünvanı daxil edin və ya boş saxlayın.';
  END IF;
  IF v_email <> '' AND EXISTS (SELECT 1 FROM public.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'Bu Gmail ünvanı artıq başqa hesaba bağlıdır.';
  END IF;
  IF v_phone <> '' AND v_phone !~ '^\d{2}-\d{3}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'Telefon nömrəsi xx-xxx-xx-xx formatında olmalıdır və ya boş saxlayın.';
  END IF;

  INSERT INTO public.users (
    role, username, full_name, email, phone, class_grade, password_salt, password_hash,
    first_login_available, onboarding_email_added, onboarding_phone_added, payment_status
  ) VALUES (
    v_role::user_role, v_username, COALESCE(NULLIF(v_full_name, ''), v_username),
    v_email, v_phone,
    CASE WHEN v_role = 'student' THEN left(trim(COALESCE(p_payload->>'classGrade', '')), 40) ELSE '' END,
    'bcrypt', crypt(v_password, gen_salt('bf')),
    TRUE, (v_email <> ''), (v_phone <> ''),
    CASE WHEN v_role = 'parent' THEN 'due'::payment_status ELSE 'none'::payment_status END
  ) RETURNING id INTO v_new_id;

  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_update_user(p_token TEXT, p_user_id TEXT, p_payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_target public.users%ROWTYPE;
  v_val TEXT;
  v_next_role user_role;
  v_sid TEXT;
  v_sids TEXT[];
BEGIN
  SELECT * INTO v_target FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'İstifadəçi tapılmadı.'; END IF;

  IF p_payload ? 'username' THEN
    v_val := COALESCE(p_payload->>'username', '');
    IF v_val ~ '\s' OR char_length(v_val) < 2 OR char_length(v_val) > 32 THEN
      RAISE EXCEPTION 'Hesab adı boşluqsuz və 2-32 simvol olmalıdır.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.users WHERE id <> v_target.id AND lower(username) = lower(v_val)) THEN
      RAISE EXCEPTION 'Bu hesab adı artıq başqa hesaba məxsusdur.';
    END IF;
    UPDATE public.users SET username = v_val WHERE id = v_target.id;
  END IF;

  IF p_payload ? 'fullName' THEN
    UPDATE public.users SET full_name = COALESCE(NULLIF(left(trim(COALESCE(p_payload->>'fullName', '')), 64), ''), username) WHERE id = v_target.id;
  END IF;

  IF p_payload ? 'classGrade' THEN
    UPDATE public.users SET class_grade = left(trim(COALESCE(p_payload->>'classGrade', '')), 40) WHERE id = v_target.id;
  END IF;

  IF p_payload ? 'email' THEN
    v_val := lower(regexp_replace(COALESCE(p_payload->>'email', ''), '\s+', '', 'g'));
    IF v_val <> '' AND v_val !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
      RAISE EXCEPTION 'Düzgün Gmail ünvanı daxil edin və ya boş saxlayın.';
    END IF;
    IF v_val <> '' AND EXISTS (SELECT 1 FROM public.users WHERE id <> v_target.id AND lower(email) = v_val) THEN
      RAISE EXCEPTION 'Bu Gmail ünvanı artıq başqa hesaba bağlıdır.';
    END IF;
    UPDATE public.users SET email = v_val, onboarding_email_added = (v_val <> '') WHERE id = v_target.id;
  END IF;

  IF p_payload ? 'phone' THEN
    v_val := regexp_replace(COALESCE(p_payload->>'phone', ''), '\s+', '', 'g');
    IF v_val = '' THEN
      UPDATE public.users SET phone = '', onboarding_phone_added = FALSE WHERE id = v_target.id;
    ELSE
      v_val := public.format_phone_az(v_val);
      IF v_val !~ '^\d{2}-\d{3}-\d{2}-\d{2}$' THEN
        RAISE EXCEPTION 'Telefon nömrəsi xx-xxx-xx-xx formatında olmalıdır və ya boş saxlayın.';
      END IF;
      UPDATE public.users SET phone = v_val, onboarding_phone_added = TRUE WHERE id = v_target.id;
    END IF;
  END IF;

  IF p_payload ? 'password' AND COALESCE(p_payload->>'password', '') <> '' THEN
    v_val := p_payload->>'password';
    IF v_val ~ '\s' OR char_length(v_val) < 4 OR char_length(v_val) > 64 THEN
      RAISE EXCEPTION 'Şifrə boşluqsuz və 4-64 simvol olmalıdır.';
    END IF;
    UPDATE public.users SET password_hash = crypt(v_val, gen_salt('bf')), password_salt = 'bcrypt' WHERE id = v_target.id;
  END IF;

  IF p_payload ? 'role' AND (p_payload->>'role') <> v_target.role::TEXT THEN
    IF v_target.role = 'teacher' THEN RAISE EXCEPTION 'Müəllimə hesabının rolu dəyişdirilə bilməz.'; END IF;
    IF (p_payload->>'role') NOT IN ('parent', 'student') THEN RAISE EXCEPTION 'Düzgün hesab növü seçin.'; END IF;
    v_next_role := (p_payload->>'role')::user_role;
    IF v_target.role = 'parent' AND v_next_role = 'student' THEN
      DELETE FROM public.parent_students WHERE parent_id = v_target.id;
      UPDATE public.users SET role = 'student', custom_price = NULL, custom_due_day = NULL, custom_due_date = NULL, payment_status = 'none' WHERE id = v_target.id;
    ELSE
      DELETE FROM public.parent_students WHERE student_id = v_target.id;
      DELETE FROM public.group_students WHERE student_id = v_target.id;
      DELETE FROM public.schedule_students WHERE student_id = v_target.id;
      UPDATE public.users SET role = 'parent', payment_status = CASE WHEN last_paid_at IS NOT NULL THEN 'paid'::payment_status ELSE 'due'::payment_status END WHERE id = v_target.id;
    END IF;
    v_target.role := v_next_role;
  END IF;

  IF p_payload ? 'linkedStudentIds' AND jsonb_typeof(p_payload->'linkedStudentIds') = 'array' AND v_target.role = 'parent' THEN
    SELECT COALESCE(array_agg(DISTINCT val), ARRAY[]::TEXT[]) INTO v_sids
    FROM jsonb_array_elements_text(p_payload->'linkedStudentIds') AS val
    WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = val AND u.role = 'student');
    IF array_length(v_sids, 1) > 3 THEN
      RAISE EXCEPTION 'Bir valideyn hesabına maksimum 3 şagird bağlamaq olar.';
    END IF;
    DELETE FROM public.parent_students WHERE parent_id = v_target.id;
    FOREACH v_sid IN ARRAY v_sids LOOP
      INSERT INTO public.parent_students (parent_id, student_id) VALUES (v_target.id, v_sid) ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  IF COALESCE((p_payload->>'resetAvatar')::BOOLEAN, FALSE) THEN
    UPDATE public.users SET avatar_url = '/assets/aistudio/image_b5ffa73d_afc500d2.jpg' WHERE id = v_target.id AND role <> 'teacher';
  ELSIF p_payload ? 'avatarDataUrl' AND COALESCE(p_payload->>'avatarDataUrl', '') <> '' THEN
    UPDATE public.users SET avatar_url = p_payload->>'avatarDataUrl' WHERE id = v_target.id;
  END IF;

  IF p_payload ? 'firstLoginAvailable' AND v_target.role <> 'teacher' THEN
    IF (p_payload->>'firstLoginAvailable')::BOOLEAN AND NOT v_target.first_login_available THEN
      UPDATE public.app_settings SET first_login_reset_version = first_login_reset_version + 1 WHERE id = 1;
    END IF;
    UPDATE public.users SET first_login_available = (p_payload->>'firstLoginAvailable')::BOOLEAN WHERE id = v_target.id;
  END IF;

  IF v_target.role = 'parent' THEN
    IF p_payload ? 'customPrice' THEN
      UPDATE public.users SET custom_price = CASE WHEN jsonb_typeof(p_payload->'customPrice') = 'null' OR p_payload->>'customPrice' = '' THEN NULL ELSE GREATEST(0, (p_payload->>'customPrice')::NUMERIC) END WHERE id = v_target.id;
    END IF;
    IF p_payload ? 'customDueDay' THEN
      UPDATE public.users SET
        custom_due_day = CASE WHEN jsonb_typeof(p_payload->'customDueDay') = 'null' OR p_payload->>'customDueDay' = '' THEN NULL ELSE GREATEST(1, LEAST(31, round((p_payload->>'customDueDay')::NUMERIC)::INT)) END,
        custom_due_date = CASE WHEN jsonb_typeof(p_payload->'customDueDay') = 'null' OR p_payload->>'customDueDay' = '' THEN NULL ELSE public.current_month_due_date(GREATEST(1, LEAST(31, round((p_payload->>'customDueDay')::NUMERIC)::INT))) END
      WHERE id = v_target.id;
    END IF;
  END IF;

  IF p_payload ? 'isLocked' AND v_target.role <> 'teacher' THEN
    IF (p_payload->>'isLocked')::BOOLEAN THEN
      UPDATE public.users SET is_locked = TRUE, lock_reason = COALESCE(NULLIF(p_payload->>'lockReason', ''), 'Hesab müəllimə tərəfindən müvəqqəti olaraq bağlandı.'), locked_at = now() WHERE id = v_target.id;
      PERFORM public.push_notification(v_target.id, 'Hesab bağlandı', 'Hesab müəllimə tərəfindən müvəqqəti olaraq bağlandı.', 'account_locked');
    ELSE
      UPDATE public.users SET is_locked = FALSE, lock_reason = '', locked_at = NULL WHERE id = v_target.id;
      PERFORM public.push_notification(v_target.id, 'Hesab açıldı', 'Müəllimə hesabınızı yenidən aktivləşdirdi.', 'system');
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_delete_user(p_token TEXT, p_user_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  DELETE FROM public.users WHERE id = p_user_id AND role <> 'teacher';
  IF NOT FOUND THEN RAISE EXCEPTION 'Bu hesab silinə bilməz.'; END IF;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_reset_first_login(p_token TEXT, p_user_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  UPDATE public.users SET first_login_available = TRUE WHERE id = p_user_id AND role <> 'teacher';
  UPDATE public.app_settings SET first_login_reset_version = first_login_reset_version + 1 WHERE id = 1;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_reset_all_first_login(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  UPDATE public.users SET first_login_available = TRUE WHERE role <> 'teacher';
  UPDATE public.app_settings SET first_login_reset_version = first_login_reset_version + 1 WHERE id = 1;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_mark_paid(p_token TEXT, p_user_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_parent public.users%ROWTYPE;
  v_settings public.app_settings%ROWTYPE;
  v_amount NUMERIC(10, 2);
BEGIN
  SELECT * INTO v_parent FROM public.users WHERE id = p_user_id AND role = 'parent';
  IF NOT FOUND THEN RAISE EXCEPTION 'Valideyn tapılmadı.'; END IF;
  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;
  v_amount := COALESCE(v_parent.custom_price, v_settings.standard_price);

  UPDATE public.users SET payment_status = 'paid', last_paid_at = now(), is_locked = FALSE, lock_reason = '', locked_at = NULL WHERE id = v_parent.id;
  INSERT INTO public.payments (parent_id, parent_username, parent_full_name, student_full_name, method, amount, last_four_digits, status, note, reviewed_at)
  VALUES (v_parent.id, v_parent.username, COALESCE(NULLIF(v_parent.full_name, ''), v_parent.username), '-', 'cash', v_amount, '', 'marked_paid', 'Müəllimə tərəfindən ödənildi kimi qeyd edildi', now());
  PERFORM public.push_notification(v_parent.id, 'Ödəniş təsdiqləndi', 'Müəllimə aylıq ödənişinizi ödənildi kimi qeyd etdi.', 'payment_approved');

  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

DROP FUNCTION IF EXISTS public.teacher_create_group(TEXT, TEXT, TEXT, TEXT[]);
DROP FUNCTION IF EXISTS public.teacher_create_group(TEXT, TEXT, TEXT, TEXT[], INTEGER, JSONB);
DROP FUNCTION IF EXISTS public.teacher_update_group(TEXT, TEXT, TEXT[]);
DROP FUNCTION IF EXISTS public.teacher_update_group(TEXT, TEXT, TEXT[], INTEGER, BOOLEAN);
DROP FUNCTION IF EXISTS public.teacher_update_group(TEXT, TEXT, TEXT[], INTEGER, BOOLEAN, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.teacher_create_group(
  p_token TEXT,
  p_name TEXT,
  p_description TEXT DEFAULT '',
  p_student_ids TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_duration_minutes INTEGER DEFAULT NULL,
  p_initial_lessons JSONB DEFAULT '[]'::jsonb,
  p_parent_ids TEXT[] DEFAULT ARRAY[]::TEXT[]
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_gid TEXT;
  v_sid TEXT;
  v_pid TEXT;
  v_lesson JSONB;
BEGIN
  IF trim(COALESCE(p_name, '')) = '' THEN RAISE EXCEPTION 'Qrup adı mütləqdir.'; END IF;
  INSERT INTO public.study_groups (name, description, duration_minutes)
  VALUES (
    trim(p_name),
    trim(COALESCE(p_description, '')),
    CASE WHEN p_duration_minutes IS NULL THEN NULL ELSE GREATEST(5, LEAST(600, p_duration_minutes)) END
  )
  RETURNING id INTO v_gid;

  FOREACH v_sid IN ARRAY COALESCE(p_student_ids, ARRAY[]::TEXT[]) LOOP
    INSERT INTO public.group_students (group_id, student_id) VALUES (v_gid, v_sid) ON CONFLICT DO NOTHING;
  END LOOP;

  FOREACH v_pid IN ARRAY COALESCE(p_parent_ids, ARRAY[]::TEXT[]) LOOP
    INSERT INTO public.group_parents (group_id, parent_id) VALUES (v_gid, v_pid) ON CONFLICT DO NOTHING;
  END LOOP;

  IF p_initial_lessons IS NOT NULL AND jsonb_typeof(p_initial_lessons) = 'array' THEN
    FOR v_lesson IN SELECT * FROM jsonb_array_elements(p_initial_lessons) LOOP
      IF COALESCE(trim(v_lesson->>'dayOfWeek'), '') <> ''
         AND COALESCE(trim(v_lesson->>'startTime'), '') <> ''
         AND COALESCE(trim(v_lesson->>'endTime'), '') <> '' THEN
        INSERT INTO public.schedules (group_id, day_of_week, start_time, end_time, topic, room, is_extra)
        VALUES (
          v_gid,
          trim(v_lesson->>'dayOfWeek'),
          left(trim(v_lesson->>'startTime'), 5),
          left(trim(v_lesson->>'endTime'), 5),
          COALESCE(trim(v_lesson->>'topic'), ''),
          COALESCE(trim(v_lesson->>'room'), ''),
          FALSE
        );
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_update_group(
  p_token TEXT,
  p_group_id TEXT,
  p_student_ids TEXT[] DEFAULT NULL,
  p_duration_minutes INTEGER DEFAULT NULL,
  p_clear_duration BOOLEAN DEFAULT FALSE,
  p_name TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_parent_ids TEXT[] DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_sid TEXT;
  v_pid TEXT;
BEGIN
  IF p_name IS NOT NULL AND trim(p_name) <> '' THEN
    UPDATE public.study_groups SET name = trim(p_name) WHERE id = p_group_id;
  END IF;
  IF p_description IS NOT NULL THEN
    UPDATE public.study_groups SET description = trim(p_description) WHERE id = p_group_id;
  END IF;
  IF p_student_ids IS NOT NULL THEN
    DELETE FROM public.group_students WHERE group_id = p_group_id;
    FOREACH v_sid IN ARRAY p_student_ids LOOP
      INSERT INTO public.group_students (group_id, student_id) VALUES (p_group_id, v_sid) ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;
  IF p_parent_ids IS NOT NULL THEN
    DELETE FROM public.group_parents WHERE group_id = p_group_id;
    FOREACH v_pid IN ARRAY p_parent_ids LOOP
      INSERT INTO public.group_parents (group_id, parent_id) VALUES (p_group_id, v_pid) ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;
  IF COALESCE(p_clear_duration, FALSE) THEN
    UPDATE public.study_groups SET duration_minutes = NULL WHERE id = p_group_id;
  ELSIF p_duration_minutes IS NOT NULL THEN
    UPDATE public.study_groups SET duration_minutes = GREATEST(5, LEAST(600, p_duration_minutes)) WHERE id = p_group_id;
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_send_group_message(
  p_token TEXT,
  p_group_id TEXT,
  p_audience TEXT,
  p_text TEXT
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_group public.study_groups%ROWTYPE;
  v_body TEXT := left(trim(COALESCE(p_text, '')), 2000);
  v_label TEXT;
  v_target_id TEXT;
  v_sent INT := 0;
BEGIN
  IF p_audience NOT IN ('students', 'parents', 'both') THEN
    RAISE EXCEPTION 'Düzgün hədəf seçin (students, parents, both).';
  END IF;
  IF v_body = '' THEN
    RAISE EXCEPTION 'Mesaj mətni boş ola bilməz.';
  END IF;
  SELECT * INTO v_group FROM public.study_groups WHERE id = p_group_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Qrup tapılmadı.';
  END IF;

  v_label := CASE p_audience
    WHEN 'students' THEN 'Şagirdlər'
    WHEN 'parents' THEN 'Valideynlər'
    ELSE 'Şagirdlər və Valideynlər'
  END;

  FOR v_target_id IN
    SELECT DISTINCT uid FROM (
      SELECT gs.student_id AS uid
      FROM public.group_students gs
      WHERE gs.group_id = p_group_id AND p_audience IN ('students', 'both')
      UNION
      SELECT gp.parent_id AS uid
      FROM public.group_parents gp
      WHERE gp.group_id = p_group_id AND p_audience IN ('parents', 'both')
    ) t
  LOOP
    INSERT INTO public.chat_messages (
      conversation_user_id, sender_id, sender_role, sender_name, kind,
      text, read_by_teacher, read_by_user
    ) VALUES (
      v_target_id,
      v_teacher.id,
      'teacher',
      COALESCE(NULLIF(v_teacher.full_name, ''), v_teacher.username),
      'text',
      '[' || v_group.name || ' · ' || v_label || '] ' || v_body,
      TRUE,
      FALSE
    );
    PERFORM public.push_notification(
      v_target_id,
      v_group.name || ' (' || v_label || ')',
      left(v_body, 140),
      'message'
    );
    v_sent := v_sent + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'sentCount', v_sent, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_delete_group(p_token TEXT, p_group_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  DELETE FROM public.study_groups WHERE id = p_group_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Qrup tapılmadı.'; END IF;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_toggle_lesson_done(
  p_token TEXT,
  p_schedule_id TEXT,
  p_completed BOOLEAN DEFAULT TRUE
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  IF p_completed THEN
    INSERT INTO public.lesson_completions (schedule_id, completed_at)
    VALUES (p_schedule_id, now())
    ON CONFLICT (schedule_id) DO UPDATE SET completed_at = now();
  ELSE
    DELETE FROM public.lesson_completions WHERE schedule_id = p_schedule_id;
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_rate_lesson_student(
  p_token TEXT,
  p_schedule_id TEXT,
  p_student_id TEXT,
  p_rating TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_ratings JSONB;
BEGIN
  INSERT INTO public.lesson_completions (schedule_id, completed_at, student_ratings)
  VALUES (p_schedule_id, now(), '{}'::jsonb)
  ON CONFLICT (schedule_id) DO NOTHING;

  SELECT COALESCE(student_ratings, '{}'::jsonb) INTO v_ratings
  FROM public.lesson_completions WHERE schedule_id = p_schedule_id;

  IF p_rating IS NULL OR p_rating = '' THEN
    v_ratings := v_ratings - p_student_id;
  ELSIF p_rating IN ('pis', 'orta', 'yaxsi', 'ela') THEN
    v_ratings := jsonb_set(v_ratings, ARRAY[p_student_id], to_jsonb(p_rating), TRUE);
  ELSE
    RAISE EXCEPTION 'Düzgün qiymət seçin (pis, orta, yaxsi, ela).';
  END IF;

  UPDATE public.lesson_completions SET student_ratings = v_ratings WHERE schedule_id = p_schedule_id;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_reset_lessons(
  p_token TEXT,
  p_clear_ratings BOOLEAN DEFAULT TRUE
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  IF COALESCE(p_clear_ratings, TRUE) THEN
    DELETE FROM public.lesson_completions;
  ELSE
    UPDATE public.lesson_completions SET completed_at = NULL;
  END IF;
  UPDATE public.app_settings SET last_auto_reset_at = now() WHERE id = 1;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_send_weekly_evaluations(
  p_token TEXT,
  p_audience TEXT DEFAULT 'parent_and_student'
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_student RECORD;
  v_entry RECORD;
  v_summary TEXT;
  v_label TEXT;
  v_sent INT := 0;
  v_parent_id TEXT;
BEGIN
  FOR v_student IN SELECT id, username, full_name FROM public.users WHERE role = 'student' LOOP
    v_summary := '';
    FOR v_entry IN
      SELECT lc.schedule_id, lc.student_ratings ->> v_student.id AS rating, s.day_of_week, s.start_time
      FROM public.lesson_completions lc
      JOIN public.schedules s ON s.id = lc.schedule_id
      WHERE lc.student_ratings ? v_student.id
      ORDER BY s.start_time ASC
    LOOP
      v_label := CASE v_entry.rating
        WHEN 'pis' THEN 'Pis'
        WHEN 'orta' THEN 'Orta'
        WHEN 'yaxsi' THEN 'Yaxşı'
        WHEN 'ela' THEN 'Əla'
        ELSE v_entry.rating
      END;
      IF v_summary <> '' THEN v_summary := v_summary || ', '; END IF;
      v_summary := v_summary || v_entry.day_of_week || ' (' || v_entry.start_time || '): ' || v_label;
    END LOOP;

    IF v_summary <> '' THEN
      FOR v_parent_id IN SELECT parent_id FROM public.parent_students WHERE student_id = v_student.id LOOP
        PERFORM public.push_notification(
          v_parent_id,
          'Həftəlik dərs qiymətləndirməsi — ' || COALESCE(NULLIF(v_student.full_name, ''), v_student.username),
          v_summary,
          'system'
        );
        v_sent := v_sent + 1;
      END LOOP;

      IF p_audience = 'parent_and_student' THEN
        PERFORM public.push_notification(
          v_student.id,
          'Həftəlik dərs qiymətləndirməniz',
          v_summary,
          'system'
        );
        v_sent := v_sent + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('ok', TRUE, 'sentCount', v_sent, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_create_schedule(p_token TEXT, p_payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  INSERT INTO public.schedules (group_id, day_of_week, start_time, end_time, topic, room, is_extra)
  VALUES (
    p_payload->>'groupId',
    p_payload->>'dayOfWeek',
    left(trim(COALESCE(p_payload->>'startTime', '')), 5),
    left(trim(COALESCE(p_payload->>'endTime', '')), 5),
    COALESCE(p_payload->>'topic', ''),
    COALESCE(p_payload->>'room', ''),
    COALESCE((p_payload->>'isExtra')::BOOLEAN, FALSE)
  );
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_delete_schedule(p_token TEXT, p_schedule_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  DELETE FROM public.schedules WHERE id = p_schedule_id;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_create_exam(p_token TEXT, p_payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_eid TEXT;
  v_res JSONB;
BEGIN
  INSERT INTO public.exams (title, group_id, total_questions, share_mode, audience, published_at)
  VALUES (
    trim(p_payload->>'title'),
    NULLIF(p_payload->>'groupId', ''),
    GREATEST(1, (p_payload->>'totalQuestions')::INT),
    (COALESCE(p_payload->>'shareMode', 'individual'))::exam_share_mode,
    (COALESCE(p_payload->>'audience', 'parent_and_student'))::exam_audience,
    now()
  ) RETURNING id INTO v_eid;

  IF p_payload ? 'results' AND jsonb_typeof(p_payload->'results') = 'array' THEN
    FOR v_res IN SELECT * FROM jsonb_array_elements(p_payload->'results') LOOP
      INSERT INTO public.exam_results (exam_id, student_id, student_name, correct_count, score_text, note)
      VALUES (
        v_eid,
        NULLIF(v_res->>'studentId', ''),
        COALESCE(v_res->>'studentName', 'Şagird'),
        GREATEST(0, COALESCE((v_res->>'correctCount')::INT, 0)),
        COALESCE(v_res->>'scoreText', ''),
        COALESCE(v_res->>'note', '')
      );
    END LOOP;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_delete_exam(p_token TEXT, p_exam_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
BEGIN
  DELETE FROM public.exams WHERE id = p_exam_id;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_update_settings(p_token TEXT, p_payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_due_day INT;
  v_next_mode TEXT;
  v_next_dur INT;
BEGIN
  v_due_day := GREATEST(1, LEAST(31, round(COALESCE((p_payload->>'standardDueDay')::NUMERIC, (SELECT standard_due_day FROM public.app_settings WHERE id = 1), 1))::INT));
  v_next_mode := CASE
    WHEN (p_payload->>'dayLabelMode') IN ('names', 'numbers') THEN p_payload->>'dayLabelMode'
    ELSE NULL
  END;

  UPDATE public.app_settings SET
    m10_number = COALESCE(NULLIF(trim(p_payload->>'m10Number'), ''), m10_number),
    card_number = COALESCE(NULLIF(trim(p_payload->>'cardNumber'), ''), card_number),
    teacher_phone = COALESCE(NULLIF(trim(p_payload->>'teacherPhone'), ''), teacher_phone),
    wchat_handle = COALESCE(NULLIF(trim(p_payload->>'wchatHandle'), ''), wchat_handle),
    standard_price = CASE WHEN p_payload ? 'standardPrice' THEN GREATEST(0, COALESCE((p_payload->>'standardPrice')::NUMERIC, standard_price)) ELSE standard_price END,
    standard_due_day = CASE WHEN p_payload ? 'standardDueDay' THEN v_due_day ELSE standard_due_day END,
    standard_due_date = CASE WHEN p_payload ? 'standardDueDay' THEN public.current_month_due_date(v_due_day) ELSE standard_due_date END,
    grace_amount = CASE WHEN p_payload ? 'graceAmount' THEN GREATEST(0, COALESCE((p_payload->>'graceAmount')::NUMERIC, grace_amount)) ELSE grace_amount END,
    grace_unit = CASE WHEN p_payload ? 'graceUnit' THEN COALESCE((p_payload->>'graceUnit')::grace_unit, grace_unit) ELSE grace_unit END,
    day_label_mode = COALESCE(v_next_mode, day_label_mode),
    standard_lesson_duration_min = CASE
      WHEN p_payload ? 'standardLessonDurationMin' THEN
        CASE
          WHEN jsonb_typeof(p_payload->'standardLessonDurationMin') = 'null' OR COALESCE(p_payload->>'standardLessonDurationMin', '') = '' THEN NULL
          ELSE GREATEST(5, LEAST(600, round((p_payload->>'standardLessonDurationMin')::NUMERIC)::INT))
        END
      ELSE standard_lesson_duration_min
    END,
    reference_day_key = CASE WHEN p_payload ? 'referenceDayKey' THEN NULLIF(trim(COALESCE(p_payload->>'referenceDayKey', '')), '') ELSE reference_day_key END,
    reference_day_set_at = CASE WHEN p_payload ? 'referenceDaySetAt' THEN NULLIF(p_payload->>'referenceDaySetAt', '')::TIMESTAMPTZ ELSE reference_day_set_at END,
    auto_reset_enabled = CASE WHEN p_payload ? 'autoResetEnabled' THEN COALESCE((p_payload->>'autoResetEnabled')::BOOLEAN, FALSE) ELSE auto_reset_enabled END,
    auto_reset_day = CASE WHEN p_payload ? 'autoResetDay' THEN NULLIF(trim(COALESCE(p_payload->>'autoResetDay', '')), '') ELSE auto_reset_day END,
    auto_reset_time = CASE WHEN p_payload ? 'autoResetTime' THEN NULLIF(trim(COALESCE(p_payload->>'autoResetTime', '')), '') ELSE auto_reset_time END
  WHERE id = 1;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_review_payment(p_token TEXT, p_payment_id TEXT, p_decision TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_teacher public.users%ROWTYPE := public.require_teacher(p_token);
  v_pay public.payments%ROWTYPE;
BEGIN
  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ödəniş tapılmadı.'; END IF;
  IF p_decision = 'approve' THEN
    UPDATE public.payments SET status = 'approved', reviewed_at = now() WHERE id = p_payment_id;
    IF v_pay.parent_id IS NOT NULL THEN
      UPDATE public.users SET payment_status = 'paid', last_paid_at = now(), is_locked = FALSE, lock_reason = '', locked_at = NULL WHERE id = v_pay.parent_id;
      PERFORM public.push_notification(v_pay.parent_id, 'Ödəniş təsdiqləndi', v_pay.amount || ' ₼ məbləğində ödənişiniz təsdiqləndi.', 'payment_approved');
    END IF;
  ELSE
    UPDATE public.payments SET status = 'rejected', reviewed_at = now() WHERE id = p_payment_id;
    IF v_pay.parent_id IS NOT NULL THEN
      UPDATE public.users SET payment_status = 'due' WHERE id = v_pay.parent_id;
      PERFORM public.push_notification(v_pay.parent_id, 'Ödəniş rədd edildi', 'Ödəniş məlumatlarınız rədd edildi. Zəhmət olmasa yoxlayıb yenidən göndərin.', 'payment_rejected');
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'bootstrap', public.build_bootstrap_json(v_teacher.id));
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. BAŞLANĞIC MƏLUMATLAR (SEED)
-- ----------------------------------------------------------------------------
INSERT INTO public.app_settings (
  id, m10_number, card_number, teacher_phone, wchat_handle,
  standard_price, standard_due_day, standard_due_date, grace_amount, grace_unit, first_login_reset_version
)
VALUES (
  1, '60-579-65-91', '4169 7388 1234 5678', '60-579-65-91', 'MV_TOFİQ',
  80, 1, public.current_month_due_date(1), 3, 'gun', 1
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.users (
  id, role, username, full_name, email, phone, avatar_url, password_salt, password_hash,
  first_login_available, onboarding_completed, onboarding_username_changed,
  onboarding_email_added, onboarding_phone_added, onboarding_password_changed, payment_status
)
VALUES (
  'user_teacher_aynur', 'teacher', 'Aynur', 'Aynur Müəllimə',
  'tofiqahmedov667@gmail.com', '60-579-65-91',
  '/assets/aistudio/image_b5ffa73d_afc500d2.jpg',
  'bcrypt', crypt('tofiq1234', gen_salt('bf')),
  FALSE, TRUE, TRUE, TRUE, TRUE, TRUE, 'none'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.study_groups (id, name, description)
VALUES ('grp_9a', '9-cu sinif Buraxılış', 'Həftədə 3 dəfə riyaziyyat hazırlığı və sınaqlar')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.schedules (id, group_id, day_of_week, start_time, end_time, topic, room)
VALUES
  ('sch_1', 'grp_9a', 'Bazar ertəsi', '15:00', '16:30', 'Tənliklər və bərabərsizliklər', 'Əsas otaq'),
  ('sch_2', 'grp_9a', 'Çərşənbə',     '15:00', '16:30', 'Funksiyalar və qrafiklər',     'Əsas otaq'),
  ('sch_3', 'grp_9a', 'Cümə',         '15:00', '16:30', 'Həftəlik sınaq təhlili',       'Əsas otaq')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 8. RLS (Bütün cədvəllər birbaşa oxumaqdan qorunur; yalnız RPC işləyir)
-- ----------------------------------------------------------------------------
ALTER TABLE public.users             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_students   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_codes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_groups      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_students    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_parents     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedules         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_results      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_completions ENABLE ROW LEVEL SECURITY;

GRANT EXECUTE ON FUNCTION public.get_login_state() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_gmail_check(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_create_otp(TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_verify_otp(TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_first_login(TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_phone_login(TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_logout(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_bootstrap(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_mark_notifications_read(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_update(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_set_avatar(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parent_link_student(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parent_unlink_student(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payment_submit(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.message_send(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.message_mark_read(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_create_user(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_update_user(TEXT, TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_delete_user(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_reset_first_login(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_reset_all_first_login(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_mark_paid(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_create_group(TEXT, TEXT, TEXT, TEXT[], INTEGER, JSONB, TEXT[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_update_group(TEXT, TEXT, TEXT[], INTEGER, BOOLEAN, TEXT, TEXT, TEXT[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_send_group_message(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_delete_group(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_toggle_lesson_done(TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_rate_lesson_student(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_reset_lessons(TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_send_weekly_evaluations(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_create_schedule(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_delete_schedule(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_create_exam(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_delete_exam(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_update_settings(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_review_payment(TEXT, TEXT, TEXT) TO anon, authenticated;
