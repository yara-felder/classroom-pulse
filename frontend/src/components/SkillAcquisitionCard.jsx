import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Pencil,
  Plus,
  Target,
  CheckCircle2,
  TrendingUp,
  AlertTriangle,
  CalendarDays,
  Check,
} from "lucide-react";
import { format } from "date-fns";
import confetti from "canvas-confetti";
import { generateGoalReportPDF } from "@/lib/goalReportPdf";
import { PdfReportButton, chartElFor } from "@/components/goals/PdfReportButton";
import { countAimLine, skillSummaryLines, pdfFilename } from "@/lib/goalSummaries";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ArchiveGoalButton, ArchivedGoalRow, GoalListToggle } from "@/components/goals/GoalArchive";
import { isArchivedGoal } from "@/lib/trialDay";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ACCOMMODATION_OPTIONS, DOMAINS, objectiveWording } from "@/components/dialogs/AddIepGoalDialog";
import { toast } from "sonner";
import { useClassroom } from "@/context/ClassroomContext";
import { TrialPanel } from "@/components/goals/TrialPanel";
import { FrequencyPanel } from "@/components/goals/FrequencyPanel";
import { isFrequencyGoal } from "@/lib/trialDay";
import { skillCategoryVisual } from "@/components/goals/skillCategoryVisual";
import { DEFAULT_MASTERY } from "@/components/goals/mastery";
import { dayWord } from "@/components/goals/MasteryCriteria";

const CHOICE_LABEL = { independent: "Ind", prompted: "Pmt", refused: "N/A" };

const isoIn = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

const shortDate = (iso) => (iso ? format(new Date(`${iso}T12:00:00`), "MMM d, yyyy") : "");

const statusMeta = {
  Mastered: {
    badge: "bg-emerald-500 text-white border-emerald-500",
    icon: CheckCircle2,
    trend: "#10B981",
  },
  "In Progress": {
    badge: "bg-amber-50 text-amber-700 border-amber-300",
    icon: TrendingUp,
    trend: "#F59E0B",
  },
  "Needs Support": {
    badge: "bg-rose-50 text-rose-700 border-rose-300",
    icon: AlertTriangle,
    trend: "#EF4444",
  },
};

const formatShortDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

const fireCelebration = () => {
  const shoot = (opts) =>
    confetti({
      particleCount: 55,
      spread: 70,
      startVelocity: 45,
      ticks: 220,
      zIndex: 9999,
      ...opts,
    });
  shoot({ origin: { x: 0.2, y: 0.6 } });
  shoot({ origin: { x: 0.8, y: 0.6 } });
  setTimeout(() => shoot({ origin: { x: 0.5, y: 0.4 } }), 200);
};

