import { IMAGE_SOURCES } from "./src/lib/imageHosts.js";

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // The picture service is for product pictures only.
    remotePatterns: IMAGE_SOURCES.map(({ hostname, path }) => ({
      protocol: "https",
      hostname,
      port: "",
      pathname: `${path}**`,
      search: "",
    })),
    // Next checks the address it is given, not the one a redirect leads to.
    maximumRedirects: 0,
    // No local paths. Next adds the pictures imported in the code itself.
    localPatterns: [],
  },
  output: "standalone",
  async redirects() {
    return [
      // "Shopify Prerelease" was renamed to "Shopify Deprecated" and moved. Keep old bookmarks,
      // home-screen links, and any custom-app App URL pointing at the old path working.
      {
        source: "/integrations/shopify-prerelease",
        destination: "/integrations/shopify-deprecated",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;