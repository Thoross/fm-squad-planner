// Static SPA: the client is served as files and talks to the API on another
// origin, so there is no server to render on and nothing to prerender.
export const ssr = false;
export const prerender = false;
