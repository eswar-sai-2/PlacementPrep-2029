export interface NavItem {
  label: string;
  href: string;
  icon:
    | "layout-dashboard"
    | "calendar-check"
    | "map"
    | "book-open"
    | "youtube"
    | "file-text"
    | "clipboard-check"
    | "rotate-ccw"
    | "brain"
    | "bar-chart-3"
    | "settings";
  section: "Overview" | "Preparation" | "Resources" | "Tracking" | "System";
  stageLabel?: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    label: "Dashboard",
    href: "/",
    icon: "layout-dashboard",
    section: "Overview",
  },
  {
    label: "Daily Planner",
    href: "/planner",
    icon: "calendar-check",
    section: "Preparation",
    stageLabel: "Stage 3",
  },
  {
    label: "12-Week Roadmap",
    href: "/roadmap",
    icon: "map",
    section: "Preparation",
    stageLabel: "Stage 3",
  },
  {
    label: "My Learning",
    href: "/learning",
    icon: "book-open",
    section: "Resources",
    stageLabel: "Stage 4",
  },
  {
    label: "YouTube Library",
    href: "/videos",
    icon: "youtube",
    section: "Resources",
    stageLabel: "Stage 4",
  },
  {
    label: "Notes",
    href: "/notes",
    icon: "file-text",
    section: "Resources",
    stageLabel: "Stage 4",
  },
  {
    label: "Marks & Tests",
    href: "/marks",
    icon: "clipboard-check",
    section: "Tracking",
    stageLabel: "Stage 5",
  },
  {
    label: "Revision Tracker",
    href: "/revisions",
    icon: "rotate-ccw",
    section: "Tracking",
    stageLabel: "Stage 5",
  },
  {
    label: "AI Assessment",
    href: "/ai-assessment",
    icon: "brain",
    section: "Tracking",
  },
  {
    label: "Analytics",
    href: "/analytics",
    icon: "bar-chart-3",
    section: "Tracking",
    stageLabel: "Stage 5",
  },
  {
    label: "Settings",
    href: "/settings",
    icon: "settings",
    section: "System",
  },
];

export const NAV_SECTIONS: NavItem["section"][] = [
  "Overview",
  "Preparation",
  "Resources",
  "Tracking",
  "System",
];
