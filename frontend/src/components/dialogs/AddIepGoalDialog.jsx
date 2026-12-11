import React, { useEffect, useRef, useState } from "react";
import { Plus, Target, Check } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { useClassroom } from "@/context/ClassroomContext";

export const DOMAINS = [
  "Communication",
  "Behavior / SEL",
  "Academic",
  "Social",
  "Executive Functioning",
  "Adaptive",
];

export const ACCOMMODATION_OPTIONS = [
  "Preferential Seating",
  "Visual Timer",
  "Extended Time",
  "Movement Breaks",
  "Sensory Tools",
  "Chunked Directions",
  "Peer Support",
  "Reduced Distractions",
  "Visual Schedule",
  "Fidget Tool",
];

const isoIn = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const THIRD_PERSON = /^(initiates|requests|raises|uses|follows|asks|begins|starts|completes|moves|waits|reads|writes|shares|identifies|answers|takes|gives|opens|sits|stands|walks|works|stays|joins|greets|chooses|points|shows|tells|says|speaks|listens|lines|packs|cleans|returns|comes|goes|hands|selects|names|matches|copies|counts|solves|finishes|labels|sorts)\b/i;

const hasSetting = (text) => /\b(during|when|given|while)\b/i.test(text);
const hasAccuracy = (text) => /\d+\s*%/.test(text) || /\bout of\b/i.test(text) || /\bopportunit/i.test(text);
const hasCount = (text) => /\btimes?\b/i.test(text) || /\ba day\b/i.test(text) || /\bper day\b/i.test(text);
const hasDays = (text) => /\b(school days?|consecutive)\b/i.test(text);

const sentence = (text) => {
  const tidy = text.replace(/\s+/g, " ").replace(/\s+\./g, ".").trim();
  return /[.!?]$/.test(tidy) ? tidy : `${tidy}.`;
};

