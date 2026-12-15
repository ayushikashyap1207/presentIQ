import type { SessionMode } from "@/types";

export const APP_NAME = "PresentIQ";

export const NAV_LINKS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/roleplay", label: "Roleplay" },
  { to: "/recorder", label: "Solo practice" },
  { to: "/analytics", label: "Progress" },
  { to: "/sessions", label: "Sessions" },
  { to: "/reports", label: "Reports" },
] as const;

export const MODES: { id: SessionMode; label: string; description: string }[] = [
  { id: "interview", label: "Interview", description: "Behavioral interview practice" },
  { id: "technical", label: "Technical Interview", description: "Whiteboard & system design" },
  { id: "presentation", label: "Presentation", description: "Long-form talks & demos" },
  { id: "elevator", label: "Elevator Pitch", description: "Sharp 60-second pitch" },
];

export const MODE_LABEL: Record<SessionMode, string> = {
  interview: "Interview",
  technical: "Technical",
  presentation: "Presentation",
  elevator: "Elevator Pitch",
  roleplay: "Roleplay",
};

export const JOB_QUESTIONS: Record<string, string[]> = {
  "Software Engineer": [
    "Tell me about a challenging technical problem you solved and how you approached it.",
    "How do you handle disagreement with a technical decision made by your lead or peer?",
    "Explain the difference between SQL and NoSQL databases, and when you would choose one over the other.",
    "Describe your experience with system design and how you ensure scalability.",
  ],
  "Product Manager": [
    "How do you prioritize features for a product roadmap when faced with conflicting stakeholder inputs?",
    "Tell me about a product you love and how you would improve it to increase engagement.",
    "How do you define and measure success for a new feature launch?",
    "Describe a time you had to make a product decision without complete data.",
  ],
  "Data Analyst": [
    "Describe a time you discovered an unexpected trend or insight in a dataset. How did you communicate it?",
    "How do you clean and validate noisy or incomplete data before beginning your analysis?",
    "Explain what a statistical p-value or A/B test is to a non-technical business partner.",
    "Which tools (SQL, Python, Excel, Tableau) do you prefer for data visualization and why?",
  ],
  "General / Other": [
    "Tell me about yourself and why you are interested in this position.",
    "Describe a time you had to work closely with someone whose style or personality was very different from yours.",
    "What is your greatest professional achievement and how did you accomplish it?",
    "How do you manage multiple tight deadlines or project priorities?",
  ],
};

export const METRIC_META: Record<
  string,
  { label: string; unit: string; target: string; category: string; description: string }
> = {
  eye_contact_percentage: {
    label: "Eye contact",
    unit: "%",
    target: "≥ 70%",
    category: "presence",
    description: "Share of the session looking toward the camera lens",
  },
  posture_score: {
    label: "Posture",
    unit: "pts",
    target: "≥ 80",
    category: "presence",
    description: "Shoulder level and upright body alignment",
  },
  head_stability_score: {
    label: "Head stability",
    unit: "pts",
    target: "≥ 80",
    category: "presence",
    description: "How steady your head stays while speaking",
  },
  fidget_score: {
    label: "Restlessness",
    unit: "pts",
    target: "≤ 15",
    category: "presence",
    description: "Hand and body movement while talking (lower is better)",
  },
  pitch_variance: {
    label: "Vocal variety",
    unit: "pts",
    target: "≥ 35",
    category: "voice",
    description: "Pitch range used for emphasis and expression",
  },
  volume_consistency: {
    label: "Volume consistency",
    unit: "pts",
    target: "≥ 75",
    category: "voice",
    description: "How evenly loudness is maintained through sentences",
  },
  average_wpm: {
    label: "Speaking pace",
    unit: "WPM",
    target: "120–160",
    category: "fluency",
    description: "Words per minute across the session",
  },
  filler_words_count: {
    label: "Filler words",
    unit: "",
    target: "≤ 2/min",
    category: "fluency",
    description: "Count of um, uh, like, basically and similar fillers",
  },
  pauses_count: {
    label: "Long pauses",
    unit: "",
    target: "≤ 5",
    category: "fluency",
    description: "Silent gaps longer than one second",
  },
};

export const CATEGORY_LABEL: Record<string, string> = {
  presence: "Presence",
  voice: "Voice",
  fluency: "Fluency",
};
