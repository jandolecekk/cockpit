// The running app's version, from package.json at build time (so it matches the build, not the checkout).
import pkg from "../package.json" with { type: "json" };

export const VERSION: string = pkg.version;
