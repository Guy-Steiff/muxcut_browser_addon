import { defineConfig } from "wxt";

export default defineConfig({
  manifest: {
    default_locale: "en",
    name: "MuxCut browser addon",
    description:
      "Adds segment creation, skipping, and submission controls to Rumble video pages. Independent, not affiliated with Rumble.",
    version: "0.1.0",
    options_ui: {
      open_in_tab: true
    },
    browser_specific_settings: {
      gecko: {
        id: "muxcut-rumble@megacut-web.onrender.com",
        strict_min_version: "127.0",
        data_collection_permissions: {
          required: ["websiteContent"],
          optional: []
        }
      }
    },
    permissions: ["storage"],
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
