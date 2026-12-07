import { BookOpen, Footprints, Megaphone, Target, Users, Wind } from "lucide-react";
import { SKILL_CATEGORIES } from "@/data/skillPresets";

export const SKILL_CATEGORY_META = {
  "self-advocacy": { icon: Megaphone, bg: "bg-indigo-100", text: "text-indigo-700" },
  "social-peer": { icon: Users, bg: "bg-teal-100", text: "text-teal-700" },
  regulation: { icon: Wind, bg: "bg-amber-100", text: "text-amber-700" },
  independence: { icon: Footprints, bg: "bg-emerald-100", text: "text-emerald-700" },
  "academic-engagement": { icon: BookOpen, bg: "bg-slate-200", text: "text-slate-700" },
};

const FALLBACK = { icon: Target, bg: "bg-teal-100", text: "text-teal-700" };

export const categoryForSkillName = (name) => {
  const needle = String(name || "").trim().toLowerCase();
  if (!needle) return null;
  return SKILL_CATEGORIES.find((category) =>
    category.skills.some((skill) => skill.trim().toLowerCase() === needle)
  ) || null;
};

export const skillCategoryVisual = (name) => {
  const category = categoryForSkillName(name);
  return SKILL_CATEGORY_META[category?.id] || FALLBACK;
};

export const SkillCategoryIcon = ({ categoryId, className = "w-3.5 h-3.5" }) => {
  const Icon = SKILL_CATEGORY_META[categoryId]?.icon;
  if (!Icon) return null;
  return <Icon className={className} aria-hidden="true" />;
};
