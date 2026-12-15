import { defineConfig } from "vite";
import { createProfileCountsProxy } from "./scripts/profile-counts-proxy.mjs";

export default defineConfig({
  plugins: [{
    name: "profile-counts",
    configureServer(server) {
      if (process.env.OUTKAST_COUNT_INDEX !== "off") server.middlewares.use(createProfileCountsProxy());
    },
    configurePreviewServer(server) {
      if (process.env.OUTKAST_COUNT_INDEX !== "off") server.middlewares.use(createProfileCountsProxy());
    },
  }],
});
