import React, { useState } from "react";
import { Archive, RotateCcw, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const GoalListToggle = ({ view, onView, archivedCount, testid }) => (
  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5" data-testid={testid}>
    {[
      { id: "active", label: "Active" },
      { id: "archived", label: archivedCount ? `Archived (${archivedCount})` : "Archived" },
    ].map((option) => (
      <button
        key={option.id}
        type="button"
        data-testid={`${testid}-${option.id}`}
        aria-pressed={view === option.id}
        onClick={() => onView(option.id)}
        className={`text-[11px] font-semibold rounded-md px-2.5 py-1 ${
          view === option.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

export const ArchiveGoalButton = ({ label, testid, onClick }) => (
  <button
    type="button"
    data-testid={testid}
    aria-label={`Archive ${label}`}
    title="Archive"
    onClick={onClick}
    className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center"
  >
    <Archive className="w-4 h-4" />
  </button>
);

export const ArchivedGoalRow = ({ title, detail, testid, canRestore, canDelete, onRestore, onDelete }) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <div
      data-testid={testid}
      className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-start justify-between gap-3"
    >
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Objective</p>
        <h4 className="text-sm font-semibold text-slate-800 leading-snug" style={{ fontFamily: "Outfit" }}>
          {title}
        </h4>
        <p className="text-[11px] text-slate-500 mt-0.5">{detail}</p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {canRestore && (
          <button
            type="button"
            data-testid={`${testid}-restore`}
            onClick={onRestore}
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 bg-white border border-teal-200 rounded-lg px-2.5 py-1.5 hover:bg-teal-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            data-testid={`${testid}-delete`}
            aria-label={`Delete ${title}`}
            onClick={() => setConfirmDelete(true)}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 inline-flex items-center justify-center"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent data-testid={`${testid}-delete-dialog`}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this archived goal?</AlertDialogTitle>
            <AlertDialogDescription>
              {title} and its history will be removed. Other goals stay on the profile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid={`${testid}-delete-cancel`}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              data-testid={`${testid}-delete-confirm`}
              className="bg-rose-600 hover:bg-rose-700"
              onClick={() => onDelete()}
            >
              Delete goal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
