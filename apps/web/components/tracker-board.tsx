"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { SAVED_JOB_STATUSES, type SavedJobStatus } from "@ujc/core/types";
import { AddJobDialog } from "@/components/add-job-dialog";
import { SavedJobPanel } from "@/components/saved-job-panel";
import { Badge, EmptyState } from "@/components/ui";
import { apiFetch, type ApiResult } from "@/lib/api-client";
import { originLabel } from "@/lib/job-form";
import {
  addJob,
  applyServerJob,
  columnAtX,
  completeMove,
  groupByStatus,
  isSavedJobStatus,
  neighbourInColumn,
  removeJob,
  requestMove,
  STATUS_LABEL,
  updatedAgo,
  type BoardJob,
  type SyncMap,
} from "@/lib/tracker-board";

const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  if (hits.length > 0) return hits;
  const { collisionRect, droppableContainers, droppableRects } = args;
  const columns = droppableContainers.flatMap((c) => {
    const r = droppableRects.get(c.id);
    return r ? [{ id: c.id, left: r.left, right: r.right }] : [];
  });
  const id = columnAtX(collisionRect.left + collisionRect.width / 2, columns);
  return id === null ? [] : [{ id }];
};

const keyboardCodes = { start: ["Space"], cancel: ["Escape"], end: ["Space"] };

const columnJump: KeyboardCoordinateGetter = (event, { context }) => {
  const { active, collisionRect, droppableRects, over } = context;
  if (!active || !collisionRect) return undefined;
  if (event.code !== "ArrowLeft" && event.code !== "ArrowRight") return undefined;
  event.preventDefault();
  const overIndex = over ? SAVED_JOB_STATUSES.findIndex((s) => s === over.id) : -1;
  const found = columnAtX(
    collisionRect.left + collisionRect.width / 2,
    SAVED_JOB_STATUSES.flatMap((s) => {
      const r = droppableRects.get(s);
      return r ? [{ id: s, left: r.left, right: r.right }] : [];
    }),
  );
  const current =
    overIndex >= 0
      ? overIndex
      : Math.max(
          SAVED_JOB_STATUSES.findIndex((s) => s === found),
          0,
        );
  const next = Math.min(
    SAVED_JOB_STATUSES.length - 1,
    Math.max(0, current + (event.code === "ArrowRight" ? 1 : -1)),
  );
  const rect = droppableRects.get(SAVED_JOB_STATUSES[next]!);
  if (!rect) return undefined;
  return {
    x: rect.left + (rect.width - collisionRect.width) / 2,
    y: collisionRect.top,
  };
};

function NotesIcon() {
  return (
    <span className="inline-flex items-center gap-1 text-muted" title="Has notes">
      <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 fill-none stroke-current">
        <path d="M3 2.5h10v11H3z M5.5 6h5 M5.5 8.5h5 M5.5 11h3" strokeWidth="1.2" />
      </svg>
      <span className="sr-only">Has notes</span>
    </span>
  );
}

function CardBody({ job, now }: { job: BoardJob; now: Date }) {
  const marker = originLabel(job.origin);
  return (
    <>
      <p className="line-clamp-2 text-sm font-semibold text-fg">{job.title}</p>
      <p className="mt-0.5 truncate text-xs text-body">{job.company}</p>
      {job.location && <p className="truncate text-xs text-muted">{job.location}</p>}
      {marker && (
        <p className="mt-1.5">
          <Badge>{marker}</Badge>
        </p>
      )}
      <p className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
        <span>{updatedAgo(job.updatedAt, now)}</span>
        {job.notes && <NotesIcon />}
      </p>
    </>
  );
}

function Card({
  job,
  now,
  onOpen,
  onMove,
}: {
  job: BoardJob;
  now: Date;
  onOpen: (id: number) => void;
  onMove: (id: number, status: SavedJobStatus) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: job.id,
  });
  return (
    <li ref={setNodeRef} className={`card space-y-2 p-3 ${isDragging ? "opacity-40" : ""}`}>
      <div
        ref={setActivatorNodeRef}
        data-job-id={job.id}
        {...attributes}
        {...listeners}
        role="button"
        aria-label={`${job.title} at ${job.company}. Open details`}
        onClick={() => onOpen(job.id)}
        onKeyDown={(e) => {
          listeners?.onKeyDown?.(e);
          if (e.key === "Enter" && !isDragging) {
            e.preventDefault();
            onOpen(job.id);
          }
        }}
        className="cursor-grab touch-manipulation rounded-md select-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:outline-none active:cursor-grabbing"
      >
        <CardBody job={job} now={now} />
      </div>
      <select
        aria-label={`Status of ${job.title}`}
        className="input py-1 pr-8 text-xs"
        value={job.status}
        onChange={(e) => onMove(job.id, e.target.value as SavedJobStatus)}
      >
        {SAVED_JOB_STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s]}
          </option>
        ))}
      </select>
    </li>
  );
}

