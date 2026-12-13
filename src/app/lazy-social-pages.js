// Keep Markdown and the social editors out of the Home startup path. A stopped
// navigation must never mount after its download finishes.
export function createLazySocialPages(options, {
  load = () => import("./social-pages.js"),
  onLoading = () => {},
  onError = () => {},
} = {}) {
  let instance, pending, generation = 0;
  return {
    stop() {
      generation++;
      instance?.stop();
    },
    resetIdentity() {
      generation++;
      instance?.resetIdentity();
    },
    refresh() {
      instance?.refresh();
    },
    async open(page, id = "", extra) {
      const token = ++generation;
      if (!instance) {
        onLoading();
        try {
          pending ||= load().catch((error) => {
            pending = null;
            throw error;
          });
          const { createSocialPages } = await pending;
          if (token !== generation) return;
          instance = createSocialPages(options);
        } catch (error) {
          if (token === generation) onError(error);
          return;
        }
      }
      if (extra === undefined) instance.open(page, id);
      else instance.open(page, id, extra);
    },
  };
}
