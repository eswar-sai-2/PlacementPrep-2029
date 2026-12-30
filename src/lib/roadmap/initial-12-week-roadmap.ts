import { addDays } from "@/lib/utils/dates";

export interface RoadmapSeedTask {
  activity_slot:
    | "DSA with Python"
    | "Python / SQL / DBMS"
    | "Project Development"
    | "Aptitude / English"
    | "Revision & Testing";
  subject_slug: string;
  title: string;
  description: string;
  learning_objective: string;
  planned_duration_minutes: number;
  priority: 1 | 2 | 3;
  is_revision_day_task?: boolean;
  difficulty?: "Beginner" | "Intermediate" | "Advanced";
}

export interface RoadmapSeedDay {
  day_of_week: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  day_name: string;
  day_date: string;
  is_revision_day: boolean;
  daily_note: string;
  tasks: RoadmapSeedTask[];
}

export interface RoadmapSeedWeek {
  week_number: number;
  title: string;
  focus_summary: string;
  start_date: string;
  end_date: string;
  phase: string;
  days: RoadmapSeedDay[];
}

const DAY_NAMES: Array<{ dow: 1 | 2 | 3 | 4 | 5 | 6 | 7; name: string }> = [
  { dow: 1, name: "Monday" },
  { dow: 2, name: "Tuesday" },
  { dow: 3, name: "Wednesday" },
  { dow: 4, name: "Thursday" },
  { dow: 5, name: "Friday" },
  { dow: 6, name: "Saturday" },
  { dow: 7, name: "Sunday" },
];

type DayTasksTuple = [
  RoadmapSeedTask[], // First regular learning group
  RoadmapSeedTask[], // Second regular learning group
  RoadmapSeedTask[], // Third regular learning group
  RoadmapSeedTask[], // Fourth regular learning group
  RoadmapSeedTask[], // Fifth regular learning group
  RoadmapSeedTask[], // Sixth regular learning group
  RoadmapSeedTask[], // Weekly revision group
];

function dsa(title: string, objective: string, duration = 40, priority: 1 | 2 | 3 = 1): RoadmapSeedTask {
  return {
    activity_slot: "DSA with Python",
    subject_slug: "dsa",
    title,
    description: `Practice and implement "${title}" in Python with dry runs and edge cases.`,
    learning_objective: objective,
    planned_duration_minutes: duration,
    priority,
    difficulty: "Beginner",
  };
}

function core(
  subject_slug: "python" | "sql" | "dbms" | "oop",
  title: string,
  objective: string,
  duration = 30,
  priority: 1 | 2 | 3 = 1
): RoadmapSeedTask {
  return {
    activity_slot: "Python / SQL / DBMS",
    subject_slug,
    title,
    description: `Study concepts and write small practice examples for "${title}".`,
    learning_objective: objective,
    planned_duration_minutes: duration,
    priority,
    difficulty: subject_slug === "python" ? "Intermediate" : "Beginner",
  };
}

function proj(title: string, objective: string, duration = 35, priority: 1 | 2 | 3 = 2): RoadmapSeedTask {
  return {
    activity_slot: "Project Development",
    subject_slug: "projects",
    title,
    description: `Hands-on engineering task: ${title}.`,
    learning_objective: objective,
    planned_duration_minutes: duration,
    priority,
    difficulty: "Beginner",
  };
}

function apt(
  title: string,
  objective: string,
  subject_slug: "aptitude" | "english-communication" = "aptitude",
  duration = 15
): RoadmapSeedTask {
  return {
    activity_slot: "Aptitude / English",
    subject_slug,
    title,
    description:
      subject_slug === "english-communication"
        ? `Focused communication practice: ${title}.`
        : `Solve timed practice problems on ${title}.`,
    learning_objective: objective,
    planned_duration_minutes: duration,
    priority: 2,
    difficulty: "Beginner",
  };
}

function sun(
  title: string,
  objective: string,
  subject_slug: string = "dsa",
  duration = 30
): RoadmapSeedTask {
  return {
    activity_slot: "Revision & Testing",
    subject_slug,
    title,
    description: `Sunday review & assessment: ${title}.`,
    learning_objective: objective,
    planned_duration_minutes: duration,
    priority: 1,
    is_revision_day_task: true,
    difficulty: "Beginner",
  };
}

function buildWeek(
  weekNumber: number,
  startDate: string,
  title: string,
  focusSummary: string,
  phase: string,
  daysTasks: DayTasksTuple,
  revisionNote = "Weekly revision, practice tests, review pending tasks, update marks, plan next week, and rest.",
  preferredRevisionDay: 1 | 2 | 3 | 4 | 5 | 6 | 7 = 7
): RoadmapSeedWeek {
  let regularTaskGroupIndex = 0;
  const days: RoadmapSeedDay[] = Array.from({ length: 7 }, (_, index) => {
    const dayDate = addDays(startDate, index);
    const [year, month, day] = dayDate.split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay() || 7;
    const dayInfo = DAY_NAMES.find(({ dow }) => dow === weekday);
    if (!dayInfo) throw new Error(`Could not resolve weekday for ${dayDate}.`);
    const isRevisionDay = dayInfo.dow === preferredRevisionDay;
    return {
      day_of_week: dayInfo.dow,
      day_name: dayInfo.name,
      day_date: dayDate,
      is_revision_day: isRevisionDay,
      daily_note: isRevisionDay ? revisionNote : "",
      tasks: isRevisionDay ? daysTasks[6] : daysTasks[regularTaskGroupIndex++],
    };
  });

  return {
    week_number: weekNumber,
    title,
    focus_summary: focusSummary,
    start_date: startDate,
    end_date: addDays(startDate, 6),
    phase,
    days,
  };
}

