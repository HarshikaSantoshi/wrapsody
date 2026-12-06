import { allowHourly } from "../lib/limit.js";
import { clientIp, readBody, send } from "../lib/http.js";

/**
 * "No export? Use your GitHub." Gathers a public profile, repos and recent public
 * activity into one JSON file, which then goes through the same pipeline.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  try {
    if (!(await allowHourly("github", clientIp(req), 10))) return send(res, 429, { error: "Too many lookups. Try again in a bit." });
    const body = await readBody(req, 2_000);
    const user = String(body.username ?? "").trim().replace(/^@/, "");
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(user)) return send(res, 400, { error: "That doesn't look like a GitHub username." });

    const headers = { accept: "application/vnd.github+json", "user-agent": "wrapsody" };
    if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const get = async (path) => {
      const r = await fetch(`https://api.github.com${path}`, { headers });
      if (r.status === 404) throw Object.assign(new Error("No GitHub user by that name."), { status: 404 });
      if (!r.ok) throw Object.assign(new Error("GitHub is busy right now. Try again in a minute."), { status: 502 });
      return r.json();
    };
    const profile = await get(`/users/${user}`);
    const repos = await get(`/users/${user}/repos?per_page=100&sort=pushed`);
    const events = [];
    for (let page = 1; page <= 3; page++) {
      const batch = await get(`/users/${user}/events/public?per_page=100&page=${page}`).catch(() => []);
      events.push(...batch);
      if (batch.length < 100) break;
    }
    const data = {
      source: "GitHub public profile",
      user: { login: profile.login, name: profile.name, created_at: profile.created_at, public_repos: profile.public_repos, followers: profile.followers, following: profile.following },
      repos: repos.map((r) => ({
        name: r.name, language: r.language, stars: r.stargazers_count, forks: r.forks_count, fork: r.fork,
        created_at: r.created_at, pushed_at: r.pushed_at, description: r.description, topics: r.topics,
      })),
      events: events.map((e) => ({
        type: e.type, repo: e.repo?.name, created_at: e.created_at,
        commits: e.payload?.commits?.length ?? e.payload?.size ?? undefined,
        messages: (e.payload?.commits ?? []).slice(0, 5).map((c) => String(c.message ?? "").split("\n")[0].slice(0, 120)),
      })),
    };
    return send(res, 200, { name: `github-${profile.login}.json`, content: JSON.stringify(data) });
  } catch (e) {
    return send(res, e.status ?? 500, { error: e.status ? e.message : "Couldn't reach GitHub. Try again." });
  }
}