function Column({
  status,
  jobs,
  now,
  onOpen,
  onMove,
}: {
  status: SavedJobStatus;
  jobs: BoardJob[];
  now: Date;
  onOpen: (id: number) => void;
  onMove: (id: number, status: SavedJobStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const headingId = `tracker-col-${status}`;
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      className={`w-64 shrink-0 snap-start rounded-xl border p-3 xl:w-0 xl:min-w-0 xl:flex-1 ${
        isOver ? "border-brand-600 bg-brand-soft" : "border-line bg-surface-sunken"
      }`}
    >
      <h2
        id={headingId}
        className="mb-3 flex items-center justify-between text-sm font-semibold text-fg"
      >
        {STATUS_LABEL[status]}
        <span className="rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-body ring-1 ring-line ring-inset">
          <span aria-hidden="true">{jobs.length}</span>
          <span className="sr-only">
            {jobs.length} {jobs.length === 1 ? "job" : "jobs"}
          </span>
        </span>
      </h2>
      {jobs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-xs text-muted">
          Nothing {STATUS_LABEL[status].toLowerCase()} yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {jobs.map((job) => (
            <Card key={job.id} job={job} now={now} onOpen={onOpen} onMove={onMove} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function TrackerBoard({
  initialJobs,
  total,
  capped,
  nowIso,
}: {
  initialJobs: BoardJob[];
  total: number;
  capped: boolean;
  nowIso: string;
}) {
  const [jobs, setJobsState] = useState(initialJobs);
  const jobsRef = useRef(initialJobs);
  const [now] = useState(() => new Date(nowIso));
  const [error, setError] = useState<{ id: number; text: string } | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);

  const syncRef = useRef<SyncMap>({});
  const returnFocusId = useRef<number | null>(null);
  const focusBoard = useRef(false);
  const boardRef = useRef<HTMLDivElement>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { keyboardCodes, coordinateGetter: columnJump }),
  );

  useEffect(() => {
    if (openId !== null) return;
    const id = returnFocusId.current;
    const board = focusBoard.current;
    returnFocusId.current = null;
    focusBoard.current = false;
    const card = id === null ? null : document.querySelector<HTMLElement>(`[data-job-id="${id}"]`);
    if (card) card.focus();
    else if (board || id !== null) boardRef.current?.focus();
  }, [openId]);

  useEffect(() => {
    if (wasAdding.current && !adding) addButtonRef.current?.focus();
    wasAdding.current = adding;
  }, [adding]);

  function commit(next: BoardJob[]) {
    jobsRef.current = next;
    setJobsState(next);
  }

  function openPanel(id: number) {
    returnFocusId.current = id;
    setOpenId(id);
  }

  async function pump(id: number, first: SavedJobStatus) {
    let next: SavedJobStatus | null = first;
    while (next) {
      const res: ApiResult<BoardJob> = await apiFetch<BoardJob>(`/api/v1/me/saved-jobs/${id}`, {
        method: "PATCH",
        body: { status: next },
      });
      const out = completeMove(
        syncRef.current,
        jobsRef.current,
        id,
        res.ok ? { ok: true, server: res.body } : { ok: false },
      );
      syncRef.current = out.sync;
      commit(out.jobs);
      if (!res.ok && out.failedTo) {
        const title = jobsRef.current.find((j) => j.id === id)?.title ?? "the job";
        setError({
          id,
          text:
            res.error.status === 401
              ? "Your session has expired. Sign in again."
              : `Could not move ${title} to ${STATUS_LABEL[out.failedTo]}: ${res.error.message}`,
        });
      }
      next = out.send;
    }
  }

  function move(id: number, to: SavedJobStatus) {
    const out = requestMove(syncRef.current, jobsRef.current, id, to, new Date());
    syncRef.current = out.sync;
    commit(out.jobs);
    if (out.send) {
      setError(null);
      void pump(id, out.send);
    }
  }

  function onDragEnd(e: DragEndEvent) {
    setDragId(null);
    const target = e.over?.id;
    if (typeof e.active.id === "number" && isSavedJobStatus(target)) void move(e.active.id, target);
  }

  const hidden = capped ? Math.max(0, total - initialJobs.length) : 0;
  const columns = groupByStatus(jobs);
  const open = openId === null ? null : (jobs.find((j) => j.id === openId) ?? null);
  const dragged = dragId === null ? null : (jobs.find((j) => j.id === dragId) ?? null);
  const titleOf = (id: unknown) => jobs.find((j) => j.id === id)?.title ?? "Job";

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted">
        {jobs.length > 0 && hidden === 0
          ? `${jobs.length} ${jobs.length === 1 ? "job" : "jobs"} on your board.`
          : ""}
      </p>
      <button
        ref={addButtonRef}
        type="button"
        className="btn btn-primary"
        aria-haspopup="dialog"
        onClick={() => {
          setError(null);
          setAnnouncement("");
          setAdding(true);
        }}
      >
        Add job
      </button>
    </div>
  );

  const dialog = adding && (
    <AddJobDialog
      onClose={() => setAdding(false)}
      onCreated={(created) => {
        commit(addJob(jobsRef.current, created));
        setAnnouncement(`Added ${created.title} to ${STATUS_LABEL[created.status]}.`);
        setAdding(false);
      }}
    />
  );

  const live = (
    <p role="status" aria-live="polite" className="sr-only">
      {announcement}
    </p>
  );

  if (jobs.length === 0)
    return (
      <div ref={boardRef} tabIndex={-1} className="space-y-3 outline-none">
        {toolbar}
        {live}
        <EmptyState title="No saved jobs yet">
          Add a job you found anywhere with Add job, or{" "}
          <Link href="/" className="font-medium text-brand-link underline">
            search jobs
          </Link>{" "}
          and press Save on the ones you like. They will show up here.
        </EmptyState>
        {dialog}
      </div>
    );

  return (
    <div ref={boardRef} tabIndex={-1} className="space-y-3 outline-none">
      {toolbar}
      {live}
      {error && !open && (
        <p
          role="alert"
          className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-danger"
        >
          {error.text}
        </p>
      )}
      {hidden > 0 && (
        <p className="text-xs text-muted">
          Showing your {jobs.length} most recently updated jobs out of {jobs.length + hidden}.
        </p>
      )}
      <DndContext
        id="tracker-board"
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={(e) => {
          setError(null);
          setDragId(typeof e.active.id === "number" ? e.active.id : null);
        }}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragId(null)}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}.`,
            onDragOver: ({ active, over }) =>
              over && isSavedJobStatus(over.id)
                ? `${titleOf(active.id)} is over ${STATUS_LABEL[over.id]}.`
                : undefined,
            onDragEnd: ({ active, over }) =>
              over && isSavedJobStatus(over.id)
                ? `${titleOf(active.id)} was dropped in ${STATUS_LABEL[over.id]}.`
                : `${titleOf(active.id)} was dropped.`,
            onDragCancel: ({ active }) => `Moving ${titleOf(active.id)} was cancelled.`,
          },
          screenReaderInstructions: {
            draggable:
              "To pick up a job, press space. Use the left and right arrow keys to move it between columns, space to drop, escape to cancel. Press enter to open details. Each card also has a status menu.",
          },
        }}
      >
        <div
          className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 xl:mx-0 xl:px-0"
          aria-label="Application board"
          role="group"
        >
          {SAVED_JOB_STATUSES.map((s) => (
            <Column
              key={s}
              status={s}
              jobs={columns[s]}
              now={now}
              onOpen={openPanel}
              onMove={move}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {dragged && (
            <div className="card cursor-grabbing p-3 shadow-lg">
              <CardBody job={dragged} now={now} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {open && (
        <SavedJobPanel
          key={open.id}
          job={open}
          moveError={error && error.id === open.id ? error.text : null}
          onClose={() => setOpenId(null)}
          onMove={move}
          onSaveStart={() => setError(null)}
          onServerJob={(server) => {
            const out = applyServerJob(syncRef.current, jobsRef.current, server);
            syncRef.current = out.sync;
            commit(out.jobs);
          }}
          onDeleted={(id) => {
            const neighbour = neighbourInColumn(jobsRef.current, id);
            returnFocusId.current = neighbour;
            focusBoard.current = neighbour === null;
            commit(removeJob(jobsRef.current, id));
            setOpenId(null);
          }}
        />
      )}
      {dialog}
    </div>
  );
}