export const INITIAL_ROADMAP_START_DATE = "2027-01-04";

export function buildInitial12WeekRoadmap(
  startDate = INITIAL_ROADMAP_START_DATE,
  preferredRevisionDay: 1 | 2 | 3 | 4 | 5 | 6 | 7 = 7
): RoadmapSeedWeek[] {
  const s = startDate;
  const wk = (n: number) => addDays(s, (n - 1) * 7);

  const weeks = [
    // WEEK 1: Jan 4–10, 2027
    buildWeek(
      1,
      wk(1),
      "Arrays Basics, Python Functions & Git Setup",
      "Build core Python list fluency, revisit functions, initialize GitHub workflow, and start Percentages + daily English speaking.",
      "Foundation",
      [
        [
          dsa("Introduction to arrays and lists", "Understand how Python lists store ordered data, memory basics, and dynamic sizing."),
          core("python", "Functions revision", "Review defining and calling functions cleanly with def."),
          proj("Set up GitHub repository", "Create a structured PlacementPrep repository on GitHub."),
          apt("Percentages – concepts & formulas", "Master fraction-to-percentage conversions and basic formulas."),
        ],
        [
          dsa("List creation and indexing", "Create lists, access elements with positive/negative indices, and handle bounds."),
          core("python", "Parameters and arguments", "Use positional, keyword, default, and *args/**kwargs parameters."),
          proj("Learn Git basics", "Understand working tree, staging area, commits, and remote origin."),
          apt("Daily English speaking practice", "Speak for 5–10 minutes explaining today's Python list concepts aloud.", "english-communication"),
        ],
        [
          dsa("Array/list traversal", "Iterate lists using index loops, range(), enumerate(), and direct iteration."),
          core("python", "Return values", "Return single and multiple values and distinguish print() vs return."),
          proj("Practice Git commands", "Run git init, status, add, commit, push, and pull confidently."),
          apt("Percentages – basic problems", "Solve increase/decrease percentage problems accurately."),
        ],
        [
          dsa("Find the largest element", "Implement linear scan to find the maximum element without built-in max()."),
          core("python", "Local and global variables", "Understand variable scope, lifetime, and avoiding unintended global state."),
          proj("Practice Git workflow on repo", "Add Python practice scripts and push clean atomic commits."),
          apt("Daily English speaking practice", "Summarize your largest-element algorithm clearly in English.", "english-communication"),
        ],
        [
          dsa("Find the smallest element", "Implement linear scan to find the minimum element and handle empty/edge cases."),
          core("python", "Lambda functions", "Write concise single-expression lambda functions and pair with key/map/filter."),
          proj("Organize folders & commit history", "Structure DSA/Python practice folders cleanly with Git."),
          apt("Percentages – applied word problems", "Solve successive percentage change and exam-score questions."),
        ],
        [
          dsa("Calculate sum and average", "Compute running sum and average safely (handling empty lists) with O(n) scan."),
          core("python", "Function practice", "Build 4–5 small reusable Python functions combining args, returns, and lambdas."),
          proj("Verify GitHub repo sync", "Confirm all Week 1 scripts are committed and pushed cleanly to GitHub."),
          apt("English speaking & Percentages recap", "Record or practice a 2-minute Week 1 self-introduction and recap.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Arrays basics)", "Review indexing, traversal, min/max, sum/average and take a short self-test.", "dsa", 40),
          sun("Python functions revision", "Revisit functions, parameters, scope, and lambda edge cases.", "python", 25),
          sun("Review pending tasks, update marks & plan Week 2", "Log test marks in Marks & Tests, reschedule pending items, and rest.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 2: Jan 11–17, 2027
    buildWeek(
      2,
      wk(2),
      "Array Manipulation, Python Collections & Git Branches",
      "Deepen array problem solving, master Python lists/tuples/sets, practice Git branching & READMEs, and study Ratios & Proportions.",
      "Foundation",
      [
        [
          dsa("Reverse an array", "Reverse a list in-place using swapping without extra slicing memory."),
          core("python", "Lists", "Review mutability, copying (shallow vs reference), and nested lists."),
          proj("GitHub commits best practices", "Write clear, descriptive commit messages and check git log."),
          apt("Ratios and proportions – basics", "Simplify ratios and understand direct vs inverse proportion."),
        ],
        [
          dsa("Find the second-largest element", "Track max and second_max in a single O(n) pass handling duplicates."),
          core("python", "List methods", "Practice append, extend, insert, pop, remove, sort, reverse, and count."),
          proj("Git branches – create & switch", "Create feature branches, inspect git branch, and switch safely."),
          apt("Daily English speaking practice", "Explain how your single-pass second-largest logic works aloud.", "english-communication"),
        ],
        [
          dsa("Count even and odd numbers", "Count even and odd values in an array with clean edge-case checks."),
          core("python", "List comprehension", "Transform and filter lists concisely with readable comprehensions."),
          proj("Merge branches & resolve basics", "Practice merging a feature branch into main and checking git diff."),
          apt("Ratios and proportions – problems", "Solve mixture and sharing word problems using ratio units."),
        ],
        [
          dsa("Remove duplicates", "Remove duplicate elements preserving order and compare O(n^2) vs set approach."),
          core("python", "Tuples", "Understand tuple immutability, packing/unpacking, and when to prefer tuples."),
          proj("README creation fundamentals", "Draft a clean README.md documenting project purpose and structure."),
          apt("Daily English speaking practice", "Describe why immutability matters for Python tuples.", "english-communication"),
        ],
        [
          dsa("Find the missing number", "Find the missing value in 1..n using sum formula and compare edge cases."),
          core("python", "Sets", "Use union, intersection, difference, and O(1) membership checks."),
          proj("Polish README & push branch PR", "Add setup steps and usage notes to README.md and push to GitHub."),
          apt("Ratios and proportions – practice", "Complete timed practice questions on proportions."),
        ],
        [
          dsa("Array practice", "Solve 3–4 mixed Week 2 array problems under timed conditions."),
          core("python", "Collections practice and revision", "Combine list comprehensions, tuples, and sets in small exercises."),
          proj("Review Git branching workflow", "Practice clean branch cleanup and inspect final repository layout."),
          apt("English speaking & ratio recap", "Summarize Week 2 takeaways clearly in 2–3 minutes.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Array problems)", "Re-solve reversed/second-largest/duplicates/missing number and score yourself.", "dsa", 40),
          sun("Python lists, tuples & sets revision", "Review methods, comprehensions, and time-complexity intuition.", "python", 25),
          sun("Review pending tasks, update marks & plan Week 3", "Update Marks & Tests, handle pending tasks, and plan next week.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 3: Jan 18–24, 2027
    buildWeek(
      3,
      wk(3),
      "String Algorithms, Dictionaries & HTTP Fundamentals",
      "Build string manipulation fluency, master Python dicts, learn HTTP/JSON fundamentals, and practice Averages.",
      "Foundation",
      [
        [
          dsa("String fundamentals", "Understand string immutability, ASCII/Unicode basics, and character access."),
          core("python", "String methods", "Practice strip, split, join, replace, find, lower, upper, and isalnum."),
          proj("HTTP fundamentals", "Understand client-server model, URLs, methods (GET/POST/PUT/DELETE), and status codes."),
          apt("Averages – concepts & formulas", "Master mean, combined average, and age/weight-replacement tricks."),
        ],
        [
          dsa("Reverse a string", "Reverse a string manually using index traversal and list join."),
          core("python", "String slicing", "Master start:stop:step slicing, negative indices, and reversal idioms."),
          proj("HTTP requests and responses", "Inspect headers, query params, path params, and status codes in browser DevTools."),
          apt("Daily English speaking practice", "Explain HTTP request-response cycle aloud in simple English.", "english-communication"),
        ],
        [
          dsa("Check palindrome", "Check string palindromes ignoring case/spaces where required."),
          core("python", "String formatting", "Use f-strings cleanly for debugging, logs, and readable output."),
          proj("JSON fundamentals", "Read/write JSON objects, arrays, nested structures, and Python json module."),
          apt("Averages – practice problems", "Solve timed problems on moving averages and missing values."),
        ],
        [
          dsa("Count vowels and consonants", "Classify alphabetic characters accurately while ignoring spaces/digits."),
          core("python", "Dictionaries", "Master key-value mappings, hashability rules, and safe lookup patterns."),
          proj("Inspect real JSON API responses", "Call a public read-only JSON endpoint and parse fields in Python."),
          apt("Daily English speaking practice", "Walk through dictionary lookup advantages over lists.", "english-communication"),
        ],
        [
          dsa("Character frequency", "Build a frequency map of characters in a string in O(n) time."),
          core("python", "Dictionary methods", "Use get(), keys(), values(), items(), update(), pop(), and dict comprehensions."),
          proj("Practice parsing HTTP + JSON payloads", "Handle status codes and malformed JSON gracefully in a Python snippet."),
          apt("Averages – word problems", "Complete 8–10 average word problems and review mistakes."),
        ],
        [
          dsa("Check anagrams", "Compare two strings for anagram equivalence using frequency counts vs sorting."),
          core("python", "Strings & dictionaries practice", "Solve 4 mini exercises combining slicing, formatting, and dicts."),
          proj("HTTP & JSON mini recap notes", "Document key HTTP status codes (200, 201, 400, 401, 403, 404, 500) in notes."),
          apt("English speaking & weekly recap", "Practice answering 'Explain HTTP and JSON' like an interview question.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Strings)", "Test palindrome, frequency, and anagram problems without peeking at notes.", "dsa", 40),
          sun("Python strings & dicts revision", "Review slicing, f-strings, and dictionary methods.", "python", 25),
          sun("Review pending tasks, update marks & plan Week 4", "Record marks, resolve pending tasks, and plan Week 4.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 4: Jan 25–31, 2027
    buildWeek(
      4,
      wk(4),
      "Hashing Patterns, File/Exception Handling & REST/FastAPI Intro",
      "Solve core hashing interview problems, master Python file I/O and exceptions, learn REST API basics, and study Profit & Loss.",
      "Foundation",
      [
        [
          dsa("Hash maps and sets", "Understand why hashing enables O(1) average lookup and when to use dict vs set."),
          core("python", "Modules and imports", "Organize code into modules, packages, and clean relative/absolute imports."),
          proj("REST API fundamentals", "Learn statelessness, resource naming, CRUD mapping, and REST best practices."),
          apt("Profit and loss – concepts", "Master CP, SP, profit %, loss %, markup, and discount formulas."),
        ],
        [
          dsa("Two Sum problem", "Solve Two Sum in O(n) using a hash map storing seen value-to-index pairs."),
          core("python", "File handling basics", "Understand file modes (r, w, a, r+) and the with-statement context manager."),
          proj("REST endpoints design exercise", "Design URLs and payloads for a simple task/student management API."),
          apt("Daily English speaking practice", "Explain your O(n) Two Sum solution clearly as in an interview.", "english-communication"),
        ],
        [
          dsa("Duplicate detection", "Detect duplicates in a list in O(n) time using a set and analyze space trade-off."),
          core("python", "Reading and writing files", "Read line-by-line, write text/JSON files safely, and handle UTF-8 encoding."),
          proj("Introduction to FastAPI", "Understand ASGI, automatic OpenAPI docs (/docs), and Pydantic type hints."),
          apt("Profit and loss – discount problems", "Solve successive discount and marked-price problems."),
        ],
        [
          dsa("Frequency counting", "Apply dict counting patterns to find most-frequent elements and group values."),
          core("python", "Exception handling", "Understand common exceptions (ValueError, KeyError, FileNotFoundError, ZeroDivisionError)."),
          proj("Explore FastAPI architecture", "Trace how request validation, routes, and JSON responses work in FastAPI."),
          apt("Daily English speaking practice", "Explain why try/except/finally improves reliability.", "english-communication"),
        ],
        [
          dsa("First non-repeating character", "Use a two-pass frequency dictionary to locate the first unique character."),
          core("python", "try, except and finally", "Write clean exception handlers with else/finally and avoid bare except."),
          proj("Prepare environment for FastAPI", "Plan project folder layout (app/main.py, schemas, routers) for Week 5."),
          apt("Profit and loss – mixed practice", "Practice 10 timed questions and verify shortcut errors."),
        ],
        [
          dsa("Hashing practice", "Solve 3–4 hashing problems independently and trace time/space complexity."),
          core("python", "Modules, files & exceptions practice", "Write a small JSON-backed CLI snippet with safe error handling."),
          proj("Draft REST API spec for starter app", "List endpoints, request fields, and expected status codes."),
          apt("English speaking & Phase 1 recap", "Summarize your Month 1 progress (Weeks 1–4) aloud.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Hashing)", "Review Two Sum, duplicates, frequency counts, and unique character problems.", "dsa", 40),
          sun("Python files & exceptions revision", "Revise context managers, JSON I/O, and exception flow.", "python", 25),
          sun("Review pending tasks, update marks & plan Week 5", "Log test results, check overdue items, and prepare for Week 5.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 5: Feb 1–7, 2027
    buildWeek(
      5,
      wk(5),
      "Two Pointers, Python OOP Basics & FastAPI Setup",
      "Learn the two-pointers pattern, Python classes/objects/constructors, install FastAPI and build routes, and study Time & Work.",
      "Core Building",
      [
        [
          dsa("Two pointers introduction", "Understand opposite-ends vs fast/slow pointer patterns on sorted arrays."),
          core("oop", "OOP introduction", "Understand why object-oriented design models data and behavior cleanly."),
          proj("FastAPI installation", "Create a Python virtual environment and install FastAPI + Uvicorn."),
          apt("Time and work – concepts", "Understand work-rate fractions and the LCM efficiency method."),
        ],
        [
          dsa("Pair sum (two pointers)", "Solve sorted pair sum in O(n) time and O(1) extra space."),
          core("oop", "Classes", "Define Python classes with clear responsibilities and naming."),
          proj("FastAPI project setup", "Create app structure, health route, and run uvicorn --reload."),
          apt("Daily English speaking practice", "Explain opposite-ends two pointers out loud.", "english-communication"),
        ],
        [
          dsa("Palindrome using two pointers", "Validate palindromes in-place with left and right pointers."),
          core("oop", "Objects", "Instantiate objects and understand self and instance attribute independence."),
          proj("Basic API routes", "Implement GET routes with path and query parameters and inspect /docs."),
          apt("Time and work – practice", "Solve combined-efficiency and alternating-days questions."),
        ],
        [
          dsa("Remove duplicates (two pointers)", "Deduplicate a sorted array in-place using slow/fast pointers."),
          core("oop", "Constructors (__init__)", "Initialize valid object state cleanly using __init__."),
          proj("POST route & response model", "Add a POST route returning JSON with HTTP 201 status."),
          apt("Daily English speaking practice", "Describe classes vs objects with a real-world example.", "english-communication"),
        ],
        [
          dsa("Move zeros", "Shift all zeros to the end while preserving relative order of non-zeros."),
          core("oop", "Methods", "Write instance methods, helper methods, and understand __str__."),
          proj("Test FastAPI routes in /docs", "Verify query/path/body behavior and error responses in Swagger UI."),
          apt("Time and work – pipes & cisterns", "Apply rate concepts to inlet/outlet problems."),
        ],
        [
          dsa("Two pointers mixed practice", "Re-solve 2–3 two-pointer problems focusing on boundary conditions."),
          core("oop", "OOP basics practice", "Build a small Student or Task class exercising init and methods."),
          proj("Commit FastAPI starter to GitHub", "Add requirements.txt, .gitignore, and push clean commits."),
          apt("English speaking & weekly recap", "Practice a 2-minute walkthrough of your FastAPI starter API.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Two Pointers)", "Re-implement pair sum, palindrome, deduplicate, and move zeros.", "dsa", 40),
          sun("OOP fundamentals revision", "Review classes, objects, __init__, and methods.", "oop", 25),
          sun("Review pending tasks, update marks & plan Week 6", "Update marks, clear pending tasks, and plan Week 6.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 6: Feb 8–14, 2027
    buildWeek(
      6,
      wk(6),
      "Sliding Window, OOP Pillars & FastAPI Validation",
      "Master fixed/variable sliding windows, the 4 OOP pillars, FastAPI validation & testing, and Speed/Time/Distance.",
      "Core Building",
      [
        [
          dsa("Sliding window introduction", "Understand why reusing overlapping window sums cuts O(n*k) to O(n)."),
          core("oop", "Inheritance", "Share behavior cleanly via single inheritance and super()."),
          proj("FastAPI request methods", "Implement GET, POST, PUT, PATCH, and DELETE endpoints cleanly."),
          apt("Speed, time and distance – concepts", "Convert km/h ↔ m/s and memorize core relationships."),
        ],
        [
          dsa("Fixed-size sliding window", "Track window boundaries (left/right) and update running sum efficiently."),
          core("oop", "Polymorphism", "Use method overriding and duck typing for flexible interfaces."),
          proj("Request validation with Pydantic", "Define Pydantic BaseModel schemas with types and Field constraints."),
          apt("Daily English speaking practice", "Compare inheritance vs polymorphism concisely.", "english-communication"),
        ],
        [
          dsa("Maximum sum subarray (size k)", "Solve maximum sum subarray of size k in O(n) time and O(1) space."),
          core("oop", "Encapsulation", "Protect internal state using naming conventions and @property."),
          proj("Error handling & HTTPException", "Return clear 400/404 status codes with descriptive JSON details."),
          apt("Speed, time and distance – trains", "Solve relative speed and train-crossing problems."),
        ],
        [
          dsa("Variable-size sliding window", "Expand right and shrink left pointer dynamically to meet constraints."),
          core("oop", "Abstraction", "Use abc.ABC and @abstractmethod to define clear contracts."),
          proj("API testing basics", "Test happy paths and invalid payloads using Swagger UI or curl/httpx."),
          apt("Daily English speaking practice", "Explain when to choose fixed vs variable sliding window.", "english-communication"),
        ],
        [
          dsa("Variable window practice problem", "Solve smallest subarray with sum >= target or longest unique substring."),
          core("oop", "OOP pillars combined exercise", "Combine inheritance, encapsulation, and abstraction in one mini script."),
          proj("Refine FastAPI schemas & tests", "Verify edge-case inputs return proper 422 validation errors."),
          apt("Speed, time and distance – boats", "Practice upstream/downstream and average speed problems."),
        ],
        [
          dsa("Sliding window review & practice", "Trace fixed and variable windows on paper with tricky inputs."),
          core("oop", "OOP interview Q&A revision", "Summarize all 4 pillars in 1-line definitions with Python examples."),
          proj("Commit validated FastAPI routes", "Push updated endpoints and update README API table."),
          apt("English speaking & weekly recap", "Walk through one FastAPI endpoint request lifecycle aloud.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Sliding Window)", "Complete a short timed check on fixed & variable windows.", "dsa", 40),
          sun("OOP pillars revision", "Revise inheritance, polymorphism, encapsulation, and abstraction.", "oop", 25),
          sun("Review pending tasks, update marks & plan Week 7", "Record test marks, review overdue items, and prepare for SQL.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 7: Feb 15–21, 2027
    buildWeek(
      7,
      wk(7),
      "Elementary Sorting, SQL CRUD & PostgreSQL Setup",
      "Implement bubble/selection/insertion sort, start SQL CRUD fundamentals, install PostgreSQL, and study Number Systems.",
      "Core Building",
      [
        [
          dsa("Bubble sort", "Implement bubble sort with early-exit flag and trace swaps."),
          core("sql", "Database fundamentals", "Understand relational databases, rows, columns, schemas, and DBMS role."),
          proj("SQL fundamentals review", "Map API operations (POST/GET/PUT/DELETE) to SQL CRUD statements."),
          apt("Number systems – concepts", "Review divisibility rules, prime/composite, and factors."),
        ],
        [
          dsa("Selection sort", "Implement selection sort tracking min_idx per pass and analyze comparisons."),
          core("sql", "Tables & data types", "Design tables with INTEGER, TEXT, NUMERIC, BOOLEAN, DATE, UUID."),
          proj("PostgreSQL installation", "Install PostgreSQL locally (or configure Supabase/Docker PG instance)."),
          apt("Daily English speaking practice", "Compare bubble, selection, and insertion sort trade-offs.", "english-communication"),
        ],
        [
          dsa("Insertion sort", "Implement insertion sort shifting elements and see why it excels on nearly sorted data."),
          core("sql", "SELECT queries", "Query specific columns, aliases, DISTINCT, and LIMIT."),
          proj("PostgreSQL setup & connection", "Verify psql/pgAdmin/DBeaver connection and create a practice database."),
          apt("Number systems – LCM & HCF", "Practice HCF/LCM word problems and remainder basics."),
        ],
        [
          dsa("Sorting complexity analysis", "Compare O(n^2) worst/average/best cases, stability, and in-place behavior."),
          core("sql", "INSERT statements", "Insert single and multiple rows with explicit column lists."),
          proj("Create starter tables in PostgreSQL", "Run CREATE TABLE and INSERT test rows inside your local PG DB."),
          apt("Daily English speaking practice", "Explain what 'stable sorting algorithm' means.", "english-communication"),
        ],
        [
          dsa("Sorting practice", "Trace each sorting algorithm by hand on an unsorted 6-element list."),
          core("sql", "UPDATE statements", "Update rows safely with explicit WHERE clauses and check affected rows."),
          proj("Verify CRUD via PostgreSQL client", "Run SELECT/UPDATE/DELETE safely and inspect table constraints."),
          apt("Number systems – practice", "Solve unit-digit and divisibility practice questions."),
        ],
        [
          dsa("Implement all 3 sorts from memory", "Code bubble, selection, and insertion sort cleanly without reference."),
          core("sql", "DELETE & safe SQL habits", "Practice DELETE with WHERE and avoid accidental full-table wipes."),
          proj("Document PostgreSQL setup steps", "Add DB setup notes (without secrets!) to your project README."),
          apt("English speaking & weekly recap", "Explain SQL CRUD operations clearly in 2 minutes.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Sorting)", "Review code, complexity, and stability of elementary sorts.", "dsa", 40),
          sun("SQL CRUD revision", "Practice CREATE, SELECT, INSERT, UPDATE, DELETE queries.", "sql", 25),
          sun("Review pending tasks, update marks & plan Week 8", "Update marks, clear pending tasks, and plan Week 8.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 8: Feb 22–28, 2027
    buildWeek(
      8,
      wk(8),
      "Binary Search, SQL Filtering/Aggregates & FastAPI + PostgreSQL",
      "Master binary search variants, SQL WHERE/ORDER BY/GROUP BY/HAVING, connect FastAPI to PostgreSQL, and start Logical Reasoning.",
      "Core Building",
      [
        [
          dsa("Binary search fundamentals", "Implement iterative binary search in O(log n) with safe mid calculation."),
          core("sql", "WHERE clause", "Filter rows with =, !=, <, >, AND, OR, IN, BETWEEN, LIKE, IS NULL."),
          proj("DB driver & config setup", "Configure psycopg/SQLAlchemy and load DB URL safely from .env."),
          apt("Logical reasoning – series & patterns", "Solve number and letter series puzzles quickly."),
        ],
        [
          dsa("First occurrence", "Adapt binary search to continue left after finding target."),
          core("sql", "ORDER BY clause", "Sort query results ascending/descending across multiple columns."),
          proj("Connect FastAPI with PostgreSQL", "Create DB session dependency in FastAPI and verify live connection."),
          apt("Daily English speaking practice", "Explain why binary search requires sorted data.", "english-communication"),
        ],
        [
          dsa("Last occurrence", "Adapt binary search to continue right and compute target frequency."),
          core("sql", "Aggregate functions", "Use COUNT, SUM, AVG, MIN, and MAX accurately (mind NULL behavior)."),
          proj("Define database models/tables", "Map your FastAPI entities cleanly to PostgreSQL tables."),
          apt("Logical reasoning – coding-decoding", "Practice letter-shift and symbol coding questions."),
        ],
        [
          dsa("Search insertion position", "Find exact index where target exists or should be inserted."),
          core("sql", "GROUP BY clause", "Group rows by category/date and compute per-group metrics."),
          proj("Verify health & DB query endpoint", "Return a real row count/status from PostgreSQL via FastAPI."),
          apt("Daily English speaking practice", "Explain WHERE vs HAVING with a concrete example.", "english-communication"),
        ],
        [
          dsa("Binary search practice", "Solve 3–4 binary search problems checking off-by-one boundaries."),
          core("sql", "HAVING clause", "Filter aggregated groups with HAVING vs pre-aggregation WHERE."),
          proj("Handle DB connection errors cleanly", "Ensure sessions close cleanly and errors never expose credentials."),
          apt("Logical reasoning – blood relations", "Solve family-tree reasoning problems."),
        ],
        [
          dsa("Binary search timed recap", "Re-code standard, first/last occurrence, and insert position."),
          core("sql", "SQL aggregation query practice", "Write 5 analytical queries combining WHERE, GROUP BY, HAVING, ORDER BY."),
          proj("Commit FastAPI + PG integration", "Verify .env is ignored in Git and commit .env.example."),
          apt("English speaking & weekly recap", "Walk through connecting FastAPI to PostgreSQL aloud.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Binary Search)", "Verify loop invariants, mid calculation, and boundary variants.", "dsa", 40),
          sun("SQL filtering & aggregation revision", "Re-run WHERE, ORDER BY, GROUP BY, HAVING queries.", "sql", 25),
          sun("Review pending tasks, update marks & plan Week 9", "Log test marks, handle pending tasks, and plan Week 9.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 9: Mar 1–7, 2027
    buildWeek(
      9,
      wk(9),
      "Recursion, SQL Joins & Full Database CRUD API",
      "Build intuition for recursion and call stacks, master all SQL JOIN types, implement full FastAPI DB CRUD, and practice Logical Reasoning.",
      "Intermediate",
      [
        [
          dsa("Recursion introduction", "Understand self-calling functions, call stack frames, and stack overflow."),
          core("sql", "INNER JOIN", "Combine matching rows across two related tables with ON conditions."),
          proj("Create (POST) DB CRUD endpoint", "Insert validated FastAPI request payloads into PostgreSQL."),
          apt("Logical reasoning – seating/direction", "Solve linear/circular arrangement and direction puzzles."),
        ],
        [
          dsa("Base cases", "Design stopping conditions that guarantee termination for every valid input."),
          core("sql", "LEFT JOIN", "Preserve all left-table rows and find unmatched records with IS NULL."),
          proj("Read (GET list & by ID) CRUD", "Query PostgreSQL rows and return 404 cleanly when ID is missing."),
          apt("Daily English speaking practice", "Explain INNER JOIN vs LEFT JOIN clearly.", "english-communication"),
        ],
        [
          dsa("Recursive calls & call stack tracing", "Trace factorial, power, and sum(1..n) step by step on paper."),
          core("sql", "RIGHT JOIN", "Understand RIGHT JOIN symmetry and when LEFT JOIN is clearer."),
          proj("Update (PUT/PATCH) DB CRUD", "Update existing records safely and return updated state."),
          apt("Logical reasoning – syllogisms", "Practice Venn-diagram approach for deduction questions."),
        ],
        [
          dsa("Recursion on strings & arrays", "Check palindrome or reverse a sequence recursively."),
          core("sql", "FULL JOIN", "Combine matched and unmatched rows from both tables in PostgreSQL."),
          proj("Delete (DELETE) DB CRUD", "Delete records by ID with proper error handling and status codes."),
          apt("Daily English speaking practice", "Walk through tracing a recursive call stack out loud.", "english-communication"),
        ],
        [
          dsa("Recursion practice", "Solve Fibonacci (note exponential cost) and binary search recursively."),
          core("sql", "Practical join queries", "Write multi-table joins with WHERE, GROUP BY, and clear table aliases."),
          proj("Test full CRUD cycle end-to-end", "Verify Create → Read → Update → Delete persists across server restarts."),
          apt("Logical reasoning – mixed practice", "Complete a timed 15-minute reasoning set."),
        ],
        [
          dsa("Recursion debugging recap", "Identify common base-case mistakes and confirm O(n) stack space."),
          core("sql", "Join query practice review", "Re-write 4 practical join scenarios without checking notes."),
          proj("Commit complete CRUD API", "Push working database CRUD endpoints with updated README."),
          apt("English speaking & weekly recap", "Summarize SQL join types like an interview answer.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Recursion)", "Trace and solve core recursion exercises from scratch.", "dsa", 40),
          sun("SQL joins revision", "Review INNER, LEFT, RIGHT, and FULL JOIN queries.", "sql", 25),
          sun("Review pending tasks, update marks & plan Week 10", "Update Marks & Tests, review overdue items, and plan Week 10.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 10: Mar 8–14, 2027
    buildWeek(
      10,
      wk(10),
      "Linked Lists, SQL Subqueries & Management App Build",
      "Build singly linked lists from scratch, write SQL subqueries, build a small management app, and sharpen Verbal Ability.",
      "Intermediate",
      [
        [
          dsa("Linked list introduction", "Compare arrays vs linked lists (contiguous memory vs pointer chaining)."),
          core("sql", "Subqueries introduction", "Write scalar and single-column subqueries inside WHERE clauses."),
          proj("Design small management app", "Define scope, tables, API endpoints, and core user flows."),
          apt("Verbal ability – grammar & errors", "Practice subject-verb agreement and tense consistency."),
        ],
        [
          dsa("Nodes and LinkedList class", "Implement Node(val, next) and initialize a singly linked list in Python."),
          core("sql", "Nested queries (IN / EXISTS)", "Use IN, NOT IN, and correlated EXISTS subqueries properly."),
          proj("Set up management app backend", "Build database models and core CRUD endpoints."),
          apt("Daily English speaking practice", "Explain linked list vs array trade-offs aloud.", "english-communication"),
        ],
        [
          dsa("Linked list traversal", "Traverse head → tail printing values, counting length, and searching."),
          core("sql", "Subqueries in SELECT & FROM", "Use derived tables cleanly with aliases."),
          proj("Implement search & filter endpoints", "Support filtering records (status/category/date) via SQL queries."),
          apt("Verbal ability – synonyms & antonyms", "Build vocabulary precision with contextual examples."),
        ],
        [
          dsa("Insertion (head, tail, position)", "Insert nodes cleanly while preserving next pointers and head reference."),
          core("sql", "Subquery vs JOIN comparison", "Compare readability and performance intuition for nested queries."),
          proj("Add validation & friendly errors", "Handle missing records, invalid inputs, and duplicate keys cleanly."),
          apt("Daily English speaking practice", "Pitch your management app idea in 90 seconds.", "english-communication"),
        ],
        [
          dsa("Deletion (head, value, position)", "Delete nodes safely handling empty list, single node, and missing value."),
          core("sql", "Subquery practice queries", "Solve 5 problems like second-highest salary and above-average rows."),
          proj("Build core UI or CLI client", "Connect a clean interface to interact with your backend endpoints."),
          apt("Verbal ability – reading comprehension", "Practice extracting main idea and inference quickly."),
        ],
        [
          dsa("Linked list practice", "Re-implement traversal, insert, and delete cleanly with edge-case tests."),
          core("sql", "Subqueries & joins recap", "Solve mixed SQL queries combining joins, GROUP BY, and subqueries."),
          proj("Commit management app milestone", "Verify core workflows work end-to-end and push to GitHub."),
          apt("English speaking & weekly recap", "Explain how subqueries solve second-highest salary.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Linked Lists)", "Code Node, traverse, insert, and delete without reference.", "dsa", 40),
          sun("SQL subqueries revision", "Review scalar, IN, EXISTS, and derived-table queries.", "sql", 25),
          sun("Review pending tasks, update marks & plan Week 11", "Record marks, resolve overdue tasks, and plan Week 11.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 11: Mar 15–21, 2027
    buildWeek(
      11,
      wk(11),
      "Stacks, Queues, DBMS Core & Authentication Basics",
      "Learn LIFO stacks and FIFO queues, core DBMS relational concepts & keys, authentication basics, and English communication.",
      "Intermediate",
      [
        [
          dsa("Stack introduction", "Understand LIFO behavior and real-world examples (undo, call stack)."),
          core("dbms", "DBMS fundamentals", "Understand file systems vs DBMS, ACID overview, and normalization intro."),
          proj("Authentication basics – concepts", "Learn authentication vs authorization, hashing passwords, and sessions/JWT."),
          apt("English communication – clarity", "Practice concise 1-minute explanations of technical concepts.", "english-communication"),
        ],
        [
          dsa("Stack push and pop", "Implement stack using Python list with push, pop, peek, and is_empty."),
          core("dbms", "Primary keys", "Understand entity integrity, uniqueness, NOT NULL, and surrogate vs natural keys."),
          proj("Password hashing fundamentals", "Never store plaintext passwords; explore bcrypt/argon2 concept safely."),
          apt("English communication – HR intro", "Rehearse a crisp 'Tell me about yourself' response.", "english-communication"),
        ],
        [
          dsa("Queue introduction", "Understand FIFO behavior and why list.pop(0) is O(n) vs deque O(1)."),
          core("dbms", "Foreign keys", "Understand referential integrity, CASCADE, SET NULL, and orphan prevention."),
          proj("Token/session flow design", "Trace login → credential check → issued token/cookie → protected route."),
          apt("English communication – project talk", "Explain your management app problem, stack, and learning.", "english-communication"),
        ],
        [
          dsa("Queue enqueue and dequeue", "Implement queue cleanly using collections.deque."),
          core("dbms", "Relationships (1:1, 1:N, M:N)", "Model one-to-one, one-to-many, and many-to-many junction tables."),
          proj("Add auth basics to management app", "Implement signup/login check or protect an API route."),
          apt("English communication – listening", "Practice summarizing a technical paragraph in 2 sentences.", "english-communication"),
        ],
        [
          dsa("Stack & queue applications", "Solve valid parentheses with a stack and explore BFS/task-queue use cases."),
          core("dbms", "Keys & relationships practice", "Sketch an ER diagram with PK/FK for your management app."),
          proj("Verify unauthorized access blocked", "Test that protected endpoints return 401/403 without valid auth."),
          apt("English communication – mock Q&A", "Answer 3 behavioral questions aloud focusing on STAR format.", "english-communication"),
        ],
        [
          dsa("Stacks & queues mixed practice", "Practice push/pop, enqueue/dequeue, and valid-parentheses variations."),
          core("dbms", "DBMS interview fundamentals recap", "Revise PK, FK, unique constraints, relationships, and ACID basics."),
          proj("Commit auth implementation", "Confirm zero secrets or keys are committed to Git."),
          apt("English communication – weekly recap", "Reflect aloud on confidence areas for Week 12.", "english-communication"),
        ],
        [
          sun("DSA weekly revision & test (Stacks & Queues)", "Re-code stack, deque queue, and valid parentheses.", "dsa", 40),
          sun("DBMS keys & relationships revision", "Review PK, FK, 1:1/1:N/M:N, and referential integrity.", "dbms", 25),
          sun("Review pending tasks, update marks & plan Week 12", "Log Week 11 marks and plan your final consolidation week.", "aptitude", 25),
        ],
      ],
      undefined,
      preferredRevisionDay
    ),

    // WEEK 12: Mar 22–28, 2027
    buildWeek(
      12,
      wk(12),
      "12-Week Consolidation, Final Project & Assessments",
      "Revise every DSA, Python, SQL, and DBMS topic, finish/test/deploy your project, complete mock assessments, and run a final 12-week review.",
      "Consolidation",
      [
        [
          dsa("Arrays & strings revision", "Re-solve key array and string patterns focusing on clean edge cases."),
          core("python", "Python complete revision (part 1)", "Review functions, collections, strings, dicts, files, and exceptions."),
          proj("Finish the application", "Complete any remaining core features in your management app."),
          apt("Aptitude formula sheet review", "Revise Percentages, Ratios, Averages, Profit/Loss, Time & Work, STD."),
        ],
        [
          dsa("Hashing & sorting revision", "Re-solve Two Sum, frequency patterns, and compare elementary sorts."),
          core("python", "Python complete revision (part 2)", "Review OOP pillars, modules, and clean coding practices."),
          proj("Test the application", "Manually test CRUD, auth, edge cases, and invalid inputs thoroughly."),
          apt("Communication practice", "Rehearse explaining your project architecture in 2 minutes.", "english-communication"),
        ],
        [
          dsa("Searching & recursion revision", "Re-code binary search variants and trace recursive base cases."),
          core("python", "Python coding assessment", "Complete a timed Python coding self-assessment and record marks."),
          proj("Fix bugs & polish UX/API", "Resolve issues found during testing and clean up unused code."),
          apt("Logical reasoning & verbal recap", "Review common traps across series, coding, and grammar."),
        ],
        [
          dsa("Linked lists revision", "Re-implement traversal, insert, and delete cleanly from scratch."),
          core("sql", "SQL complete revision", "Revise CRUD, filtering, aggregates, GROUP BY/HAVING, JOINs, and subqueries."),
          proj("Deploy the application", "Deploy your project to a free hosting tier and verify env vars."),
          apt("Communication practice", "Practice answering 3 technical interview questions aloud.", "english-communication"),
        ],
        [
          dsa("Stacks and queues revision", "Review LIFO/FIFO implementations and valid-parentheses application."),
          core("sql", "SQL practical assessment", "Complete a practical SQL query assessment and log your score."),
          proj("Write project documentation", "Complete README with features, stack, screenshots, setup, and API docs."),
          apt("Mock aptitude assessment", "Take a full timed mock aptitude test covering Weeks 1–11 topics."),
        ],
        [
          dsa("Full 12-week DSA mock check", "Solve 3–4 mixed problems spanning arrays, hashing, binary search, and stacks."),
          core("dbms", "DBMS fundamentals revision", "Consolidate keys, relationships, normalization basics, and ACID."),
          proj("Verify live deployment & GitHub repo", "Smoke-test deployed link, README clarity, and clean commit history."),
          apt("Mock interview communication practice", "Simulate a 10-minute intro + project + DSA explanation.", "english-communication"),
        ],
        [
          sun("Final 12-week review & incomplete topics audit", "Review every week's completion rate and list pending topics to carry forward.", "dsa", 45),
          sun("Update all test marks & assessments", "Confirm Python, SQL, DSA, and mock aptitude marks are logged accurately.", "sql", 25),
          sun("Generate progress report & plan Week 13+", "Review Analytics and decide when to add Week 13+ (Advanced DSA, ML, Agentic AI, OS, CN).", "aptitude", 30),
        ],
      ],
      "Final 12-week review: update all marks, review incomplete topics, generate progress report, and celebrate finishing Phase 1!",
      preferredRevisionDay
    ),
  ];

  return weeks;
}
