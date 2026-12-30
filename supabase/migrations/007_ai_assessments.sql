create table public.ai_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  assessment_type text not null check (assessment_type in ('daily', 'weekly', 'custom')),
  assessment_date date not null default current_date,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  topic_ids uuid[] not null default '{}'::uuid[],
  question_count integer not null check (question_count between 1 and 50),
  time_limit_minutes integer check (time_limit_minutes is null or time_limit_minutes between 1 and 180),
  score integer check (score is null or score between 0 and question_count),
  percentage numeric(5,2) check (percentage is null or percentage between 0 and 100),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.ai_assessment_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  assessment_id uuid not null,
  topic_id uuid references public.topics(id) on delete set null,
  subject_id uuid references public.subjects(id) on delete set null,
  question_text text not null,
  question_type text not null check (question_type in ('mcq', 'conceptual', 'practical', 'coding')),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  correct_answer text not null,
  explanation text not null default '',
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  problem_statement text not null default '',
  sample_input text not null default '',
  sample_output text not null default '',
  evaluation_criteria text not null default '',
  position integer not null check (position >= 0),
  created_at timestamptz not null default now(),
  foreign key (assessment_id, user_id)
    references public.ai_assessments(id, user_id) on delete cascade,
  unique (id, user_id),
  unique (assessment_id, position)
);

create or replace function public.validate_ai_assessment_question_ownership()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.topic_id is not null and not exists (
    select 1 from public.topics topic
    where topic.id = new.topic_id and topic.user_id = new.user_id
  ) then
    raise exception 'Assessment topics must belong to the assessment owner';
  end if;

  if new.subject_id is not null and not exists (
    select 1 from public.subjects subject
    where subject.id = new.subject_id and subject.user_id = new.user_id
  ) then
    raise exception 'Assessment subjects must belong to the assessment owner';
  end if;

  return new;
end;
$$;

create trigger trg_validate_ai_assessment_question_ownership
  before insert or update of user_id, topic_id, subject_id
  on public.ai_assessment_questions
  for each row execute function public.validate_ai_assessment_question_ownership();

create table public.ai_assessment_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  assessment_id uuid not null,
  question_id uuid not null,
  answer_text text not null default '',
  is_correct boolean not null,
  created_at timestamptz not null default now(),
  foreign key (assessment_id, user_id)
    references public.ai_assessments(id, user_id) on delete cascade,
  foreign key (question_id, user_id)
    references public.ai_assessment_questions(id, user_id) on delete cascade,
  unique (question_id)
);

create index idx_ai_assessments_user_date
  on public.ai_assessments(user_id, assessment_date desc);
create index idx_ai_assessments_user_status
  on public.ai_assessments(user_id, status);
create index idx_ai_assessment_questions_assessment
  on public.ai_assessment_questions(user_id, assessment_id, position);
create index idx_ai_assessment_questions_topic
  on public.ai_assessment_questions(user_id, topic_id);
create index idx_ai_assessment_answers_assessment
  on public.ai_assessment_answers(user_id, assessment_id);

alter table public.ai_assessments enable row level security;
alter table public.ai_assessment_questions enable row level security;
alter table public.ai_assessment_answers enable row level security;

create policy ai_assessments_select_own on public.ai_assessments
  for select to authenticated using ((select auth.uid()) = user_id);
create policy ai_assessments_insert_own on public.ai_assessments
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy ai_assessments_delete_own on public.ai_assessments
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy ai_assessment_questions_select_own on public.ai_assessment_questions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy ai_assessment_questions_insert_own on public.ai_assessment_questions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy ai_assessment_answers_select_own on public.ai_assessment_answers
  for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.ai_assessments from anon, authenticated;
revoke all on public.ai_assessment_questions from anon, authenticated;
revoke all on public.ai_assessment_answers from anon, authenticated;
grant select, insert, delete on public.ai_assessments to authenticated;
grant insert on public.ai_assessment_questions to authenticated;
grant select (id, user_id, assessment_id, topic_id, subject_id, question_text, question_type, options, difficulty, problem_statement, sample_input, sample_output, evaluation_criteria, position, created_at)
  on public.ai_assessment_questions to authenticated;
grant select on public.ai_assessment_answers to authenticated;

