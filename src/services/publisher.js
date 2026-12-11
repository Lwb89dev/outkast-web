export function createPublisher({
  pool,
  getIdentity,
  getSession,
  onChange = () => {},
}) {
  const deliveries = new Map();
  async function attempt(job) {
    if (job.identity !== getIdentity() || job.session !== getSession())
      throw new Error("Sessione cambiata.");
    if (job.busy) throw new Error("Pubblicazione già in corso.");
    job.busy = true;
    onChange();
    try {
      await Promise.all(
        job.urls
          .filter((url) => !job.accepted.has(url))
          .map(async (url) => {
            try {
              await Promise.any(
                pool.publish([url], job.event, { maxWait: 10000 }),
              );
              job.accepted.add(url);
              job.failed.delete(url);
            } catch (error) {
              job.failed.set(url, error.message || "Relay non raggiungibile.");
            }
          }),
      );
      if (job.identity !== getIdentity() || job.session !== getSession())
        throw new Error("Sessione cambiata.");
      job.status =
        job.accepted.size === job.urls.length
          ? "sent"
          : job.accepted.size
            ? "partial"
            : "failed";
      onChange();
      if (!job.accepted.size)
        throw new Error(
          "Nessun relay ha accettato l’evento. Usa Riprova nelle impostazioni relay.",
        );
      return job;
    } finally {
      job.busy = false;
      onChange();
    }
  }
  return {
    deliveries,
    clear() {
      deliveries.clear();
      onChange();
    },
    async send(event, urls) {
      const job = deliveries.get(event.id) || {
        id: event.id,
        event,
        identity: getIdentity(),
        session: getSession(),
        urls: [...new Set(urls)],
        accepted: new Set(),
        failed: new Map(),
        status: "sending",
        busy: false,
      };
      job.urls = [...new Set([...job.urls, ...urls])];
      deliveries.set(event.id, job);
      if (deliveries.size > 100)
        deliveries.delete(deliveries.keys().next().value);
      return attempt(job);
    },
    retry(id) {
      const job = deliveries.get(id);
      if (!job) throw new Error("Pubblicazione non disponibile.");
      return attempt(job);
    },
  };
}
