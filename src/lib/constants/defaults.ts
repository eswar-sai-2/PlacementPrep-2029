export const DEFAULT_PROFILE = {
  degree: "B.Tech",
  branch: "Artificial Intelligence and Machine Learning (AIML)",
  current_year: 2,
  university: "Aditya University",
  graduation_year: 2029,
  cgpa: 8.15,
  preferred_language: "Python",
  dsa_level: "Beginner" as const,
  python_level: "Intermediate" as const,
  aiml_level: "Basic" as const,
  career_goal:
    "Become an AI Engineer and prepare for software engineering and AI-related placement opportunities.",
  target_salary_range: "₹8–12 LPA",
  job_location: "Anywhere in India",
};

export const DEFAULT_DAILY_ALLOCATION: Array<{
  slot: string;
  durationMinutes: number;
  accentColor: string;
  description: string;
}> = [
  {
    slot: "DSA with Python",
    durationMinutes: 40,
    accentColor: "#14b8a6",
    description: "Core problem solving, patterns, dry runs, and Python implementation.",
  },
  {
    slot: "Python / SQL / DBMS",
    durationMinutes: 30,
    accentColor: "#38bdf8",
    description: "Language mastery, databases, queries, and CS fundamentals.",
  },
  {
    slot: "Project Development",
    durationMinutes: 35,
    accentColor: "#a78bfa",
    description: "Git, APIs, FastAPI, PostgreSQL, and hands-on engineering.",
  },
  {
    slot: "Aptitude / English",
    durationMinutes: 15,
    accentColor: "#fbbf24",
    description: "Quantitative reasoning, verbal ability, and speaking practice.",
  },
];

export const DEFAULT_ROADMAP_START_DATE = "2027-01-04";
export const DEFAULT_ROADMAP_END_DATE = "2027-03-28";
export const PREPARATION_TIME_ZONE = "Asia/Kolkata";
export const DEFAULT_DAILY_TARGET_MINUTES = 120;
export const DEFAULT_REVISION_INTERVALS_DAYS = [1, 3, 7, 14, 30];

export const DEFAULT_SUBJECTS = [
  { name: "DSA", slug: "dsa", category: "Core", color: "#14b8a6", default_duration_minutes: 40 },
  { name: "Python", slug: "python", category: "Core", color: "#38bdf8", default_duration_minutes: 30 },
  { name: "SQL", slug: "sql", category: "Database", color: "#22d3ee", default_duration_minutes: 30 },
  { name: "DBMS", slug: "dbms", category: "Core CS", color: "#60a5fa", default_duration_minutes: 30 },
  { name: "OOP", slug: "oop", category: "Core CS", color: "#818cf8", default_duration_minutes: 30 },
  { name: "Projects", slug: "projects", category: "Development", color: "#a78bfa", default_duration_minutes: 35 },
  { name: "Aptitude", slug: "aptitude", category: "Placement", color: "#fbbf24", default_duration_minutes: 15 },
  { name: "English Communication", slug: "english-communication", category: "Placement", color: "#fb923c", default_duration_minutes: 15 },
  { name: "Operating Systems", slug: "operating-systems", category: "Core CS", color: "#34d399", default_duration_minutes: 30 },
  { name: "Computer Networks", slug: "computer-networks", category: "Core CS", color: "#2dd4bf", default_duration_minutes: 30 },
  { name: "AI/ML", slug: "ai-ml", category: "AI Engineering", color: "#c084fc", default_duration_minutes: 40 },
  { name: "Agentic AI", slug: "agentic-ai", category: "AI Engineering", color: "#f472b6", default_duration_minutes: 40 },
];
