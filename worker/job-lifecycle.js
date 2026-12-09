export function isJobBlockingNewRequest(job, hasLiveSession = false) {
  if (!job) return false;

  if (["queued", "running", "awaiting_app"].includes(job.status)) {
    return true;
  }

  if (job.status !== "needs_human" || !hasLiveSession) {
    return false;
  }

  return (Array.isArray(job.chatOptions) && job.chatOptions.length > 0)
    || job.captchaRequired === true;
}
