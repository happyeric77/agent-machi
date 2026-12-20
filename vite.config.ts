import { defineConfig } from "vite";

export default defineConfig({
  build: {
    // Legacy kiosk floor: Samsung Galaxy Tab 4 7.0 (SM-T235Y) on LineageOS.
    target: ["chrome61", "safari11"],
  },
  server: {
    host: "0.0.0.0",
    watch: {
      // The bridge appends to this file on every event; without this, Vite
      // reloads the town and the travellers restart at the station.
      ignored: ["**/*.jsonl"],
    },
  },
  preview: {
    host: "0.0.0.0",
  },
});