const skillClause = (text, name) => {
  const named = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text);
  if (named || /\bwill\b/i.test(text)) return text;
  if (hasSetting(text)) {
    return text.includes(",") ? text.replace(",", `, ${name} will`) : text;
  }
  const body = `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  return THIRD_PERSON.test(text) ? `${name} ${body}` : `${name} will ${body}`;
};

export const objectiveWording = (text, { name = "The student", frequency = false, targetCount = "" } = {}) => {
  const cleaned = text.trim().replace(/\s+/g, " ").replace(/[.]+$/, "");
  const countNumber = targetCount !== "" && targetCount != null && Number.isFinite(Number(targetCount))
    ? Math.max(0, Math.round(Number(targetCount)))
    : null;
  const measureClause = frequency
    ? `at least ${countNumber == null ? "[number]" : countNumber} times a day`
    : "in [4] out of [5] opportunities";
  const daysClause = frequency ? "across [4] out of [5] school days" : "across [4] consecutive school days";
  const measured = frequency ? hasCount(cleaned) : hasAccuracy(cleaned);
  const complete = cleaned && hasSetting(cleaned) && measured && hasDays(cleaned);
  if (complete) {
    return {
      text: sentence(cleaned),
      note: "This already names the setting, the skill, and how you’ll know it’s met.",
    };
  }

  const core = cleaned ? skillClause(cleaned, name) : `${name} will [skill]`;
  const withSetting = hasSetting(core) ? core : `During [setting], ${core}`;
  const withMeasure = measured ? withSetting : `${withSetting} ${measureClause}`;
  const withDays = hasDays(withMeasure) ? withMeasure : `${withMeasure} ${daysClause}`;
  return {
    text: sentence(withDays),
    note: "Fill in the [brackets]. You can edit any of it before you save.",
  };
};

export const AddIepGoalDialog = ({ open, onOpenChange, student, planType = "IEP", goal = null }) => {
  const { addIepGoal, updateIepGoal } = useClassroom();
  const [description, setDescription] = useState("");
  const [domain, setDomain] = useState(DOMAINS[1]);
  const [baseline, setBaseline] = useState(20);
  const [targetPercent, setTargetPercent] = useState(80);
  const [targetDate, setTargetDate] = useState(isoIn(60));
  const [reviewDate, setReviewDate] = useState(isoIn(30));
  const [accommodations, setAccommodations] = useState([]);
  const [measure, setMeasure] = useState("accuracy");
  const [targetCount, setTargetCount] = useState("");
  const [countBaseline, setCountBaseline] = useState("");
  const [objectiveNote, setObjectiveNote] = useState("");

  const reset = () => {
    setDescription("");
    setDomain(DOMAINS[1]);
    setBaseline(20);
    setTargetPercent(80);
    setTargetDate(isoIn(60));
    setReviewDate(isoIn(30));
    setAccommodations([]);
    setMeasure("accuracy");
    setTargetCount("");
    setCountBaseline("");
    setObjectiveNote("");
  };

  const toggleAccom = (a) => {
    setAccommodations((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      if (goal) {
        const frequency = goal.measure === "frequency";
        setDescription(goal.description || "");
        setDomain(goal.domain || DOMAINS[1]);
        setBaseline(goal.baseline ?? 20);
        setTargetPercent(goal.targetPercent ?? 80);
        setTargetDate(goal.targetDate || isoIn(60));
        setReviewDate(goal.reviewDate || isoIn(30));
        setAccommodations(goal.accommodations || []);
        setMeasure(frequency ? "frequency" : "accuracy");
        setTargetCount(goal.targetCount ?? "");
        setCountBaseline(frequency ? (goal.baseline ?? 0) : "");
        setObjectiveNote("");
      } else {
        reset();
      }
    }
    wasOpen.current = open;
  }, [open, goal]);

  const handleSave = () => {
    if (!description.trim()) {
      toast.error("Enter a goal description.");
      return;
    }
    const frequency = measure === "frequency";
    const payload = {
      description: description.trim(),
      domain,
      baseline: frequency ? Math.max(0, Math.round(Number(countBaseline) || 0)) : Number(baseline) || 0,
      targetPercent: frequency ? null : Number(targetPercent) || 100,
      targetDate,
      reviewDate,
      accommodations,
      measure: frequency ? "frequency" : "accuracy",
      targetCount: frequency && targetCount !== "" ? Number(targetCount) : null,
    };
    if (goal?.id) {
      updateIepGoal(student.id, goal.id, payload);
      toast.success(`${planType} goal updated`, { description: student.name });
    } else {
      addIepGoal(student.id, { ...payload, planType, count: 0 });
      toast.success(`${planType} goal added`, { description: student.name });
    }
    reset();
    onOpenChange(false);
  };

  const handleOpenChange = (v) => {
    if (!v) reset();
    onOpenChange(v);
  };

  const handleMakeObjective = () => {
    const name = ((student?.name || "The student").split(" ")[0] || "The student");
    const result = objectiveWording(description, {
      name,
      frequency: measure === "frequency",
      targetCount,
    });
    setDescription(result.text);
    setObjectiveNote(result.note);
  };

  if (!student) return null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        data-testid="modal-add-iep-goal-dialog"
        className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2" style={{ fontFamily: "Outfit" }}>
            <span className="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center">
              <Target className="w-4 h-4 text-indigo-700" />
            </span>
            {goal ? "Edit" : "Add"} {planType} Goal · {student.name}
          </DialogTitle>
          <DialogDescription data-testid="iep-goal-intro">
            This stays on the student profile with its own log. Accuracy marks each try. Count tallies how often it happens today, and that tally is not a percent.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="iep-desc" className="text-xs font-semibold">
              Goal Description
            </Label>
            <Textarea
              id="iep-desc"
              data-testid="iep-goal-description-input"
              placeholder="e.g., Initiates task independently within 2 minutes in 4 out of 5 opportunities"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setObjectiveNote("");
              }}
              className="mt-1.5 min-h-[70px] resize-none"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="iep-goal-make-objective"
                onClick={handleMakeObjective}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
              >
                Make it objective
              </button>
              <p className="text-[11px] leading-snug text-slate-500" data-testid="iep-goal-description-tip">
                Setting, skill, and how you’ll know it’s met. Your own wording is fine.
              </p>
            </div>
            {objectiveNote ? (
              <p className="mt-1 text-[11px] leading-snug text-indigo-700" data-testid="iep-goal-objective-note">
                {objectiveNote}
              </p>
            ) : null}
          </div>

          <div>
            <Label className="text-xs font-semibold">How you track it</Label>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5" data-testid="iep-goal-measure">
              {[
                { id: "accuracy", label: "Accuracy", hint: "Ind, prompted, or N/A" },
                { id: "frequency", label: "Count", hint: "How many times" },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  data-testid={`iep-measure-${option.id}`}
                  onClick={() => setMeasure(option.id)}
                  className={`text-left rounded-xl border px-3 py-2 transition-all ${
                    measure === option.id
                      ? "bg-indigo-500 text-white border-indigo-500 shadow-sm"
                      : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                  }`}
                >
                  <span className="block text-xs font-bold">{option.label}</span>
                  <span className={`block text-[10px] mt-0.5 ${measure === option.id ? "text-indigo-100" : "text-slate-500"}`}>
                    {option.hint}
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500" data-testid="iep-goal-measure-note">
              {measure === "frequency"
                ? "Each +1 is one time today. It stays a count, not a percent."
                : "Five tries today. The percent is how many were independent. N/A is left out."}
            </p>
          </div>

          <div>
            <Label className="text-xs font-semibold">Domain</Label>
            <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="iep-goal-domains">
              {DOMAINS.map((d) => (
                <button
                  key={d}
                  type="button"
                  data-testid={`iep-domain-${d.toLowerCase().replace(/[^a-z]+/g, "-")}`}
                  onClick={() => setDomain(d)}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-lg border transition-all ${
                    domain === d
                      ? "bg-indigo-500 text-white border-indigo-500 shadow-sm"
                      : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          {measure === "frequency" ? (
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="iep-count-baseline" className="text-xs font-semibold">
                    Baseline (times a day)
                  </Label>
                  <Input
                    id="iep-count-baseline"
                    data-testid="iep-goal-count-baseline-input"
                    type="number"
                    min="0"
                    placeholder="e.g. 8"
                    value={countBaseline}
                    onChange={(e) => setCountBaseline(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="iep-target-count" className="text-xs font-semibold">
                    Daily target (optional)
                  </Label>
                  <Input
                    id="iep-target-count"
                    data-testid="iep-goal-target-count-input"
                    type="number"
                    min="0"
                    placeholder="e.g. 5"
                    value={targetCount}
                    onChange={(e) => setTargetCount(e.target.value)}
                  />
                </div>
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-slate-500" data-testid="iep-goal-count-plan-note">
                Baseline is the starting count. Leave the target blank if you don’t have one.
              </p>
            </div>
          ) : (
          <div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="iep-baseline" className="text-xs font-semibold">
                Baseline %
              </Label>
              <Input
                id="iep-baseline"
                data-testid="iep-goal-baseline-input"
                type="number"
                min="0"
                max="100"
                value={baseline}
                onChange={(e) => setBaseline(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="iep-target" className="text-xs font-semibold">
                Target %
              </Label>
              <Input
                id="iep-target"
                data-testid="iep-goal-target-percent-input"
                type="number"
                min="0"
                max="100"
                value={targetPercent}
                onChange={(e) => setTargetPercent(e.target.value)}
              />
            </div>
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-slate-500" data-testid="iep-goal-accuracy-plan-note">
            Baseline is where this started. Target is the percent you’re aiming for.
          </p>
          </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="iep-target-date" className="text-xs font-semibold">
                Target Date
              </Label>
              <Input
                id="iep-target-date"
                data-testid="iep-goal-target-date-input"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="iep-review-date" className="text-xs font-semibold">
                Review Date
              </Label>
              <Input
                id="iep-review-date"
                data-testid="iep-goal-review-date-input"
                type="date"
                value={reviewDate}
                onChange={(e) => setReviewDate(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label className="text-xs font-semibold">Accommodations</Label>
            <div
              className="mt-1.5 flex flex-wrap gap-1.5"
              data-testid="iep-goal-accommodations"
            >
              {ACCOMMODATION_OPTIONS.map((a) => {
                const active = accommodations.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    data-testid={`iep-accom-${a.toLowerCase().replace(/\s+/g, "-")}`}
                    onClick={() => toggleAccom(a)}
                    className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-all inline-flex items-center gap-1 ${
                      active
                        ? "bg-teal-100 text-teal-700 border-teal-300"
                        : "bg-white text-slate-600 border-slate-200 hover:border-teal-300"
                    }`}
                  >
                    {active && <Check className="w-3 h-3" />}
                    {a}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter className="mt-4 flex-col sm:flex-row gap-2">
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            data-testid="cancel-iep-goal-btn"
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            data-testid="save-iep-goal-btn"
            onClick={handleSave}
            className="w-full sm:flex-1 bg-indigo-500 hover:bg-indigo-600 text-white font-semibold shadow-sm"
          >
            {goal ? null : <Plus className="w-4 h-4 mr-1.5" strokeWidth={2.6} />}
            {goal ? "Save" : `Add ${planType} Goal`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
