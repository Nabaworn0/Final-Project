import { JOB_LABEL, type Job } from "@/lib/api";

/** Status pill with a progress bar while the analysis runs. */
export function JobStatus({ job }: { job: Job | null }) {
  if (!job) return <span className="job-pill">ยังไม่วิเคราะห์</span>;
  const running = job.status !== "done" && job.status !== "failed";
  return (
    <span className={`job-pill is-${job.status}`} title={job.error ?? undefined}>
      {JOB_LABEL[job.status]}{running && ` · ${job.progress}%`}
      {running && <i className="job-bar" style={{ width: `${job.progress}%` }} />}
    </span>
  );
}
