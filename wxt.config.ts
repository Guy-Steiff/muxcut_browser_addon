import { defineConfig } from "wxt";

export default defineConfig({
  manifest: {
    default_locale: "en",
    name: "MuxCut Rumble Segments",
    description:
      "Create, manage, import, and export local Rumble video segments using MuxCut-compatible data.",
    version: "0.1.0",
    options_ui: {
      open_in_tab: true
    },
    permissions: ["tabs", "storage"],
    host_permissions: [
      "https://rumble.com/*",
      "https://www.rumble.com/*",
      "https://megacut-web.onrender.com/*"
    ],
    web_accessible_resources: [
      {
        matches: [
          "https://rumble.com/*",
          "https://www.rumble.com/*"
        ],
        resources: ["icons/*", "content.css", "shared.css"]
      }
    ]
  },
  vite: () => ({
    server: {
      port: 3000,
      strictPort: true
    }
  }),
  modules: ["@wxt-dev/module-react"]
});
