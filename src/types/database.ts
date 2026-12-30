export type DifficultyLevel = "Beginner" | "Intermediate" | "Advanced";

export type TaskStatus =
  | "Not Started"
  | "In Progress"
  | "Completed"
  | "Pending"
  | "Needs Revision";

export type WatchedStatus = "Not Watched" | "Watching" | "Completed";

export type TestType =
  | "Weekly Test"
  | "DSA Assessment"
  | "Python Assessment"
  | "SQL Assessment"
  | "Aptitude Test"
  | "Mock Interview"
  | "Coding Contest"
  | "Other";

export type RevisionStatus =
  | "Scheduled"
  | "Completed"
  | "Skipped"
  | "Needs Another Review";

export type ResourceType =
  | "Documentation"
  | "Practice Question"
  | "Article"
  | "Repository"
  | "Book"
  | "PDF"
  | "Other";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string;
  degree: string;
  branch: string;
  current_year: number;
  university: string;
  graduation_year: number;
  cgpa: number | null;
  preferred_language: string;
  dsa_level: "Beginner" | "Intermediate" | "Advanced";
  python_level: "Beginner" | "Intermediate" | "Advanced";
  aiml_level: "Basic" | "Beginner" | "Intermediate" | "Advanced";
  career_goal: string;
  target_salary_range: string;
  job_location: string;
  created_at: string;
  updated_at: string;
}

export interface UserSettings {
  id: string;
  user_id: string;
  daily_study_target_minutes: number;
  preferred_start_time: string;
  learning_days: number[];
  weekly_revision_day: number;
  subject_durations: Record<string, number>;
  preferred_timezone: string;
  subject_goals: Record<string, { daily_minutes?: number; weekly_minutes?: number }>;
  roadmap_start_date: string;
  enable_spaced_repetition: boolean;
  revision_intervals_days: number[];
  reminders_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface Subject {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  category: string;
  color: string;
  default_duration_minutes: number;
  description: string;
  is_archived: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface RoadmapWeek {
  id: string;
  user_id: string;
  week_number: number;
  title: string;
  focus_summary: string;
  start_date: string;
  end_date: string;
  phase: string;
  is_custom: boolean;
  created_at: string;
  updated_at: string;
}

export interface RoadmapDay {
  id: string;
  user_id: string;
  week_id: string;
  day_date: string;
  day_of_week: number;
  day_name: string;
  is_revision_day: boolean;
  daily_note: string;
  created_at: string;
  updated_at: string;
}

export interface Topic {
  id: string;
  user_id: string;
  subject_id: string | null;
  name: string;
  description: string;
  difficulty: DifficultyLevel;
  status: TaskStatus;
  learning_objective: string;
  date_started: string | null;
  date_completed: string | null;
  total_time_minutes: number;
  understanding_rating: number | null;
  is_core_foundation: boolean;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  subject_id: string | null;
  topic_id: string | null;
  roadmap_week_id: string | null;
  roadmap_day_id: string | null;
  parent_task_id: string | null;
  activity_slot: string;
  title: string;
  description: string;
  learning_objective: string;
  original_scheduled_date: string;
  scheduled_date: string;
  planned_duration_minutes: number;
  actual_duration_minutes: number;
  status: TaskStatus;
  priority: 1 | 2 | 3;
  is_revision_day_task: boolean;
  notes: string;
  completed_at: string | null;
  reschedule_count: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface TaskRescheduleHistory {
  id: string;
  user_id: string;
  task_id: string;
  original_date: string;
  previous_scheduled_date: string;
  new_scheduled_date: string;
  reason: string;
  created_at: string;
}

export interface StudySession {
  id: string;
  user_id: string;
  task_id: string | null;
  topic_id: string | null;
  subject_id: string | null;
  session_date: string;
  started_at: string | null;
  ended_at: string | null;
  duration_minutes: number;
  notes: string;
  created_at: string;
}

export interface LearningResource {
  id: string;
  user_id: string;
  subject_id: string | null;
  topic_id: string | null;
  task_id: string | null;
  resource_type: ResourceType;
  title: string;
  url: string;
  description: string;
  is_completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface YouTubeVideo {
  id: string;
  user_id: string;
  subject_id: string | null;
  topic_id: string | null;
  title: string;
  youtube_url: string;
  channel_name: string;
  description: string;
  duration_minutes: number | null;
  watched_status: WatchedStatus;
  date_watched: string | null;
  personal_notes: string;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  user_id: string;
  subject_id: string | null;
  topic_id: string | null;
  title: string;
  content: string;
  tags: string[];
  resource_links: string[];
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface TestResult {
  id: string;
  user_id: string;
  subject_id: string | null;
  topic_id: string | null;
  test_name: string;
  syllabus_covered: string;
  test_date: string;
  marks_obtained: number;
  total_marks: number;
  percentage: number;
  test_type: TestType;
  remarks: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface Revision {
  id: string;
  user_id: string;
  topic_id: string;
  subject_id: string | null;
  revision_number: number;
  scheduled_date: string;
  completed_date: string | null;
  status: RevisionStatus;
  duration_minutes: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export type AIAssessmentType = "daily" | "weekly" | "custom";
export type AIAssessmentStatus = "in_progress" | "completed";
export type AIAssessmentQuestionType = "mcq" | "conceptual" | "practical" | "coding";
export type AIAssessmentDifficulty = "easy" | "medium" | "hard";

export interface AIAssessment {
  id: string;
  user_id: string;
  assessment_type: AIAssessmentType;
  assessment_date: string;
  status: AIAssessmentStatus;
  topic_ids: string[];
  question_count: number;
  time_limit_minutes: number | null;
  score: number | null;
  percentage: number | null;
  started_at: string;
  completed_at: string | null;
  created_at: string;
}

export interface AIAssessmentQuestion {
  id: string;
  assessment_id: string;
  topic_id: string | null;
  subject_id: string | null;
  question_text: string;
  question_type: AIAssessmentQuestionType;
  options: string[];
  difficulty: AIAssessmentDifficulty;
  problem_statement: string;
  sample_input: string;
  sample_output: string;
  evaluation_criteria: string;
  position: number;
}

export interface AIAssessmentReviewQuestion extends AIAssessmentQuestion {
  correct_answer: string;
  explanation: string;
  answer_text: string;
  is_correct: boolean;
}

export interface AIAssessmentQuestionStat {
  assessment_id: string;
  topic_id: string | null;
  subject_id: string | null;
  is_correct: boolean;
}
