// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

import cloudflare from "@astrojs/cloudflare";

import sitemap from "@astrojs/sitemap";

const stubSatteriInWorker = {
  name: "stub-satteri-in-worker",
  enforce: "pre",
  /**
   * @param {string} id
   */
  resolveId(id) {
    if (
      // @ts-ignore
      this.environment?.name === "ssr" &&
      (id === "satteri" || id.startsWith("@bruits/satteri"))
    ) {
      return "\0satteri-worker-stub";
    }
  },
  /**
   * @param {string} id
   */
  load(id) {
    if (id === "\0satteri-worker-stub") {
      return `
        const noop = (v) => v;
        export default {};
        export const htmlToHast = () => ({ type: 'root', children: [] });
        export const hastToHtml = () => '';
        export const markdownToHtml = () => ({ html: '' });
        export const markdownToJs = () => ({ code: '' });
        export const mdxToJs = () => ({ code: '' });
        export const markdownToMdast = () => ({ type: 'root', children: [] });
        export const mdxToMdast = () => ({ type: 'root', children: [] });
        export const markdownToHast = () => ({ type: 'root', children: [] });
        export const mdxToHast = () => ({ type: 'root', children: [] });
        export const defineMdastPlugin = noop;
        export const defineHastPlugin = noop;
        export const normalizePlugins = (p) => p ?? [];
        export const visitMdastHook = noop;
        export const visitHastHook = noop;
      `;
    }
  },
};

export default defineConfig({
  site: "https://vinayachandran-diagrams.whynt.in",
  output: "server",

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
    sitemap(),
  ],

  vite: {
    plugins: [stubSatteriInWorker],
  },

  adapter: cloudflare(),
});
