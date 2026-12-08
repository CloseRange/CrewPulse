import { ArrowUpRight, CheckCircle2, Clock3, Filter, Plus } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { requirePageAccess } from "@/lib/page-access";

const previewTasks = [
  { title: "Complete opening walk-through", category: "Daily operations", color: "var(--task-operations)", due: "Today · 9:30 AM", status: "In progress" },
  { title: "Review food safety refresher", category: "Training", color: "var(--task-training)", due: "Tomorrow", status: "Ready to start" },
  { title: "Restock front counter supplies", category: "Assigned", color: "var(--task-assigned)", due: "Today · 1:00 PM", status: "Needs attention" },
  { title: "Sanitize under-counter shelves", category: "Cleaning", color: "var(--task-cleaning)", due: "Today · 4:00 PM", status: "Ready to start" },
];

export default async function TasksPage() {
  await requirePageAccess("/tasks");
  return (
    <>
      <PageHeading
        eyebrow="DAILY RHYTHM"
        title="Tasks that keep things moving."
        description="A shared preview of the task experience. Task workflows are not connected yet."
        action={<button className="button-primary" disabled title="Task creation is planned for a later phase" type="button"><Plus size={17} /> Create task</button>}
      />
      <div className="development-banner"><span className="development-dot" /><strong>Development preview</strong><span>All tasks below are fictional sample data; no real task assignments or completions are stored.</span></div>
      <div className="task-summary-grid">
        <div><span>Available</span><strong>2</strong><small>Ready when you are</small></div>
        <div><span>In progress</span><strong>1</strong><small>Keep the momentum</small></div>
        <div><span>Needs attention</span><strong>1</strong><small>Coming up today</small></div>
        <div><span>Completed</span><strong>0</strong><small>A fresh start</small></div>
      </div>
      <section className="section-card tasks-section">
        <div className="task-filters">
          <div className="task-tabs"><button className="task-tab active" type="button">My Tasks <span>4</span></button><button className="task-tab" disabled title="Team task data is not connected" type="button">Team responsibilities</button></div>
          <button className="button-outline filter-button" disabled title="Task filters are planned for a later phase" type="button"><Filter size={16} /> Filters</button>
        </div>
        <div className="task-list">
          {previewTasks.map((task) => (
            <article className="task-row" key={task.title}>
              <span className="task-marker" style={{ backgroundColor: task.color }} />
              <div className="task-main"><span className="task-category" style={{ color: task.color }}>{task.category}</span><h2>{task.title}</h2><span className="task-due"><Clock3 size={14} /> {task.due}</span></div>
              <span className={`task-status${task.status === "In progress" ? " status-progress" : task.status === "Needs attention" ? " status-attention" : ""}`}>{task.status}</span>
              <button aria-label={`Open ${task.title} (preview only)`} className="task-open" disabled type="button"><ArrowUpRight size={17} /></button>
            </article>
          ))}
        </div>
        <p className="preview-disclaimer"><CheckCircle2 size={15} /> Task engine, approvals, and completion tracking are on the roadmap.</p>
      </section>
    </>
  );
}
