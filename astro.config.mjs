// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

import node from "@astrojs/node";

export default defineConfig({
  integrations: [
    starlight({
      title: "Vinayachandran Diagrams",
      customCss: ["./src/styles/custom.css"],
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/myselfgautham",
        },
      ],
      sidebar: [
        {
          label: "Getting Started",
          items: [
            "getting-started/introduction",
            "getting-started/motivation-and-philosophy",
            "getting-started/quick-start",
          ],
        },
        {
          label: "Core Concepts",
          items: [
            "core-concepts/diagram-anatomy",
            "core-concepts/classification-systems",
            "core-concepts/special-properties",
          ],
        },
        {
          label: "Common Guides",
          items: [
            "common-guides/creating-diagrams",
            "common-guides/practical-examples",
            "common-guides/customization",
          ],
        },
        {
          label: "Community",
          items: ["community/contributing"],
        },
      ],
    }),
  ],

  adapter: node({
    mode: "standalone",
  }),
});