create or replace function public.submit_ai_assessment(
  p_assessment_id uuid,
  p_answers jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assessment public.ai_assessments%rowtype;
  v_question_count integer;
  v_answer_count integer;
  v_score integer;
begin
  if auth.uid() is null or jsonb_typeof(p_answers) <> 'array' then
    raise exception 'Invalid assessment submission';
  end if;

  select * into v_assessment
  from public.ai_assessments
  where id = p_assessment_id and user_id = auth.uid()
  for update;

  if not found or v_assessment.status <> 'in_progress' then
    raise exception 'Assessment is unavailable or already submitted';
  end if;

  select count(*) into v_question_count
  from public.ai_assessment_questions
  where assessment_id = p_assessment_id and user_id = auth.uid();

  select count(*) into v_answer_count
  from jsonb_array_elements(p_answers);

  if v_question_count <> v_assessment.question_count or v_answer_count <> v_question_count
     or (select count(distinct value ->> 'question_id') from jsonb_array_elements(p_answers)) <> v_answer_count then
    raise exception 'Answers must include each assessment question exactly once';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_answers) submitted
    left join public.ai_assessment_questions question
      on question.id = (submitted.value ->> 'question_id')::uuid
      and question.assessment_id = p_assessment_id
      and question.user_id = auth.uid()
    where question.id is null
      or jsonb_typeof(submitted.value) <> 'object'
      or length(coalesce(submitted.value ->> 'answer_text', '')) > 10000
      or (
        question.question_type = 'coding'
        and coalesce(submitted.value ->> 'self_assessment', '') not in ('true', 'false')
      )
  ) then
    raise exception 'Submission contains invalid answers';
  end if;

  insert into public.ai_assessment_answers (
    user_id, assessment_id, question_id, answer_text, is_correct
  )
  select
    auth.uid(),
    p_assessment_id,
    question.id,
    coalesce(submitted.value ->> 'answer_text', ''),
    case
      when question.question_type = 'coding'
        then (submitted.value ->> 'self_assessment')::boolean
      else lower(trim(coalesce(submitted.value ->> 'answer_text', '')))
        = lower(trim(question.correct_answer))
    end
  from jsonb_array_elements(p_answers) submitted
  join public.ai_assessment_questions question
    on question.id = (submitted.value ->> 'question_id')::uuid
    and question.assessment_id = p_assessment_id
    and question.user_id = auth.uid();

  select count(*) filter (where is_correct) into v_score
  from public.ai_assessment_answers
  where assessment_id = p_assessment_id and user_id = auth.uid();

  update public.ai_assessments
  set status = 'completed',
      score = v_score,
      percentage = round((v_score::numeric / v_question_count) * 100, 2),
      completed_at = now()
  where id = p_assessment_id and user_id = auth.uid();

  return jsonb_build_object(
    'score', v_score,
    'question_count', v_question_count,
    'percentage', round((v_score::numeric / v_question_count) * 100, 2)
  );
end;
$$;

revoke all on function public.submit_ai_assessment(uuid, jsonb) from public, anon;
grant execute on function public.submit_ai_assessment(uuid, jsonb) to authenticated;

create or replace function public.review_ai_assessment(p_assessment_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'assessment', to_jsonb(assessment),
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', question.id,
          'assessment_id', question.assessment_id,
          'topic_id', question.topic_id,
          'subject_id', question.subject_id,
          'question_text', question.question_text,
          'question_type', question.question_type,
          'options', question.options,
          'correct_answer', question.correct_answer,
          'explanation', question.explanation,
          'difficulty', question.difficulty,
          'problem_statement', question.problem_statement,
          'sample_input', question.sample_input,
          'sample_output', question.sample_output,
          'evaluation_criteria', question.evaluation_criteria,
          'position', question.position,
          'answer_text', answer.answer_text,
          'is_correct', answer.is_correct
        ) order by question.position
      )
      from public.ai_assessment_questions question
      join public.ai_assessment_answers answer
        on answer.question_id = question.id and answer.user_id = auth.uid()
      where question.assessment_id = assessment.id and question.user_id = auth.uid()
    ), '[]'::jsonb)
  )
  from public.ai_assessments assessment
  where assessment.id = p_assessment_id
    and assessment.user_id = auth.uid()
    and assessment.status = 'completed'
    and auth.uid() is not null;
$$;

revoke all on function public.review_ai_assessment(uuid) from public, anon;
grant execute on function public.review_ai_assessment(uuid) to authenticated;