const BaselineTargetDialog = ({ open, onOpenChange, skill, studentId }) => {
  const { setSkillTarget } = useClassroom();
  const [baseline, setBaseline] = useState(skill.baseline ?? 0);
  const [targetPercent, setTargetPercent] = useState(skill.targetPercent ?? 100);
  const [targetDate, setTargetDate] = useState(skill.targetDate || "");

  useEffect(() => {
    setBaseline(skill.baseline ?? 0);
    setTargetPercent(skill.targetPercent ?? 100);
    setTargetDate(skill.targetDate || "");
  }, [skill.baseline, skill.targetPercent, skill.targetDate, open]);

  const handleSave = () => {
    setSkillTarget(studentId, skill.id, { baseline, targetPercent, targetDate });
    toast.success("Baseline & target updated", { description: skill.name });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid={`modal-baseline-target-${skill.id}`} className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle style={{ fontFamily: "Outfit" }}>Baseline & Target · {skill.name}</DialogTitle>
          <DialogDescription>
            Set the starting baseline and the target mastery goal.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor={`baseline-${skill.id}`} className="text-xs font-semibold">
              Baseline (% Independent at start)
            </Label>
            <Input
              id={`baseline-${skill.id}`}
              data-testid={`baseline-input-${skill.id}`}
              type="number"
              min="0"
              max="100"
              value={baseline}
              onChange={(e) => setBaseline(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor={`target-pct-${skill.id}`} className="text-xs font-semibold">
              Target percent
            </Label>
            <Input
              id={`target-pct-${skill.id}`}
              data-testid={`target-percent-input-${skill.id}`}
              type="number"
              min="0"
              max="100"
              value={targetPercent}
              onChange={(e) => setTargetPercent(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor={`target-${skill.id}`} className="text-xs font-semibold">
              Target date
            </Label>
            <Input
              id={`target-${skill.id}`}
              data-testid={`target-date-input-${skill.id}`}
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            data-testid={`save-target-btn-${skill.id}`}
            onClick={handleSave}
            className="bg-teal-600 hover:bg-teal-700 text-white"
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const SkillRow = ({ skill, studentId, student, onMastery, onEdit }) => {
  const { logTrial, logSkillCount, setSkillMastery, setSkillTarget, setSkillArchived, canArchiveGoal, logs, can } = useClassroom();
  const [targetOpen, setTargetOpen] = useState(false);
  const [countTarget, setCountTarget] = useState(skill.targetCount ?? "");
  const [countBaseline, setCountBaseline] = useState(skill.baseline ?? 0);
  const frequency = isFrequencyGoal(skill);
  const prevStatus = useRef(skill.status);
  const prevMastery = useRef(skill.mastery);

  useEffect(() => {
    const masteryEdited = prevMastery.current !== skill.mastery;
    if (!masteryEdited && prevStatus.current !== "Mastered" && skill.status === "Mastered") {
      onMastery(skill);
    }
    prevStatus.current = skill.status;
    prevMastery.current = skill.mastery;
  }, [skill.status, skill, onMastery]);

  const meta = statusMeta[skill.status] || statusMeta["In Progress"];
  const StatusIcon = meta.icon;

  const monthlyAvg = useMemo(() => {
    const arr = (skill.history || []).map((h) => h.percent).filter((v) => Number.isFinite(v));
    if (arr.length === 0) return 0;
    return Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  }, [skill.history]);

  const lastPrompt = useMemo(() => {
    for (let i = (skill.trials || []).length - 1; i >= 0; i--) {
      const t = skill.trials[i];
      if (t) return CHOICE_LABEL[t];
    }
    return null;
  }, [skill.trials]);

  const handleTrialSelect = (idx, level) => {
    logTrial(studentId, skill.id, idx, level);
    if (level) {
      toast.success(`Trial ${idx + 1} · ${CHOICE_LABEL[level]} — ${skill.name}`, { duration: 1600 });
    }
  };

  const handleExportPdf = async () => {
    const filename = pdfFilename(student?.name, skill.name);
    await generateGoalReportPDF({
      reportTitle: "Skill progress",
      goalName: skill.name,
      student,
      summaryLines: skillSummaryLines(skill),
      history: skill.history,
      logs: logs.filter((l) => l.studentId === studentId),
      chartEl: chartElFor(`skill-${skill.id}`),
      filename,
    });
    return filename;
  };

  const pdfButton = (
    <PdfReportButton testid={`download-pdf-btn-${skill.id}`} onExport={handleExportPdf} />
  );
  const categoryVisual = skillCategoryVisual(skill.name);
  const CategoryIcon = categoryVisual.icon;

  return (
    <div
      data-testid={`skill-row-${skill.id}`}
      className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 hover:bg-white transition-colors"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2 flex-1 min-w-0">
          <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${categoryVisual.bg}`}>
            <CategoryIcon className={`w-4 h-4 ${categoryVisual.text}`} />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Objective</p>
            <h4
              className="text-sm font-semibold text-slate-900 leading-snug"
              style={{ fontFamily: "Outfit" }}
              data-testid={`skill-name-${skill.id}`}
            >
              {skill.name}
            </h4>
            {frequency && countAimLine(skill) ? (
              <p className="text-xs text-slate-600 mt-1" data-testid={`skill-count-objective-${skill.id}`}>
                {countAimLine(skill)}
              </p>
            ) : null}
            <span className="text-[11px] text-slate-500 font-medium">
              {frequency ? `Today: ${Math.max(0, Math.round(Number(skill.count) || 0))}` : `Last trial: ${lastPrompt || "—"}`}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {canArchiveGoal(student) && (
            <button
              type="button"
              data-testid={`edit-skill-${skill.id}`}
              onClick={() => onEdit(skill)}
              className="inline-flex items-center gap-1 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg px-2 py-1.5 shadow-sm"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit
            </button>
          )}
          {canArchiveGoal(student) && (
            <ArchiveGoalButton
              label={skill.name}
              testid={`archive-skill-${skill.id}`}
              onClick={() => {
                setSkillArchived(studentId, skill.id, true);
                toast.success(`Archived ${skill.name}`);
              }}
            />
          )}
          <Badge
            data-testid={`skill-status-${skill.id}`}
            variant="outline"
            className={`${meta.badge} font-semibold`}
          >
            <span className="flex items-center gap-1">
              <StatusIcon className="w-3 h-3" /> {skill.status}
            </span>
          </Badge>
        </div>
      </div>

      {(skill.domain || skill.reviewDate) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {skill.domain ? (
            <Badge variant="outline" className="bg-teal-50 text-teal-700 border-teal-200 font-semibold text-[10px]">
              {skill.domain}
            </Badge>
          ) : null}
          {skill.reviewDate ? (
            <span className="text-[10px] font-medium text-slate-500 inline-flex items-center gap-1">
              <CalendarDays className="w-3 h-3" />
              Review {shortDate(skill.reviewDate)}
            </span>
          ) : null}
        </div>
      )}

      {skill.accommodations?.length > 0 && (
        <div className="mt-2">
          <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider mb-1">Accommodations</div>
          <div className="flex flex-wrap gap-1" data-testid={`skill-accommodations-${skill.id}`}>
            {skill.accommodations.map((item) => (
              <span key={item} className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-700">
                {item}
              </span>
            ))}
          </div>
        </div>
      )}

      {frequency ? (
        <FrequencyPanel
          testidPrefix={`skill-${skill.id}`}
          count={skill.count}
          baseline={skill.baseline}
          targetCount={skill.targetCount}
          history={skill.history}
          color={meta.trend}
          onChange={(delta) => {
            logSkillCount(studentId, skill.id, delta);
            if (delta > 0) toast.success(`Counted +1 — ${skill.name}`, { duration: 1200 });
          }}
          onEditTarget={can("edit_goals") ? () => {
            setCountTarget(skill.targetCount ?? "");
            setCountBaseline(skill.baseline ?? 0);
            setTargetOpen(true);
          } : null}
          extraHeader={pdfButton}
        />
      ) : (
      <TrialPanel
        testidPrefix={`skill-${skill.id}`}
        trials={skill.trials}
        onSlotSelect={handleTrialSelect}
        history={skill.history}
        baseline={skill.baseline ?? 0}
        targetPercent={skill.targetPercent ?? 100}
        targetDate={skill.targetDate}
        onEditTarget={can("edit_goals") ? () => setTargetOpen(true) : undefined}
        color={meta.trend}
        extraHeader={pdfButton}
        mastery={skill.mastery || DEFAULT_MASTERY}
        onSaveMastery={(m) => {
          setSkillMastery(studentId, skill.id, m);
          toast.success(`Mastery target set: ${m.percent}% over ${dayWord(m.days)}`);
        }}
      />
      )}

      {frequency ? (
        <Dialog open={targetOpen} onOpenChange={setTargetOpen}>
          <DialogContent data-testid={`modal-count-target-${skill.id}`} className="sm:max-w-[400px]">
            <DialogHeader>
              <DialogTitle style={{ fontFamily: "Outfit" }}>Baseline & target · {skill.name}</DialogTitle>
              <DialogDescription>Baseline is how many times this happened at the start. The target is how many times you hope to count in a school day.</DialogDescription>
            </DialogHeader>
            <div>
              <Label htmlFor={`count-baseline-${skill.id}`} className="text-xs font-semibold">Baseline (times a day)</Label>
              <Input
                id={`count-baseline-${skill.id}`}
                data-testid={`count-baseline-input-${skill.id}`}
                type="number"
                min="0"
                value={countBaseline}
                onChange={(e) => setCountBaseline(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={`count-target-${skill.id}`} className="text-xs font-semibold">Daily target</Label>
              <Input
                id={`count-target-${skill.id}`}
                data-testid={`count-target-input-${skill.id}`}
                type="number"
                min="0"
                value={countTarget}
                onChange={(e) => setCountTarget(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setTargetOpen(false)}>Cancel</Button>
              <Button
                data-testid={`save-count-target-${skill.id}`}
                className="bg-teal-600 hover:bg-teal-700 text-white"
                onClick={() => {
                  setSkillTarget(studentId, skill.id, { baseline: countBaseline === "" ? 0 : countBaseline, targetCount: countTarget });
                  toast.success("Baseline and target updated", { description: skill.name });
                  setTargetOpen(false);
                }}
              >
                Save
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : (
      <BaselineTargetDialog
        open={targetOpen}
        onOpenChange={setTargetOpen}
        skill={skill}
        studentId={studentId}
      />
      )}
    </div>
  );
};

export const SkillAcquisitionCard = ({ studentId }) => {
  const { skillsByStudent, addSkill, updateSkill, students, can, setSkillArchived, deleteSkill, canArchiveGoal, canDeleteGoal } = useClassroom();
  const skills = skillsByStudent[studentId] || [];
  const active = skills.filter((skill) => !isArchivedGoal(skill));
  const archived = skills.filter((skill) => isArchivedGoal(skill));
  const student = students.find((s) => s.id === studentId);
  const [view, setView] = useState("active");
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState("");
  const [measure, setMeasure] = useState("accuracy");
  const [targetCount, setTargetCount] = useState("");
  const [countBaseline, setCountBaseline] = useState("");
  const [baseline, setBaseline] = useState(20);
  const [targetPercent, setTargetPercent] = useState(80);
  const [targetDate, setTargetDate] = useState(() => isoIn(60));
  const [reviewDate, setReviewDate] = useState(() => isoIn(30));
  const [domain, setDomain] = useState(DOMAINS[1]);
  const [accommodations, setAccommodations] = useState([]);
  const [objectiveNote, setObjectiveNote] = useState("");

  const resetAddForm = () => {
    setEditing(null);
    setName("");
    setMeasure("accuracy");
    setTargetCount("");
    setCountBaseline("");
    setBaseline(20);
    setTargetPercent(80);
    setTargetDate(isoIn(60));
    setReviewDate(isoIn(30));
    setDomain(DOMAINS[1]);
    setAccommodations([]);
    setObjectiveNote("");
  };

  const openEdit = (skill) => {
    const frequency = isFrequencyGoal(skill);
    setEditing(skill);
    setName(skill.name || "");
    setMeasure(frequency ? "frequency" : "accuracy");
    setTargetCount(skill.targetCount ?? "");
    setCountBaseline(frequency ? (skill.baseline ?? 0) : "");
    setBaseline(skill.baseline ?? 20);
    setTargetPercent(skill.targetPercent ?? 80);
    setTargetDate(skill.targetDate || isoIn(60));
    setReviewDate(skill.reviewDate || "");
    setDomain(skill.domain || "");
    setAccommodations(skill.accommodations || []);
    setObjectiveNote("");
    setAddOpen(true);
  };

  const handleAdd = () => {
    if (!name.trim()) {
      toast.error("Enter a skill.");
      return;
    }
    const frequency = measure === "frequency";
    const payload = {
      name: name.trim(),
      measure,
      baseline: frequency ? countBaseline : baseline,
      targetPercent: frequency ? 0 : targetPercent,
      targetCount: frequency ? targetCount : null,
      targetDate,
      domain,
      reviewDate,
      accommodations,
    };
    if (editing) {
      updateSkill(studentId, editing.id, payload);
      toast.success(`Skill goal updated — ${name.trim()}`);
    } else {
      addSkill(studentId, name.trim(), payload);
      toast.success(`Skill goal added — ${name.trim()}`);
    }
    resetAddForm();
    setAddOpen(false);
  };

  const handleMakeObjective = () => {
    const studentName = ((student?.name || "The student").split(" ")[0] || "The student");
    const result = objectiveWording(name, {
      name: studentName,
      frequency: measure === "frequency",
      targetCount,
    });
    setName(result.text);
    setObjectiveNote(result.note);
  };

  const handleMastery = (skill) => {
    fireCelebration();
    toast.success(`🎉 Mastered — ${skill.name}`, {
      description: `Parent digest note queued for ${student?.name || "family"}.`,
      duration: 5000,
    });
  };

  return (
    <section
      data-testid="skill-acquisition-card"
      className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm"
    >
      <header className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h3
            className="text-lg font-bold text-slate-900 flex items-center gap-2"
            style={{ fontFamily: "Outfit" }}
            data-testid="skill-card-title"
          >
            <span className="w-8 h-8 rounded-lg bg-teal-100 flex items-center justify-center">
              <Target className="w-4 h-4 text-teal-700" />
            </span>
            Active Skill Goals
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Accuracy goals use Ind, Pmt, and N/A. Count goals tally how often something happens today.
          </p>
          <div className="mt-2">
            <GoalListToggle view={view} onView={setView} archivedCount={archived.length} testid="skill-goal-view" />
          </div>
        </div>
        {can("edit_goals") && (
        <button
          data-testid="add-new-skill-btn"
          onClick={() => {
            resetAddForm();
            setAddOpen(true);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-xl px-3 py-2 transition-colors shadow-sm active:scale-95"
        >
          <Plus className="w-4 h-4" strokeWidth={2.6} />
          <span className="hidden sm:inline">Add New Skill</span>
          <span className="sm:hidden">New</span>
        </button>
        )}
      </header>

      <div className="space-y-3">
        {view === "active" && active.length === 0 && (
          <p className="text-sm text-slate-400 italic text-center py-6">
            No active skill goals yet. Add one to get started.
          </p>
        )}
        {view === "archived" && archived.length === 0 && (
          <p className="text-sm text-slate-400 italic text-center py-6" data-testid="skill-archive-empty">
            No archived skill goals.
          </p>
        )}
        {view === "active" && active.map((s) => (
          <SkillRow
            key={s.id}
            skill={s}
            studentId={studentId}
            student={student}
            onMastery={handleMastery}
            onEdit={openEdit}
          />
        ))}
        {view === "archived" && archived.map((skill) => (
          <ArchivedGoalRow
            key={skill.id}
            testid={`archived-skill-${skill.id}`}
            title={skill.name}
            detail={isFrequencyGoal(skill) ? "Archived count goal" : "Archived accuracy goal"}
            canRestore={canArchiveGoal(student)}
            canDelete={canDeleteGoal(student)}
            onRestore={() => {
              setSkillArchived(studentId, skill.id, false);
              toast.success(`Restored ${skill.name}`);
            }}
            onDelete={() => {
              deleteSkill(studentId, skill.id);
              toast.success(`Deleted ${skill.name}`);
            }}
          />
        ))}
      </div>

      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          setAddOpen(open);
          if (!open) resetAddForm();
        }}
      >
        <DialogContent data-testid="modal-add-skill-dialog" className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2" style={{ fontFamily: "Outfit" }}>
              <span className="w-8 h-8 rounded-lg bg-teal-100 flex items-center justify-center shrink-0">
                <Target className="w-4 h-4 text-teal-700" />
              </span>
              {editing ? "Edit" : "Add"} a skill{student?.name ? ` · ${student.name}` : ""}
            </DialogTitle>
            <DialogDescription data-testid="add-skill-description">
              This shows on the student profile. Accuracy marks each try. Count tallies how often it happens today, and that tally is not a percent.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
          <div>
            <Label htmlFor="new-skill-name" className="text-xs font-semibold">Skill</Label>
            <Textarea
              id="new-skill-name"
              data-testid="new-skill-name-input"
              placeholder="e.g., Initiates task independently within 2 minutes in 4 out of 5 opportunities"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setObjectiveNote("");
              }}
              className="mt-1.5 min-h-[70px] resize-none"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="skill-make-objective"
                onClick={handleMakeObjective}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100"
              >
                Make it objective
              </button>
              <p className="text-[11px] leading-snug text-slate-500" data-testid="add-skill-name-hint">
                Setting, skill, and how you’ll know it’s met. Your own wording is fine.
              </p>
            </div>
            {objectiveNote ? (
              <p className="mt-1 text-[11px] leading-snug text-teal-700" data-testid="skill-objective-note">{objectiveNote}</p>
            ) : null}
          </div>
          <div>
            <Label className="text-xs font-semibold">How you track it</Label>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5" data-testid="skill-measure">
              {[
                { id: "accuracy", label: "Accuracy", hint: "Ind, prompted, or N/A" },
                { id: "frequency", label: "Count", hint: "How many times" },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  data-testid={`skill-measure-${option.id}`}
                  onClick={() => setMeasure(option.id)}
                  className={`text-left rounded-xl border px-3 py-2 transition-all ${
                    measure === option.id
                      ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                      : "bg-white text-slate-700 border-slate-200 hover:border-teal-300"
                  }`}
                >
                  <span className="block text-xs font-bold">{option.label}</span>
                  <span className={`block text-[10px] mt-0.5 ${measure === option.id ? "text-teal-100" : "text-slate-500"}`}>
                    {option.hint}
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500" data-testid="skill-measure-note">
              {measure === "frequency"
                ? "Each +1 is one time today. It stays a count, not a percent."
                : "Five tries today. The percent is how many were independent. N/A is left out."}
            </p>
          </div>
          <div>
            <Label className="text-xs font-semibold">Domain</Label>
            <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="skill-domains">
              {DOMAINS.map((item) => (
                <button
                  key={item}
                  type="button"
                  data-testid={`skill-domain-${item.toLowerCase().replace(/[^a-z]+/g, "-")}`}
                  onClick={() => setDomain(item)}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-lg border transition-all ${
                    domain === item
                      ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                      : "bg-white text-slate-700 border-slate-200 hover:border-teal-300"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          {measure === "frequency" ? (
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="skill-count-baseline" className="text-xs font-semibold">Baseline (times a day)</Label>
                  <Input
                    id="skill-count-baseline"
                    data-testid="skill-count-baseline-input"
                    type="number"
                    min="0"
                    placeholder="e.g. 8"
                    value={countBaseline}
                    onChange={(e) => setCountBaseline(e.target.value)}
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="skill-target-count" className="text-xs font-semibold">Daily target (optional)</Label>
                  <Input
                    id="skill-target-count"
                    data-testid="skill-target-count-input"
                    type="number"
                    min="0"
                    placeholder="e.g. 5"
                    value={targetCount}
                    onChange={(e) => setTargetCount(e.target.value)}
                    className="mt-1.5"
                  />
                </div>
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-slate-500" data-testid="skill-count-plan-note">
                Baseline is the starting count. Leave the target blank if you don’t have one.
              </p>
            </div>
          ) : (
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="skill-baseline" className="text-xs font-semibold">Baseline %</Label>
                  <Input
                    id="skill-baseline"
                    data-testid="skill-baseline-input"
                    type="number"
                    min="0"
                    max="100"
                    value={baseline}
                    onChange={(e) => setBaseline(e.target.value)}
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="skill-target-percent" className="text-xs font-semibold">Target %</Label>
                  <Input
                    id="skill-target-percent"
                    data-testid="skill-target-percent-input"
                    type="number"
                    min="0"
                    max="100"
                    value={targetPercent}
                    onChange={(e) => setTargetPercent(e.target.value)}
                    className="mt-1.5"
                  />
                </div>
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-slate-500" data-testid="skill-accuracy-plan-note">
                Baseline is where this started. Target is the percent you’re aiming for.
              </p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="skill-target-date" className="text-xs font-semibold">Target Date</Label>
              <Input
                id="skill-target-date"
                data-testid="skill-target-date-input"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="skill-review-date" className="text-xs font-semibold">Review Date</Label>
              <Input
                id="skill-review-date"
                data-testid="skill-review-date-input"
                type="date"
                value={reviewDate}
                onChange={(e) => setReviewDate(e.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>
          <div>
            <Label className="text-xs font-semibold">Accommodations</Label>
            <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="skill-accommodation-options">
              {ACCOMMODATION_OPTIONS.map((item) => {
                const active = accommodations.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    data-testid={`skill-accom-${item.toLowerCase().replace(/\s+/g, "-")}`}
                    onClick={() => setAccommodations((prev) => (prev.includes(item) ? prev.filter((entry) => entry !== item) : [...prev, item]))}
                    className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-all inline-flex items-center gap-1 ${
                      active
                        ? "bg-teal-100 text-teal-700 border-teal-300"
                        : "bg-white text-slate-600 border-slate-200 hover:border-teal-300"
                    }`}
                  >
                    {active && <Check className="w-3 h-3" />}
                    {item}
                  </button>
                );
              })}
            </div>
          </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setAddOpen(false); resetAddForm(); }}>
              Cancel
            </Button>
            <Button
              data-testid="submit-new-skill-btn"
              onClick={handleAdd}
              className="bg-teal-600 hover:bg-teal-700 text-white"
            >
              {editing ? "Save" : "Add skill"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};
